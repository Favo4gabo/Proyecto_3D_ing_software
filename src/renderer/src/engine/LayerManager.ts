import * as THREE from 'three'
import { clone as cloneObject3D } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type {
  BoundingBox,
  ModelMeta,
  PartMeta,
  TransformState,
  Vec3
} from '../shared/types'
import { disposeHierarchy } from './MemoryUtils'

/** Tamaño máximo (unidades de mundo) al que se normaliza cualquier modelo. */
export const TARGET_MODEL_SIZE = 3.2
const DEFAULT_PART_COLOR = '#94a3b8'

export interface LayerBuildInfo {
  name: string
  format: ModelMeta['format']
  sizeBytes: number
}

export interface PartRecord {
  id: string
  name: string
  meshA: THREE.Mesh
  meshB: THREE.Mesh
  materialsA: THREE.Material[]
  materialsB: THREE.Material[]
  materialArrayMode: boolean
  initialPosition: THREE.Vector3
  initialRotation: THREE.Euler
  initialScale: THREE.Vector3
  basePositionA: THREE.Vector3
  basePositionB: THREE.Vector3
  explodeOffsetLocal: THREE.Vector3
  userVisible: boolean
  triangleCount: number
  color: string
}

function isMesh(object: THREE.Object3D): object is THREE.Mesh {
  return (object as THREE.Mesh).isMesh === true
}

function toMaterialList(material: THREE.Material | THREE.Material[] | undefined): THREE.Material[] {
  if (!material) return []
  return Array.isArray(material) ? material.filter(Boolean) : [material]
}

function assignMaterials(mesh: THREE.Mesh, materials: THREE.Material[], asArray: boolean): void {
  mesh.material = asArray ? materials : materials[0]!
}

function countTriangles(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex()
  const position = geometry.getAttribute('position')
  if (index) return Math.floor(index.count / 3)
  return position ? Math.floor(position.count / 3) : 0
}

function colorOf(materials: THREE.Material[]): string {
  for (const material of materials) {
    const color = (material as THREE.MeshStandardMaterial).color
    if (color && (color as THREE.Color).isColor) {
      return `#${color.getHexString()}`
    }
  }
  return DEFAULT_PART_COLOR
}

function markMaterialBase(material: THREE.Material): void {
  material.userData.moyaBaseSide = material.side
  material.userData.moyaBaseTransparent = material.transparent
  material.userData.moyaBaseDepthWrite = material.depthWrite
}

/**
 * Construye y mantiene las dos mitades (A y B) del modelo normalizado.
 *
 * - Mitad A: malla original, recortada por el plano A cuando el corte está activo.
 * - Mitad B: clon profundo que comparte geometrías/texturas con A pero con
 *   materiales propios para poder recortarla con el plano B.
 * - Las capas, opacidad, color y transformaciones se aplican en espejo a A y B.
 */
export class LayerManager {
  private modelRoot: THREE.Group | null = null
  private halfRootA: THREE.Group | null = null
  private halfRootB: THREE.Group | null = null
  private records: PartRecord[] = []
  private recordById = new Map<string, PartRecord>()
  private halfAEnabled = true
  private halfBEnabled = false

  get root(): THREE.Group | null {
    return this.modelRoot
  }

  get hasModel(): boolean {
    return this.modelRoot !== null
  }

  getParts(): readonly PartRecord[] {
    return this.records
  }

  getPart(id: string): PartRecord | undefined {
    return this.recordById.get(id)
  }

