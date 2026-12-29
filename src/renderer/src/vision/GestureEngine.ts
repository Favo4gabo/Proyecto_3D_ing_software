import {
  GESTURE_TIMING,
  type GestureEvent,
  type GestureStatus,
  type GestureType,
  type SwipeDirection,
  type Vec2
} from '../shared/types'
import { OneEuroFilter, Vec2OneEuroFilter, VEC2_ONE_EURO_CONFIG } from './OneEuroFilter'

/* -------------------------------------------------------------------------- */
/*  Entradas (landmarks normalizados de MediaPipe)                            */
/* -------------------------------------------------------------------------- */

export type HandPointerMode = 'idle' | 'grab' | 'peace' | 'blade'

export interface HandPointerSummary {
  handId: string
  handedness: 'Left' | 'Right' | 'Unknown'
  position: Vec2
  mode: HandPointerMode
  angleRad?: number
}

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
  /** Escala mínima de mano (muñeca → MCP medio) para ignorar manos lejanas del público. */
  minHandScale: number
  /** Relación de aspecto del frame de cámara (ancho / alto) para distancias métricas. */
  aspect: number
  eventCooldownMs: number
  swipeCooldownMs: number
  swipeThresholdX: number
  swipeThresholdY: number
  swipeMinSpanMs: number
  swipeHistoryMs: number
  peaceHoldMs: number
  peaceCooldownMs: number
}

export const DEFAULT_GESTURE_CONFIG: GestureEngineConfig = {
  pinchEnter: 0.32,
  pinchExit: 0.44,
  grabEnter: 1,
  grabExit: 3,
  openPalmMin: 4,
  minHandScale: 0.06,
  aspect: 640 / 480,
  eventCooldownMs: GESTURE_TIMING.eventCooldownMs,
  swipeCooldownMs: GESTURE_TIMING.swipeCooldownMs,
  swipeThresholdX: 0.28,
  swipeThresholdY: 0.20,
  swipeMinSpanMs: 70,
  swipeHistoryMs: 260,
  peaceHoldMs: GESTURE_TIMING.peaceHoldMs,
  peaceCooldownMs: GESTURE_TIMING.peaceCooldownMs
}

const LANDMARK_COUNT = 21
const THUMB_TIP = 4
const INDEX_TIP = 8
const MIDDLE_MCP = 9
const WRIST = 0
const PALM_INDICES = [0, 5, 9, 13, 17] as const
const FINGER_POINTS: ReadonlyArray<readonly [tip: number, pip: number]> = [
  [8, 6],
  [12, 10],
  [16, 14],
  [20, 18]
]

interface MetricPoint {
  x: number
  y: number
}

interface HandRuntime {
  pinchFilter: Vec2OneEuroFilter
  palmFilter: Vec2OneEuroFilter
  indexFilter: Vec2OneEuroFilter
  angleFilter: OneEuroFilter
  unwrappedAngle: number | null
  pinchLatched: boolean
  grabLatched: boolean
  pinchActive: boolean
  grabActive: boolean
  bladeActive: boolean
  peaceSince: number | null
  peaceFired: boolean
  lastPinchPos: Vec2
  lastGrabPos: Vec2
  lastBladePos: Vec2
  lastSeen: number
  swipeSamples: Array<{ t: number; x: number; y: number }>
}

interface FrameFeatures {
  handId: string
  handedness: 'Left' | 'Right' | 'Unknown'
  confidence: number
  pinching: boolean
  grabbing: boolean
  peacePose: boolean
  openPalm: boolean
  pinchPos: Vec2
  palmPos: Vec2
  indexPos: Vec2
  bladeAngleRad: number | null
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

function dist(a: MetricPoint, b: MetricPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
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
    indexFilter: new Vec2OneEuroFilter(VEC2_ONE_EURO_CONFIG),
    angleFilter: new OneEuroFilter({ minCutoff: 1.8, beta: 0.08, dCutoff: 1.0, freq: 60 }),
    unwrappedAngle: null,
    pinchLatched: false,
    grabLatched: false,
    pinchActive: false,
    grabActive: false,
    bladeActive: false,
    peaceSince: null,
    peaceFired: false,
    lastPinchPos: [0.5, 0.5],
    lastGrabPos: [0.5, 0.5],
    lastBladePos: [0.5, 0.5],
    lastSeen: 0,
    swipeSamples: []
  }
}

