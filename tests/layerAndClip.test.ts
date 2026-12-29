import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  CLIP_GAP_LIMIT,
  CLIP_OFFSET_LIMIT,
  DualClipManager
} from '../src/renderer/src/engine/DualClipManager'
import { ExplodeManager } from '../src/renderer/src/engine/ExplodeManager'
import { LayerManager } from '../src/renderer/src/engine/LayerManager'
import { disposeHierarchy } from '../src/renderer/src/engine/MemoryUtils'
import { DEFAULT_CLIP_STATE } from '../src/renderer/src/shared/types'

function buildDemoModel(): {
  layer: LayerManager
  loaded: THREE.Group
  originalMaterial: THREE.MeshStandardMaterial
} {
  const geometry = new THREE.BoxGeometry(2, 2, 2)
  const originalMaterial = new THREE.MeshStandardMaterial({
    color: 0x336699,
    side: THREE.FrontSide
  })
  const main = new THREE.Mesh(geometry, originalMaterial)
  main.name = 'Cuerpo'

  const childGeometry = new THREE.BoxGeometry(1, 1, 1)
  const childMaterial = new THREE.MeshStandardMaterial({ color: 0xaa3355 })
  const child = new THREE.Mesh(childGeometry, childMaterial)
  child.name = 'Tapa'
  child.position.set(1.5, 0, 0)

  const loaded = new THREE.Group()
  loaded.position.set(10, 5, -3)
  loaded.add(main, child)

  const layer = new LayerManager()
  layer.build(loaded, { name: 'Demo', format: 'glb', sizeBytes: 1234 })
  return { layer, loaded, originalMaterial }
}

