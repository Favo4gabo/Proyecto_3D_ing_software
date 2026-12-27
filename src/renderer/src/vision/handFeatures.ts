import type { Vec2 } from '../shared/types'
import type { HandObservation, LandmarkPoint } from './GestureEngine'

const WRIST = 0
const THUMB_TIP = 4
const INDEX_TIP = 8
const MIDDLE_MCP = 9
const FINGER_TIPS = [8, 12, 16, 20] as const
const FINGER_POINTS = [
  [8, 6],
  [12, 10],
  [16, 14],
  [20, 18]
] as const

function distance(a: LandmarkPoint, b: LandmarkPoint, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y)
}

export interface HandFeatures {
  handScale: number
  pinchRatio: number
  extendedFingers: number[]
  extendedCount: number
  maxFingerSpread: number
  pinch: boolean
  openPalm: boolean
  indexPoint: boolean
  cutEdge: boolean
  fist: boolean
  palmPosition: Vec2
  indexPosition: Vec2
  pinchPosition: Vec2
}

/** Métricas puras compartidas por el motor y el tutorial/práctica. */
export function getHandFeatures(
  observation: HandObservation,
  aspect = 640 / 480
): HandFeatures | null {
  const points = observation.landmarks
  if (points.length < 21 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return null
  }

  const wrist = points[WRIST]!
  const handScale = distance(wrist, points[MIDDLE_MCP]!, aspect)
  if (!Number.isFinite(handScale) || handScale < 1e-4) return null

  const pinchRatio = distance(points[THUMB_TIP]!, points[INDEX_TIP]!, aspect) / handScale
  const extendedFingers: number[] = []
  for (const [tipIndex, pipIndex] of FINGER_POINTS) {
    const tipDistance = distance(points[tipIndex]!, wrist, aspect)
    const pipDistance = distance(points[pipIndex]!, wrist, aspect)
    if (tipDistance > pipDistance * 1.1 + 0.002) extendedFingers.push(tipIndex)
  }

  let maxFingerSpread = 0
  for (let index = 0; index < FINGER_TIPS.length - 1; index += 1) {
    const left = points[FINGER_TIPS[index]!]!
    const right = points[FINGER_TIPS[index + 1]!]!
    maxFingerSpread = Math.max(maxFingerSpread, Math.abs(left.x - right.x) * aspect)
  }
  maxFingerSpread /= handScale

  const pinch = pinchRatio <= 0.32
  const indexExtended = extendedFingers.includes(8)
  const otherExtended = extendedFingers.filter((index) => index !== 8).length
  const indexPoint = indexExtended && otherExtended <= 1 && !pinch
  const cutEdge = extendedFingers.length >= 3 && maxFingerSpread <= 0.3 && !pinch
  const openPalm = extendedFingers.length >= 4 && !pinch && !cutEdge
  const palmPosition: Vec2 = [
    1 - (points[0]!.x + points[5]!.x + points[9]!.x + points[13]!.x + points[17]!.x) / 5,
    (points[0]!.y + points[5]!.y + points[9]!.y + points[13]!.y + points[17]!.y) / 5
  ]

  return {
    handScale,
    pinchRatio,
    extendedFingers,
    extendedCount: extendedFingers.length,
    maxFingerSpread,
    pinch,
    openPalm,
    indexPoint,
    cutEdge,
    fist: extendedFingers.length <= 1 && !pinch && !indexPoint,
    palmPosition,
    indexPosition: [1 - points[INDEX_TIP]!.x, points[INDEX_TIP]!.y],
    pinchPosition: [
      1 - (points[THUMB_TIP]!.x + points[INDEX_TIP]!.x) / 2,
      (points[THUMB_TIP]!.y + points[INDEX_TIP]!.y) / 2
    ]
  }
}