  build(loadedGroup: THREE.Group, info: LayerBuildInfo): { meta: ModelMeta; root: THREE.Group } {
    this.clear()

    const modelRoot = new THREE.Group()
    modelRoot.name = 'MOYA_ModelRoot'
    const halfRootA = new THREE.Group()
    halfRootA.name = 'MOYA_HalfA'
    const halfRootB = new THREE.Group()
    halfRootB.name = 'MOYA_HalfB'
    const fitGroupA = new THREE.Group()
    fitGroupA.name = 'MOYA_FitA'

    const originalMaterials = new Set<THREE.Material>()

    try {
      loadedGroup.removeFromParent()
      loadedGroup.updateMatrixWorld(true)

      const rawBox = new THREE.Box3().setFromObject(loadedGroup)
      if (rawBox.isEmpty()) {
        throw new Error('El modelo no contiene geometría visible.')
      }

      const rawCenter = rawBox.getCenter(new THREE.Vector3())
      const rawSize = rawBox.getSize(new THREE.Vector3())
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z)
      if (!Number.isFinite(maxDim) || maxDim <= 1e-6) {
        throw new Error('El modelo tiene dimensiones inválidas.')
      }

      const scale = TARGET_MODEL_SIZE / maxDim

      // Centrar y escalar de forma uniforme; el modelo queda centrado en el origen.
      loadedGroup.position.sub(rawCenter)
      fitGroupA.scale.setScalar(scale)
      fitGroupA.add(loadedGroup)
      halfRootA.add(fitGroupA)
      modelRoot.add(halfRootA, halfRootB)
      modelRoot.updateMatrixWorld(true)

      // 1) Mitad A: asignar IDs, clonar materiales por pieza y medir geometría.
      const draftRecords: PartRecord[] = []
      let partIndex = 0

      fitGroupA.traverse((object) => {
        if (!isMesh(object)) {
          object.visible = true
          return
        }

        const geometry = object.geometry
        const position = geometry?.getAttribute('position')
        if (!geometry || !position || position.count === 0) {
          object.visible = false
          return
        }

        const id = THREE.MathUtils.generateUUID()
        object.userData.moyaPartId = id
        object.userData.moyaHalf = 'A'

        const originalList = toMaterialList(object.material)
        const asArray = Array.isArray(object.material)
        let listA = originalList.map((material) => {
          originalMaterials.add(material)
          const cloned = material.clone()
          markMaterialBase(cloned)
          return cloned
        })
        if (listA.length === 0) {
          const fallback = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.6, metalness: 0.1 })
          markMaterialBase(fallback)
          listA = [fallback]
        }
        assignMaterials(object, listA, asArray && listA.length > 1)

        const rawName = object.name.trim()
        const name = rawName || `Pieza ${partIndex + 1}`

        const record: PartRecord = {
          id,
          name,
          meshA: object,
          meshB: object, // se reemplaza tras clonar la jerarquía
          materialsA: listA,
          materialsB: [],
          materialArrayMode: Array.isArray(object.material),
          initialPosition: object.position.clone(),
          initialRotation: object.rotation.clone(),
          initialScale: object.scale.clone(),
          basePositionA: object.position.clone(),
          basePositionB: object.position.clone(),
          explodeOffsetLocal: new THREE.Vector3(),
          userVisible: true,
          triangleCount: countTriangles(geometry),
          color: colorOf(listA)
        }
        draftRecords.push(record)
        partIndex += 1
      })

      if (draftRecords.length === 0) {
        throw new Error('El modelo no contiene mallas visibles.')
      }

      // 2) Mitad B: clon profundo (comparte geometrías y texturas) + materiales propios.
      const cloned = cloneObject3D(fitGroupA) as THREE.Group
      cloned.name = 'MOYA_FitB'
      cloned.userData = { moyaHalf: 'B' }
      halfRootB.add(cloned)
      halfRootB.visible = false
      modelRoot.updateMatrixWorld(true)

      let clonedMeshCount = 0
      cloned.traverse((object) => {
        if (!isMesh(object)) return
        const id = object.userData.moyaPartId as string | undefined
        if (!id) return
        const record = draftRecords.find((item) => item.id === id)
        if (!record) return

        object.userData.moyaHalf = 'B'
        const listB = record.materialsA.map((material) => material.clone())
        assignMaterials(object, listB, record.materialArrayMode)

        record.meshB = object
        record.materialsB = listB
        record.basePositionB = object.position.clone()
        clonedMeshCount += 1
      })

      if (clonedMeshCount !== draftRecords.length) {
        throw new Error('No se pudo preparar la segunda mitad para el corte.')
      }

      this.modelRoot = modelRoot
      this.halfRootA = halfRootA
      this.halfRootB = halfRootB
      this.records = draftRecords
      this.recordById = new Map(draftRecords.map((record) => [record.id, record]))
      this.halfAEnabled = true
      this.halfBEnabled = false

      for (const record of this.records) {
        this.refreshRecordVisibility(record)
      }

      // Los materiales originales ya no se usan (las texturas las comparten los clones).
      for (const material of originalMaterials) material.dispose()

      modelRoot.updateMatrixWorld(true)
      const finalBox = new THREE.Box3().setFromObject(modelRoot)
      const min = finalBox.min
      const max = finalBox.max
      const bounds: BoundingBox = {
        min: [min.x, min.y, min.z],
        max: [max.x, max.y, max.z]
      }

      const parts: PartMeta[] = this.records.map((record) => this.toPartMeta(record))
      const triangleCount = this.records.reduce((sum, record) => sum + record.triangleCount, 0)

      const meta: ModelMeta = {
        id: THREE.MathUtils.generateUUID(),
        name: info.name,
        format: info.format,
        sizeBytes: info.sizeBytes,
        parts,
        bounds,
        triangleCount,
        loadedAt: Date.now()
      }

      return { meta, root: modelRoot }
    } catch (error) {
      disposeHierarchy(modelRoot)
      throw error
    }
  }

  clear(): void {
    if (this.modelRoot) {
      disposeHierarchy(this.modelRoot)
    }
    this.modelRoot = null
    this.halfRootA = null
    this.halfRootB = null
    this.records = []
    this.recordById.clear()
    this.halfAEnabled = true
    this.halfBEnabled = false
  }

  private toPartMeta(record: PartRecord): PartMeta {
    const mesh = record.meshA
    const transform: TransformState = {
      position: [mesh.position.x, mesh.position.y, mesh.position.z],
      rotation: [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z],
      scale: [mesh.scale.x, mesh.scale.y, mesh.scale.z]
    }
    return {
      id: record.id,
      name: record.name,
      visible: record.userVisible,
      opacity: record.materialsA[0]?.opacity ?? 1,
      color: record.color,
      triangleCount: record.triangleCount,
      transform
    }
  }

  private refreshRecordVisibility(record: PartRecord): void {
    record.meshA.visible = record.userVisible && this.halfAEnabled
    record.meshB.visible = record.userVisible && this.halfBEnabled
  }

  setHalfVisibility(showHalfA: boolean, showHalfB: boolean): void {
    this.halfAEnabled = showHalfA
    this.halfBEnabled = showHalfB

    if (this.halfRootA) {
      this.halfRootA.visible = showHalfA
    }

    if (this.halfRootB) {
      this.halfRootB.visible = showHalfB
    }

    for (const record of this.records) {
      this.refreshRecordVisibility(record)
    }
  }

  setPartVisible(id: string, visible: boolean): void {
    const record = this.recordById.get(id)
    if (!record) return
    record.userVisible = visible
    this.refreshRecordVisibility(record)
  }

  setPartOpacity(id: string, opacity: number): void {
    const record = this.recordById.get(id)
    if (!record) return
    const clamped = Math.min(1, Math.max(0, opacity))
    const apply = (materials: THREE.Material[]): void => {
      for (const material of materials) {
        const wasTransparent = material.transparent
        material.opacity = clamped
        material.transparent = Boolean(material.userData.moyaBaseTransparent) || clamped < 0.999
        if (material.transparent !== wasTransparent) {
          material.needsUpdate = true
        }
      }
    }
    apply(record.materialsA)
    apply(record.materialsB)
  }

  setPartColor(id: string, hex: string): void {
    const record = this.recordById.get(id)
    if (!record) return
    const apply = (materials: THREE.Material[]): void => {
      for (const material of materials) {
        const color = (material as THREE.MeshStandardMaterial).color
        if (color && (color as THREE.Color).isColor) {
          color.set(hex)
        }
      }
    }
    apply(record.materialsA)
    apply(record.materialsB)
    record.color = hex
  }

  /** Aplica rotación y escala locales a ambas mitades. */
  applyRotationScale(id: string, rotation: Vec3, scale: Vec3): void {
    const record = this.recordById.get(id)
    if (!record) return
    for (const mesh of [record.meshA, record.meshB]) {
      mesh.rotation.set(rotation[0], rotation[1], rotation[2])
      mesh.scale.set(scale[0], scale[1], scale[2])
    }
  }

  /**
   * Fija una posición manual (input numérico, gizmo o gesto) respetando el
   * factor de despiece actual: la base se recalcula para que la posición actual
   * sea exactamente `position` y el despiece siga siendo relativo a ella.
   */
  commitManualPosition(id: string, position: Vec3, explodeFactor: number): void {
    const record = this.recordById.get(id)
    if (!record) return

    record.basePositionA
      .set(position[0], position[1], position[2])
      .addScaledVector(record.explodeOffsetLocal, -explodeFactor)
    record.basePositionB.copy(record.basePositionA)

    record.meshA.position.set(position[0], position[1], position[2])
    record.meshB.position.set(position[0], position[1], position[2])
  }

  /**
   * Restaura posición, rotación y escala iniciales de importación en ambas
   * mitades y devuelve el lote de transformaciones para sincronizar el store.
   */
  resetAllPartTransforms(): Array<{ id: string; transform: TransformState }> {
    const restored: Array<{ id: string; transform: TransformState }> = []

    for (const record of this.records) {
      record.basePositionA.copy(record.initialPosition)
      record.basePositionB.copy(record.initialPosition)

      for (const mesh of [record.meshA, record.meshB]) {
        mesh.position.copy(record.initialPosition)
        mesh.rotation.copy(record.initialRotation)
        mesh.scale.copy(record.initialScale)
      }

      restored.push({
        id: record.id,
        transform: {
          position: [
            record.initialPosition.x,
            record.initialPosition.y,
            record.initialPosition.z
          ],
          rotation: [
            record.initialRotation.x,
            record.initialRotation.y,
            record.initialRotation.z
          ],
          scale: [
            record.initialScale.x,
            record.initialScale.y,
            record.initialScale.z
          ]
        }
      })
    }

    return restored
  }

  setExplodeOffset(id: string, offsetLocal: THREE.Vector3): void {
    const record = this.recordById.get(id)
    if (!record) return
    record.explodeOffsetLocal.copy(offsetLocal)
  }

  applyExplodeFactor(factor: number): void {
    for (const record of this.records) {
      record.meshA.position.copy(record.basePositionA).addScaledVector(record.explodeOffsetLocal, factor)
      record.meshB.position.copy(record.basePositionB).addScaledVector(record.explodeOffsetLocal, factor)
    }
  }

  /** Desplaza las raíces de ambas mitades a lo largo de la normal local. */
  setHalfOffsets(normalLocal: THREE.Vector3, halfGap: number): void {
    if (!this.halfRootA || !this.halfRootB) return
    this.halfRootA.position.copy(normalLocal).multiplyScalar(halfGap)
    this.halfRootB.position.copy(normalLocal).multiplyScalar(-halfGap)
  }

  resolvePartId(object: THREE.Object3D | null): string | null {
    let current: THREE.Object3D | null = object
    while (current) {
      const id = current.userData?.moyaPartId as string | undefined
      if (id && this.recordById.has(id)) return id
      current = current.parent
    }
    return null
  }

  /** Mallas actualmente visibles que pueden recibir raycast. */
  getPickableMeshes(): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = []
    for (const record of this.records) {
      if (record.meshA.visible) meshes.push(record.meshA)
      if (record.meshB.visible) meshes.push(record.meshB)
    }
    return meshes
  }

  /** Caja envolvente mundial de una pieza (une las mitades visibles). */
  getPartBounds(id: string, target = new THREE.Box3()): THREE.Box3 | null {
    const record = this.recordById.get(id)
    if (!record || !this.modelRoot) return null
    this.modelRoot.updateMatrixWorld(true)
    target.makeEmpty()

    if (record.meshA.visible) target.expandByObject(record.meshA)
    if (record.meshB.visible) target.expandByObject(record.meshB)
    return target.isEmpty() ? null : target
  }

  setAllVisible(visible: boolean): void {
    for (const record of this.records) {
      record.userVisible = visible
      this.refreshRecordVisibility(record)
    }
  }
}