describe('LayerManager', () => {
  it('normaliza el modelo, centra en el origen y crea Mitades A/B con materiales propios', () => {
    const { layer, originalMaterial } = buildDemoModel()
    const root = layer.root!
    expect(root).not.toBeNull()
    expect(layer.getParts()).toHaveLength(2)

    // Caja final: dimensión máxima = 3.2 y centrada en el origen.
    root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(3.2, 4)
    expect(center.length()).toBeLessThan(1e-4)

    const halfB = root.getObjectByName('MOYA_HalfB') as THREE.Group | undefined
    expect(halfB).toBeDefined()
    expect(halfB?.visible).toBe(false)
    expect(halfB?.getObjectByName('MOYA_FitB')).toBeDefined()

    for (const record of layer.getParts()) {
      expect(record.meshB).not.toBe(record.meshA)
      expect(record.meshB.geometry).toBe(record.meshA.geometry)
      expect(halfB?.getObjectById(record.meshB.id)).toBe(record.meshB)
      expect(record.materialsA).toHaveLength(1)
      expect(record.materialsB).toHaveLength(1)
      expect(record.materialsA[0]).not.toBe(record.materialsB[0])
      expect(record.materialsA[0]).not.toBe(originalMaterial)
      // Mitad A visible, Mitad B oculta hasta activar el corte.
      expect(record.meshA.visible).toBe(true)
      expect(record.meshB.visible).toBe(false)
    }
    expect(layer.resolvePartId(layer.getParts()[0]!.meshB)).toBe(layer.getParts()[0]!.id)
  })

  it('sincroniza visibilidad, opacidad, color, rotación/escala y posición manual', () => {
    const { layer } = buildDemoModel()
    const id = layer.getParts()[0]!.id
    const record = layer.getPart(id)!

    layer.setHalfVisibility(true, true)
    expect(record.meshA.visible).toBe(true)
    expect(record.meshB.visible).toBe(true)

    layer.setPartVisible(id, false)
    expect(record.meshA.visible).toBe(false)
    expect(record.meshB.visible).toBe(false)
    layer.setPartVisible(id, true)
    expect(record.meshA.visible).toBe(true)
    expect(record.meshB.visible).toBe(true)

    layer.setPartOpacity(id, 0.4)
    for (const material of [...record.materialsA, ...record.materialsB]) {
      expect(material.opacity).toBeCloseTo(0.4)
      expect(material.transparent).toBe(true)
    }
    layer.setPartOpacity(id, 1)
    for (const material of [...record.materialsA, ...record.materialsB]) {
      expect(material.opacity).toBe(1)
      expect(material.transparent).toBe(false)
    }

    layer.setPartColor(id, '#12ab34')
    for (const material of [...record.materialsA, ...record.materialsB]) {
      expect((material as THREE.MeshStandardMaterial).color.getHexString()).toBe('12ab34')
    }

    layer.applyRotationScale(id, [0.1, 0.2, 0.3], [1.2, 0.8, 1.1])
    layer.commitManualPosition(id, [1, 2, 3], 0)
    for (const mesh of [record.meshA, record.meshB]) {
      expect(mesh.position.toArray()).toEqual([1, 2, 3])
      expect(mesh.rotation.x).toBeCloseTo(0.1)
      expect(mesh.rotation.y).toBeCloseTo(0.2)
      expect(mesh.rotation.z).toBeCloseTo(0.3)
      expect(mesh.scale.x).toBeCloseTo(1.2)
      expect(mesh.scale.y).toBeCloseTo(0.8)
      expect(mesh.scale.z).toBeCloseTo(1.1)
    }

    layer.setAllVisible(false)
    expect(record.meshA.visible).toBe(false)
    layer.setAllVisible(true)
    expect(record.meshA.visible).toBe(true)
    expect(record.meshB.visible).toBe(true)
  })

  it('clear libera registros, materiales A/B sin duplicar geometrias y permite construir otro modelo', () => {
    const { layer } = buildDemoModel()
    const parts = layer.getParts()
    const matASpies = parts.flatMap((record) => record.materialsA).map((mat) => vi.spyOn(mat, 'dispose'))
    const matBSpies = parts.flatMap((record) => record.materialsB).map((mat) => vi.spyOn(mat, 'dispose'))
    const geomSpies = parts.map((record) => vi.spyOn(record.meshA.geometry, 'dispose'))

    layer.clear()

    expect(layer.root).toBeNull()
    expect(layer.getParts()).toHaveLength(0)

    for (const spy of [...matASpies, ...matBSpies, ...geomSpies]) {
      expect(spy).toHaveBeenCalledTimes(1)
    }

    const { layer: rebuilt } = buildDemoModel()
    expect(rebuilt.getParts()).toHaveLength(2)
  })

  it('disposeHierarchy libera texturas declaradas en uniforms de ShaderMaterial', () => {
    const texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
    const texDispose = vi.spyOn(texture, 'dispose')
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uColorMap: { value: texture },
        uFactor: { value: 1 }
      }
    })
    const matDispose = vi.spyOn(material, 'dispose')
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const geomDispose = vi.spyOn(geometry, 'dispose')

    const group = new THREE.Group()
    group.add(new THREE.Mesh(geometry, material))

    const report = disposeHierarchy(group)
    expect(report).toEqual({ geometries: 1, materials: 1, textures: 1 })
    expect(texDispose).toHaveBeenCalledTimes(1)
    expect(matDispose).toHaveBeenCalledTimes(1)
    expect(geomDispose).toHaveBeenCalledTimes(1)
  })

  it('resetAllPartTransforms restaura posicion, rotacion, escala y bases en A y B tras editar y explotar', () => {
    const { layer } = buildDemoModel()
    const explode = new ExplodeManager(layer)
    const clip = new DualClipManager(layer)
    explode.rebuild()

    const parts = layer.getParts()
    const partA = parts[0]!
    const partB = parts[1]!
    const originalPosA = partA.meshA.position.toArray()
    const originalPosB = partB.meshA.position.toArray()

    // Activar Corte 2A, despiece y transformaciones manuales sobre ambas piezas.
    clip.sync({
      ...DEFAULT_CLIP_STATE,
      enabled: true,
      normal: [1, 0, 0],
      offset: 0,
      gap: 0.6,
      showHalfA: true,
      showHalfB: true
    })
    explode.setFactor(1.25)
    explode.applyUserTransform(partA.id, {
      position: [2.5, -1.2, 0.8],
      rotation: [0.3, -0.5, 0.7],
      scale: [1.4, 0.7, 1.2]
    })
    explode.applyUserTransform(partB.id, {
      position: [-1.5, 2.2, -0.4],
      rotation: [-0.2, 0.9, -0.1],
      scale: [0.6, 1.5, 0.9]
    })

    explode.setFactor(0)
    const restored = layer.resetAllPartTransforms()

    expect(restored).toHaveLength(2)
    expect(restored[0]!.transform.position).toEqual(originalPosA)
    expect(restored[1]!.transform.position).toEqual(originalPosB)

    for (const record of [partA, partB]) {
      expect(record.basePositionA.toArray()).toEqual(record.initialPosition.toArray())
      expect(record.basePositionB.toArray()).toEqual(record.initialPosition.toArray())
      for (const mesh of [record.meshA, record.meshB]) {
        expect(mesh.position.toArray()).toEqual(record.initialPosition.toArray())
        expect(mesh.rotation.x).toBeCloseTo(record.initialRotation.x)
        expect(mesh.rotation.y).toBeCloseTo(record.initialRotation.y)
        expect(mesh.rotation.z).toBeCloseTo(record.initialRotation.z)
        expect(mesh.scale.toArray()).toEqual(record.initialScale.toArray())
      }
    }

    // El Corte Nivel 2A permanece sincronizado tras reensamblar.
    const halfA = layer.root!.getObjectByName('MOYA_HalfA') as THREE.Group
    const halfB = layer.root!.getObjectByName('MOYA_HalfB') as THREE.Group
    expect(halfA.position.x).toBeCloseTo(0.3)
    expect(halfB.position.x).toBeCloseTo(-0.3)
  })
})

