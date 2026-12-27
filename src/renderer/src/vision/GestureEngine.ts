import {
  GESTURE_TIMING,
  type GestureEvent,
  type GestureStatus,
  type GestureType,
  type SwipeDirection,
  type Vec2
} from '../shared/types'
import { Vec2OneEuroFilter, VEC2_ONE_EURO_CONFIG } from './OneEuroFilter'
import { getHandFeatures } from './handFeatures'

/* -------------------------------------------------------------------------- */
/*  Entradas (landmarks normalizados de MediaPipe)                            */
/* -------------------------------------------------------------------------- */

export interface LandmarkPoint {
  x: number
  y: number
  z?: number
}

export interface HandObservation {
  /** Identificador estable ("Left", "Right", "Left#2"...). */
  handId: string
  handedness?: string | null
  landmarks: LandmarkPoint[]
  /** 0..1 */
  confidence: number
  timestamp?: number
}

export interface GestureEngineConfig {
  /** Distancia pulgar-índice / tamaño de mano para ENTRAR en pinza. */
  pinchEnter: number
  /** Distancia para SALIR de pinza (histéresis). */
  pinchExit: number
  /** Dedos extendidos máximos para considerar puño. */
  grabEnter: number
  /** Dedos extendidos para salir del puño (histéresis). */
  grabExit: number
  /** Dedos extendidos mínimos para palma abierta. */
  openPalmMin: number
  /** Relación de aspecto del frame de cámara (ancho / alto) para distancias métricas. */
  aspect: number
  eventCooldownMs: number
  swipeCooldownMs: number
  swipeThresholdX: number
  swipeThresholdY: number
  swipeMinSpanMs: number
  swipeHistoryMs: number
}

export const DEFAULT_GESTURE_CONFIG: GestureEngineConfig = {
  pinchEnter: 0.32,
  pinchExit: 0.44,
  grabEnter: 1,
  grabExit: 3,
  openPalmMin: 4,
  aspect: 640 / 480,
  eventCooldownMs: GESTURE_TIMING.eventCooldownMs,
  swipeCooldownMs: GESTURE_TIMING.swipeCooldownMs,
  swipeThresholdX: 0.17,
  swipeThresholdY: 0.15,
  swipeMinSpanMs: 70,
  swipeHistoryMs: 260
}

const LANDMARK_COUNT = 21

interface HandRuntime {
  pinchFilter: Vec2OneEuroFilter
  palmFilter: Vec2OneEuroFilter
  pointFilter: Vec2OneEuroFilter
  pinchLatched: boolean
  grabLatched: boolean
  pinchActive: boolean
  grabActive: boolean
  pinchSuppressedUntilRelease: boolean
  pointActive: boolean
  cutEdgeActive: boolean
  pointSince: number | null
  cutEdgeSince: number | null
  openPalmSince: number | null
  openPalmAnchor: Vec2 | null
  resetEmitted: boolean
  lastPinchPos: Vec2
  lastGrabPos: Vec2
  lastPointPos: Vec2
  lastCutEdgePos: Vec2
  lastSeen: number
  swipeSamples: Array<{ t: number; x: number; y: number }>
}

interface FrameFeatures {
  handId: string
  confidence: number
  pinching: boolean
  grabbing: boolean
  openPalm: boolean
  pointing: boolean
  cutEdge: boolean
  resetReady: boolean
  pinchPos: Vec2
  palmPos: Vec2
  pointPos: Vec2
  swipe: { direction: SwipeDirection; position: Vec2 } | null
}

