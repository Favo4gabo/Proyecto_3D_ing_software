import { describe, expect, it } from 'vitest'
import type { GestureEvent } from '../src/renderer/src/shared/types'
import { PracticeEngine } from '../src/renderer/src/practice/PracticeEngine'
import { makeHand } from './helpers/hand'

function event(type: GestureEvent['type']): GestureEvent {
  const base = { handId: 'Right', timestamp: 0, confidence: 0.95 }
  switch (type) {
    case 'pinch_move':
    case 'cut_edge_move':
    case 'point_move':
    case 'grab_move':
      return { ...base, type, payload: { position: [0.5, 0.5], delta: [0.02, 0] } } as GestureEvent
    case 'swipe_up':
    case 'swipe_down':
    case 'swipe_left':
    case 'swipe_right':
      return { ...base, type, payload: { position: [0.5, 0.5], direction: type.slice(6) as 'up' | 'down' | 'left' | 'right' } } as GestureEvent
    case 'reset_hold':
    case 'point_start':
    case 'point_end':
    case 'cut_edge_start':
    case 'cut_edge_end':
    case 'pinch_start':
    case 'pinch_end':
    case 'grab_start':
    case 'grab_end':
      return { ...base, type, payload: { position: [0.5, 0.5] } } as GestureEvent
    case 'two_hand_scale_start':
      return { ...base, type, payload: { center: [0.5, 0.5], initialDistance: 0.3 } }
    case 'two_hand_scale_move':
      return { ...base, type, payload: { center: [0.5, 0.5], scale: 1.1 } }
    case 'two_hand_scale_end':
      return { ...base, type, payload: { center: [0.5, 0.5] } }
  }
}

describe('PracticeEngine', () => {
  it('confirma una pose sostenida tras 420 ms y reinicia progreso si se pierde', () => {
    const engine = new PracticeEngine()
    expect(engine.update('apuntar', { hands: [makeHand({ mode: 'point' })], events: [], timestamp: 0 }, 'translate').progress).toBe(0)
    expect(engine.update('apuntar', { hands: [], events: [], timestamp: 200 }, 'translate')).toEqual({ progress: 0, completed: false })
    expect(engine.update('apuntar', { hands: [makeHand({ mode: 'point' })], events: [], timestamp: 500 }, 'translate').progress).toBe(0)
    expect(engine.update('apuntar', { hands: [makeHand({ mode: 'point' })], events: [], timestamp: 920 }, 'translate')).toEqual({ progress: 1, completed: true })
  })

  it('requiere movimiento de pinza y modo Rotar para completar la rotación', () => {
    const engine = new PracticeEngine()
    const frame = { hands: [makeHand({ mode: 'pinch' })], events: [event('pinch_move')], timestamp: 0 }
    expect(engine.update('rotar', frame, 'translate').completed).toBe(false)
    expect(engine.update('rotar', { ...frame, timestamp: 50 }, 'rotate').progress).toBe(0)
    expect(engine.update('rotar', { ...frame, timestamp: 470 }, 'rotate')).toEqual({ progress: 1, completed: true })
  })

  it('acepta swipe, canto de corte y mantenimiento de restablecer como acciones prácticas', () => {
    const explode = new PracticeEngine()
    explode.update('despiece', { hands: [], events: [event('swipe_up')], timestamp: 10 }, 'translate')
    expect(explode.update('despiece', { hands: [], events: [], timestamp: 430 }, 'translate').completed).toBe(true)

    const cut = new PracticeEngine()
    cut.update('corte', { hands: [makeHand({ mode: 'cut-edge' })], events: [event('cut_edge_move')], timestamp: 10 }, 'translate')
    expect(cut.update('corte', { hands: [makeHand({ mode: 'cut-edge' })], events: [], timestamp: 430 }, 'translate').completed).toBe(true)

    const reset = new PracticeEngine()
    reset.update('restablecer', { hands: [], events: [event('reset_hold')], timestamp: 10 }, 'translate')
    expect(reset.update('restablecer', { hands: [], events: [], timestamp: 430 }, 'translate').completed).toBe(true)
  })
})
