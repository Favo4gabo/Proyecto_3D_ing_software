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
    expect(state.modalAyuda).toBe(false)
    expect(state.modoPractica).toBe(false)
    expect(state.siluetaVisible).toBe('guia')
    expect(state.biometriaEstado).toBe('expandido')
    expect(state.camaraPausada).toBe(false)
    expect(state.modelSource).toBe('none')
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

  it('mantiene separadas la ayuda, práctica, visibilidad del monitor y pausa real de cámara', () => {
    const store = useMoyaStore.getState()
    store.setModalAyuda(true)
    store.setBiometriaEstado('cerrado')
    store.setCamaraPausada(false)
    expect(useMoyaStore.getState().modalAyuda).toBe(true)
    expect(useMoyaStore.getState().biometriaEstado).toBe('cerrado')
    expect(useMoyaStore.getState().camaraPausada).toBe(false)

    store.setModoPractica(true)
    expect(useMoyaStore.getState().modoPractica).toBe(true)
    expect(useMoyaStore.getState().modalAyuda).toBe(false)
    expect(useMoyaStore.getState().pasoGesto).toBe('apuntar')
    expect(useMoyaStore.getState().biometriaEstado).toBe('expandido')

    store.setSiluetaVisible('esqueleto')
    store.setCamaraPausada(true)
    store.setModelSource('user')
    expect(useMoyaStore.getState().siluetaVisible).toBe('esqueleto')
    expect(useMoyaStore.getState().camaraPausada).toBe(true)
    expect(useMoyaStore.getState().modelSource).toBe('user')
    expect(useMoyaStore.getState().modoPractica).toBe(false)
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