interface ScaleState {
  active: boolean
  previousDistance: number
  lastCenter: Vec2
  lastHandIds: string
  lastConfidence: number
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function makeEvent<T extends GestureType>(
  type: T,
  handId: string,
  timestamp: number,
  confidence: number,
  payload: Extract<GestureEvent, { type: T }>['payload']
): GestureEvent {
  return { type, handId, timestamp, confidence, payload } as GestureEvent
}

function createHandRuntime(): HandRuntime {
  return {
    pinchFilter: new Vec2OneEuroFilter(VEC2_ONE_EURO_CONFIG),
    palmFilter: new Vec2OneEuroFilter(VEC2_ONE_EURO_CONFIG),
    pointFilter: new Vec2OneEuroFilter(VEC2_ONE_EURO_CONFIG),
    pinchLatched: false,
    grabLatched: false,
    pinchActive: false,
    grabActive: false,
    pinchSuppressedUntilRelease: false,
    pointActive: false,
    cutEdgeActive: false,
    pointSince: null,
    cutEdgeSince: null,
    openPalmSince: null,
    openPalmAnchor: null,
    resetEmitted: false,
    lastPinchPos: [0.5, 0.5],
    lastGrabPos: [0.5, 0.5],
    lastPointPos: [0.5, 0.5],
    lastCutEdgePos: [0.5, 0.5],
    lastSeen: 0,
    swipeSamples: []
  }
}

/**
 * Motor de gestos puro y determinista (sin DOM, sin MediaPipe).
 *
 * Entrada: landmarks normalizados de 0..2 manos por frame (coordenadas de cámara).
 * Salida: eventos `GestureEvent` con:
 *  - Pinza (pulgar + índice): `pinch_start` / `pinch_move` / `pinch_end`
 *    (arrastrar pieza, u orbitar si no hay pieza bajo el gesto).
 *  - Puño: `grab_start` / `grab_move` / `grab_end` (desplazar pieza seleccionada).
 *  - Palma abierta con deslizamiento rápido: `swipe_left|right|up|down`.
 *  - Pinza simultánea con ambas manos: `two_hand_scale_start|move|end`.
 *
 * Todas las coordenadas de salida están espejadas en X (`1 - x`) para coincidir
 * con la vista previa tipo espejo y con la pantalla del visor.
 *
 * Los flancos discretos (inicios, swipes y escala) tienen debounce configurable
 * de 400 ms (swipes 450 ms) para evitar disparos múltiples por ruido.
 */
export class GestureEngine {
  private readonly config: GestureEngineConfig
  private readonly hands = new Map<string, HandRuntime>()
  private readonly lastDiscreteAt = new Map<string, number>()
  private readonly scale: ScaleState = {
    active: false,
    previousDistance: 0,
    lastCenter: [0.5, 0.5],
    lastHandIds: 'both',
    lastConfidence: 0
  }
  private status: GestureStatus = { handCount: 0, activeGestures: [], scaling: false }

  constructor(config: Partial<GestureEngineConfig> = {}) {
    this.config = { ...DEFAULT_GESTURE_CONFIG, ...config }
  }

  reset(): void {
    this.hands.clear()
    this.lastDiscreteAt.clear()
    this.scale.active = false
    this.scale.previousDistance = 0
    this.scale.lastCenter = [0.5, 0.5]
    this.status = { handCount: 0, activeGestures: [], scaling: false }
  }

  getStatus(): GestureStatus {
    return {
      handCount: this.status.handCount,
      activeGestures: [...this.status.activeGestures],
      scaling: this.status.scaling
    }
  }

