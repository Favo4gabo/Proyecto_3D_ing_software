import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  anglesFromNormal,
  clampNumber,
  computeCutPlanes,
  normalFromAngles,
  normalizeNormal
} from '../src/renderer/src/engine/clipMath'
import { worldDeltaToLocal } from '../src/renderer/src/engine/transformMath'

describe('clipMath — planos de corte Nivel 2A', () => {
  it('genera dos planos opuestos desplazados gap/2 desde el plano de referencia', () => {
    const result = computeCutPlanes(new THREE.Vector3(1, 0, 0), 0, 2, new THREE.Matrix4())

    // Plano de referencia: x = 0.
    expect(result.refWorld.normal.toArray()).toEqual([1, 0, 0])
    expect(result.refWorld.constant).toBeCloseTo(0)

    // Mitad A: plano x = +1 (conserva x > 1).
    expect(result.planeA.normal.x).toBeCloseTo(1)
    expect(result.planeA.constant).toBeCloseTo(-1)
    expect(result.planeA.distanceToPoint(new THREE.Vector3(2, 0, 0))).toBeCloseTo(1)

    // Mitad B: plano x = -1 con normal invertida (conserva x < -1).
    expect(result.planeB.normal.x).toBeCloseTo(-1)
    expect(result.planeB.constant).toBeCloseTo(-1)
    expect(result.planeB.distanceToPoint(new THREE.Vector3(-2, 0, 0))).toBeCloseTo(1)
    expect(result.planeB.distanceToPoint(new THREE.Vector3(0, 0, 0))).toBeCloseTo(-1)
  })

  it('aplica offset y transformación de mundo con applyMatrix4', () => {
    const matrix = new THREE.Matrix4().makeTranslation(5, 0, 0)
    const result = computeCutPlanes(new THREE.Vector3(1, 0, 0), 0.5, 1, matrix)

    // Referencia en mundo: x = 5 + 0.5 = 5.5.
    expect(result.refWorld.distanceToPoint(new THREE.Vector3(5.5, 0, 0))).toBeCloseTo(0, 6)
    // A: x = 6; B: x = 5 con normal (-1, 0, 0).
    expect(result.planeA.distanceToPoint(new THREE.Vector3(6, 0, 0))).toBeCloseTo(0, 6)
    expect(result.planeA.distanceToPoint(new THREE.Vector3(7, 0, 0))).toBeCloseTo(1, 6)
    expect(result.planeB.normal.x).toBeCloseTo(-1, 6)
    expect(result.planeB.distanceToPoint(new THREE.Vector3(5, 0, 0))).toBeCloseTo(0, 6)
    expect(result.planeB.distanceToPoint(new THREE.Vector3(4, 0, 0))).toBeCloseTo(1, 6)
  })

  it('sigue sincronizado con rotación y escala uniforme del modelo', () => {
    const matrix = new THREE.Matrix4()
      .makeRotationY(Math.PI / 2)
      .multiply(new THREE.Matrix4().makeScale(2, 2, 2))
      .setPosition(1, 2, 3)

    const result = computeCutPlanes(new THREE.Vector3(1, 0, 0), 0.25, 0.5, matrix)
    // La normal local +X rota a -Z en mundo; el offset escala por 2 (0.5).
    expect(result.refWorld.normal.x).toBeCloseTo(0, 6)
    expect(result.refWorld.normal.z).toBeCloseTo(-1, 6)
    const refPoint = new THREE.Vector3(1, 2, 3 - 0.5)
    expect(result.refWorld.distanceToPoint(refPoint)).toBeCloseTo(0, 6)

    // gap = 0.5 en local -> 1.0 en mundo; cada mitad se separa 0.5 respecto a la referencia.
    const pointA = refPoint.clone().add(new THREE.Vector3(0, 0, -0.5))
    const pointB = refPoint.clone().add(new THREE.Vector3(0, 0, 0.5))
    expect(result.planeA.distanceToPoint(pointA)).toBeCloseTo(0, 6)
    expect(result.planeA.distanceToPoint(pointB)).toBeLessThan(0)
    expect(result.planeB.distanceToPoint(pointB)).toBeCloseTo(0, 6)
    expect(result.planeB.distanceToPoint(pointA)).toBeLessThan(0)
  })

  it('normaliza normales inválidas y limita valores seguros', () => {
    expect(normalizeNormal([0, 0, 0]).toArray()).toEqual([1, 0, 0])
    expect(normalizeNormal([Number.NaN, 1, 0]).toArray()).toEqual([1, 0, 0])
    expect(normalizeNormal([3, 4, 0]).toArray()).toEqual([0.6000000000000001, 0.8, 0])

    const result = computeCutPlanes(new THREE.Vector3(1, 0, 0), Number.NaN, -10, new THREE.Matrix4())
    expect(result.planeA.constant).toBeCloseTo(0)
    expect(result.planeB.constant).toBeCloseTo(0)
    expect(clampNumber(12, 0, 10)).toBe(10)
    expect(clampNumber(-3, 0, 10)).toBe(0)
  })

  it('convierte entre ángulos y normal unitaria', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [90, 0],
      [0, 90],
      [45, -30],
      [-135, 20]
    ]
    for (const [azimuth, elevation] of cases) {
      const normal = normalFromAngles(azimuth, elevation)
      const length = Math.hypot(normal[0], normal[1], normal[2])
      expect(length).toBeCloseTo(1, 8)
      const recovered = anglesFromNormal(normal)
      const rebuilt = normalFromAngles(recovered.azimuthDeg, recovered.elevationDeg)
      const dot = rebuilt[0] * normal[0] + rebuilt[1] * normal[1] + rebuilt[2] * normal[2]
      expect(dot).toBeCloseTo(1, 6)
    }
    expect(normalFromAngles(0, 0)[0]).toBeCloseTo(1, 8)
    expect(normalFromAngles(0, 90)[1]).toBeCloseTo(1, 8)
    expect(anglesFromNormal([0, 0, 0]).elevationDeg).toBe(0)
  })
})

describe('transformMath — worldDeltaToLocal', () => {
  it('convierte un delta de mundo a local ignorando traslación y rotación del padre', () => {
    const parent = new THREE.Object3D()
    parent.position.set(10, -4, 7)
    parent.rotation.y = Math.PI / 2
    parent.updateMatrixWorld(true)

    // RotY(90°) lleva +X local a -Z mundo; por tanto -Z mundo es +X local.
    const local = worldDeltaToLocal(parent, new THREE.Vector3(0, 0, -2))
    expect(local.x).toBeCloseTo(2, 6)
    expect(local.y).toBeCloseTo(0, 6)
    expect(local.z).toBeCloseTo(0, 6)
  })

  it('tiene en cuenta la escala del padre', () => {
    const parent = new THREE.Object3D()
    parent.scale.set(2, 0.5, 3)
    parent.updateMatrixWorld(true)

    const local = worldDeltaToLocal(parent, new THREE.Vector3(4, 1, 9))
    expect(local.x).toBeCloseTo(2, 6)
    expect(local.y).toBeCloseTo(2, 6)
    expect(local.z).toBeCloseTo(3, 6)
  })

  it('escribiendo en un vector de salida reutilizable', () => {
    const parent = new THREE.Object3D()
    parent.updateMatrixWorld(true)
    const out = new THREE.Vector3()
    const result = worldDeltaToLocal(parent, new THREE.Vector3(1, 2, 3), out)
    expect(result).toBe(out)
    expect(out.toArray()).toEqual([1, 2, 3])
  })
})
