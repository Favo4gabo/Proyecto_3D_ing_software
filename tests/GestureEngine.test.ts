import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GESTURE_CONFIG,
  GestureEngine,
  type HandObservation
} from '../src/renderer/src/vision/GestureEngine'
import type { GestureEvent } from '../src/renderer/src/shared/types'
import { makeHand } from './helpers/hand'

function types(events: GestureEvent[]): string[] {
  return events.map((event) => event.type)
}

function firstOfType<T extends GestureEvent['type']>(
  events: GestureEvent[],
  type: T
): Extract<GestureEvent, { type: T }> | undefined {
  return events.find((event) => event.type === type) as
    | Extract<GestureEvent, { type: T }>
    | undefined
}

describe('GestureEngine — pinza', () => {
  it('emite pinch_start, pinch_move con delta espejado y pinch_end', () => {
    const engine = new GestureEngine()
    const start = engine.update([makeHand({ cx: 0.5, mode: 'pinch' })], 0)
    expect(types(start)).toEqual(['pinch_start'])
    const startEvent = start[0] as Extract<GestureEvent, { type: 'pinch_start' }>
    expect(startEvent.handId).toBe('Right')
    expect(startEvent.payload.position[0]).toBeCloseTo(1 - (0.5 - 0.12), 4)
    expect(startEvent.payload.position[1]).toBeCloseTo(0.3, 4)
    expect(startEvent.confidence).toBeCloseTo(0.95, 5)

    const move = engine.update([makeHand({ cx: 0.54, mode: 'pinch' })], 33)
    expect(types(move)).toEqual(['pinch_move'])
    const moveEvent = move[0] as Extract<GestureEvent, { type: 'pinch_move' }>
    expect(moveEvent.payload.delta[0]).toBeLessThan(0)
    expect(Math.abs(moveEvent.payload.delta[1])).toBeLessThan(1e-6)

    const end = engine.update([makeHand({ cx: 0.54, mode: 'open' })], 66)
    expect(types(end)).toEqual(['pinch_end'])
    expect(engine.getStatus().activeGestures).toEqual([])
  })

  it('aplica debounce de 400 ms al flanco de inicio sin bloquear el fin', () => {
    const engine = new GestureEngine()
    const t0 = engine.update([makeHand({ mode: 'pinch' })], 0)
    expect(types(t0)).toEqual(['pinch_start'])

    const t50 = engine.update([makeHand({ mode: 'open' })], 50)
    expect(types(t50)).toEqual(['pinch_end'])

    // Re-pinza antes del cooldown: no debe iniciar todavía.
    expect(engine.update([makeHand({ mode: 'pinch' })], 100)).toEqual([])
    expect(engine.update([makeHand({ mode: 'pinch' })], 250)).toEqual([])
    expect(engine.update([makeHand({ mode: 'pinch' })], 399)).toEqual([])

    // Al superar 400 ms desde el último pinch_start, el gesto sostenido inicia.
    const resumed = engine.update([makeHand({ mode: 'pinch' })], 400)
    expect(types(resumed)).toEqual(['pinch_start'])
  })

  it('emite pinch_end cuando la mano desaparece', () => {
    const engine = new GestureEngine()
    engine.update([makeHand({ mode: 'pinch' })], 0)
    const lost = engine.update([], 33)
    expect(types(lost)).toEqual(['pinch_end'])
    expect(engine.getStatus().handCount).toBe(0)
    expect(engine.update([], 66)).toEqual([])
  })

  it('mantiene pinzas independientes para dos manos', () => {
    const engine = new GestureEngine()
    const start = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.3, mode: 'pinch' }),
        makeHand({ id: 'Right', cx: 0.7, mode: 'open' })
      ],
      0
    )
    expect(types(start)).toEqual(['pinch_start'])
    expect(start[0]?.handId).toBe('Left')

    const swapped = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.3, mode: 'open' }),
        makeHand({ id: 'Right', cx: 0.7, mode: 'pinch' })
      ],
      33
    )
    const eventTypes = types(swapped)
    expect(eventTypes).toContain('pinch_end')
    expect(eventTypes).toContain('pinch_start')
  })
})

