import { Matrix4, Vector3, type Object3D } from 'three'

/**
 * Convierte un desplazamiento en espacio de mundo a la misma magnitud y dirección
 * en el espacio local del padre indicado (sin aplicar traslación).
 */
export function worldDeltaToLocal(parent: Object3D, worldDelta: Vector3, out = new Vector3()): Vector3 {
  parent.updateWorldMatrix(true, false)
  const inverse = new Matrix4().copy(parent.matrixWorld).invert()
  // Elimina la traslación de la inversa (columna 3 en orden column-major).
  inverse.elements[12] = 0
  inverse.elements[13] = 0
  inverse.elements[14] = 0
  return out.copy(worldDelta).applyMatrix4(inverse)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