describe('ExplodeManager', () => {
  it('separa las piezas al aumentar el factor y respeta transformaciones manuales', () => {
    const { layer } = buildDemoModel()
    const root = layer.root!
    root.updateMatrixWorld(true)

    const explode = new ExplodeManager(layer)
    const parts = layer.getParts()
    const a = parts[0]!
    const b = parts[1]!

    const beforeA = new THREE.Vector3()
    const beforeB = new THREE.Vector3()
    a.meshA.getWorldPosition(beforeA)
    b.meshA.getWorldPosition(beforeB)
    const initialDistance = beforeA.distanceTo(beforeB)

    explode.rebuild()
    explode.setFactor(1)
    root.updateMatrixWorld(true)

    const afterA = new THREE.Vector3()
    const afterB = new THREE.Vector3()
    a.meshA.getWorldPosition(afterA)
    b.meshA.getWorldPosition(afterB)
    expect(afterA.distanceTo(afterB)).toBeGreaterThan(initialDistance + 0.5)
    // Mitad B acompaña exactamente a Mitad A en espacio local.
    expect(a.meshB.position.toArray()).toEqual(a.meshA.position.toArray())
    expect(b.meshB.position.toArray()).toEqual(b.meshA.position.toArray())

    // Fijar una posición manual con despiece activo: la posición actual es exacta.
    explode.applyUserTransform(a.id, {
      position: [0.5, 0.25, -0.75],
      rotation: [0, 0.5, 0],
      scale: [1.1, 1.1, 1.1]
    })
    expect(a.meshA.position.toArray()).toEqual([0.5, 0.25, -0.75])
    expect(a.meshB.position.toArray()).toEqual([0.5, 0.25, -0.75])
    expect(a.meshA.rotation.y).toBeCloseTo(0.5)
    expect(a.meshB.rotation.y).toBeCloseTo(0.5)

    // Al cambiar el factor, la pieza se mueve alrededor de esa nueva base.
    explode.setFactor(0)
    const expected = a.basePositionA.clone().addScaledVector(a.explodeOffsetLocal, 0)
    expect(a.meshA.position.toArray()).toEqual(expected.toArray())
    expect(explode.getFactor()).toBe(0)

    // Factor fuera de rango se limita.
    explode.setFactor(99)
    expect(explode.getFactor()).toBe(2)
    explode.setFactor(-5)
    expect(explode.getFactor()).toBe(0)
  })

  it('separa piezas con el mismo origen local [0, 0, 0] cuyos vertices estan desplazados', () => {
    const leftGeom = new THREE.BoxGeometry(1, 1, 1)
    leftGeom.translate(-1.5, 0, 0)
    const rightGeom = new THREE.BoxGeometry(1, 1, 1)
    rightGeom.translate(1.5, 0, 0)

    const leftMesh = new THREE.Mesh(leftGeom, new THREE.MeshStandardMaterial({ color: 0x336699 }))
    const rightMesh = new THREE.Mesh(rightGeom, new THREE.MeshStandardMaterial({ color: 0x993366 }))
    leftMesh.name = 'Izquierda'
    rightMesh.name = 'Derecha'

    const loaded = new THREE.Group()
    loaded.add(leftMesh, rightMesh)

    const layer = new LayerManager()
    layer.build(loaded, { name: 'SharedOriginOffset', format: 'glb', sizeBytes: 512 })

    const explode = new ExplodeManager(layer)
    explode.rebuild()
    explode.setFactor(1)
    layer.root!.updateMatrixWorld(true)

    const [partLeft, partRight] = layer.getParts()
    const centerLeft = new THREE.Box3().setFromObject(partLeft!.meshA).getCenter(new THREE.Vector3())
    const centerRight = new THREE.Box3().setFromObject(partRight!.meshA).getCenter(new THREE.Vector3())

    expect(partLeft!.meshA.position.x).toBeLessThan(0)
    expect(partRight!.meshA.position.x).toBeGreaterThan(0)
    expect(centerLeft.distanceTo(centerRight)).toBeGreaterThan(3.5)
  })

  it('separa piezas concentricas al origen y evita NaN en modelos de una sola pieza', () => {
    const innerMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.6, 0.6),
      new THREE.MeshStandardMaterial({ color: 0xffeeaa })
    )
    innerMesh.name = 'Light'
    const outerMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshStandardMaterial({ color: 0x111111 })
    )
    outerMesh.name = 'Metal_Frame'

    const concentricGroup = new THREE.Group()
    concentricGroup.add(innerMesh, outerMesh)

    const layer = new LayerManager()
    layer.build(concentricGroup, { name: 'Hanging_Lantern', format: 'glb', sizeBytes: 230000 })

    const explode = new ExplodeManager(layer)
    explode.rebuild()
    explode.setFactor(1)
    layer.root!.updateMatrixWorld(true)

    const [partA, partB] = layer.getParts()
    const centerA = new THREE.Box3().setFromObject(partA!.meshA).getCenter(new THREE.Vector3())
    const centerB = new THREE.Box3().setFromObject(partB!.meshA).getCenter(new THREE.Vector3())
    expect(centerA.distanceTo(centerB)).toBeGreaterThan(1.5)
    expect(partA!.explodeOffsetLocal.toArray().every(Number.isFinite)).toBe(true)
    expect(partB!.explodeOffsetLocal.toArray().every(Number.isFinite)).toBe(true)

    // Modelo STL de una sola pieza centrada en el origen.
    const singleGroup = new THREE.Group()
    singleGroup.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial()))
    const singleLayer = new LayerManager()
    singleLayer.build(singleGroup, { name: 'SinglePiece', format: 'stl', sizeBytes: 256 })
    const singleExplode = new ExplodeManager(singleLayer)
    singleExplode.rebuild()
    singleExplode.setFactor(1)
    const onlyPart = singleLayer.getParts()[0]!
    expect(onlyPart.explodeOffsetLocal.toArray().every(Number.isFinite)).toBe(true)
    expect(onlyPart.meshA.position.toArray().every(Number.isFinite)).toBe(true)
  })
})

