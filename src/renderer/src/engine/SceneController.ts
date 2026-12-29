import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type {
  BoundingBox,
  GestureEvent,
  PartMeta,
  SelectedModelFile,
  TransformState,
  Vec2,
  Vec3
} from '../shared/types'
import { useMoyaStore } from '../store/useMoyaStore'
import { ModelLoader } from './ModelLoader'
import { LayerManager } from './LayerManager'
import { ExplodeManager } from './ExplodeManager'
import { CLIP_GAP_LIMIT, CLIP_OFFSET_LIMIT, DualClipManager } from './DualClipManager'
import { computeCutPlanes, normalizeNormal } from './clipMath'
import { disposeRendererCaches } from './MemoryUtils'
import { clamp, worldDeltaToLocal } from './transformMath'

interface FistSession {
  handId: string
  role: 'orbit' | 'part' | 'cut_gap'
  partId: string | null
  position: Vec2
}

interface BimanualPairState {
  kind: 'zoom' | 'cut_gap' | 'part'
  partId: string | null
  prevDist: number
  prevAngle: number
  prevCenter: Vec2
}

interface PartLerpTarget {
  position: THREE.Vector3
  rotation: THREE.Euler
  scale: THREE.Vector3
}

interface CutLerpTarget {
  normal: THREE.Vector3
  offset: number
  gap: number
}

interface PointerDownState {
  x: number
  y: number
  onGizmo: boolean
}

const GESTURE_TRANSLATION_GAIN = 0.55
const GESTURE_ORBIT_THETA_GAIN = 2.8
const GESTURE_ORBIT_PHI_GAIN = 2.2
const GESTURE_CUT_GAP_GAIN = 2.4
const GESTURE_HOVER_HOLD_MS = 180
const BIMANUAL_ATTACH_RADIUS = 0.35
const BIMANUAL_ROTATION_DEADZONE = 0.02
const BIMANUAL_SCALE_DEADZONE = 0.015
const BIMANUAL_MIN_SCALE = 0.08
const BIMANUAL_MAX_SCALE = 8.0
const LERP_LAMBDA = 16
const Z_AXIS = new THREE.Vector3(0, 0, 1)
const DEFAULT_GRID_Y = -1.7

function wrapAngleDelta(delta: number): number {
  let wrapped = delta
  while (wrapped > Math.PI) {
    wrapped -= Math.PI * 2
  }
  while (wrapped < -Math.PI) {
    wrapped += Math.PI * 2
  }
  return wrapped
}