function unwrapAngle(previous: number | null, current: number): number {
  if (previous === null) {
    return current
  }
  let diff = current - previous
  while (diff > Math.PI) {
    diff -= Math.PI * 2
  }
  while (diff < -Math.PI) {
    diff += Math.PI * 2
  }
  return previous + diff
}

function resolveHandedness(raw: string | null | undefined): 'Left' | 'Right' | 'Unknown' {
  if (raw === 'Left' || raw === 'Right') {
    return raw
  }
  return 'Unknown'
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
  private pointerSummaries: HandPointerSummary[] = []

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
    this.pointerSummaries = []
  }

  getStatus(): GestureStatus {
    return {
      handCount: this.status.handCount,
      activeGestures: [...this.status.activeGestures],
      scaling: this.status.scaling
    }
  }

  getHandPointerSummaries(): HandPointerSummary[] {
    return this.pointerSummaries.map((item) => ({
      ...item,
      position: [item.position[0], item.position[1]] as Vec2
    }))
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
      }
    }

    /* --------------------------- Gestos por mano ----------------------------- */
    for (const frame of orderedFrames) {
      const runtime = this.hands.get(frame.handId)
      if (!runtime) continue
      const suppressedPinch = suppressPinchIds?.has(frame.handId) ?? false
      const allowSingle = !suppressAllSingle || !suppressedPinch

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

      // ---- Puño (agarre universal independiente por mano, prioridad absoluta) ----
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

      // ---- Señal de paz sostenida (activar / desactivar corte gestual) ----
      if (frame.peacePose && !runtime.grabActive && !runtime.pinchActive) {
        if (runtime.peaceSince === null) {
          runtime.peaceSince = now
        } else if (
          !runtime.peaceFired &&
          now - runtime.peaceSince >= this.config.peaceHoldMs &&
          this.canEmit('global:peace_hold', now, this.config.peaceCooldownMs)
        ) {
          runtime.peaceFired = true
          events.push(
            makeEvent('peace_hold', frame.handId, now, frame.confidence, {
              position: [...frame.palmPos] as Vec2
            })
          )
        }
      } else {
        runtime.peaceSince = null
        runtime.peaceFired = false
      }

      // ---- Orientación de palma abierta (cuchilla de corte gestual) ----
      if (
        frame.openPalm &&
        frame.bladeAngleRad !== null &&
        !runtime.grabActive &&
        !runtime.pinchActive
      ) {
        const delta: Vec2 = runtime.bladeActive
          ? [
              frame.palmPos[0] - runtime.lastBladePos[0],
              frame.palmPos[1] - runtime.lastBladePos[1]
            ]
          : [0, 0]
        runtime.bladeActive = true
        runtime.lastBladePos = [...frame.palmPos] as Vec2
        events.push(
          makeEvent('blade_move', frame.handId, now, frame.confidence, {
            position: [...frame.palmPos] as Vec2,
            delta,
            angleRad: frame.bladeAngleRad
          })
        )
      } else {
        runtime.bladeActive = false
      }

      // ---- Swipe con palma abierta ----
      if (
        !this.scale.active &&
        allowSingle &&
        frame.swipe !== null &&
        !runtime.pinchActive &&
        !runtime.grabActive &&
        this.canEmit(`${frame.handId}:swipe`, now, this.config.swipeCooldownMs)
      ) {
        const direction = frame.swipe.direction
        const type =
          `swipe_${direction}` as 'swipe_left' | 'swipe_right' | 'swipe_up' | 'swipe_down'
        events.push(
          makeEvent(type, frame.handId, now, frame.confidence, {
            position: [...frame.swipe.position] as Vec2,
            direction
          })
        )
        runtime.swipeSamples = []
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
    this.updateStatus(frames, orderedFrames)

    return events
  }

  /* ---------------------------------------------------------------------- */
  /*  Features por mano                                                     */
  /* ---------------------------------------------------------------------- */

  private computeFeatures(observation: HandObservation, now: number): FrameFeatures | null {
    const aspect = this.config.aspect
    const raw = observation.landmarks
    const metric = (index: number): MetricPoint => ({
      x: raw[index]!.x * aspect,
      y: raw[index]!.y
    })

    const wrist = metric(WRIST)
    const middleMcp = metric(MIDDLE_MCP)
    const handScale = dist(wrist, middleMcp)
    const minScale = Math.max(1e-4, this.config.minHandScale)
    if (!Number.isFinite(handScale) || handScale < minScale) {
      return null
    }

    const runtime = this.getOrCreateRuntime(observation.handId)
    runtime.lastSeen = now

    // Conteo de dedos extendidos (comparando punta y PIP respecto a la muñeca).
    const fingerExtended: boolean[] = []
    let extendedCount = 0
    for (const [tipIndex, pipIndex] of FINGER_POINTS) {
      const tipDistance = dist(metric(tipIndex), wrist)
      const pipDistance = dist(metric(pipIndex), wrist)
      const extended = tipDistance > pipDistance * 1.1 + 0.002
      fingerExtended.push(extended)
      if (extended) {
        extendedCount += 1
      }
    }

    const indexExtended = fingerExtended[0] === true
    const middleExtended = fingerExtended[1] === true
    const ringExtended = fingerExtended[2] === true
    const pinkyExtended = fingerExtended[3] === true

    // Puño tiene prioridad absoluta sobre la pinza.
    runtime.grabLatched = runtime.grabLatched
      ? extendedCount < this.config.grabExit
      : extendedCount <= this.config.grabEnter

    const grabbing = runtime.grabLatched
    const peacePose =
      !grabbing && indexExtended && middleExtended && !ringExtended && !pinkyExtended

    const thumbTip = metric(THUMB_TIP)
    const indexTip = metric(INDEX_TIP)
    const pinchDistance = dist(thumbTip, indexTip)
    const pinchRatio = pinchDistance / handScale
    const nonPinchExtended =
      (middleExtended ? 1 : 0) + (ringExtended ? 1 : 0) + (pinkyExtended ? 1 : 0)

    if (grabbing || nonPinchExtended < 2) {
      runtime.pinchLatched = false
    } else {
      runtime.pinchLatched = runtime.pinchLatched
        ? pinchRatio <= this.config.pinchExit
        : pinchRatio <= this.config.pinchEnter
    }

    const pinching = runtime.pinchLatched && !grabbing
    const openPalm = extendedCount >= this.config.openPalmMin && !grabbing && !pinching && !peacePose

    // Coordenadas espejadas para coincidir con la UI.
    const mirrorX = (x: number): number => 1 - x

    const rawPinchPos: [number, number] = [
      mirrorX((raw[THUMB_TIP]!.x + raw[INDEX_TIP]!.x) / 2),
      (raw[THUMB_TIP]!.y + raw[INDEX_TIP]!.y) / 2
    ]
    let palmX = 0
    let palmY = 0
    for (const index of PALM_INDICES) {
      palmX += raw[index]!.x
      palmY += raw[index]!.y
    }
    palmX /= PALM_INDICES.length
    palmY /= PALM_INDICES.length
    const rawPalmPos: [number, number] = [mirrorX(palmX), palmY]
    const rawIndexPos: [number, number] = [mirrorX(raw[INDEX_TIP]!.x), raw[INDEX_TIP]!.y]

    const pinchPos = runtime.pinchFilter.filter(rawPinchPos, now)
    const palmPos = runtime.palmFilter.filter(rawPalmPos, now)
    const indexPos = runtime.indexFilter.filter(rawIndexPos, now)

    let bladeAngleRad: number | null = null
    if (openPalm) {
      // Vector espejado desde la muñeca (0) hacia el MCP medio (9).
      const vx = raw[WRIST]!.x - raw[MIDDLE_MCP]!.x
      const vy = raw[MIDDLE_MCP]!.y - raw[WRIST]!.y
      if (Math.hypot(vx, vy) > 1e-4) {
        const rawAngle = Math.atan2(vy, vx)
        const unwrapped = unwrapAngle(runtime.unwrappedAngle, rawAngle)
        runtime.unwrappedAngle = unwrapped
        bladeAngleRad = runtime.angleFilter.filter(unwrapped, now)
      }
    } else {
      runtime.unwrappedAngle = null
    }
    // `lastPinchPos` / `lastGrabPos` solo se actualizan al emitir eventos
    // (inicio/movimiento); así el primer `delta` compara contra la posición
    // inicial real y no contra la muestra actual.

    // Swipe: solo con palma abierta y sin pinza/puño; historial corto de centro de palma.
    let swing: FrameFeatures['swipe'] = null
    if (openPalm) {
      // El swipe se mide sobre el centro de palma SIN filtrar: el filtro One Euro
      // amortigua la velocidad punta y retrasaría la detección del gesto rápido.
      runtime.swipeSamples.push({ t: now, x: rawPalmPos[0], y: rawPalmPos[1] })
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
          const dx = rawPalmPos[0] - reference.x
          const dy = rawPalmPos[1] - reference.y
          const absX = Math.abs(dx)
          const absY = Math.abs(dy)

          if (absX >= this.config.swipeThresholdX || absY >= this.config.swipeThresholdY) {
            let direction: SwipeDirection
            if (absX >= absY) {
              direction = dx > 0 ? 'right' : 'left'
            } else {
              direction = dy > 0 ? 'down' : 'up'
            }
            swing = { direction, position: [...rawPalmPos] as Vec2 }
          }
        }
      }
    } else {
      runtime.swipeSamples = []
    }

    return {
      handId: observation.handId,
      handedness: resolveHandedness(observation.handedness),
      confidence: clamp01(observation.confidence ?? 0.5),
      pinching,
      grabbing,
      peacePose,
      openPalm,
      pinchPos,
      palmPos,
      indexPos,
      bladeAngleRad,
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

  private updateStatus(frames: Map<string, FrameFeatures>, orderedFrames: FrameFeatures[]): void {
    const active: string[] = []
    if (this.scale.active) {
      active.push('two_hand_scale')
    }
    for (const [handId, runtime] of this.hands) {
      if (!frames.has(handId)) {
        continue
      }
      if (runtime.pinchActive) {
        active.push(`${handId}:pinch`)
      }
      if (runtime.grabActive) {
        active.push(`${handId}:grab`)
      }
    }
    this.status = {
      handCount: frames.size,
      activeGestures: active,
      scaling: this.scale.active
    }

    this.pointerSummaries = orderedFrames.map((frame): HandPointerSummary => {
      if (frame.grabbing) {
        return {
          handId: frame.handId,
          handedness: frame.handedness,
          position: [clamp01(frame.palmPos[0]), clamp01(frame.palmPos[1])],
          mode: 'grab'
        }
      }
      if (frame.peacePose) {
        return {
          handId: frame.handId,
          handedness: frame.handedness,
          position: [clamp01(frame.palmPos[0]), clamp01(frame.palmPos[1])],
          mode: 'peace'
        }
      }
      if (frame.openPalm && frame.bladeAngleRad !== null) {
        return {
          handId: frame.handId,
          handedness: frame.handedness,
          position: [clamp01(frame.indexPos[0]), clamp01(frame.indexPos[1])],
          mode: 'blade',
          angleRad: frame.bladeAngleRad
        }
      }
      return {
        handId: frame.handId,
        handedness: frame.handedness,
        position: [clamp01(frame.indexPos[0]), clamp01(frame.indexPos[1])],
        mode: 'idle'
      }
    })
  }
}