describe('GestureEngine — puño', () => {
  it('detecta puño, arrastre con palma y liberación', () => {
    const engine = new GestureEngine()
    const start = engine.update([makeHand({ cx: 0.5, mode: 'fist' })], 0)
    expect(types(start)).toEqual(['grab_start'])

    const move = engine.update([makeHand({ cx: 0.56, mode: 'fist' })], 33)
    expect(types(move)).toEqual(['grab_move'])
    const moveEvent = move[0] as Extract<GestureEvent, { type: 'grab_move' }>
    expect(moveEvent.payload.delta[0]).toBeLessThan(0)

    const end = engine.update([makeHand({ cx: 0.56, mode: 'open' })], 66)
    expect(types(end)).toEqual(['grab_end'])
  })

  it('no confunde un puño con una pinza', () => {
    const engine = new GestureEngine()
    const events = engine.update([makeHand({ mode: 'fist' })], 0)
    expect(types(events)).not.toContain('pinch_start')
    expect(types(events)).toContain('grab_start')
  })

  it('prioriza la pinza sobre el puño cuando ambas señales coexisten', () => {
    const engine = new GestureEngine()
    // Puño con pulgar tocando la punta del índice: cumple pinza y puño a la vez.
    const hand = makeHand({ mode: 'fist' })
    const indexTip = hand.landmarks[8]!
    hand.landmarks[4] = { x: indexTip.x + 0.02, y: indexTip.y, z: 0 }

    const events = engine.update([hand], 0)
    expect(types(events)).toContain('pinch_start')
    expect(types(events)).not.toContain('grab_start')
  })
})

describe('GestureEngine — swipe con palma abierta', () => {
  function runSwipe(
    frames: Array<{ cx?: number; cy?: number }>
  ): { engine: GestureEngine; all: GestureEvent[] } {
    const engine = new GestureEngine()
    const all: GestureEvent[] = []
    frames.forEach((frame, index) => {
      const hand = makeHand({
        cx: frame.cx ?? 0.5,
        cy: frame.cy ?? 0.55,
        mode: 'open'
      })
      all.push(...engine.update([hand], index * 33))
    })
    return { engine, all }
  }

  it('detecta swipe a la izquierda (en coordenadas de pantalla espejada) una sola vez', () => {
    const { all } = runSwipe([
      { cx: 0.3 },
      { cx: 0.36 },
      { cx: 0.42 },
      { cx: 0.48 },
      { cx: 0.54 }
    ])
    const swipes = all.filter((event) => event.type.startsWith('swipe_'))
    expect(swipes).toHaveLength(1)
    expect(swipes[0]?.type).toBe('swipe_left')
    expect((swipes[0] as Extract<GestureEvent, { type: 'swipe_left' }>).payload.direction).toBe('left')
  })

  it('detecta swipe a la derecha', () => {
    const { all } = runSwipe([{ cx: 0.7 }, { cx: 0.64 }, { cx: 0.58 }, { cx: 0.52 }])
    const swipes = all.filter((event) => event.type.startsWith('swipe_'))
    expect(swipes.map((event) => event.type)).toEqual(['swipe_right'])
  })

  it('detecta swipe vertical hacia arriba y hacia abajo', () => {
    const up = runSwipe([{ cy: 0.75 }, { cy: 0.69 }, { cy: 0.63 }, { cy: 0.57 }])
    expect(up.all.filter((event) => event.type.startsWith('swipe_')).map((event) => event.type)).toEqual([
      'swipe_up'
    ])

    const down = runSwipe([{ cy: 0.35 }, { cy: 0.41 }, { cy: 0.47 }, { cy: 0.53 }])
    expect(
      down.all.filter((event) => event.type.startsWith('swipe_')).map((event) => event.type)
    ).toEqual(['swipe_down'])
  })

  it('respeta el cooldown de swipe (450 ms) y no dispara con movimiento lento', () => {
    const engine = new GestureEngine()
    const all: GestureEvent[] = []
    // Primer swipe rápido entre 0 y 99 ms.
    const fast = [0.3, 0.36, 0.42, 0.48]
    fast.forEach((cx, index) => {
      all.push(...engine.update([makeHand({ cx, mode: 'open' })], index * 33))
    })
    // Giro inmediato en sentido contrario: el cooldown de 450 ms lo suprime.
    const reverse = [0.48, 0.42, 0.36, 0.3, 0.24]
    reverse.forEach((cx, index) => {
      all.push(...engine.update([makeHand({ cx, mode: 'open' })], 132 + index * 33))
    })
    const swipes = all.filter((event) => event.type.startsWith('swipe_'))
    expect(swipes).toHaveLength(1)

    // Movimiento lento (0.02 por frame ≈ 0.6/s) nunca alcanza el umbral.
    const slow = runSwipe([
      { cx: 0.3 },
      { cx: 0.32 },
      { cx: 0.34 },
      { cx: 0.36 },
      { cx: 0.38 },
      { cx: 0.4 },
      { cx: 0.42 }
    ])
    expect(slow.all.filter((event) => event.type.startsWith('swipe_'))).toHaveLength(0)
  })
})

