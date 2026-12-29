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
    expect(types(end)).toContain('pinch_end')
    expect(engine.getStatus().activeGestures).toEqual([])
  })

  it('aplica debounce de 400 ms al flanco de inicio sin bloquear el fin', () => {
    const engine = new GestureEngine()
    const t0 = engine.update([makeHand({ mode: 'pinch' })], 0)
    expect(types(t0)).toEqual(['pinch_start'])

    const t50 = engine.update([makeHand({ mode: 'open' })], 50)
    expect(types(t50)).toContain('pinch_end')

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
    expect(types(start)).toContain('pinch_start')
    expect(firstOfType(start, 'pinch_start')?.handId).toBe('Left')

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
    expect(types(end)).toContain('grab_end')
  })

  it('no confunde un puño con una pinza', () => {
    const engine = new GestureEngine()
    const events = engine.update([makeHand({ mode: 'fist' })], 0)
    expect(types(events)).not.toContain('pinch_start')
    expect(types(events)).toContain('grab_start')
  })

  it('prioriza el puño sobre la pinza cuando el pulgar toca el índice en mano cerrada', () => {
    const engine = new GestureEngine()
    // Puño con pulgar tocando la punta del índice: puño tiene prioridad absoluta.
    const hand = makeHand({ mode: 'fist' })
    const indexTip = hand.landmarks[8]!
    hand.landmarks[4] = { x: indexTip.x + 0.02, y: indexTip.y, z: 0 }

    const events = engine.update([hand], 0)
    expect(types(events)).toContain('grab_start')
    expect(types(events)).not.toContain('pinch_start')
  })

  it('emite grab_start, grab_move y grab_end independientes para dos puños simultáneos', () => {
    const engine = new GestureEngine()
    const start = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.3, cy: 0.5, mode: 'fist' }),
        makeHand({ id: 'Right', cx: 0.7, cy: 0.5, mode: 'fist' })
      ],
      0
    )
    const starts = start.filter((event) => event.type === 'grab_start')
    expect(starts).toHaveLength(2)
    expect(starts.map((event) => event.handId).sort()).toEqual(['Left', 'Right'])

    const move = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.25, cy: 0.5, mode: 'fist' }),
        makeHand({ id: 'Right', cx: 0.75, cy: 0.5, mode: 'fist' })
      ],
      33
    )
    const moves = move.filter((event) => event.type === 'grab_move')
    expect(moves).toHaveLength(2)
    expect(moves.map((event) => event.handId).sort()).toEqual(['Left', 'Right'])

    const releaseOne = engine.update(
      [
        makeHand({ id: 'Left', cx: 0.25, cy: 0.5, mode: 'open' }),
        makeHand({ id: 'Right', cx: 0.76, cy: 0.5, mode: 'fist' })
      ],
      66
    )
    expect(releaseOne.some((event) => event.type === 'grab_end' && event.handId === 'Left')).toBe(
      true
    )
    expect(releaseOne.some((event) => event.type === 'grab_move' && event.handId === 'Right')).toBe(
      true
    )
  })
})

