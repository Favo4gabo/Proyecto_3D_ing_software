import * as THREE from 'three'
import type { ClipState, Vec3 } from '../shared/types'
import { clampNumber, computeCutPlanes, normalizeNormal } from './clipMath'
import type { LayerManager } from './LayerManager'

export const CLIP_OFFSET_LIMIT = 2.5
export const CLIP_GAP_LIMIT = 1.5

/**
 * Corte libre Nivel 2A — doble plano de recorte sincronizado (0 ms, sin geometría
 * nueva, válido incluso en mallas imperfectas).
 *
 * - Mitad A: materiales con `clippingPlanes = [planeA]`; conserva el semiespacio
 *   positivo de la normal y se desplaza +normal * gap/2.
 * - Mitad B: clon con materiales propios y `clippingPlanes = [planeB]`; conserva
 *   el semiespacio negativo y se desplaza -normal * gap/2.
 * - Ambos planos derivan del mismo plano de referencia transformado con
 *   `applyMatrix4(matrixWorld)` y se actualizan cada frame mientras el corte está activo.
 */
export class DualClipManager {
  private readonly planeA = new THREE.Plane()
  private readonly planeB = new THREE.Plane()
  private readonly matrixWorld = new THREE.Matrix4()
  private state: ClipState | null = null
  private clippingApplied = false

  constructor(private readonly layer: LayerManager) {}

  /** Llamar al descargar/cambiar de modelo para reiniciar el estado de materiales. */
  reset(): void {
    this.state = null
    this.clippingApplied = false
  }

  sync(next: ClipState): void {
    const normal = normalizeNormal(next.normal)
    const state: ClipState = {
      ...next,
      normal: [normal.x, normal.y, normal.z],
      offset: clampNumber(next.offset, -CLIP_OFFSET_LIMIT, CLIP_OFFSET_LIMIT),
      gap: clampNumber(next.gap, 0, CLIP_GAP_LIMIT),
      mode: '2A'
    }
    this.state = state

    const root = this.layer.root
    if (!root) return

    // Visibilidad efectiva de cada mitad (el corte solo existe si está activo).
    this.layer.setHalfVisibility(!state.enabled || state.showHalfA, state.enabled && state.showHalfB)
    this.layer.setHalfOffsets(normal, state.enabled ? state.gap / 2 : 0)

    if (state.enabled !== this.clippingApplied) {
      this.applyMaterialClipping(state.enabled)
      this.clippingApplied = state.enabled
    }

    this.update()
  }

  /** Recalcula los planos en espacio de mundo (llamado cada frame si el corte está activo). */
  update(): void {
    if (!this.state?.enabled || !this.layer.root) return

    const root = this.layer.root
    root.updateMatrixWorld(true)
    this.matrixWorld.copy(root.matrixWorld)

    const result = computeCutPlanes(
      new THREE.Vector3(this.state.normal[0], this.state.normal[1], this.state.normal[2]),
      this.state.offset,
      this.state.gap,
      this.matrixWorld
    )

    // Se copian en los mismos objetos Plane referenciados por los materiales.
    this.planeA.copy(result.planeA)
    this.planeB.copy(result.planeB)
  }

  /** Expone los planos actuales (diagnóstico / pruebas de integración). */
  getPlanes(): { planeA: THREE.Plane; planeB: THREE.Plane } {
    return { planeA: this.planeA, planeB: this.planeB }
  }

  private applyMaterialClipping(enabled: boolean): void {
    const records = this.layer.getParts()
    for (const record of records) {
      for (const material of record.materialsA) {
        material.clippingPlanes = enabled ? [this.planeA] : null
        material.clipIntersection = false
        material.side = enabled
          ? THREE.DoubleSide
          : ((material.userData.moyaBaseSide as THREE.Side | undefined) ?? THREE.FrontSide)
        material.needsUpdate = true
      }
      for (const material of record.materialsB) {
        material.clippingPlanes = enabled ? [this.planeB] : null
        material.clipIntersection = false
        material.side = enabled
          ? THREE.DoubleSide
          : ((material.userData.moyaBaseSide as THREE.Side | undefined) ?? THREE.FrontSide)
        material.needsUpdate = true
      }
    }
  }

  /** Representación serializable del estado normalizado (para depuración). */
  getState(): ClipState | null {
    return this.state
  }

  /** Utilidad para el HUD: normaliza y limita un estado de corte. */
  static sanitize(patch: ClipState): { normal: Vec3; offset: number; gap: number } {
    const n = normalizeNormal(patch.normal)
    return {
      normal: [n.x, n.y, n.z],
      offset: clampNumber(patch.offset, -CLIP_OFFSET_LIMIT, CLIP_OFFSET_LIMIT),
      gap: clampNumber(patch.gap, 0, CLIP_GAP_LIMIT)
    }
  }
}
