import type { GestureEvent, GestureTutorialStep, TransformMode, Vec2 } from '../shared/types'
import type { HandObservation } from '../vision/GestureEngine'
import { classifyHandPose } from '../vision/poseClassifier'
import { PRACTICE_CONFIRM_MS } from './practiceSteps'

export interface PracticeFrame {
  hands: HandObservation[]
  events: GestureEvent[]
  timestamp: number
}

export interface PracticeSnapshot {
  progress: number
  completed: boolean
}

const EMPTY_SNAPSHOT: PracticeSnapshot = { progress: 0, completed: false }
const MOVEMENT_THRESHOLD = 0.035

function magnitude(delta: Vec2): number {
  return Math.hypot(delta[0], delta[1])
}

/** Valida un paso y publica el progreso sin depender del DOM, React o Three.js. */
export class PracticeEngine {
  private step: GestureTutorialStep | null = null
  private stableSince: number | null = null
  private movementReady = false
  private previousPosition: Vec2 | null = null
  private snapshot: PracticeSnapshot = { ...EMPTY_SNAPSHOT }

  reset(step: GestureTutorialStep | null = null): PracticeSnapshot {
    this.step = step
    this.stableSince = null
    this.movementReady = false
    this.previousPosition = null
    this.snapshot = { ...EMPTY_SNAPSHOT }
    return this.getSnapshot()
  }

  getSnapshot(): PracticeSnapshot {
    return { ...this.snapshot }
  }

  update(
    step: GestureTutorialStep,
    frame: PracticeFrame,
    transformMode: TransformMode
  ): PracticeSnapshot {
    if (this.step !== step) this.reset(step)
    if (this.snapshot.completed) return this.getSnapshot()

    const poses = frame.hands.map((hand) => classifyHandPose(hand))
    const has = (pose: string): boolean => poses.some((item) => item.pose === pose)
    const pinchHand = poses.find((item) => item.pose === 'pinch')
    const cutHand = poses.find((item) => item.pose === 'cut_edge')

    let satisfied = false
    switch (step) {
      case 'apuntar':
        satisfied = has('index_point')
        break
      case 'pinza':
      case 'rotar': {
        const pinchMove = frame.events.find(
          (event): event is Extract<GestureEvent, { type: 'pinch_move' }> =>
            event.type === 'pinch_move' && magnitude(event.payload.delta) > 0.006
        )
        const position = pinchHand?.position ?? null
        if (position && this.previousPosition && magnitude([
          position[0] - this.previousPosition[0],
          position[1] - this.previousPosition[1]
        ]) >= MOVEMENT_THRESHOLD) this.movementReady = true
        if (position) this.previousPosition = [...position] as Vec2
        else {
          this.previousPosition = null
          this.movementReady = false
        }
        if (pinchMove) this.movementReady = true
        satisfied = Boolean(pinchHand) && this.movementReady && (step !== 'rotar' || transformMode === 'rotate')
        break
      }
      case 'despiece':
        if (frame.events.some((event) => event.type === 'swipe_up' || event.type === 'swipe_down')) {
          this.movementReady = true
        }
        satisfied = this.movementReady
        break
      case 'corte': {
        const cutMove = frame.events.find(
          (event): event is Extract<GestureEvent, { type: 'cut_edge_move' }> =>
            event.type === 'cut_edge_move' && magnitude(event.payload.delta) > 0.006
        )
        if (cutMove) this.movementReady = true
        if (!cutHand) {
          this.previousPosition = null
          this.movementReady = false
        }
        satisfied = Boolean(cutHand) && this.movementReady
        break
      }
      case 'restablecer':
        if (frame.events.some((event) => event.type === 'reset_hold')) this.movementReady = true
        satisfied = this.movementReady
        break
    }

    if (!satisfied) {
      this.stableSince = null
      this.snapshot = { ...EMPTY_SNAPSHOT }
      return this.getSnapshot()
    }

    this.stableSince ??= frame.timestamp
    const elapsed = Math.max(0, frame.timestamp - this.stableSince)
    const progress = Math.min(1, elapsed / PRACTICE_CONFIRM_MS)
    this.snapshot = { progress, completed: progress >= 1 }
    return this.getSnapshot()
  }
}