describe('GestureEngine — escala a dos manos', () => {
  const both = (aCx: number, bCx: number, modeA: 'pinch' | 'open' = 'pinch', modeB: 'pinch' | 'open' = 'pinch'): HandObservation[] => [
    makeHand({ id: 'Left', cx: aCx, mode: modeA }),
    makeHand({ id: 'Right', cx: bCx, mode: modeB })
  ]

  it('inicia con dos pinzas simultáneas sin emitir pinch_start individuales', () => {
    const engine = new GestureEngine()
    const events = engine.update(both(0.32, 0.62), 0)
    expect(types(events)).toEqual(['two_hand_scale_start'])
    const start = firstOfType(events, 'two_hand_scale_start')!
    expect(start.payload.initialDistance).toBeGreaterThan(0.3)
    expect(engine.getStatus().scaling).toBe(true)
    expect(engine.getStatus().activeGestures).toContain('two_hand_scale')
  })

  it('emite dos_hand_scale_move con ratio > 1 al separar las manos y scale_end al soltar', () => {
    const engine = new GestureEngine()
    engine.update(both(0.32, 0.62), 0)
    const all: GestureEvent[] = []
    const steps = [
      [0.29, 0.65],
      [0.26, 0.68],
      [0.23, 0.71]
    ]
    steps.forEach(([a, b], index) => {
      all.push(...engine.update(both(a!, b!), 33 * (index + 1)))
    })
    const moves = all.filter(
      (event): event is Extract<GestureEvent, { type: 'two_hand_scale_move' }> =>
        event.type === 'two_hand_scale_move'
    )
    expect(moves.length).toBeGreaterThan(0)
    expect(Math.max(...moves.map((event) => event.payload.scale))).toBeGreaterThan(1.05)
    expect(all.some((event) => event.type === 'pinch_move' || event.type === 'pinch_start')).toBe(
      false
    )

    const release = engine.update(both(0.23, 0.71, 'pinch', 'open'), 200)
    const releaseTypes = types(release)
    expect(releaseTypes).toContain('two_hand_scale_end')
    expect(engine.getStatus().scaling).toBe(false)
    expect(releaseTypes).not.toContain('two_hand_scale_move')
  })

  it('cierra la pinza individual previa cuando entra en modo escala', () => {
    const engine = new GestureEngine()
    const first = engine.update([makeHand({ id: 'Left', cx: 0.3, mode: 'pinch' })], 0)
    expect(types(first)).toEqual(['pinch_start'])

    const second = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.3, mode: 'pinch' }),
        makeHand({ id: 'Right', cx: 0.7, mode: 'pinch' })
      ],
      33
    )
    const eventTypes = types(second)
    expect(eventTypes).toContain('pinch_end')
    expect(eventTypes).toContain('two_hand_scale_start')
    expect(eventTypes).not.toContain('pinch_start')
  })

  it('termina la escala si una mano desaparece', () => {
    const engine = new GestureEngine()
    engine.update(both(0.32, 0.62), 0)
    const events = engine.update([makeHand({ id: 'Left', cx: 0.32, mode: 'pinch' })], 33)
    expect(types(events)).toContain('two_hand_scale_end')
    expect(engine.getStatus().scaling).toBe(false)
  })

  it('no reinicia una pinza como gesto individual al terminar la escala de dos manos', () => {
    const engine = new GestureEngine()
    engine.update(both(0.32, 0.62), 0)
    const release = engine.update(both(0.32, 0.62, 'pinch', 'open'), 33)
    expect(types(release)).toContain('two_hand_scale_end')
    expect(types(release)).not.toContain('pinch_start')
    expect(types(engine.update([makeHand({ id: 'Left', cx: 0.32, mode: 'pinch' })], 66))).not.toContain('pinch_start')
  })
})

