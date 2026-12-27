import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type {
  BoundingBox,
  GestureEvent,
  ModelSource,
  PartMeta,
  SelectedModelFile,
  TransformState,
  Vec2
} from '../shared/types'
import { useMoyaStore } from '../store/useMoyaStore'
import { ModelLoader } from './ModelLoader'
import { LayerManager } from './LayerManager'
import { ExplodeManager } from './ExplodeManager'
import { DualClipManager } from './DualClipManager'
import { disposeRendererCaches } from './MemoryUtils'
import { clamp, worldDeltaToLocal } from './transformMath'

type GestureSession =
  | { kind: 'orbit'; source: 'pinch' }
  | { kind: 'part'; partId: string; source: 'pinch' | 'grab' }

interface PointerDownState {
  x: number
  y: number
  onGizmo: boolean
}

const GESTURE_TRANSLATION_GAIN = 0.55
const DEFAULT_GRID_Y = -1.7

/**
 * Controlador central de la escena Three.js (WebGL2).
 *
 * Es el único dueño de renderer, cámara, luces, OrbitControls, TransformControls
 * y de los managers de capas/despiece/corte. Sincroniza el estado de Zustand con
 * la escena y viceversa; la UI React nunca toca objetos Three.js directamente.
 */
export class SceneController {
  private container: HTMLElement | null = null
  private renderer: THREE.WebGLRenderer | null = null
  private scene: THREE.Scene | null = null
  private camera: THREE.PerspectiveCamera | null = null
  private controls: OrbitControls | null = null
  private transformControls: TransformControls | null = null
  private transformHelper: THREE.Object3D | null = null

  private readonly layer = new LayerManager()
  private readonly explode = new ExplodeManager(this.layer)
  private readonly clip = new DualClipManager(this.layer)
  private loader: ModelLoader | null = null

  private grid: THREE.GridHelper | null = null
  private selectionHelper: THREE.Box3Helper | null = null
  private readonly selectionBox = new THREE.Box3()
  private readonly raycaster = new THREE.Raycaster()

  private resizeObserver: ResizeObserver | null = null
  private unsubscribeStore: (() => void) | null = null
  private detachPointerEvents: (() => void) | null = null
  private pointerDownState: PointerDownState | null = null

  private mounted = false
  private selectedId: string | null = null
  private gizmoPartId: string | null = null
  private gizmoMesh: THREE.Mesh | null = null

  private activeGestures = new Map<string, GestureSession>()
  private currentObjectUrls: string[] = []

  private frameCount = 0
  private lastFpsTime = 0
  private lastStatsTime = 0
  private fps = 0
  private lastTransformStoreSync = 0

  /* ---------------------------------------------------------------------- */
  /*  Ciclo de vida                                                          */
  /* ---------------------------------------------------------------------- */