describe('DualClipManager — Nivel 2A', () => {
  it('activa el clip en materiales A/B, desplaza las mitades y restaura el estado original', () => {
    const { layer } = buildDemoModel()
    const root = layer.root!
    const part = layer.getParts()[0]!
    const clip = new DualClipManager(layer)

    const halfA = root.getObjectByName('MOYA_HalfA') as THREE.Group
    const halfB = root.getObjectByName('MOYA_HalfB') as THREE.Group
    const initialWorld = new THREE.Vector3()
    root.updateMatrixWorld(true)
    part.meshA.getWorldPosition(initialWorld)

    clip.sync({
      ...DEFAULT_CLIP_STATE,
      enabled: true,
      normal: [1, 0, 0],
      offset: 0,
      gap: 0.6,
      showHalfA: true,
      showHalfB: true
    })

    expect(part.materialArrayMode).toBe(false)
    expect(part.materialsA[0]!.clippingPlanes).toHaveLength(1)
    expect(part.materialsB[0]!.clippingPlanes).toHaveLength(1)
    expect(part.materialsA[0]!.clippingPlanes![0]).not.toBe(part.materialsB[0]!.clippingPlanes![0])
    expect(part.materialsA[0]!.side).toBe(THREE.DoubleSide)
    expect(part.materialsB[0]!.side).toBe(THREE.DoubleSide)
    expect(halfA.visible).toBe(true)
    expect(halfB.visible).toBe(true)
    expect(part.meshA.visible).toBe(true)
    expect(part.meshB.visible).toBe(true)

    expect(halfA.position.x).toBeCloseTo(0.3)
    expect(halfB.position.x).toBeCloseTo(-0.3)

    root.updateMatrixWorld(true)
    const worldA = new THREE.Vector3()
    const worldB = new THREE.Vector3()
    part.meshA.getWorldPosition(worldA)
    part.meshB.getWorldPosition(worldB)
    expect(worldA.x - initialWorld.x).toBeCloseTo(0.3, 5)
    expect(worldB.x - initialWorld.x).toBeCloseTo(-0.3, 5)
    expect(worldA.x - worldB.x).toBeCloseTo(0.6, 5)

    const { planeA, planeB } = clip.getPlanes()
    const positiveSide = new THREE.Vector3(1, 0, 0)
    const negativeSide = new THREE.Vector3(-1, 0, 0)
    // Mitad A conserva el semiespacio +normal (x > +gap/2).
    expect(planeA.distanceToPoint(positiveSide)).toBeGreaterThan(0)
    expect(planeA.distanceToPoint(negativeSide)).toBeLessThan(0)
    // Mitad B conserva el semiespacio -normal (x < -gap/2).
    expect(planeB.distanceToPoint(negativeSide)).toBeGreaterThan(0)
    expect(planeB.distanceToPoint(positiveSide)).toBeLessThan(0)

    // Desactivar: sin clipping, lado original, Mitad B oculta y sin desplazamiento.
    clip.sync({
      ...DEFAULT_CLIP_STATE,
      enabled: false
    })
    for (const material of [...part.materialsA, ...part.materialsB]) {
      expect(material.clippingPlanes).toBeNull()
      expect(material.side).toBe(THREE.FrontSide)
    }
    expect(halfA.visible).toBe(true)
    expect(halfB.visible).toBe(false)
    expect(part.meshA.visible).toBe(true)
    expect(part.meshB.visible).toBe(false)
    expect(halfA.position.x).toBe(0)
    expect(halfB.position.x).toBeCloseTo(0)
  })

  it('respeta la visibilidad individual de mitades y normaliza/limita el estado', () => {
    const { layer } = buildDemoModel()
    const root = layer.root!
    const part = layer.getParts()[0]!
    const clip = new DualClipManager(layer)

    clip.sync({
      ...DEFAULT_CLIP_STATE,
      enabled: true,
      normal: [0, 3, 4],
      offset: 99,
      gap: -5,
      showHalfA: false,
      showHalfB: true
    })

    const state = clip.getState()!
    expect(state.normal[0]).toBeCloseTo(0)
    expect(state.normal[1]).toBeCloseTo(0.6)
    expect(state.normal[2]).toBeCloseTo(0.8)
    expect(state.offset).toBe(CLIP_OFFSET_LIMIT)
    expect(state.gap).toBe(0)
    expect(state.mode).toBe('2A')

    const halfA = root.getObjectByName('MOYA_HalfA') as THREE.Group
    const halfB = root.getObjectByName('MOYA_HalfB') as THREE.Group

    // Mitad A oculta, Mitad B visible (el corte está activo).
    expect(halfA.visible).toBe(false)
    expect(halfB.visible).toBe(true)
    expect(part.meshA.visible).toBe(false)
    expect(part.meshB.visible).toBe(true)

    clip.sync({
      ...DEFAULT_CLIP_STATE,
      enabled: true,
      normal: [0, 1, 0],
      showHalfA: true,
      showHalfB: false
    })
    expect(halfA.visible).toBe(true)
    expect(halfB.visible).toBe(false)
    expect(part.meshA.visible).toBe(true)
    expect(part.meshB.visible).toBe(false)

    const sanitized = DualClipManager.sanitize({
      ...DEFAULT_CLIP_STATE,
      normal: [0, 0, 0],
      offset: -50,
      gap: 50
    })
    expect(sanitized.normal).toEqual([1, 0, 0])
    expect(sanitized.offset).toBe(-CLIP_OFFSET_LIMIT)
    expect(sanitized.gap).toBe(CLIP_GAP_LIMIT)

    expect(root.visible).toBe(true)
  })
})