  /** Procesa un frame completo. `timestamp` en milisegundos (performance.now()). */
  update(observations: HandObservation[], timestamp: number): GestureEvent[] {
    const now = Number.isFinite(timestamp) ? timestamp : 0
    const events: GestureEvent[] = []
    const frames = new Map<string, FrameFeatures>()

    for (const observation of observations) {
      if (!observation || frames.has(observation.handId)) continue
      const landmarks = observation.landmarks
      if (!landmarks || landmarks.length < LANDMARK_COUNT) continue
      if (landmarks.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) continue

      const features = this.computeFeatures(observation, now)
      if (features) {
        frames.set(observation.handId, features)
      }
    }

    // Orden estable por identificador para que la salida no dependa del orden de detección.
    const orderedFrames = [...frames.values()].sort((a, b) => a.handId.localeCompare(b.handId))
    const pinchingFrames = orderedFrames.filter((frame) => frame.pinching)
    let suppressPinchIds: Set<string> | null = null
    let suppressAllSingle = false

    /* ----------------------------- Escala 2 manos ---------------------------- */
    if (!this.scale.active && pinchingFrames.length >= 2) {
      const a = pinchingFrames[0]!
      const b = pinchingFrames[1]!
      const distance = this.distanceBetween(a.pinchPos, b.pinchPos)
      const center = this.centerBetween(a.pinchPos, b.pinchPos)
      const ids = this.pairIds(a.handId, b.handId)
      const confidence = Math.min(a.confidence, b.confidence)

      // Cierra cualquier pinza individual activa antes de entrar en modo escala.
      for (const frame of pinchingFrames) {
        const runtime = this.hands.get(frame.handId)
        if (runtime?.pinchActive) {
          events.push(
            makeEvent('pinch_end', frame.handId, now, frame.confidence, {
              position: [...runtime.lastPinchPos] as Vec2
            })
          )
          runtime.pinchActive = false
        }
        if (runtime) runtime.pinchSuppressedUntilRelease = true
      }

      this.scale.active = true
      this.scale.previousDistance = distance
      this.scale.lastCenter = center
      this.scale.lastHandIds = ids
      this.scale.lastConfidence = confidence

      if (this.canEmit('global:scale_start', now, this.config.eventCooldownMs)) {
        events.push(
          makeEvent('two_hand_scale_start', ids, now, confidence, {
            center,
            initialDistance: distance
          })
        )
      }

      suppressPinchIds = new Set(pinchingFrames.map((frame) => frame.handId))
      suppressAllSingle = true
    } else if (this.scale.active) {
      if (pinchingFrames.length >= 2) {
        const a = pinchingFrames[0]!
        const b = pinchingFrames[1]!
        const distance = this.distanceBetween(a.pinchPos, b.pinchPos)
        const center = this.centerBetween(a.pinchPos, b.pinchPos)
        const ids = this.pairIds(a.handId, b.handId)
        const confidence = Math.min(a.confidence, b.confidence)
        const ratio =
          this.scale.previousDistance > 1e-6 ? distance / this.scale.previousDistance : 1

        this.scale.previousDistance = distance
        this.scale.lastCenter = center
        this.scale.lastHandIds = ids
        this.scale.lastConfidence = confidence

        events.push(
          makeEvent('two_hand_scale_move', ids, now, confidence, {
            center,
            scale: Math.min(2, Math.max(0.5, ratio))
          })
        )

        suppressPinchIds = new Set(pinchingFrames.map((frame) => frame.handId))
        suppressAllSingle = true
      } else {
        // Una mano soltó la pinza (o desapareció): termina la escala.
        if (this.canEmit('global:scale_end', now, this.config.eventCooldownMs)) {
          events.push(
            makeEvent('two_hand_scale_end', this.scale.lastHandIds, now, this.scale.lastConfidence, {
              center: [...this.scale.lastCenter] as Vec2
            })
          )
        }
        this.scale.active = false
        // Las pinzas que sigan activas deberán empezar de nuevo (sujetas a cooldown).
        for (const runtime of this.hands.values()) runtime.pinchActive = false
        for (const frame of pinchingFrames) {
          const runtime = this.hands.get(frame.handId)
          if (runtime) runtime.pinchSuppressedUntilRelease = true
        }
        suppressPinchIds = new Set(pinchingFrames.map((frame) => frame.handId))
        suppressAllSingle = true
      }
    }

    /* --------------------------- Gestos por mano ----------------------------- */
    for (const frame of orderedFrames) {
      const runtime = this.hands.get(frame.handId)
      if (!runtime) continue
      if (!frame.pinching) runtime.pinchSuppressedUntilRelease = false
      const suppressedPinch =
        (suppressPinchIds?.has(frame.handId) ?? false) || runtime.pinchSuppressedUntilRelease
      const allowSingle = !suppressAllSingle || !suppressedPinch

      if (frame.pointing && runtime.pointSince !== null && now - runtime.pointSince >= this.config.eventCooldownMs) {
        if (!runtime.pointActive && this.canEmit(`${frame.handId}:point_start`, now, this.config.eventCooldownMs)) {
          runtime.pointActive = true
          runtime.lastPointPos = [...frame.pointPos] as Vec2
          events.push(makeEvent('point_start', frame.handId, now, frame.confidence, { position: [...frame.pointPos] as Vec2 }))
        } else if (runtime.pointActive) {
          const delta: Vec2 = [
            frame.pointPos[0] - runtime.lastPointPos[0],
            frame.pointPos[1] - runtime.lastPointPos[1]
          ]
          runtime.lastPointPos = [...frame.pointPos] as Vec2
          events.push(makeEvent('point_move', frame.handId, now, frame.confidence, { position: [...frame.pointPos] as Vec2, delta }))
        }
      } else if (!frame.pointing && runtime.pointActive) {
        runtime.pointActive = false
        events.push(makeEvent('point_end', frame.handId, now, frame.confidence, { position: [...runtime.lastPointPos] as Vec2 }))
      }

      if (frame.cutEdge && runtime.cutEdgeSince !== null && now - runtime.cutEdgeSince >= this.config.eventCooldownMs) {
        if (!runtime.cutEdgeActive && this.canEmit(`${frame.handId}:cut_edge_start`, now, this.config.eventCooldownMs)) {
          runtime.cutEdgeActive = true
          runtime.lastCutEdgePos = [...frame.palmPos] as Vec2
          events.push(makeEvent('cut_edge_start', frame.handId, now, frame.confidence, { position: [...frame.palmPos] as Vec2 }))
        } else if (runtime.cutEdgeActive) {
          const delta: Vec2 = [
            frame.palmPos[0] - runtime.lastCutEdgePos[0],
            frame.palmPos[1] - runtime.lastCutEdgePos[1]
          ]
          runtime.lastCutEdgePos = [...frame.palmPos] as Vec2
          events.push(makeEvent('cut_edge_move', frame.handId, now, frame.confidence, { position: [...frame.palmPos] as Vec2, delta }))
        }
      } else if (!frame.cutEdge && runtime.cutEdgeActive) {
        runtime.cutEdgeActive = false
        events.push(makeEvent('cut_edge_end', frame.handId, now, frame.confidence, { position: [...runtime.lastCutEdgePos] as Vec2 }))
      }

      if (frame.resetReady && !runtime.resetEmitted) {
        runtime.resetEmitted = true
        events.push(makeEvent('reset_hold', frame.handId, now, frame.confidence, { position: [...frame.palmPos] as Vec2 }))
      }

      if (!suppressedPinch) {
        // ---- Pinza individual ----
        if (frame.pinching) {
          if (!runtime.pinchActive) {
            if (this.canEmit(`${frame.handId}:pinch_start`, now, this.config.eventCooldownMs)) {
              runtime.pinchActive = true
              runtime.lastPinchPos = [...frame.pinchPos] as Vec2
              events.push(
                makeEvent('pinch_start', frame.handId, now, frame.confidence, {
                  position: [...frame.pinchPos] as Vec2
                })
              )
            }
          } else {
            const delta: Vec2 = [
              frame.pinchPos[0] - runtime.lastPinchPos[0],
              frame.pinchPos[1] - runtime.lastPinchPos[1]
            ]
            runtime.lastPinchPos = [...frame.pinchPos] as Vec2
            events.push(
              makeEvent('pinch_move', frame.handId, now, frame.confidence, {
                position: [...frame.pinchPos] as Vec2,
                delta
              })
            )
          }
        } else if (runtime.pinchActive) {
          runtime.pinchActive = false
          events.push(
            makeEvent('pinch_end', frame.handId, now, frame.confidence, {
              position: [...frame.pinchPos] as Vec2
            })
          )
        }
      }

      // ---- Puño (si no está en pinza ni en escala) ----
      if (!this.scale.active) {
        if (frame.grabbing) {
          if (!runtime.grabActive) {
            if (this.canEmit(`${frame.handId}:grab_start`, now, this.config.eventCooldownMs)) {
              runtime.grabActive = true
              runtime.lastGrabPos = [...frame.palmPos] as Vec2
              events.push(
                makeEvent('grab_start', frame.handId, now, frame.confidence, {
                  position: [...frame.palmPos] as Vec2
                })
              )
            }
          } else {
            const delta: Vec2 = [
              frame.palmPos[0] - runtime.lastGrabPos[0],
              frame.palmPos[1] - runtime.lastGrabPos[1]
            ]
            runtime.lastGrabPos = [...frame.palmPos] as Vec2
            events.push(
              makeEvent('grab_move', frame.handId, now, frame.confidence, {
                position: [...frame.palmPos] as Vec2,
                delta
              })
            )
          }
        } else if (runtime.grabActive) {
          runtime.grabActive = false
          events.push(
            makeEvent('grab_end', frame.handId, now, frame.confidence, {
              position: [...frame.palmPos] as Vec2
            })
          )
        }

        // ---- Swipe con palma abierta ----
        if (
          allowSingle &&
          frame.swipe !== null &&
          !runtime.pinchActive &&
          !runtime.grabActive &&
          this.canEmit(`${frame.handId}:swipe`, now, this.config.swipeCooldownMs)
        ) {
          const direction = frame.swipe.direction
          const type = (`swipe_${direction}` as 'swipe_left' | 'swipe_right' | 'swipe_up' | 'swipe_down')
          events.push(
            makeEvent(type, frame.handId, now, frame.confidence, {
              position: [...frame.swipe.position] as Vec2,
              direction
            })
          )
          runtime.swipeSamples = []
        }
      }
    }

    /* ----------------------- Manos que desaparecieron ------------------------ */
    for (const [handId, runtime] of [...this.hands.entries()]) {
      if (frames.has(handId)) continue
      if (runtime.pinchActive) {
        events.push(
          makeEvent('pinch_end', handId, now, 0.5, {
            position: [...runtime.lastPinchPos] as Vec2
          })
        )
      }
      if (runtime.pointActive) {
        events.push(makeEvent('point_end', handId, now, 0.5, { position: [...runtime.lastPointPos] as Vec2 }))
      }
      if (runtime.cutEdgeActive) {
        events.push(makeEvent('cut_edge_end', handId, now, 0.5, { position: [...runtime.lastCutEdgePos] as Vec2 }))
      }
      if (runtime.grabActive) {
        events.push(
          makeEvent('grab_end', handId, now, 0.5, {
            position: [...runtime.lastGrabPos] as Vec2
          })
        )
      }
      this.hands.delete(handId)
    }

    this.pruneCooldowns(now)
    this.updateStatus(frames)

    return events
  }