describe('GestureEngine - configuración y estado', () => {
  it('usa el debounce por defecto de 400 ms y swipe de 450 ms', () => {
    expect(DEFAULT_GESTURE_CONFIG.eventCooldownMs).toBe(400)
    expect(DEFAULT_GESTURE_CONFIG.swipeCooldownMs).toBe(450)
    expect(DEFAULT_GESTURE_CONFIG.pinchEnter).toBeLessThan(DEFAULT_GESTURE_CONFIG.pinchExit)
    expect(DEFAULT_GESTURE_CONFIG.grabEnter).toBeLessThan(DEFAULT_GESTURE_CONFIG.grabExit)
  })

  it('ignora observaciones inválidas o incompletas y reset limpia el estado', () => {
    const engine = new GestureEngine()
    const invalid: HandObservation = {
      handId: 'Bad',
      landmarks: [{ x: 0.5, y: 0.5 }],
      confidence: 0.9
    }
    expect(engine.update([invalid], 0)).toEqual([])
    engine.update([makeHand({ mode: 'pinch' })], 10)
    expect(engine.getStatus().handCount).toBe(1)
    engine.reset()
    expect(engine.getStatus()).toEqual({ handCount: 0, activeGestures: [], scaling: false })
    // Tras reset, un pinch puede iniciar de nuevo sin esperar cooldown.
    const restarted = engine.update([makeHand({ mode: 'pinch' })], 20)
    expect(types(restarted)).toEqual(['pinch_start'])
  })

  it('tolera landmarks con NaN sin lanzar errores', () => {
    const engine = new GestureEngine()
    const hand = makeHand({ mode: 'pinch' })
    hand.landmarks[8] = { x: Number.NaN, y: 0.2 }
    expect(engine.update([hand], 0)).toEqual([])
  })
})

describe('GestureEngine - gestos de práctica', () => {
  it('confirma apuntar solo tras una pose estable y termina al cambiar de pose', () => {
    const engine = new GestureEngine()
    expect(types(engine.update([makeHand({ mode: 'point' })], 0))).toEqual([])
    expect(types(engine.update([makeHand({ mode: 'point' })], 399))).toEqual([])
    expect(types(engine.update([makeHand({ mode: 'point' })], 400))).toContain('point_start')
    expect(types(engine.update([makeHand({ mode: 'open' })], 433))).toContain('point_end')
  })

  it('confirma el canto de corte con estabilidad y permite moverlo', () => {
    const engine = new GestureEngine()
    expect(types(engine.update([makeHand({ mode: 'cut-edge' })], 0))).toEqual([])
    const start = engine.update([makeHand({ mode: 'cut-edge' })], 400)
    expect(types(start)).toContain('cut_edge_start')
    const move = engine.update([makeHand({ mode: 'cut-edge', cx: 0.52 })], 433)
    expect(types(move)).toContain('cut_edge_move')
  })

  it('emite restablecer una sola vez al mantener palma abierta y quieta', () => {
    const engine = new GestureEngine()
    expect(types(engine.update([makeHand({ mode: 'open' })], 0))).not.toContain('reset_hold')
    expect(types(engine.update([makeHand({ mode: 'open' })], 1399))).not.toContain('reset_hold')
    expect(types(engine.update([makeHand({ mode: 'open' })], 1400))).toContain('reset_hold')
    expect(types(engine.update([makeHand({ mode: 'open' })], 1433))).not.toContain('reset_hold')
  })
})
