import type { Vec2 } from '../shared/types'
import type { HandObservation } from './GestureEngine'
import { getHandFeatures } from './handFeatures'

export type HandPose = 'open_palm' | 'pinch' | 'index_point' | 'fist' | 'cut_edge' | 'unknown'

export interface ClassifiedHandPose {
  handId: string
  pose: HandPose
  position: Vec2
  confidence: number
}

/** Clasificación ligera offline; no usa modelos adicionales ni servicios de red. */
export function classifyHandPose(hand: HandObservation): ClassifiedHandPose {
  const features = getHandFeatures(hand)
  if (!features) {
    return { handId: hand.handId, pose: 'unknown', position: [0.5, 0.5], confidence: 0 }
  }

  let pose: HandPose = 'unknown'
  if (features.pinch) pose = 'pinch'
  else if (features.indexPoint) pose = 'index_point'
  else if (features.cutEdge) pose = 'cut_edge'
  else if (features.openPalm) pose = 'open_palm'
  else if (features.fist) pose = 'fist'

  return {
    handId: hand.handId,
    pose,
    position: features.palmPosition,
    confidence: Number.isFinite(hand.confidence) ? Math.max(0, Math.min(1, hand.confidence)) : 0
  }
}

export function hasPose(hands: HandObservation[], pose: HandPose): boolean {
  return hands.some((hand) => classifyHandPose(hand).pose === pose)
}
