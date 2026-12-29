import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialMoyaState, useMoyaStore } from '../src/renderer/src/store/useMoyaStore'
import type { ModelMeta, TransformState } from '../src/renderer/src/shared/types'

function demoModel(): ModelMeta {
  return {
    id: 'model-1',
    name: 'Demo',
    format: 'glb',
    sizeBytes: 2048,
    parts: [
      {
        id: 'part-a',
        name: 'Pieza A',
        visible: true,
        opacity: 1,
        color: '#94a3b8',
        triangleCount: 12,
        transform: {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1]
        }
      },
      {
        id: 'part-b',
        name: 'Pieza B',
        visible: true,
        opacity: 0.9,
        color: '#38bdf8',
        triangleCount: 24,
        transform: {
          position: [1, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1]
        }
      }
    ],
    bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
    triangleCount: 36,
    loadedAt: 1
  }
}

function resetStore(): void {
  useMoyaStore.setState(createInitialMoyaState())
}

describe('useMoyaStore', () => {
  beforeEach(() => {
    resetStore()
  })

  it('inicia con el estado por defecto del visor', () => {
    const state = useMoyaStore.getState()
    expect(state.model).toBeNull()
    expect(state.clip.enabled).toBe(false)
    expect(state.clip.mode).toBe('2A')
    expect(state.explodeFactor).toBe(0)
    expect(state.transformMode).toBe('translate')
    expect(state.gestureAxis).toBe('free')
    expect(state.online).toBe(true)
    expect(state.viewerStats.fps).toBe(0)
  })

  it('setModel carga el modelo, limpia selección y reinicia despiece', () => {
    const store = useMoyaStore.getState()
    store.setModel(demoModel())
    store.setSelectedPart('part-b')
    store.setExplodeFactor(1)
    store.setTransformMode('rotate')
    store.setLastGesture({
      type: 'pinch_start',
      handId: 'Right',
      timestamp: 10,
      confidence: 0.9,
      payload: { position: [0.5, 0.5] }
    })

    expect(useMoyaStore.getState().selectedPartId).toBe('part-b')
    expect(useMoyaStore.getState().explodeFactor).toBe(1)

    store.setModel(demoModel())
    const next = useMoyaStore.getState()
    expect(next.model?.name).toBe('Demo')
    expect(next.selectedPartId).toBeNull()
    expect(next.explodeFactor).toBe(0)
    expect(next.lastGesture).toBeNull()
    expect(next.loading).toBe(false)
    expect(next.loadError).toBeNull()
    // La herramienta activa y el estado de corte/gestos se conservan.
    expect(next.transformMode).toBe('rotate')
  })

  it('setLoading guarda y limpia errores', () => {
    const store = useMoyaStore.getState()
    store.setLoading(true, null)
    expect(useMoyaStore.getState().loading).toBe(true)
    expect(useMoyaStore.getState().loadError).toBeNull()

    store.setLoading(false, 'Fallo de prueba')
    expect(useMoyaStore.getState().loading).toBe(false)
    expect(useMoyaStore.getState().loadError).toBe('Fallo de prueba')

    store.clearLoadError()
    expect(useMoyaStore.getState().loadError).toBeNull()
  })

  it('setSelectedPart solo acepta piezas existentes y evita escrituras redundantes', () => {
    const store = useMoyaStore.getState()
    store.setSelectedPart('part-a')
    expect(useMoyaStore.getState().selectedPartId).toBeNull()

    store.setModel(demoModel())
    store.setSelectedPart('inexistente')
    expect(useMoyaStore.getState().selectedPartId).toBeNull()

    store.setSelectedPart('part-b')
    expect(useMoyaStore.getState().selectedPartId).toBe('part-b')

    const snapshot = useMoyaStore.getState()
    store.setSelectedPart('part-b')
    expect(useMoyaStore.getState()).toBe(snapshot)

    store.setModel(null)
    store.setSelectedPart('part-b')
    expect(useMoyaStore.getState().selectedPartId).toBeNull()
  })

  it('limita el factor de despiece y el modo de transformación', () => {
    const store = useMoyaStore.getState()
    store.setExplodeFactor(99)
    expect(useMoyaStore.getState().explodeFactor).toBe(2)
    store.setExplodeFactor(-3)
    expect(useMoyaStore.getState().explodeFactor).toBe(0)
    store.setExplodeFactor(Number.NaN)
    expect(useMoyaStore.getState().explodeFactor).toBe(0)

    store.setTransformMode('scale')
    expect(useMoyaStore.getState().transformMode).toBe('scale')

    store.setGestureAxis('y')
    expect(useMoyaStore.getState().gestureAxis).toBe('y')
  })

  it('normaliza y limita el estado de corte', () => {
    const store = useMoyaStore.getState()
    store.setClip({ normal: [0, 0, 0], offset: 98, gap: -4, enabled: true })
    let clip = useMoyaStore.getState().clip
    expect(clip.normal).toEqual([1, 0, 0])
    expect(clip.offset).toBe(2.5)
    expect(clip.gap).toBe(0)
    expect(clip.enabled).toBe(true)
    expect(clip.mode).toBe('2A')

    store.setClip({ normal: [3, 4, 0] })
    clip = useMoyaStore.getState().clip
    expect(clip.normal[0]).toBeCloseTo(0.6)
    expect(clip.normal[1]).toBeCloseTo(0.8)
    expect(clip.normal[2]).toBeCloseTo(0)
    // Los campos no incluidos en el patch se conservan.
    expect(clip.enabled).toBe(true)
    expect(clip.offset).toBe(2.5)

    store.setClip({ showHalfA: false, showHalfB: false, gap: 10 })
    clip = useMoyaStore.getState().clip
    expect(clip.showHalfA).toBe(false)
    expect(clip.showHalfB).toBe(false)
    expect(clip.gap).toBe(1.5)
  })

  it('actualiza la transformación de una pieza sin mutar el resto', () => {
    const store = useMoyaStore.getState()
    store.setModel(demoModel())
    const before = useMoyaStore.getState().model!
    const other = before.parts[0]!

    const transform: TransformState = {
      position: [1.5, -2, 0.25],
      rotation: [0.1, 0.2, 0.3],
      scale: [2, 2, 2]
    }
    store.updatePartTransform('part-b', transform)

    const after = useMoyaStore.getState().model!
    expect(after).not.toBe(before)
    expect(after.parts[1]!.transform).toEqual(transform)
    expect(after.parts[0]).toBe(other)

    const snapshot = useMoyaStore.getState()
    store.updatePartTransform('no-existe', transform)
    expect(useMoyaStore.getState().model).toBe(snapshot.model)
  })

  it('updateManyPartTransforms actualiza multiples piezas en lote e ignora ids inexistentes', () => {
    const store = useMoyaStore.getState()
    const transformA: TransformState = {
      position: [2, 3, 4],
      rotation: [0.1, 0.2, 0.3],
      scale: [1.5, 1.5, 1.5]
    }
    const transformB: TransformState = {
      position: [-1, 0.5, 2],
      rotation: [0.4, 0.5, 0.6],
      scale: [0.8, 0.9, 1.1]
    }

    // Sin modelo cargado ni entradas no debe lanzar ni mutar el estado.
    const emptySnapshot = useMoyaStore.getState()
    store.updateManyPartTransforms([{ id: 'part-a', transform: transformA }])
    expect(useMoyaStore.getState()).toBe(emptySnapshot)

    store.setModel(demoModel())
    const loadedSnapshot = useMoyaStore.getState()
    store.updateManyPartTransforms([])
    expect(useMoyaStore.getState().model).toBe(loadedSnapshot.model)

    store.updateManyPartTransforms([{ id: 'inexistente', transform: transformA }])
    expect(useMoyaStore.getState().model).toBe(loadedSnapshot.model)

    // Actualizacion en lote: una sola notificacion del store para multiples piezas.
    let notifications = 0
    const unsubscribe = useMoyaStore.subscribe(() => {
      notifications += 1
    })

    store.updateManyPartTransforms([
      { id: 'part-a', transform: transformA },
      { id: 'inexistente', transform: transformB },
      { id: 'part-b', transform: transformB }
    ])
    unsubscribe()

    expect(notifications).toBe(1)
    const after = useMoyaStore.getState().model!
    expect(after.parts[0]!.transform).toEqual(transformA)
    expect(after.parts[1]!.transform).toEqual(transformB)
    // Verifica que las tuplas fueron clonadas y no comparten referencia externa.
    expect(after.parts[0]!.transform.position).not.toBe(transformA.position)
  })

  it('actualiza visibilidad, opacidad y color con validación', () => {
    const store = useMoyaStore.getState()
    store.setModel(demoModel())

    store.updatePartState('part-a', { visible: false, opacity: 1.7, color: '#ABCDEF' })
    let part = useMoyaStore.getState().model!.parts[0]!
    expect(part.visible).toBe(false)
    expect(part.opacity).toBe(1)
    expect(part.color).toBe('#abcdef')

    store.updatePartState('part-a', { opacity: -0.4, color: 'rojo' })
    part = useMoyaStore.getState().model!.parts[0]!
    expect(part.opacity).toBe(0)
    expect(part.color).toBe('#abcdef')

    store.updatePartState('part-b', { opacity: Number.NaN })
    expect(useMoyaStore.getState().model!.parts[1]!.opacity).toBe(0.9)

    store.setAllPartsVisible(false)
    expect(useMoyaStore.getState().model!.parts.every((item) => !item.visible)).toBe(true)
    store.setAllPartsVisible(true)
    expect(useMoyaStore.getState().model!.parts.every((item) => item.visible)).toBe(true)
  })

  it('fusiona estadísticas del visor y sanea métricas del sistema', () => {
    const store = useMoyaStore.getState()
    store.setViewerStats({ fps: 58, triangles: 1200 })
    store.setViewerStats({ drawCalls: 8 })
    expect(useMoyaStore.getState().viewerStats).toMatchObject({
      fps: 58,
      triangles: 1200,
      drawCalls: 8,
      geometries: 0,
      textures: 0
    })

    store.setSystemMetrics({ ramMB: 420.5, cpuPercent: 17.2, processCount: 4 })
    expect(useMoyaStore.getState().systemMetrics).toEqual({
      ramMB: 420.5,
      cpuPercent: 17.2,
      processCount: 4
    })

    store.setSystemMetrics({ ramMB: Number.NaN, cpuPercent: Infinity, processCount: -1 })
    expect(useMoyaStore.getState().systemMetrics).toEqual({
      ramMB: 0,
      cpuPercent: 0,
      processCount: 0
    })
  })

  it('registra conectividad, último gesto y tick de recentrado de cámara', () => {
    const store = useMoyaStore.getState()
    store.setOnline(false, 123456)
    expect(useMoyaStore.getState().online).toBe(false)
    expect(useMoyaStore.getState().connectivityCheckedAt).toBe(123456)

    const gesture = {
      type: 'swipe_left' as const,
      handId: 'Right',
      timestamp: 99,
      confidence: 0.8,
      payload: { position: [0.4, 0.5] as [number, number], direction: 'left' as const }
    }
    store.setLastGesture(gesture)
    expect(useMoyaStore.getState().lastGesture).toEqual(gesture)
    store.setLastGesture(null)
    expect(useMoyaStore.getState().lastGesture).toBeNull()

    const before = useMoyaStore.getState().cameraResetTick
    store.requestCameraReset()
    store.requestCameraReset()
    expect(useMoyaStore.getState().cameraResetTick).toBe(before + 2)
  })

  it('requestReassemble ignora llamadas sin modelo y reinicia despiece e incrementa tick con modelo', () => {
    const store = useMoyaStore.getState()
    expect(useMoyaStore.getState().reassembleTick).toBe(0)

    // Sin modelo cargado no incrementa reassembleTick ni notifica suscriptores.
    const emptySnapshot = useMoyaStore.getState()
    store.requestReassemble()
    expect(useMoyaStore.getState()).toBe(emptySnapshot)
    expect(useMoyaStore.getState().reassembleTick).toBe(0)

    store.setModel(demoModel())
    store.setExplodeFactor(1.4)
    expect(useMoyaStore.getState().explodeFactor).toBeCloseTo(1.4)

    let notifications = 0
    const unsubscribe = useMoyaStore.subscribe(() => {
      notifications += 1
    })
    store.requestReassemble()
    unsubscribe()

    expect(notifications).toBe(1)
    expect(useMoyaStore.getState().explodeFactor).toBe(0)
    expect(useMoyaStore.getState().reassembleTick).toBe(1)
  })

  it('setGesturesLocked y setGestureTarget alternan el estado y aplican retorno temprano', () => {
    const store = useMoyaStore.getState()
    expect(store.gesturesLocked).toBe(false)
    expect(store.gestureTarget).toBe('part')

    const initialSnapshot = useMoyaStore.getState()
    store.setGesturesLocked(false)
    expect(useMoyaStore.getState()).toBe(initialSnapshot)
    store.setGestureTarget('part')
    expect(useMoyaStore.getState()).toBe(initialSnapshot)

    store.setGesturesLocked(true)
    expect(useMoyaStore.getState().gesturesLocked).toBe(true)
    const lockedSnapshot = useMoyaStore.getState()
    store.setGesturesLocked(true)
    expect(useMoyaStore.getState()).toBe(lockedSnapshot)

    store.setGestureTarget('model')
    expect(useMoyaStore.getState().gestureTarget).toBe('model')
    const modelSnapshot = useMoyaStore.getState()
    store.setGestureTarget('model')
    expect(useMoyaStore.getState()).toBe(modelSnapshot)

    store.setGesturesLocked(false)
    store.setGestureTarget('part')
    expect(useMoyaStore.getState().gesturesLocked).toBe(false)
    expect(useMoyaStore.getState().gestureTarget).toBe('part')
  })

  it('setGestureCutActive y setPreferredDelegate actualizan estado y resetean corte gestual al cerrar o desactivar clip', () => {
    const store = useMoyaStore.getState()
    expect(store.gestureCutActive).toBe(false)
    expect(store.preferredDelegate).toBe('GPU')

    // Retorno temprano cuando el valor no cambia.
    const initialSnapshot = useMoyaStore.getState()
    store.setGestureCutActive(false)
    expect(useMoyaStore.getState()).toBe(initialSnapshot)
    store.setPreferredDelegate('GPU')
    expect(useMoyaStore.getState()).toBe(initialSnapshot)

    store.setPreferredDelegate('CPU')
    expect(useMoyaStore.getState().preferredDelegate).toBe('CPU')

    store.setModel(demoModel())
    store.setClip({ enabled: true })
    store.setGestureCutActive(true)
    expect(useMoyaStore.getState().gestureCutActive).toBe(true)

    // Al desactivar clip.enabled, gestureCutActive se desactiva automáticamente.
    store.setClip({ enabled: false })
    expect(useMoyaStore.getState().gestureCutActive).toBe(false)

    // Al cerrar el modelo (setModel(null)), gestureCutActive también vuelve a false.
    store.setClip({ enabled: true })
    store.setGestureCutActive(true)
    store.setModel(null)
    expect(useMoyaStore.getState().gestureCutActive).toBe(false)
  })

  it('createInitialMoyaState devuelve un estado nuevo e independiente', () => {
    const a = createInitialMoyaState()
    const b = createInitialMoyaState()
    expect(a).not.toBe(b)
    expect(a.clip).not.toBe(b.clip)
    expect(a.clip.normal).not.toBe(b.clip.normal)
    expect(a.model).toBeNull()
  })
})