  /* ---------------------------------------------------------------------- */
  /*  Features por mano                                                     */
  /* ---------------------------------------------------------------------- */

  private computeFeatures(observation: HandObservation, now: number): FrameFeatures | null {
    const runtime = this.getOrCreateRuntime(observation.handId)
    runtime.lastSeen = now

    const features = getHandFeatures(observation, this.config.aspect)
    if (!features) return null

    runtime.pinchLatched = runtime.pinchLatched
      ? features.pinchRatio <= this.config.pinchExit
      : features.pinchRatio <= this.config.pinchEnter

    runtime.grabLatched = runtime.grabLatched
      ? features.extendedCount < this.config.grabExit
      : features.extendedCount <= this.config.grabEnter

    const pinching = runtime.pinchLatched
    const pointing = features.indexPoint && !pinching
    const cutEdge = features.cutEdge && !pinching
    const grabbing = runtime.grabLatched && !pinching && !pointing && !cutEdge
    const openPalm = features.openPalm && !pinching

    if (pointing) runtime.pointSince ??= now
    else runtime.pointSince = null
    if (cutEdge) runtime.cutEdgeSince ??= now
    else runtime.cutEdgeSince = null

    const pinchPos = runtime.pinchFilter.filter(features.pinchPosition, now)
    const palmPos = runtime.palmFilter.filter(features.palmPosition, now)
    const pointPos = runtime.pointFilter.filter(features.indexPosition, now)

    let resetReady = false
    if (openPalm) {
      const anchor = runtime.openPalmAnchor
      const moved = anchor ? Math.hypot(palmPos[0] - anchor[0], palmPos[1] - anchor[1]) > 0.035 : false
      if (runtime.openPalmSince === null || moved) {
        runtime.openPalmSince = now
        runtime.openPalmAnchor = [...palmPos] as Vec2
        runtime.resetEmitted = false
      } else if (now - runtime.openPalmSince >= 1400 && !runtime.resetEmitted) {
        resetReady = true
      }
    } else {
      runtime.openPalmSince = null
      runtime.openPalmAnchor = null
      runtime.resetEmitted = false
    }
    // `lastPinchPos` / `lastGrabPos` solo se actualizan al emitir eventos
    // (inicio/movimiento); así el primer `delta` compara contra la posición
    // inicial real y no contra la muestra actual.

    // Swipe: solo con palma abierta y sin pinza/puño; historial corto de centro de palma.
    let swing: FrameFeatures['swipe'] = null
    if (openPalm) {
      // El swipe se mide sobre el centro de palma SIN filtrar: el filtro One Euro
      // amortigua la velocidad punta y retrasaría la detección del gesto rápido.
      runtime.swipeSamples.push({ t: now, x: features.palmPosition[0], y: features.palmPosition[1] })
      const cutoff = now - this.config.swipeHistoryMs
      while (runtime.swipeSamples.length > 0 && runtime.swipeSamples[0]!.t < cutoff) {
        runtime.swipeSamples.shift()
      }

      if (!this.scale.active) {
        const targetAge = Math.max(this.config.swipeMinSpanMs, 100)
        let reference: { t: number; x: number; y: number } | null = null
        for (const sample of runtime.swipeSamples) {
          const age = now - sample.t
          if (age < this.config.swipeMinSpanMs) continue
          if (!reference || Math.abs(age - targetAge) < Math.abs(now - reference.t - targetAge)) {
            reference = sample
          }
        }

        if (reference) {
          const dx = features.palmPosition[0] - reference.x
          const dy = features.palmPosition[1] - reference.y
          const absX = Math.abs(dx)
          const absY = Math.abs(dy)

          if (absX >= this.config.swipeThresholdX || absY >= this.config.swipeThresholdY) {
            let direction: SwipeDirection
            if (absX >= absY) {
              direction = dx > 0 ? 'right' : 'left'
            } else {
              direction = dy > 0 ? 'down' : 'up'
            }
            swing = { direction, position: [...features.palmPosition] as Vec2 }
          }
        }
      }
    } else {
      runtime.swipeSamples = []
    }

    return {
      handId: observation.handId,
      confidence: clamp01(observation.confidence ?? 0.5),
      pinching,
      grabbing,
      openPalm,
      pointing,
      cutEdge,
      resetReady,
      pinchPos,
      palmPos,
      pointPos,
      swipe: swing
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Utilidades                                                            */
  /* ---------------------------------------------------------------------- */

  private getOrCreateRuntime(handId: string): HandRuntime {
    let runtime = this.hands.get(handId)
    if (!runtime) {
      runtime = createHandRuntime()
      this.hands.set(handId, runtime)
    }
    return runtime
  }

  private canEmit(key: string, now: number, cooldownMs: number): boolean {
    const last = this.lastDiscreteAt.get(key)
    if (last !== undefined && now - last < cooldownMs) return false
    this.lastDiscreteAt.set(key, now)
    return true
  }

  private pruneCooldowns(now: number): void {
    if (this.lastDiscreteAt.size <= 64) return
    for (const [key, at] of this.lastDiscreteAt) {
      if (now - at > 10_000) this.lastDiscreteAt.delete(key)
    }
  }

  private distanceBetween(a: Vec2, b: Vec2): number {
    return Math.hypot((a[0] - b[0]) * this.config.aspect, a[1] - b[1])
  }

  private centerBetween(a: Vec2, b: Vec2): Vec2 {
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }

  private pairIds(a: string, b: string): string {
    return [a, b].sort((left, right) => left.localeCompare(right)).join('+')
  }

  private updateStatus(frames: Map<string, FrameFeatures>): void {
    const active: string[] = []
    if (this.scale.active) active.push('two_hand_scale')
    for (const [handId, runtime] of this.hands) {
      if (!frames.has(handId)) continue
      if (runtime.pinchActive) active.push(`${handId}:pinch`)
      if (runtime.grabActive) active.push(`${handId}:grab`)
      if (runtime.pointActive) active.push(`${handId}:point`)
      if (runtime.cutEdgeActive) active.push(`${handId}:cut_edge`)
    }
    this.status = {
      handCount: frames.size,
      activeGestures: active,
      scaling: this.scale.active
    }
  }
}