describe('GestureEngine — corte gestual (señal de paz y cuchilla)', () => {
  it('dispara peace_hold solo tras sostener la señal de paz >= 500 ms y respeta cooldown', () => {
    const engine = new GestureEngine()

    // Sostener menos de 500 ms y soltar no debe emitir peace_hold.
    expect(types(engine.update([makeHand({ mode: 'peace' })], 0))).not.toContain('peace_hold')
    expect(types(engine.update([makeHand({ mode: 'peace' })], 450))).not.toContain('peace_hold')
    expect(types(engine.update([makeHand({ mode: 'open' })], 480))).not.toContain('peace_hold')

    // Sostener >= 500 ms dispara una sola vez.
    expect(types(engine.update([makeHand({ mode: 'peace' })], 600))).not.toContain('peace_hold')
    expect(types(engine.update([makeHand({ mode: 'peace' })], 1050))).not.toContain('peace_hold')
    const triggered = engine.update([makeHand({ mode: 'peace' })], 1100)
    expect(types(triggered)).toEqual(['peace_hold'])

    // Mantener la pose sin soltar no vuelve a disparar.
    expect(types(engine.update([makeHand({ mode: 'peace' })], 1700))).not.toContain('peace_hold')

    // Soltar y reintentar antes de cumplir el cooldown de 900 ms tampoco dispara.
    engine.update([makeHand({ mode: 'open' })], 1750)
    engine.update([makeHand({ mode: 'peace' })], 1780)
    expect(types(engine.update([makeHand({ mode: 'peace' })], 1950))).not.toContain('peace_hold')

    // Superado el cooldown (1100 + 900 = 2000) y 500 ms sostenidos vuelve a disparar.
    expect(types(engine.update([makeHand({ mode: 'peace' })], 2300))).toEqual(['peace_hold'])
  })

  it('emite blade_move con ángulo válido cuando la palma abierta se inclina y entrega resúmenes de punteros', () => {
    const engine = new GestureEngine()
    const first = engine.update([makeHand({ id: 'Right', mode: 'open', tiltRad: 0 })], 0)
    const blade1 = firstOfType(first, 'blade_move')
    expect(blade1).toBeDefined()
    expect(Number.isFinite(blade1!.payload.angleRad)).toBe(true)

    const second = engine.update([makeHand({ id: 'Right', mode: 'open', tiltRad: 0.45 })], 33)
    const blade2 = firstOfType(second, 'blade_move')
    expect(blade2).toBeDefined()
    expect(Math.abs(blade2!.payload.angleRad - blade1!.payload.angleRad)).toBeGreaterThan(0.05)

    const summaries = engine.getHandPointerSummaries()
    expect(summaries).toHaveLength(1)
    expect(summaries[0]?.handId).toBe('Right')
    expect(summaries[0]?.mode).toBe('blade')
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
      { cx: 0.2 },
      { cx: 0.3 },
      { cx: 0.4 },
      { cx: 0.5 },
      { cx: 0.6 }
    ])
    const swipes = all.filter((event) => event.type.startsWith('swipe_'))
    expect(swipes).toHaveLength(1)
    expect(swipes[0]?.type).toBe('swipe_left')
    expect((swipes[0] as Extract<GestureEvent, { type: 'swipe_left' }>).payload.direction).toBe('left')
  })

  it('detecta swipe a la derecha', () => {
    const { all } = runSwipe([{ cx: 0.8 }, { cx: 0.7 }, { cx: 0.6 }, { cx: 0.5 }])
    const swipes = all.filter((event) => event.type.startsWith('swipe_'))
    expect(swipes.map((event) => event.type)).toEqual(['swipe_right'])
  })

  it('detecta swipe vertical hacia arriba y hacia abajo', () => {
    const up = runSwipe([{ cy: 0.8 }, { cy: 0.72 }, { cy: 0.64 }, { cy: 0.56 }])
    expect(up.all.filter((event) => event.type.startsWith('swipe_')).map((event) => event.type)).toEqual([
      'swipe_up'
    ])

    const down = runSwipe([{ cy: 0.3 }, { cy: 0.38 }, { cy: 0.46 }, { cy: 0.54 }])
    expect(
      down.all.filter((event) => event.type.startsWith('swipe_')).map((event) => event.type)
    ).toEqual(['swipe_down'])
  })

  it('respeta el cooldown de swipe (450 ms) y no dispara con movimiento lento', () => {
    const engine = new GestureEngine()
    const all: GestureEvent[] = []
    // Primer swipe rápido entre 0 y 99 ms.
    const fast = [0.2, 0.3, 0.4, 0.5]
    fast.forEach((cx, index) => {
      all.push(...engine.update([makeHand({ cx, mode: 'open' })], index * 33))
    })
    // Giro inmediato en sentido contrario: el cooldown de 450 ms lo suprime.
    const reverse = [0.5, 0.4, 0.3, 0.2, 0.1]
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
})

describe('GestureEngine — configuración y estado', () => {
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

  it('filtra manos lejanas por debajo de minHandScale sin afectar una mano cercana en el mismo frame', () => {
    const engine = new GestureEngine()
    const baseDistant = makeHand({ id: 'Left', cx: 0.2, cy: 0.4, mode: 'pinch' })
    const distant: HandObservation = {
      ...baseDistant,
      // Reduce la escala de 0.25 a 0.03 (< minHandScale = 0.06) simulando alguien al fondo.
      landmarks: baseDistant.landmarks.map((point) => ({
        x: 0.2 + (point.x - 0.2) * 0.12,
        y: 0.4 + (point.y - 0.4) * 0.12,
        z: point.z
      }))
    }

    const onlyDistant = engine.update([distant], 0)
    expect(onlyDistant).toEqual([])
    expect(engine.getStatus().handCount).toBe(0)

    const near = makeHand({ id: 'Right', cx: 0.55, cy: 0.55, mode: 'pinch' })
    const mixed = engine.update([distant, near], 33)
    expect(types(mixed)).toEqual(['pinch_start'])
    expect(mixed[0]?.handId).toBe('Right')
    expect(engine.getStatus().handCount).toBe(1)
  })
})
