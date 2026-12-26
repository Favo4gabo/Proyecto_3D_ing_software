import { Matrix4, Plane, Vector3 } from 'three'
import type { Vec3 } from '../shared/types'

/**
 * Matemática pura del corte de Nivel 2A (doble plano sincronizado).
 *
 * Convención de Three.js: un material con `clippingPlanes` descarta los fragmentos
 * cuyo `plane.distanceToPoint(p) < 0`; conserva el semiespacio positivo de cada plano.
 *
 *  - Mitad A se desplaza `+normal * gap/2` y conserva el lado positivo del plano A.
 *  - Mitad B se desplaza `-normal * gap/2`, usa la normal invertida y conserva el
 *    lado negativo del plano de corte.
 *  - Ambos planos se derivan del mismo plano de referencia transformado con
 *    `plane.applyMatrix4(matrixWorld)`, por lo que siguen sincronizados aunque el
 *    modelo rote, escale o se mueva.
 */

export interface CutPlanesResult {
  /** Plano de corte de referencia en espacio de mundo. */
  refWorld: Plane
  /** Plano que recorta la Mitad A (conserva el semiespacio +normal). */
  planeA: Plane
  /** Plano que recorta la Mitad B (normal invertida, conserva el semiespacio -normal). */
  planeB: Plane
  /** Normal unitaria en espacio local del modelo. */
  normalLocal: Vector3
}

export function normalizeNormal(normal: Vec3): Vector3 {
  const vector = new Vector3(normal[0], normal[1], normal[2])
  if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y) || !Number.isFinite(vector.z)) {
    return new Vector3(1, 0, 0)
  }
  if (vector.lengthSq() < 1e-8) return new Vector3(1, 0, 0)
  return vector.normalize()
}

export function computeCutPlanes(
  normalLocal: Vector3,
  offset: number,
  gap: number,
  matrixWorld: Matrix4
): CutPlanesResult {
  const n = normalLocal.clone()
  if (n.lengthSq() < 1e-8) n.set(1, 0, 0)
  n.normalize()

  const safeOffset = Number.isFinite(offset) ? offset : 0
  const safeGap = Number.isFinite(gap) ? Math.max(0, gap) : 0

  // Plano de referencia local: pasa por n * offset con normal n.
  const localPlane = new Plane().setFromNormalAndCoplanarPoint(n, n.clone().multiplyScalar(safeOffset))

  // Requisito de arquitectura: transformar el plano local a mundo con applyMatrix4.
  const refWorld = localPlane.clone().applyMatrix4(matrixWorld)
  const worldNormal = refWorld.normal.clone()

  // La separación `gap` se define en unidades locales del modelo (igual que el
  // desplazamiento de las mitades A/B). Se transforman los puntos de ambos planos
  // locales y se proyecta su diferencia sobre la normal de mundo, de modo que el
  // corte sigue sincronizado aunque la raíz tenga rotación, traslación o escala.
  const localCenterPoint = n.clone().multiplyScalar(safeOffset)
  const localPointA = n.clone().multiplyScalar(safeOffset + safeGap / 2)
  const localPointB = n.clone().multiplyScalar(safeOffset - safeGap / 2)

  const worldCenterPoint = localCenterPoint.clone().applyMatrix4(matrixWorld)
  const shiftA = localPointA.clone().applyMatrix4(matrixWorld).sub(worldCenterPoint).dot(worldNormal)
  const shiftB = localPointB.clone().applyMatrix4(matrixWorld).sub(worldCenterPoint).dot(worldNormal)

  // Plane.translate(offset) desplaza el plano `offset · normal` unidades.
  // Mitad A conserva +normal; Mitad B usa la normal invertida (conserva -normal).
  const planeA = refWorld.clone().translate(worldNormal.clone().multiplyScalar(shiftA))
  const planeB = refWorld.clone().translate(worldNormal.clone().multiplyScalar(shiftB)).negate()

  return { refWorld, planeA, planeB, normalLocal: n }
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Normal unitaria a partir de azimut/elevación en grados (para cortes oblicuos libres). */
export function normalFromAngles(azimuthDeg: number, elevationDeg: number): Vec3 {
  const az = (azimuthDeg * Math.PI) / 180
  const el = (elevationDeg * Math.PI) / 180
  const cosEl = Math.cos(el)
  return [cosEl * Math.cos(az), Math.sin(el), cosEl * Math.sin(az)]
}

/** Ángulos (grados) correspondientes a una normal unitaria. */
export function anglesFromNormal(normal: Vec3): { azimuthDeg: number; elevationDeg: number } {
  const length = Math.hypot(normal[0], normal[1], normal[2]) || 1
  const x = normal[0] / length
  const y = clampNumber(normal[1] / length, -1, 1)
  const z = normal[2] / length
  return {
    azimuthDeg: (Math.atan2(z, x) * 180) / Math.PI,
    elevationDeg: (Math.asin(y) * 180) / Math.PI
  }
}
