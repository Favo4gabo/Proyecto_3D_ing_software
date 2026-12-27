import { describe, expect, it } from 'vitest'
import { makeHand } from './helpers/hand'
import { classifyHandPose } from '../src/renderer/src/vision/poseClassifier'

describe('classifyHandPose', () => {
  it.each([
    ['open', 'open_palm'],
    ['pinch', 'pinch'],
    ['point', 'index_point'],
    ['fist', 'fist'],
    ['cut-edge', 'cut_edge']
  ] as const)('clasifica la pose %s', (mode, expected) => {
    expect(classifyHandPose(makeHand({ mode })).pose).toBe(expected)
  })

  it('devuelve desconocido para landmarks inválidos', () => {
    const hand = makeHand()
    hand.landmarks[8] = { x: Number.NaN, y: 0 }
    expect(classifyHandPose(hand)).toMatchObject({ pose: 'unknown', confidence: 0 })
  })
})
