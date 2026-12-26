import * as THREE from 'three'
import type { TransformState } from '../shared/types'
import type { LayerManager } from './LayerManager'
import { worldDeltaToLocal } from './transformMath'

export const EXPLODE_MAX_FACTOR = 2
/** Distancia de separación (unidades de mundo) con factor = 1. */
const EXPLODE_BASE_DISTANCE = 1.35

/**
 * Vista de despiece (explosión) y coordinación de transformaciones manuales.
 *
 * Cada pieza recibe un vector de desplazamiento local radial respecto al centro
 * del modelo. El desplazamiento se aplica en espejo a Mitad A y Mitad B.
 */
export class ExplodeManager {
  private factor = 0

  constructor(private readonly layer: LayerManager) {}

  /** Recalcula los vectores de despiece tras construir un modelo nuevo. */
  rebuild(): void {
    this.factor = 0
    const root = this.layer.root
    if (!root) return

    root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(root)
    if (box.isEmpty()) {
      this.layer.applyExplodeFactor(0)
      return
    }

    const center = box.getCenter(new THREE.Vector3())
    const worldPosition = new THREE.Vector3()

    for (const record of this.layer.getParts()) {
      record.meshA.getWorldPosition(worldPosition)
      const direction = worldPosition.clone().sub(center)
      if (direction.lengthSq() < 1e-8) direction.set(0, 1, 0)
      direction.normalize()

      const worldOffset = direction.multiplyScalar(EXPLODE_BASE_DISTANCE)
      const parent = record.meshA.parent ?? root
      const localOffset = worldDeltaToLocal(parent, worldOffset)
      this.layer.setExplodeOffset(record.id, localOffset)
    }

    this.layer.applyExplodeFactor(0)
  }

  setFactor(factor: number): void {
    if (!Number.isFinite(factor)) return
    this.factor = Math.min(EXPLODE_MAX_FACTOR, Math.max(0, factor))
    this.layer.applyExplodeFactor(this.factor)
  }

  getFactor(): number {
    return this.factor
  }

  /** Aplica una transformación local completa (gizmo o inputs X/Y/Z/R/E). */
  applyUserTransform(partId: string, transform: TransformState): void {
    this.layer.applyRotationScale(partId, transform.rotation, transform.scale)
    this.layer.commitManualPosition(partId, transform.position, this.factor)
  }

  /** Desplaza una pieza un delta en su espacio local (gestos). */
  applyLocalDelta(partId: string, localDelta: THREE.Vector3): void {
    const record = this.layer.getPart(partId)
    if (!record) return
    const position: [number, number, number] = [
      record.meshA.position.x + localDelta.x,
      record.meshA.position.y + localDelta.y,
      record.meshA.position.z + localDelta.z
    ]
    this.layer.commitManualPosition(partId, position, this.factor)
  }

  reset(): void {
    this.factor = 0
  }
}