function measurePairGeometry(a: Vec2, b: Vec2): {
  dist: number
  angle: number
  center: Vec2
} {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  return {
    dist: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
}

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
  private environmentRT: THREE.WebGLRenderTarget | null = null
  private selectionHelper: THREE.Box3Helper | null = null
  private cutGuideGroup: THREE.Group | null = null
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

  private activeFists = new Map<string, FistSession>()
  private bimanualPair: BimanualPairState | null = null
  private lastHoverByHand = new Map<string, { partId: string | null; at: number }>()

  private pendingOrbitTheta = 0
  private pendingOrbitPhi = 0
  private pendingDollyLog = 0
  private partLerpTargets = new Map<string, PartLerpTarget>()
  private pendingCutTarget: CutLerpTarget | null = null
  private currentCutNormal = new THREE.Vector3(1, 0, 0)
  private currentCutOffset = 0
  private currentCutGap = 0.6
  private lastCutStoreSync = 0
  private syncingCutFromGesture = false

  private currentObjectUrls: string[] = []

  private frameCount = 0
  private lastTickTime = 0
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
      alpha: false,
      powerPreference: 'high-performance'
    })
    // Presupuesto VRAM: nunca más de 1.5x el DPR del equipo.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x060b14, 1)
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
    scene.background = new THREE.Color(0x060b14)
    this.scene = scene

    // Entorno PBR de estudio (IBL) sin mapas de sombra costosos en Iris Xe.
    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const roomEnvironment = new RoomEnvironment()
    const environmentRT = pmremGenerator.fromScene(roomEnvironment, 0.04)
    roomEnvironment.dispose()
    pmremGenerator.dispose()
    this.environmentRT = environmentRT
    scene.environment = environmentRT.texture
    scene.environmentIntensity = 0.9

    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200)
    camera.position.set(4.1, 3.1, 5.6)
    this.camera = camera

    // Iluminación directa equilibrada junto al IBL para materiales oscuros y emisivos.
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0b1220, 0.65)
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    key.position.set(4, 7, 6)
    const rim = new THREE.DirectionalLight(0x60a5fa, 1.0)
    rim.position.set(-5, 2, -6)
    const fill = new THREE.DirectionalLight(0x818cf8, 0.45)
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

    // Plano guía 3D translúcido para orientar el corte gestual en tiempo real.
    const cutGuideGroup = new THREE.Group()
    cutGuideGroup.name = 'MOYA_CutGuide'
    const guidePlaneGeometry = new THREE.PlaneGeometry(3.8, 3.8)
    const guidePlaneMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false
    })
    const guideMesh = new THREE.Mesh(guidePlaneGeometry, guidePlaneMaterial)
    const guideEdgesGeometry = new THREE.EdgesGeometry(guidePlaneGeometry)
    const guideEdgesMaterial = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    })
    const guideEdges = new THREE.LineSegments(guideEdgesGeometry, guideEdgesMaterial)
    cutGuideGroup.add(guideMesh, guideEdges)
    cutGuideGroup.visible = false
    this.cutGuideGroup = cutGuideGroup
    scene.add(cutGuideGroup)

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
    controls.addEventListener('start', () => {
      this.clearCameraGestureTargets()
    })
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
      if (this.controls) {
        this.controls.enabled = !dragging
      }
      if (dragging) {
        this.clearCameraGestureTargets()
        this.partLerpTargets.clear()
      } else {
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
    this.lastTickTime = performance.now()
    this.lastFpsTime = this.lastTickTime
    this.lastStatsTime = this.lastTickTime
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
      if (Array.isArray(helperMaterial)) {
        helperMaterial.forEach((item) => item.dispose())
      } else {
        helperMaterial.dispose()
      }
      this.selectionHelper = null
    }

    if (this.cutGuideGroup) {
      this.cutGuideGroup.removeFromParent()
      for (const child of this.cutGuideGroup.children) {
        const renderable = child as THREE.Mesh | THREE.LineSegments
        renderable.geometry?.dispose()
        const mat = renderable.material
        if (Array.isArray(mat)) {
          mat.forEach((item) => item.dispose())
        } else {
          mat?.dispose()
        }
      }
      this.cutGuideGroup = null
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
      this.scene.environment = null
      this.scene.clear()
      this.scene = null
    }

    if (this.environmentRT) {
      this.environmentRT.dispose()
      this.environmentRT = null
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
    this.activeFists.clear()
    this.bimanualPair = null
    this.lastHoverByHand.clear()
    this.partLerpTargets.clear()
    this.pendingCutTarget = null
    this.clearCameraGestureTargets()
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
        const sameModel = Boolean(state.model && prev.model && state.model.id === prev.model.id)
        this.syncParts(state.model?.parts ?? [], sameModel ? prev.model?.parts : undefined)
      }

      if (state.selectedPartId !== prev.selectedPartId) {
        this.selectedId = state.selectedPartId
        this.refreshGizmoAttachment()
      }

      if (state.transformMode !== prev.transformMode) {
        this.transformControls?.setMode(state.transformMode)
      }

      if (state.reassembleTick !== prev.reassembleTick) {
        this.partLerpTargets.clear()
        this.explode.setFactor(0)
        const restored = this.layer.resetAllPartTransforms()
        useMoyaStore.getState().updateManyPartTransforms(restored)
        this.refreshGizmoAttachment()
      } else if (state.explodeFactor !== prev.explodeFactor) {
        this.partLerpTargets.clear()
        this.explode.setFactor(state.explodeFactor)
        // El despiece mueve las piezas en la escena: se reflejan las nuevas
        // posiciones en el store para que los campos X/Y/Z sigan siendo exactos.
        this.syncSceneTransformsToStore()
      }

      if (state.clip !== prev.clip) {
        if (!this.syncingCutFromGesture) {
          this.pendingCutTarget = null
          this.currentCutNormal.copy(normalizeNormal(state.clip.normal))
          this.currentCutOffset = state.clip.offset
          this.currentCutGap = state.clip.gap
        }
        this.clip.sync(state.clip)
        this.refreshGizmoAttachment()
      }

      if (state.cameraResetTick !== prev.cameraResetTick) {
        this.resetCamera()
      }

      if (state.gesturesLocked && !prev.gesturesLocked) {
        this.clearActiveGestureSessions()
      }

      if (state.gestureTarget !== prev.gestureTarget) {
        this.clearActiveGestureSessions()
      }

      if (state.gestureCutActive !== prev.gestureCutActive) {
        this.clearActiveGestureSessions()
        if (!state.gestureCutActive) {
          this.pendingCutTarget = null
        } else {
          this.currentCutNormal.copy(normalizeNormal(state.clip.normal))
          this.currentCutOffset = state.clip.offset
          this.currentCutGap = state.clip.gap
        }
      }
    })
  }

  private syncParts(parts: PartMeta[], prevParts?: PartMeta[]): void {
    const prevById = prevParts ? new Map(prevParts.map((part) => [part.id, part])) : null

    for (const part of parts) {
      const record = this.layer.getPart(part.id)
      if (!record) {
        continue
      }

      const prev = prevById?.get(part.id)

      if (!prev || prev.visible !== part.visible) {
        this.layer.setPartVisible(part.id, part.visible)
      }

      if (!prev || Math.abs(prev.opacity - part.opacity) > 1e-5) {
        this.layer.setPartOpacity(part.id, part.opacity)
      }

      if (prev !== undefined && prev.color !== part.color) {
        this.layer.setPartColor(part.id, part.color)
      }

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
    if (!parts || parts.length === 0) {
      return
    }

    const byId = new Map(parts.map((part) => [part.id, part]))
    const updates: Array<{ id: string; transform: TransformState }> = []

    for (const record of this.layer.getParts()) {
      const meta = byId.get(record.id)
      if (!meta) {
        continue
      }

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

      if (changed) {
        updates.push({ id: record.id, transform: next })
      }
    }

    if (updates.length > 0) {
      store.updateManyPartTransforms(updates)
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Modelo                                                                 */
  /* ---------------------------------------------------------------------- */

  async loadFiles(files: SelectedModelFile[]): Promise<void> {
    if (!this.scene || !this.loader) return

    const store = useMoyaStore.getState()
    store.setLoading(true, null)
    store.setModel(null)
    store.setLoading(true, null)

    this.clearCurrentModel()

    try {
      const parsed = await this.loader.parseFiles(files)
      this.currentObjectUrls = parsed.objectUrls
      if (!this.scene) {
        throw new Error('La escena se cerró durante la carga.')
      }

      const sizeBytes = files.reduce((sum, file) => sum + file.size, 0)
      const { meta, root } = this.layer.build(parsed.group, {
        name: parsed.name,
        format: parsed.format,
        sizeBytes
      })

      this.scene.add(root)
      this.scene.updateMatrixWorld(true)

      this.activeFists.clear()
      this.bimanualPair = null
      this.lastHoverByHand.clear()
      this.partLerpTargets.clear()
      this.pendingCutTarget = null
      this.clearCameraGestureTargets()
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
      this.refreshGizmoAttachment()
    } catch (error) {
      console.error('[MOYA] Error cargando modelo:', error)
      this.clearCurrentModel()
      const raw = error instanceof Error ? error.message : 'No se pudo cargar el modelo.'
      useMoyaStore.getState().setLoading(false, this.toFriendlyLoadError(raw))
    }
  }

  unloadModel(): void {
    this.clearCurrentModel()
    const store = useMoyaStore.getState()
    store.setModel(null)
    store.setLoading(false, null)
    this.resetCamera()
  }

  private clearCurrentModel(): void {
    this.activeFists.clear()
    this.bimanualPair = null
    this.lastHoverByHand.clear()
    this.partLerpTargets.clear()
    this.pendingCutTarget = null
    this.clearCameraGestureTargets()
    this.attachGizmo(null)
    this.selectedId = useMoyaStore.getState().selectedPartId
    this.explode.reset()
    this.layer.clear()
    this.clip.reset()
    if (this.selectionHelper) {
      this.selectionHelper.visible = false
    }
    if (this.cutGuideGroup) {
      this.cutGuideGroup.visible = false
    }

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
    if (!this.camera || !this.controls) {
      return
    }
    this.clearCameraGestureTargets()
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
    if (!renderer || !scene || !camera) {
      return
    }

    const now = performance.now()
    const dt = this.lastTickTime > 0 ? Math.min((now - this.lastTickTime) / 1000, 0.05) : 1 / 60
    this.lastTickTime = now

    this.stepGestureSmoothing(dt, now)
    this.controls?.update()
    this.clip.update()
    this.updateCutGuide()
    this.updateSelectionHelper()

    renderer.render(scene, camera)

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
    if (!helper) {
      return
    }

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

  private updateCutGuide(): void {
    const guide = this.cutGuideGroup
    if (!guide) {
      return
    }

    const root = this.layer.root
    const state = useMoyaStore.getState()
    if (!root || !state.gestureCutActive || !state.clip.enabled) {
      guide.visible = false
      return
    }

    root.updateMatrixWorld(true)
    const normal = this.pendingCutTarget
      ? this.currentCutNormal
      : normalizeNormal(state.clip.normal)
    const offset = this.pendingCutTarget ? this.currentCutOffset : state.clip.offset
    const gap = this.pendingCutTarget ? this.currentCutGap : state.clip.gap

    const { refWorld } = computeCutPlanes(normal, offset, gap, root.matrixWorld)
    const center = refWorld.coplanarPoint(new THREE.Vector3())
    guide.position.copy(center)
    guide.quaternion.setFromUnitVectors(Z_AXIS, refWorld.normal)
    guide.visible = true
  }

  private clearCameraGestureTargets(): void {
    this.pendingOrbitTheta = 0
    this.pendingOrbitPhi = 0
    this.pendingDollyLog = 0
  }

  private stepGestureSmoothing(dt: number, now: number): void {
    const alpha = 1 - Math.exp(-LERP_LAMBDA * dt)

    // 1) Cámara suavizada a 60 FPS (órbita y zoom gestual).
    const camera = this.camera
    const controls = this.controls
    if (
      camera &&
      controls &&
      (Math.abs(this.pendingOrbitTheta) > 1e-5 ||
        Math.abs(this.pendingOrbitPhi) > 1e-5 ||
        Math.abs(this.pendingDollyLog) > 1e-5)
    ) {
      const stepTheta = this.pendingOrbitTheta * alpha
      const stepPhi = this.pendingOrbitPhi * alpha
      const stepDolly = this.pendingDollyLog * alpha

      this.pendingOrbitTheta -= stepTheta
      this.pendingOrbitPhi -= stepPhi
      this.pendingDollyLog -= stepDolly

      const offset = camera.position.clone().sub(controls.target)
      const spherical = new THREE.Spherical().setFromVector3(offset)
      spherical.theta += stepTheta
      spherical.phi = clamp(spherical.phi + stepPhi, 0.08, Math.PI - 0.08)
      spherical.radius = clamp(
        spherical.radius * Math.exp(stepDolly),
        controls.minDistance,
        controls.maxDistance
      )
      offset.setFromSpherical(spherical)
      camera.position.copy(controls.target).add(offset)
      camera.lookAt(controls.target)
    }

    // 2) Piezas suavizadas a 60 FPS (espejo en Mitad A y Mitad B).
    if (this.partLerpTargets.size > 0) {
      const updates: Array<{ id: string; transform: TransformState }> = []
      const settledIds: string[] = []
      const shouldPushStore = now - this.lastTransformStoreSync >= 90

      for (const [partId, target] of this.partLerpTargets) {
        const record = this.layer.getPart(partId)
        if (!record) {
          settledIds.push(partId)
          continue
        }

        const mesh = record.meshA
        const nextPos = mesh.position.clone().lerp(target.position, alpha)
        const nextRot: Vec3 = [
          mesh.rotation.x + (target.rotation.x - mesh.rotation.x) * alpha,
          mesh.rotation.y + (target.rotation.y - mesh.rotation.y) * alpha,
          mesh.rotation.z + (target.rotation.z - mesh.rotation.z) * alpha
        ]
        const nextScale = mesh.scale.clone().lerp(target.scale, alpha)

        const posDiffSq = nextPos.distanceToSquared(target.position)
        const rotDiff =
          Math.abs(nextRot[0] - target.rotation.x) +
          Math.abs(nextRot[1] - target.rotation.y) +
          Math.abs(nextRot[2] - target.rotation.z)
        const scaleDiffSq = nextScale.distanceToSquared(target.scale)

        const heldByFist = this.isPartHeldByFist(partId)
        const converged = posDiffSq < 1e-7 && rotDiff < 1e-5 && scaleDiffSq < 1e-7

        const applied: TransformState = converged
          ? {
              position: [target.position.x, target.position.y, target.position.z],
              rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
              scale: [target.scale.x, target.scale.y, target.scale.z]
            }
          : {
              position: [nextPos.x, nextPos.y, nextPos.z],
              rotation: nextRot,
              scale: [nextScale.x, nextScale.y, nextScale.z]
            }

        this.explode.applyUserTransform(partId, applied)

        if (converged && !heldByFist) {
          settledIds.push(partId)
          updates.push({ id: partId, transform: applied })
        } else if (shouldPushStore) {
          updates.push({ id: partId, transform: applied })
        }
      }

      for (const id of settledIds) {
        this.partLerpTargets.delete(id)
      }

      if (updates.length > 0) {
        this.lastTransformStoreSync = now
        useMoyaStore.getState().updateManyPartTransforms(updates)
      }
    }

    // 3) Plano de corte gestual suavizado a 60 FPS.
    const cutTarget = this.pendingCutTarget
    if (cutTarget) {
      const store = useMoyaStore.getState()
      if (!store.gestureCutActive || !store.clip.enabled) {
        this.pendingCutTarget = null
        return
      }

      this.currentCutNormal.lerp(cutTarget.normal, alpha)
      if (this.currentCutNormal.lengthSq() < 1e-6) {
        this.currentCutNormal.copy(cutTarget.normal)
      } else {
        this.currentCutNormal.normalize()
      }
      this.currentCutOffset += (cutTarget.offset - this.currentCutOffset) * alpha
      this.currentCutGap += (cutTarget.gap - this.currentCutGap) * alpha

      const nextNormal: Vec3 = [
        this.currentCutNormal.x,
        this.currentCutNormal.y,
        this.currentCutNormal.z
      ]

      this.clip.sync({
        ...store.clip,
        normal: nextNormal,
        offset: this.currentCutOffset,
        gap: this.currentCutGap
      })

      if (now - this.lastCutStoreSync >= 60) {
        this.lastCutStoreSync = now
        this.syncingCutFromGesture = true
        store.setClip({
          normal: nextNormal,
          offset: this.currentCutOffset,
          gap: this.currentCutGap
        })
        this.syncingCutFromGesture = false
      }
    }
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

  /** Consulta de solo lectura de la pieza bajo el puntero sin alterar la selección. */
  peekPartAtNormalized(position: Vec2): { id: string; name: string } | null {
    const id = this.pickPartAtNormalized(position)
    if (!id) {
      return null
    }
    const record = this.layer.getPart(id)
    if (!record) {
      return null
    }
    return {
      id: record.id,
      name: record.name
    }
  }

  /** Registra el último hover estabilizado de cada mano para mejorar la puntería al cerrar puño. */
  registerHandHover(handId: string, partId: string | null): void {
    this.lastHoverByHand.set(handId, {
      partId,
      at: performance.now()
    })
  }

  /* ---------------------------------------------------------------------- */
  /*  Gestos bimanuales (puño universal + corte gestual)                    */
  /* ---------------------------------------------------------------------- */

  private isPartHeldByFist(partId: string): boolean {
    for (const fist of this.activeFists.values()) {
      if (fist.role === 'part' && fist.partId === partId) {
        return true
      }
    }
    return false
  }

  private getOrCreatePartTarget(partId: string): PartLerpTarget | null {
    const existing = this.partLerpTargets.get(partId)
    if (existing) {
      return existing
    }
    const record = this.layer.getPart(partId)
    if (!record) {
      return null
    }
    const created: PartLerpTarget = {
      position: record.meshA.position.clone(),
      rotation: record.meshA.rotation.clone(),
      scale: record.meshA.scale.clone()
    }
    this.partLerpTargets.set(partId, created)
    return created
  }

  private flushPartTargetsToStore(partIds?: Iterable<string>): void {
    const ids = partIds ? [...partIds] : [...this.partLerpTargets.keys()]
    const updates: Array<{ id: string; transform: TransformState }> = []

    for (const partId of ids) {
      const target = this.partLerpTargets.get(partId)
      if (target) {
        const applied: TransformState = {
          position: [target.position.x, target.position.y, target.position.z],
          rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
          scale: [target.scale.x, target.scale.y, target.scale.z]
        }
        this.explode.applyUserTransform(partId, applied)
        updates.push({ id: partId, transform: applied })
        this.partLerpTargets.delete(partId)
      } else {
        const record = this.layer.getPart(partId)
        if (record) {
          updates.push({ id: partId, transform: this.readMeshTransform(record.meshA) })
        }
      }
    }

    if (updates.length > 0) {
      useMoyaStore.getState().updateManyPartTransforms(updates)
    }
  }

  private flushPendingCutToStore(): void {
    const target = this.pendingCutTarget
    if (!target) {
      return
    }
    this.pendingCutTarget = null
    const store = useMoyaStore.getState()
    if (!store.clip.enabled) {
      return
    }
    this.currentCutNormal.copy(target.normal).normalize()
    this.currentCutOffset = target.offset
    this.currentCutGap = target.gap

    const finalNormal: Vec3 = [
      this.currentCutNormal.x,
      this.currentCutNormal.y,
      this.currentCutNormal.z
    ]
    this.syncingCutFromGesture = true
    store.setClip({
      normal: finalNormal,
      offset: this.currentCutOffset,
      gap: this.currentCutGap
    })
    this.syncingCutFromGesture = false
  }

  private clearActiveGestureSessions(): void {
    const heldParts = new Set<string>()
    for (const fist of this.activeFists.values()) {
      if (fist.role === 'part' && fist.partId) {
        heldParts.add(fist.partId)
      }
    }
    for (const partId of this.partLerpTargets.keys()) {
      heldParts.add(partId)
    }

    this.activeFists.clear()
    this.bimanualPair = null
    this.clearCameraGestureTargets()
    this.flushPendingCutToStore()
    if (heldParts.size > 0) {
      this.flushPartTargetsToStore(heldParts)
    }
  }

  private resolveGrabPart(handId: string, position: Vec2): string | null {
    const direct = this.pickPartAtNormalized(position)
    if (direct) {
      return direct
    }

    const hover = this.lastHoverByHand.get(handId)
    if (
      hover &&
      hover.partId &&
      performance.now() - hover.at <= GESTURE_HOVER_HOLD_MS &&
      this.layer.getPart(hover.partId)
    ) {
      return hover.partId
    }

    return null
  }

  private getOrderedActiveFists(): [FistSession, FistSession] | null {
    if (this.activeFists.size !== 2) {
      return null
    }
    const ordered = [...this.activeFists.values()].sort((a, b) =>
      a.handId.localeCompare(b.handId)
    )
    return [ordered[0]!, ordered[1]!]
  }

  handleGesture(event: GestureEvent): void {
    const storeState = useMoyaStore.getState()
    if (storeState.gesturesLocked) {
      this.clearActiveGestureSessions()
      return
    }

    switch (event.type) {
      case 'peace_hold': {
        if (!this.layer.hasModel) {
          break
        }
        if (!storeState.gestureCutActive) {
          this.clearActiveGestureSessions()
          storeState.setClip({ enabled: true })
          storeState.setGestureCutActive(true)
        } else {
          this.flushPendingCutToStore()
          this.clearActiveGestureSessions()
          storeState.setGestureCutActive(false)
          if (useMoyaStore.getState().clip.gap < 0.05) {
            storeState.setClip({ enabled: false })
          }
        }
        break
      }

      case 'blade_move': {
        if (
          storeState.gestureCutActive &&
          storeState.clip.enabled &&
          this.activeFists.size === 0
        ) {
          this.applyBladeCut(event.payload.position, event.payload.angleRad)
        }
        break
      }

      case 'grab_start': {
        this.handleFistStart(event.handId, event.payload.position)
        break
      }

      case 'grab_move': {
        this.handleFistMove(event.handId, event.payload.position, event.payload.delta)
        break
      }

      case 'grab_end': {
        this.handleFistEnd(event.handId)
        break
      }

      case 'two_hand_scale_move': {
        if (!storeState.gestureCutActive && this.activeFists.size === 0) {
          this.dollyBy(event.payload.scale)
        }
        break
      }

      case 'swipe_up': {
        if (!storeState.gestureCutActive && this.activeFists.size === 0) {
          storeState.setExplodeFactor(storeState.explodeFactor + 0.2)
        }
        break
      }

      case 'swipe_down': {
        if (!storeState.gestureCutActive && this.activeFists.size === 0) {
          storeState.setExplodeFactor(storeState.explodeFactor - 0.2)
        }
        break
      }

      case 'swipe_left': {
        if (!storeState.gestureCutActive && this.activeFists.size === 0) {
          this.cycleSelection(-1)
        }
        break
      }

      case 'swipe_right': {
        if (!storeState.gestureCutActive && this.activeFists.size === 0) {
          this.cycleSelection(1)
        }
        break
      }

      case 'pinch_start':
      case 'pinch_move':
      case 'pinch_end':
      case 'two_hand_scale_start':
      case 'two_hand_scale_end': {
        break
      }
    }

    // Para el HUD: registrar solo flancos discretos (no movimientos ni cierres continuos).
    const isContinuous = event.type.endsWith('_move') || event.type.endsWith('_end')
    if (!isContinuous) {
      useMoyaStore.getState().setLastGesture(event)
    }
  }

  private handleFistStart(handId: string, position: Vec2): void {
    const storeState = useMoyaStore.getState()
    const pos: Vec2 = [position[0], position[1]]

    // Caso 1: Modo corte gestual (2 puños separan/juntan mitades A/B).
    if (storeState.gestureCutActive) {
      this.activeFists.set(handId, {
        handId,
        role: 'cut_gap',
        partId: null,
        position: pos
      })
      const pair = this.getOrderedActiveFists()
      if (pair) {
        const geom = measurePairGeometry(pair[0].position, pair[1].position)
        this.bimanualPair = {
          kind: 'cut_gap',
          partId: null,
          prevDist: geom.dist,
          prevAngle: geom.angle,
          prevCenter: geom.center
        }
      }
      return
    }

    // Caso 2: Modo Modelo completo (1 puño orbita, 2 puños hacen zoom).
    if (storeState.gestureTarget === 'model') {
      this.activeFists.set(handId, {
        handId,
        role: 'orbit',
        partId: null,
        position: pos
      })
      const pair = this.getOrderedActiveFists()
      if (pair) {
        const geom = measurePairGeometry(pair[0].position, pair[1].position)
        this.bimanualPair = {
          kind: 'zoom',
          partId: null,
          prevDist: geom.dist,
          prevAngle: geom.angle,
          prevCenter: geom.center
        }
      }
      return
    }

    // Caso 3: Modo Pieza (vacío = órbita/zoom, 2 piezas = anclaje dual, misma pieza = bimanual).
    let hit = this.resolveGrabPart(handId, pos)

    if (!hit && this.activeFists.size === 1) {
      const existing = [...this.activeFists.values()][0]
      if (existing && existing.role === 'part' && existing.partId) {
        const distToExisting = Math.hypot(
          pos[0] - existing.position[0],
          pos[1] - existing.position[1]
        )
        if (distToExisting <= BIMANUAL_ATTACH_RADIUS) {
          hit = existing.partId
        }
      }
    }

    if (hit) {
      useMoyaStore.getState().setSelectedPart(hit)
      this.activeFists.set(handId, {
        handId,
        role: 'part',
        partId: hit,
        position: pos
      })
    } else {
      this.activeFists.set(handId, {
        handId,
        role: 'orbit',
        partId: null,
        position: pos
      })
    }

    const pair = this.getOrderedActiveFists()
    if (!pair) {
      this.bimanualPair = null
      return
    }

    const [first, second] = pair
    const geom = measurePairGeometry(first.position, second.position)

    if (first.role === 'orbit' && second.role === 'orbit') {
      this.bimanualPair = {
        kind: 'zoom',
        partId: null,
        prevDist: geom.dist,
        prevAngle: geom.angle,
        prevCenter: geom.center
      }
    } else if (
      first.role === 'part' &&
      second.role === 'part' &&
      first.partId &&
      first.partId === second.partId
    ) {
      this.bimanualPair = {
        kind: 'part',
        partId: first.partId,
        prevDist: geom.dist,
        prevAngle: geom.angle,
        prevCenter: geom.center
      }
    } else {
      // Dos piezas distintas (anclaje dual independiente) o pieza + vacío: cada mano actúa sola.
      this.bimanualPair = null
    }
  }

  private handleFistMove(handId: string, position: Vec2, delta: Vec2): void {
    const fist = this.activeFists.get(handId)
    if (!fist) {
      return
    }
    fist.position = [position[0], position[1]]

    const pair = this.getOrderedActiveFists()
    if (pair && this.bimanualPair) {
      const geom = measurePairGeometry(pair[0].position, pair[1].position)
      const activePair = this.bimanualPair

      if (activePair.kind === 'cut_gap') {
        const distDelta = geom.dist - activePair.prevDist
        this.applyCutGapDelta(distDelta)
      } else if (activePair.kind === 'zoom') {
        if (activePair.prevDist > 1e-4) {
          const ratio = clamp(geom.dist / activePair.prevDist, 0.85, 1.15)
          this.dollyBy(ratio)
        }
      } else if (activePair.kind === 'part' && activePair.partId) {
        const centerDelta: Vec2 = [
          geom.center[0] - activePair.prevCenter[0],
          geom.center[1] - activePair.prevCenter[1]
        ]
        const angleDelta = wrapAngleDelta(geom.angle - activePair.prevAngle)
        const scaleRatio = activePair.prevDist > 1e-4 ? geom.dist / activePair.prevDist : 1

        this.applyBimanualPartTransform(activePair.partId, centerDelta, angleDelta, scaleRatio)
      }

      activePair.prevDist = geom.dist
      activePair.prevAngle = geom.angle
      activePair.prevCenter = geom.center
      return
    }

    if (fist.role === 'orbit') {
      this.orbitBy(delta)
    } else if (fist.role === 'part' && fist.partId) {
      this.dragPartBy(fist.partId, delta)
    }
  }

  private handleFistEnd(handId: string): void {
    const fist = this.activeFists.get(handId)
    if (!fist) {
      return
    }

    this.activeFists.delete(handId)
    this.bimanualPair = null

    if (fist.role === 'cut_gap') {
      this.flushPendingCutToStore()
      return
    }

    if (fist.role === 'part' && fist.partId && !this.isPartHeldByFist(fist.partId)) {
      this.flushPartTargetsToStore([fist.partId])
    }
  }

  private orbitBy(delta: Vec2): void {
    if (!this.camera || !this.controls) {
      return
    }
    this.pendingOrbitTheta -= delta[0] * GESTURE_ORBIT_THETA_GAIN
    this.pendingOrbitPhi -= delta[1] * GESTURE_ORBIT_PHI_GAIN
  }

  private dollyBy(ratio: number): void {
    if (!this.camera || !this.controls || !Number.isFinite(ratio)) {
      return
    }
    const safeRatio = clamp(ratio, 0.8, 1.25)
    // ratio > 1 (separar puños) reduce el radio -> zoom in; ratio < 1 -> zoom out.
    this.pendingDollyLog -= Math.log(safeRatio)
  }

  private applyBladeCut(position: Vec2, angleRad: number): void {
    const camera = this.camera
    const root = this.layer.root
    if (!camera || !root || !Number.isFinite(angleRad)) {
      return
    }

    const store = useMoyaStore.getState()
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize()
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize()

    // Dirección de la mano en pantalla: (cos(a), -sin(a)); normal perpendicular: (-sin(a), -cos(a)).
    const nxScreen = -Math.sin(angleRad)
    const nyScreen = -Math.cos(angleRad)
    const worldNormal = right
      .clone()
      .multiplyScalar(nxScreen)
      .add(up.clone().multiplyScalar(nyScreen))

    if (worldNormal.lengthSq() < 1e-6) {
      return
    }
    worldNormal.normalize()

    root.updateWorldMatrix(true, false)
    const rootQuat = new THREE.Quaternion()
    root.getWorldQuaternion(rootQuat)
    const localNormal = worldNormal.clone().applyQuaternion(rootQuat.invert()).normalize()

    // Posición de la palma proyectada sobre la normal en pantalla -> offset [-2.5..2.5].
    const centeredX = position[0] - 0.5
    const centeredY = -(position[1] - 0.5)
    const projected = centeredX * nxScreen + centeredY * nyScreen
    const nextOffset = clamp(projected * 3.2, -CLIP_OFFSET_LIMIT, CLIP_OFFSET_LIMIT)

    const currentGap = this.pendingCutTarget ? this.pendingCutTarget.gap : store.clip.gap
    this.pendingCutTarget = {
      normal: localNormal,
      offset: nextOffset,
      gap: currentGap
    }
  }

  private applyCutGapDelta(distDelta: number): void {
    if (!Number.isFinite(distDelta)) {
      return
    }
    const store = useMoyaStore.getState()
    const baseNormal = this.pendingCutTarget
      ? this.pendingCutTarget.normal.clone()
      : normalizeNormal(store.clip.normal)
    const baseOffset = this.pendingCutTarget ? this.pendingCutTarget.offset : store.clip.offset
    const baseGap = this.pendingCutTarget ? this.pendingCutTarget.gap : store.clip.gap

    this.pendingCutTarget = {
      normal: baseNormal,
      offset: baseOffset,
      gap: clamp(baseGap + distDelta * GESTURE_CUT_GAP_GAIN, 0, CLIP_GAP_LIMIT)
    }
  }

  private applyBimanualPartTransform(
    partId: string,
    centerDelta: Vec2,
    angleDelta: number,
    scaleRatio: number
  ): void {
    // 1) Traslación por desplazamiento del punto medio entre ambos puños.
    if (Math.hypot(centerDelta[0], centerDelta[1]) > 1e-5) {
      this.dragPartBy(partId, centerDelta)
    }

    const target = this.getOrCreatePartTarget(partId)
    const camera = this.camera
    const record = this.layer.getPart(partId)
    if (!target || !camera || !record) {
      return
    }

    // 2) Rotación efecto volante alrededor del eje de vista de la cámara (con zona muerta).
    if (Math.abs(angleDelta) > BIMANUAL_ROTATION_DEADZONE) {
      const effectiveAngle =
        angleDelta > 0
          ? angleDelta - BIMANUAL_ROTATION_DEADZONE
          : angleDelta + BIMANUAL_ROTATION_DEADZONE

      const viewAxisWorld = new THREE.Vector3()
      camera.getWorldDirection(viewAxisWorld).normalize()

      const parent = record.meshA.parent ?? this.layer.root
      const axisLocal = viewAxisWorld.clone()
      if (parent) {
        parent.updateWorldMatrix(true, false)
        const parentQuat = new THREE.Quaternion()
        parent.getWorldQuaternion(parentQuat)
        axisLocal.applyQuaternion(parentQuat.invert()).normalize()
      }

      const currentQuat = new THREE.Quaternion().setFromEuler(target.rotation)
      const deltaQuat = new THREE.Quaternion().setFromAxisAngle(axisLocal, -effectiveAngle * 1.1)
      currentQuat.premultiply(deltaQuat)
      target.rotation.setFromQuaternion(currentQuat, target.rotation.order)
    }

    // 3) Escala uniforme por distancia entre ambos puños (con zona muerta anti-deformación).
    if (Number.isFinite(scaleRatio) && Math.abs(scaleRatio - 1) > BIMANUAL_SCALE_DEADZONE) {
      const clampedStep = clamp(scaleRatio, 0.9, 1.1)
      target.scale.set(
        clamp(target.scale.x * clampedStep, BIMANUAL_MIN_SCALE, BIMANUAL_MAX_SCALE),
        clamp(target.scale.y * clampedStep, BIMANUAL_MIN_SCALE, BIMANUAL_MAX_SCALE),
        clamp(target.scale.z * clampedStep, BIMANUAL_MIN_SCALE, BIMANUAL_MAX_SCALE)
      )
    }
  }

  private dragPartBy(partId: string, delta: Vec2): void {
    const camera = this.camera
    const record = this.layer.getPart(partId)
    if (!camera || !record) {
      return
    }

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
        axis === 'x'
          ? new THREE.Vector3(1, 0, 0)
          : axis === 'y'
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(0, 0, 1)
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

    if (worldDelta.lengthSq() < 1e-12) {
      return
    }

    const parent = record.meshA.parent ?? this.layer.root
    if (!parent) {
      return
    }
    parent.updateWorldMatrix(true, false)
    const localDelta = worldDeltaToLocal(parent, worldDelta)

    const target = this.getOrCreatePartTarget(partId)
    if (!target) {
      return
    }
    target.position.add(localDelta)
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
