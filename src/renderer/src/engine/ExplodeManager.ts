import * as THREE from 'three'
import type { TransformState } from '../shared/types'
import type { LayerManager } from './LayerManager'
import { worldDeltaToLocal } from './transformMath'

export const EXPLODE_MAX_FACTOR = 2
/** Distancia de separación (unidades de mundo) con factor = 1. */
const EXPLODE_BASE_DISTANCE = 1.35

/**
 * Vector unitario determinista (esfera de Fibonacci) para separar piezas
 * concéntricas o con el mismo centro geométrico sin solapar direcciones.
 */
function deterministicFallbackDirection(index: number, total: number): THREE.Vector3 {
  if (total <= 1) {
    return new THREE.Vector3(0, 1, 0)
  }

  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  const y = 1 - ((index + 0.5) / total) * 2
  const radius = Math.sqrt(Math.max(0, 1 - y * y))
  const theta = goldenAngle * index
  const direction = new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius)

  if (direction.lengthSq() < 1e-8) {
    return new THREE.Vector3(0, 1, 0)
  }

  return direction.normalize()
}

/**
 * Vista de despiece (explosión) y coordinación de transformaciones manuales.
 *
 * Cada pieza recibe un vector de desplazamiento local radial desde el centro
 * del modelo hacia su centro geométrico real (caja envolvente). Si varias
 * piezas son concéntricas, se distribuyen en direcciones unitarias deterministas.
 */
export class ExplodeManager {
  private factor = 0

  constructor(private readonly layer: LayerManager) {}

  /** Recalcula los vectores de despiece tras construir un modelo nuevo. */
  rebuild(): void {
    this.factor = 0
    const root = this.layer.root
    if (!root) {
      return
    }

    root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(root)
    if (box.isEmpty()) {
      this.layer.applyExplodeFactor(0)
      return
    }

    const parts = this.layer.getParts()
    const totalParts = parts.length
    const center = box.getCenter(new THREE.Vector3())
    const partBox = new THREE.Box3()
    const partCenter = new THREE.Vector3()

    for (let index = 0; index < totalParts; index += 1) {
      const record = parts[index]!
      partBox.setFromObject(record.meshA)
      if (partBox.isEmpty()) {
        record.meshA.getWorldPosition(partCenter)
      } else {
        partBox.getCenter(partCenter)
      }

      const direction = partCenter.clone().sub(center)
      if (direction.lengthSq() < 1e-4) {
        direction.copy(deterministicFallbackDirection(index, totalParts))
      } else {
        direction.normalize()
      }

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