  mount(container: HTMLElement): void {
    if (this.mounted) this.unmount()
    this.container = container

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    })
    // Presupuesto VRAM: nunca más de 1.5x el DPR del equipo.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.localClippingEnabled = true
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.outline = 'none'
    container.appendChild(renderer.domElement)
    this.renderer = renderer

    const scene = new THREE.Scene()
    this.scene = scene

    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200)
    camera.position.set(4.1, 3.1, 5.6)
    this.camera = camera

    // Iluminación de estudio equilibrada para materiales PBR.
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0b1220, 1.35)
    const key = new THREE.DirectionalLight(0xffffff, 2.5)
    key.position.set(4, 7, 6)
    const rim = new THREE.DirectionalLight(0x60a5fa, 1.2)
    rim.position.set(-5, 2, -6)
    const fill = new THREE.DirectionalLight(0x818cf8, 0.6)
    fill.position.set(0, -4, 4)
    scene.add(hemi, key, rim, fill)

    const grid = new THREE.GridHelper(14, 28, 0x38bdf8, 0x1e293b)
    grid.position.y = DEFAULT_GRID_Y
    const gridMaterial = grid.material as THREE.LineBasicMaterial
    gridMaterial.transparent = true
    gridMaterial.opacity = 0.22
    gridMaterial.depthWrite = false
    this.grid = grid
    scene.add(grid)

    const selectionHelper = new THREE.Box3Helper(new THREE.Box3(), 0x38bdf8)
    const selectionMaterial = selectionHelper.material as THREE.LineBasicMaterial
    selectionMaterial.depthTest = false
    selectionMaterial.transparent = true
    selectionMaterial.opacity = 0.9
    selectionHelper.renderOrder = 999
    selectionHelper.visible = false
    this.selectionHelper = selectionHelper
    scene.add(selectionHelper)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.rotateSpeed = 0.85
    controls.zoomSpeed = 0.9
    controls.panSpeed = 0.8
    controls.screenSpacePanning = true
    controls.minDistance = 1.0
    controls.maxDistance = 40
    controls.target.set(0, 0, 0)
    controls.update()
    this.controls = controls

    const transformControls = new TransformControls(camera, renderer.domElement)
    transformControls.setSize(0.85)
    transformControls.setSpace('world')
    transformControls.setMode(useMoyaStore.getState().transformMode)
    const transformHelper = transformControls.getHelper()
    transformHelper.visible = false
    scene.add(transformHelper)
    this.transformControls = transformControls
    this.transformHelper = transformHelper

    transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean(event.value)
      if (this.controls) this.controls.enabled = !dragging
      if (!dragging) {
        this.flushGizmoTransformToStore()
        this.lastTransformStoreSync = 0
      }
    })

    transformControls.addEventListener('objectChange', () => {
      this.handleGizmoObjectChange()
    })

    transformControls.addEventListener('mouseUp', () => {
      this.flushGizmoTransformToStore()
      this.lastTransformStoreSync = 0
    })

    this.loader = new ModelLoader()
    this.selectedId = useMoyaStore.getState().selectedPartId
    this.lastFpsTime = performance.now()
    this.lastStatsTime = this.lastFpsTime
    this.frameCount = 0

    this.subscribeToStore()
    this.attachPointerEvents(renderer.domElement)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.mounted = true
    renderer.setAnimationLoop(this.tick)
  }

  unmount(): void {
    if (!this.mounted && !this.renderer) {
      this.container = null
      return
    }

    this.unsubscribeStore?.()
    this.unsubscribeStore = null

    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    this.detachPointerEvents?.()
    this.detachPointerEvents = null

    if (this.renderer) {
      this.renderer.setAnimationLoop(null)
    }

    this.clearCurrentModel()

    if (this.transformControls) {
      this.transformControls.dispose()
      this.transformControls = null
    }
    this.transformHelper = null

    if (this.controls) {
      this.controls.dispose()
      this.controls = null
    }

    if (this.selectionHelper) {
      this.selectionHelper.removeFromParent()
      this.selectionHelper.geometry.dispose()
      const helperMaterial = this.selectionHelper.material
      if (Array.isArray(helperMaterial)) helperMaterial.forEach((item) => item.dispose())
      else helperMaterial.dispose()
      this.selectionHelper = null
    }

    if (this.grid) {
      this.grid.removeFromParent()
      this.grid.geometry.dispose()
      const material = this.grid.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material.dispose()
      this.grid = null
    }

    if (this.scene) {
      this.scene.clear()
      this.scene = null
    }

    if (this.renderer) {
      this.renderer.dispose()
      this.renderer.forceContextLoss()
      this.renderer.domElement.remove()
      this.renderer = null
    }

    this.loader?.dispose()
    this.loader = null
    this.camera = null
    this.activeGestures.clear()
    this.selectedId = null
    this.gizmoPartId = null
    this.gizmoMesh = null
    this.mounted = false
    this.container = null
  }

  private resize(): void {
    const container = this.container
    const renderer = this.renderer
    const camera = this.camera
    if (!container || !renderer || !camera) return

    const width = container.clientWidth
    const height = container.clientHeight
    if (width <= 0 || height <= 0) return

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  private subscribeToStore(): void {
    const initial = useMoyaStore.getState()
    this.selectedId = initial.selectedPartId
    if (this.transformControls) this.transformControls.setMode(initial.transformMode)
    this.explode.setFactor(initial.explodeFactor)
    this.clip.sync(initial.clip)

    this.unsubscribeStore = useMoyaStore.subscribe((state, prev) => {
      if (state.model?.parts !== prev.model?.parts) {
        this.syncParts(state.model?.parts ?? [])
      }

      if (state.selectedPartId !== prev.selectedPartId) {
        this.selectedId = state.selectedPartId
        this.refreshGizmoAttachment()
      }

      if (state.transformMode !== prev.transformMode) {
        this.transformControls?.setMode(state.transformMode)
      }

      if (state.explodeFactor !== prev.explodeFactor) {
        this.explode.setFactor(state.explodeFactor)
        // El despiece mueve las piezas en la escena: se reflejan las nuevas
        // posiciones en el store para que los campos X/Y/Z sigan siendo exactos.
        this.syncSceneTransformsToStore()
      }

      if (state.clip !== prev.clip) {
        this.clip.sync(state.clip)
        this.refreshGizmoAttachment()
      }

      if (state.cameraResetTick !== prev.cameraResetTick) {
        this.resetCamera()
      }
    })
  }

  private syncParts(parts: PartMeta[]): void {
    for (const part of parts) {
      const record = this.layer.getPart(part.id)
      if (!record) continue

      this.layer.setPartVisible(part.id, part.visible)
      this.layer.setPartOpacity(part.id, part.opacity)
      this.layer.setPartColor(part.id, part.color)

      const mesh = record.meshA
      const t = part.transform
      const positionChanged =
        Math.abs(mesh.position.x - t.position[0]) > 1e-5 ||
        Math.abs(mesh.position.y - t.position[1]) > 1e-5 ||
        Math.abs(mesh.position.z - t.position[2]) > 1e-5
      const rotationChanged =
        Math.abs(mesh.rotation.x - t.rotation[0]) > 1e-5 ||
        Math.abs(mesh.rotation.y - t.rotation[1]) > 1e-5 ||
        Math.abs(mesh.rotation.z - t.rotation[2]) > 1e-5
      const scaleChanged =
        Math.abs(mesh.scale.x - t.scale[0]) > 1e-5 ||
        Math.abs(mesh.scale.y - t.scale[1]) > 1e-5 ||
        Math.abs(mesh.scale.z - t.scale[2]) > 1e-5

      if (positionChanged || rotationChanged || scaleChanged) {
        this.explode.applyUserTransform(part.id, t)
      }
    }

    this.refreshGizmoAttachment()
  }

  /**
   * Vuelca al store las transformaciones reales de las mallas (por ejemplo,
   * tras cambiar el factor de despiece) sin pasar por applyUserTransform.
   */
  private syncSceneTransformsToStore(): void {
    const store = useMoyaStore.getState()
    const parts = store.model?.parts
    if (!parts || parts.length === 0) return

    const byId = new Map(parts.map((part) => [part.id, part]))
    for (const record of this.layer.getParts()) {
      const meta = byId.get(record.id)
      if (!meta) continue
      const next = this.readMeshTransform(record.meshA)
      const current = meta.transform
      const changed =
        Math.abs(current.position[0] - next.position[0]) > 1e-5 ||
        Math.abs(current.position[1] - next.position[1]) > 1e-5 ||
        Math.abs(current.position[2] - next.position[2]) > 1e-5 ||
        Math.abs(current.rotation[0] - next.rotation[0]) > 1e-5 ||
        Math.abs(current.rotation[1] - next.rotation[1]) > 1e-5 ||
        Math.abs(current.rotation[2] - next.rotation[2]) > 1e-5 ||
        Math.abs(current.scale[0] - next.scale[0]) > 1e-5 ||
        Math.abs(current.scale[1] - next.scale[1]) > 1e-5 ||
        Math.abs(current.scale[2] - next.scale[2]) > 1e-5
      if (changed) store.updatePartTransform(record.id, next)
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Modelo                                                                 */
  /* ---------------------------------------------------------------------- */

  async loadFiles(files: SelectedModelFile[], source: ModelSource = 'user'): Promise<boolean> {
    if (!this.scene || !this.loader) return false

    const store = useMoyaStore.getState()
    store.setLoading(true, null)
    store.setModel(null)
    store.setModelSource('none')
    store.setLoading(true, null)

    this.clearCurrentModel()

    try {
      const parsed = await this.loader.parseFiles(files)
      if (!this.scene) throw new Error('La escena se cerró durante la carga.')

      const sizeBytes = files.reduce((sum, file) => sum + file.size, 0)
      const { meta, root } = this.layer.build(parsed.group, {
        name: parsed.name,
        format: parsed.format,
        sizeBytes
      })

      this.currentObjectUrls = parsed.objectUrls
      this.scene.add(root)
      this.scene.updateMatrixWorld(true)

      this.activeGestures.clear()
      this.attachGizmo(null)
      this.updateGridForBounds(meta.bounds)

      this.explode.rebuild()
      this.layer.applyExplodeFactor(0)

      // El corte se sincroniza con el modelo nuevo (puede estar ya activo).
      this.clip.reset()
      this.clip.sync(useMoyaStore.getState().clip)

      this.resetCamera()

      // setModel limpia selección, despiece y loading; el resto ya está aplicado.
      useMoyaStore.getState().setModel(meta)
      this.explode.setFactor(useMoyaStore.getState().explodeFactor)

      // Aplicar estados iniciales de piezas (visibilidad/opacidad/color/transform).
      this.syncParts(meta.parts)
      this.refreshGizmoAttachment()
      useMoyaStore.getState().setModelSource(source)
      return true
    } catch (error) {
      console.error('[MOYA] Error cargando modelo:', error)
      this.clearCurrentModel()
      const raw = error instanceof Error ? error.message : 'No se pudo cargar el modelo.'
      useMoyaStore.getState().setLoading(false, this.toFriendlyLoadError(raw))
      useMoyaStore.getState().setModelSource('none')
      return false
    }
  }

  unloadModel(): void {
    this.clearCurrentModel()
    const store = useMoyaStore.getState()
    store.setModel(null)
    store.setModelSource('none')
    store.setLoading(false, null)
    this.resetCamera()
  }

  private clearCurrentModel(): void {
    this.activeGestures.clear()
    this.attachGizmo(null)
    this.selectedId = useMoyaStore.getState().selectedPartId
    this.explode.reset()
    this.layer.clear()
    this.clip.reset()
    if (this.selectionHelper) this.selectionHelper.visible = false

    for (const url of this.currentObjectUrls) {
      URL.revokeObjectURL(url)
    }
    this.currentObjectUrls = []

    if (this.renderer) disposeRendererCaches(this.renderer)
    this.updateGridForBounds(null)
  }

  private toFriendlyLoadError(message: string): string {
    if (/draco/i.test(message)) {
      return 'El modelo usa compresión Draco y no se pudo decodificar. Comprueba los archivos locales en public/draco.'
    }
    if (/fetch|failed to load|networkerror|load failed/i.test(message)) {
      return 'Faltan recursos asociados al modelo (texturas, .bin o .mtl). Selecciónalos junto con el archivo principal al abrirlo.'
    }
    return message
  }

  private updateGridForBounds(bounds: BoundingBox | null): void {
    if (!this.grid) return
    this.grid.position.y = bounds ? bounds.min[1] - 0.04 : DEFAULT_GRID_Y
  }

  resetCamera(): void {
    if (!this.camera || !this.controls) return
    this.camera.position.set(4.1, 3.1, 5.6)
    this.controls.target.set(0, 0, 0)
    this.controls.update()
  }

  /* ---------------------------------------------------------------------- */
  /*  Render loop                                                            */
  /* ---------------------------------------------------------------------- */

  private tick = (): void => {
    const renderer = this.renderer
    const scene = this.scene
    const camera = this.camera
    if (!renderer || !scene || !camera) return

    this.controls?.update()
    this.clip.update()
    this.updateSelectionHelper()

    renderer.render(scene, camera)

    const now = performance.now()
    this.frameCount += 1

    if (now - this.lastFpsTime >= 500) {
      const elapsed = now - this.lastFpsTime
      this.fps = Math.round((this.frameCount * 1000) / Math.max(elapsed, 1))
      this.frameCount = 0
      this.lastFpsTime = now
    }

    if (now - this.lastStatsTime >= 500) {
      this.lastStatsTime = now
      const memory = renderer.info.memory
      useMoyaStore.getState().setViewerStats({
        fps: this.fps,
        triangles: renderer.info.render.triangles,
        drawCalls: renderer.info.render.calls,
        geometries: memory.geometries,
        textures: memory.textures
      })
    }
  }

  private updateSelectionHelper(): void {
    const helper = this.selectionHelper
    if (!helper) return

    if (!this.selectedId) {
      helper.visible = false
      return
    }

    const bounds = this.layer.getPartBounds(this.selectedId, this.selectionBox)
    if (!bounds) {
      helper.visible = false
      return
    }

    helper.box.copy(bounds)
    helper.visible = true
  }

  /* ---------------------------------------------------------------------- */
  /*  Selección, gizmo y puntero                                             */
  /* ---------------------------------------------------------------------- */

  private attachGizmo(mesh: THREE.Mesh | null): void {
    const controls = this.transformControls
    const helper = this.transformHelper
    if (!controls) return

    if (!mesh) {
      controls.detach()
      this.gizmoPartId = null
      this.gizmoMesh = null
      if (this.controls) this.controls.enabled = true
      if (helper) helper.visible = false
      return
    }

    controls.attach(mesh)
    if (helper) helper.visible = true
    this.gizmoMesh = mesh
    this.gizmoPartId = this.selectedId

    // Asegura el modo correcto aunque se haya cambiado antes de seleccionar.
    controls.setMode(useMoyaStore.getState().transformMode)
  }

  private refreshGizmoAttachment(): void {
    const id = this.selectedId
    if (!id) {
      this.attachGizmo(null)
      return
    }

    const record = this.layer.getPart(id)
    if (!record) {
      this.attachGizmo(null)
      return
    }

    let target: THREE.Mesh | null = null
    if (record.meshA.visible) target = record.meshA
    else if (record.meshB.visible) target = record.meshB

    if (!target) {
      if (this.gizmoMesh) this.attachGizmo(null)
      return
    }

    if (this.gizmoMesh === target && this.gizmoPartId === id && this.transformControls?.dragging) {
      return
    }
    if (this.gizmoMesh === target && this.gizmoPartId === id) {
      this.transformControls?.setMode(useMoyaStore.getState().transformMode)
      return
    }
    this.attachGizmo(target)
  }

  private handleGizmoObjectChange(): void {
    const id = this.gizmoPartId
    const mesh = this.gizmoMesh
    if (!id || !mesh) return

    const transform = this.readMeshTransform(mesh)
    this.explode.applyUserTransform(id, transform)

    const now = performance.now()
    if (now - this.lastTransformStoreSync > 80) {
      this.lastTransformStoreSync = now
      useMoyaStore.getState().updatePartTransform(id, transform)
    }
  }

  private flushGizmoTransformToStore(): void {
    const id = this.gizmoPartId
    const mesh = this.gizmoMesh
    if (!id || !mesh) return
    const transform = this.readMeshTransform(mesh)
    this.explode.applyUserTransform(id, transform)
    useMoyaStore.getState().updatePartTransform(id, transform)
  }

  private pushPartTransformToStore(partId: string): void {
    const record = this.layer.getPart(partId)
    if (!record) return
    useMoyaStore.getState().updatePartTransform(partId, this.readMeshTransform(record.meshA))
  }

  private readMeshTransform(mesh: THREE.Mesh): TransformState {
    return {
      position: [mesh.position.x, mesh.position.y, mesh.position.z],
      rotation: [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z],
      scale: [mesh.scale.x, mesh.scale.y, mesh.scale.z]
    }
  }

  private attachPointerEvents(canvas: HTMLCanvasElement): void {
    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return
      const tcs = this.transformControls as unknown as { axis?: string | null; dragging?: boolean } | null
      this.pointerDownState = {
        x: event.clientX,
        y: event.clientY,
        onGizmo: Boolean(tcs?.dragging || tcs?.axis)
      }
    }

    const onPointerUp = (event: PointerEvent): void => {
      const down = this.pointerDownState
      this.pointerDownState = null
      if (!down || down.onGizmo || event.button !== 0) return
      if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) return
      const tcs = this.transformControls as unknown as { axis?: string | null; dragging?: boolean } | null
      if (tcs?.dragging) return

      const hit = this.pickPartAtClient(event.clientX, event.clientY)
      useMoyaStore.getState().setSelectedPart(hit)
    }

    const onPointerCancel = (): void => {
      this.pointerDownState = null
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerCancel)
    this.detachPointerEvents = () => {
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
    }
  }

  private pickPartAtClient(clientX: number, clientY: number): string | null {
    const renderer = this.renderer
    if (!renderer) return null
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    return this.pickPartAtNdc(ndc)
  }

  private pickPartAtNdc(ndc: THREE.Vector2): string | null {
    const camera = this.camera
    if (!camera) return null

    const meshes = this.layer.getPickableMeshes()
    if (meshes.length === 0) return null

    this.raycaster.setFromCamera(ndc, camera)
    const hits = this.raycaster.intersectObjects(meshes, false)
    for (const hit of hits) {
      const id = this.layer.resolvePartId(hit.object)
      if (id) return id
    }
    return null
  }

  private pickPartAtNormalized(position: Vec2): string | null {
    const ndc = new THREE.Vector2(position[0] * 2 - 1, -(position[1] * 2 - 1))
    return this.pickPartAtNdc(ndc)
  }

  /* ---------------------------------------------------------------------- */
  /*  Gestos                                                                 */
  /* ---------------------------------------------------------------------- */

  handleGesture(event: GestureEvent): void {
    switch (event.type) {
      case 'pinch_start': {
        const hit = this.pickPartAtNormalized(event.payload.position)
        if (hit) {
          useMoyaStore.getState().setSelectedPart(hit)
          this.activeGestures.set(event.handId, { kind: 'part', partId: hit, source: 'pinch' })
        } else {
          this.activeGestures.set(event.handId, { kind: 'orbit', source: 'pinch' })
        }
        break
      }

      case 'grab_start': {
        const hit =
          this.pickPartAtNormalized(event.payload.position) ?? useMoyaStore.getState().selectedPartId
        if (hit) {
          useMoyaStore.getState().setSelectedPart(hit)
          this.activeGestures.set(event.handId, { kind: 'part', partId: hit, source: 'grab' })
        }
        break
      }

      case 'pinch_move': {
        const session = this.activeGestures.get(event.handId)
        if (!session) break
        if (session.kind === 'orbit') {
          this.orbitBy(event.payload.delta)
        } else {
          if (useMoyaStore.getState().transformMode === 'rotate') {
            this.rotatePartBy(session.partId, event.payload.delta)
          } else {
            this.dragPartBy(session.partId, event.payload.delta)
          }
        }
        break
      }

      case 'grab_move': {
        const session = this.activeGestures.get(event.handId)
        if (session?.kind === 'part') {
          this.dragPartBy(session.partId, event.payload.delta)
        }
        break
      }

      case 'pinch_end': {
        this.finishGestureSession(event.handId, 'pinch')
        break
      }

      case 'grab_end': {
        this.finishGestureSession(event.handId, 'grab')
        break
      }

      case 'point_start':
      case 'point_move': {
        const hit = this.pickPartAtNormalized(event.payload.position)
        if (hit) useMoyaStore.getState().setSelectedPart(hit)
        break
      }

      case 'point_end':
      case 'cut_edge_end':
        break

      case 'cut_edge_start': {
        if (useMoyaStore.getState().model) useMoyaStore.getState().setClip({ enabled: true })
        break
      }

      case 'cut_edge_move': {
        const store = useMoyaStore.getState()
        if (store.model && store.clip.enabled) {
          store.setClip({ offset: store.clip.offset + event.payload.delta[0] * 2.2 })
        }
        break
      }

      case 'reset_hold': {
        const store = useMoyaStore.getState()
        store.requestCameraReset()
        store.setExplodeFactor(0)
        store.setClip({ enabled: false, offset: 0 })
        break
      }

      case 'two_hand_scale_move': {
        this.dollyBy(event.payload.scale)
        break
      }

      case 'two_hand_scale_start':
      case 'two_hand_scale_end': {
        break
      }

      case 'swipe_left': {
        this.cycleSelection(-1)
        break
      }

      case 'swipe_right': {
        this.cycleSelection(1)
        break
      }

      case 'swipe_up': {
        const store = useMoyaStore.getState()
        store.setExplodeFactor(store.explodeFactor + 0.2)
        break
      }

      case 'swipe_down': {
        const store = useMoyaStore.getState()
        store.setExplodeFactor(store.explodeFactor - 0.2)
        break
      }
    }

    // Para el HUD: registrar solo flancos de inicio y swipes (no cada movimiento).
    const isMoveOrEnd = event.type.endsWith('_move') || event.type.endsWith('_end')
    if (!isMoveOrEnd) {
      useMoyaStore.getState().setLastGesture(event)
    }
  }

  private finishGestureSession(handId: string, source: 'pinch' | 'grab'): void {
    const session = this.activeGestures.get(handId)
    if (!session || session.source !== source) return
    if (session.kind === 'part') this.pushPartTransformToStore(session.partId)
    this.activeGestures.delete(handId)
  }

  private orbitBy(delta: Vec2): void {
    const camera = this.camera
    const controls = this.controls
    if (!camera || !controls) return

    const offset = camera.position.clone().sub(controls.target)
    const spherical = new THREE.Spherical().setFromVector3(offset)
    spherical.theta -= delta[0] * 2.8
    spherical.phi = clamp(spherical.phi - delta[1] * 2.2, 0.08, Math.PI - 0.08)
    offset.setFromSpherical(spherical)
    camera.position.copy(controls.target).add(offset)
    camera.lookAt(controls.target)
    controls.update()
  }

  private dollyBy(ratio: number): void {
    const camera = this.camera
    const controls = this.controls
    if (!camera || !controls || !Number.isFinite(ratio)) return

    const safeRatio = clamp(ratio, 0.8, 1.25)
    const offset = camera.position.clone().sub(controls.target)
    const distance = clamp(offset.length() / safeRatio, controls.minDistance, controls.maxDistance)
    offset.setLength(distance)
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }

  private rotatePartBy(partId: string, delta: Vec2): void {
    const record = this.layer.getPart(partId)
    if (!record) return
    const rotation = record.meshA.rotation
    rotation.x = clamp(rotation.x - delta[1] * Math.PI * 0.9, -Math.PI * 4, Math.PI * 4)
    rotation.y = clamp(rotation.y - delta[0] * Math.PI * 0.9, -Math.PI * 4, Math.PI * 4)
    const transform = this.readMeshTransform(record.meshA)
    this.explode.applyUserTransform(partId, transform)

    const now = performance.now()
    if (now - this.lastTransformStoreSync > 90) {
      this.lastTransformStoreSync = now
      useMoyaStore.getState().updatePartTransform(partId, transform)
    }
  }

  private dragPartBy(partId: string, delta: Vec2): void {
    const camera = this.camera
    const record = this.layer.getPart(partId)
    if (!camera || !record) return

    const axis = useMoyaStore.getState().gestureAxis
    const partWorld = new THREE.Vector3()
    record.meshA.getWorldPosition(partWorld)

    const distance = Math.max(0.5, camera.position.distanceTo(partWorld))
    const visibleHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const visibleWidth = visibleHeight * camera.aspect

    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize()
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize()

    const worldDx = delta[0] * visibleWidth * GESTURE_TRANSLATION_GAIN
    const worldDy = -delta[1] * visibleHeight * GESTURE_TRANSLATION_GAIN

    let worldDelta: THREE.Vector3
    if (axis === 'free') {
      worldDelta = right.clone().multiplyScalar(worldDx).add(up.clone().multiplyScalar(worldDy))
    } else {
      const axisVector =
        axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)
      const ax = right.dot(axisVector)
      const ay = up.dot(axisVector)
      const denom = ax * ax + ay * ay
      let amount: number
      if (denom < 0.04) {
        // Eje casi paralelo a la vista: usar el desplazamiento horizontal como control.
        amount = worldDx * 0.6
      } else {
        amount = (worldDx * ax + worldDy * ay) / denom
      }
      amount = clamp(amount, -visibleHeight * 0.35, visibleHeight * 0.35)
      worldDelta = axisVector.multiplyScalar(amount)
    }

    if (worldDelta.lengthSq() < 1e-12) return

    const parent = record.meshA.parent ?? this.layer.root
    if (!parent) return
    parent.updateWorldMatrix(true, false)
    const localDelta = worldDeltaToLocal(parent, worldDelta)
    this.explode.applyLocalDelta(partId, localDelta)

    const now = performance.now()
    if (now - this.lastTransformStoreSync > 90) {
      this.lastTransformStoreSync = now
      this.pushPartTransformToStore(partId)
    }
  }

  private cycleSelection(direction: 1 | -1): void {
    const store = useMoyaStore.getState()
    const parts = store.model?.parts
    if (!parts || parts.length === 0) return

    const currentIndex = parts.findIndex((part) => part.id === store.selectedPartId)
    let nextIndex: number
    if (currentIndex < 0) {
      nextIndex = direction > 0 ? 0 : parts.length - 1
    } else {
      nextIndex = (currentIndex + direction + parts.length) % parts.length
    }
    store.setSelectedPart(parts[nextIndex]!.id)
  }
}

/** Instancia única del controlador de escena (se monta una vez desde App). */
export const sceneController = new SceneController()
