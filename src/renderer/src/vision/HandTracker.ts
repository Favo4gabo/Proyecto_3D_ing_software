import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'
import type { GestureEvent } from '../shared/types'
import { GestureEngine, type HandObservation, type LandmarkPoint } from './GestureEngine'

/* -------------------------------------------------------------------------- */
/*  Recursos offline servidos por el protocolo local `moya://`                */
/* -------------------------------------------------------------------------- */

const WASM_BASE_PATH = 'moya://mediapipe/wasm'
const MODEL_ASSET_PATH = 'moya://mediapipe/hand_landmarker.task'

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17]
]

export type HandTrackerPhase =
  | 'idle'
  | 'requesting-camera'
  | 'loading-model'
  | 'ready'
  | 'stopped'
  | 'error'

export type HandTrackerErrorCode =
  | 'permission'
  | 'no-camera'
  | 'camera-busy'
  | 'model'
  | 'unknown'

export type HandTrackerDelegate = 'GPU' | 'CPU'

export interface HandTrackerStatus {
  phase: HandTrackerPhase
  delegate: HandTrackerDelegate | null
  error: HandTrackerErrorCode | null
  handCount: number
  activeGestures: string[]
  scaling: boolean
}

export interface HandTrackerFrame {
  hands: HandObservation[]
  events: GestureEvent[]
  timestamp: number
}

export interface HandTrackerOptions {
  video: HTMLVideoElement
  overlay?: HTMLCanvasElement | null
  onGestures?: (events: GestureEvent[]) => void
  onFrame?: (frame: HandTrackerFrame) => void
  onStatus?: (status: HandTrackerStatus) => void
  engine?: GestureEngine
}

const INITIAL_STATUS: HandTrackerStatus = {
  phase: 'idle',
  delegate: null,
  error: null,
  handCount: 0,
  activeGestures: [],
  scaling: false
}

function stopStream(stream: MediaStream | null): void {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      // Ignorar errores al liberar pistas.
    }
  }
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false
  }
  return true
}

function mapCameraError(error: unknown): HandTrackerErrorCode {
  const name = (error as { name?: string } | null)?.name ?? ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'permission'
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    name === 'NotSupportedError'
  ) {
    return 'no-camera'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'camera-busy'
  }
  return 'unknown'
}

/**
 * Captura de cámara + MediaPipe HandLandmarker 100 % offline.
 *
 * - La cámara se abre a 640×480 @ 30 FPS (ideal) con `getUserMedia`.
 * - El runtime WASM y el modelo `.task` se cargan desde `moya://` (recursos
 *   locales incluidos en la app; no se usa ningún CDN).
 * - Se intenta el delegate GPU y, si falla en el equipo, se cae a CPU.
 * - Cada frame se convierte en `HandObservation[]`, se pasa a `GestureEngine`
 *   y se dibujan los landmarks en el canvas de vista previa (espejado por CSS).
 */
export class HandTracker {
  private readonly video: HTMLVideoElement
  private readonly overlay: HTMLCanvasElement | null
  private readonly engine: GestureEngine
  private onGestures?: (events: GestureEvent[]) => void
  private onFrame?: (frame: HandTrackerFrame) => void
  private onStatus?: (status: HandTrackerStatus) => void

  private landmarker: HandLandmarker | null = null
  private delegate: HandTrackerDelegate | null = null
  private stream: MediaStream | null = null
  private rafId = 0
  private lastVideoTime = -1
  private running = false
  private generation = 0
  private disposed = false
  private skeletonVisible = true
  private status: HandTrackerStatus = { ...INITIAL_STATUS }

  constructor(options: HandTrackerOptions) {
    this.video = options.video
    this.overlay = options.overlay ?? null
    this.engine = options.engine ?? new GestureEngine()
    this.onGestures = options.onGestures
    this.onFrame = options.onFrame
    this.onStatus = options.onStatus
  }

  getStatus(): HandTrackerStatus {
    return { ...this.status, activeGestures: [...this.status.activeGestures] }
  }

  isRunning(): boolean {
    return this.running
  }

  setSkeletonVisible(visible: boolean): void {
    if (this.skeletonVisible === visible) return
    this.skeletonVisible = visible
    if (!visible) this.clearOverlay()
  }

  async start(): Promise<void> {
    if (this.disposed || this.running) return
    this.running = true
    const generation = ++this.generation
    let stage: 'camera' | 'model' = 'camera'

    this.engine.reset()
    this.updateStatus({
      phase: 'requesting-camera',
      delegate: null,
      error: null,
      handCount: 0,
      activeGestures: [],
      scaling: false
    })

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        const unsupported = new Error('getUserMedia no está disponible')
        unsupported.name = 'NotSupportedError'
        throw unsupported
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
          facingMode: 'user'
        }
      })

      if (this.disposed || !this.running || generation !== this.generation) {
        stopStream(stream)
        return
      }

      this.stream = stream
      this.video.srcObject = stream
      this.video.muted = true
      this.video.playsInline = true

      try {
        await this.video.play()
      } catch (playError) {
        if (!this.running || generation !== this.generation) {
          stopStream(stream)
          return
        }
        throw playError
      }

      if (this.disposed || !this.running || generation !== this.generation) return

      if (!this.landmarker) {
        stage = 'model'
        this.updateStatus({ phase: 'loading-model' })
        const created = await this.createLandmarker()
        if (this.disposed || !this.running || generation !== this.generation) {
          try {
            created.landmarker.close()
          } catch {
            // Sin efecto: el landmarker nunca llegó a usarse.
          }
          return
        }
        this.landmarker = created.landmarker
        this.delegate = created.delegate
      }

      this.lastVideoTime = -1
      this.updateStatus({
        phase: 'ready',
        delegate: this.delegate,
        error: null,
        handCount: 0,
        activeGestures: [],
        scaling: false
      })
      this.rafId = requestAnimationFrame((time) => this.processFrame(generation, time))
    } catch (error) {
      if (!this.running || generation !== this.generation || this.disposed) return
      this.running = false
      stopStream(this.stream)
      this.stream = null
      this.video.srcObject = null
      this.engine.reset()
      this.clearOverlay()
      const code: HandTrackerErrorCode = stage === 'model' ? 'model' : mapCameraError(error)
      console.error('[MOYA] No se pudo iniciar el seguimiento de manos:', error)
      this.updateStatus({
        phase: 'error',
        delegate: null,
        error: code,
        handCount: 0,
        activeGestures: [],
        scaling: false
      })
    }
  }

  stop(): void {
    if (!this.running && this.status.phase !== 'ready' && this.status.phase !== 'requesting-camera' && this.status.phase !== 'loading-model') {
      return
    }
    this.running = false
    this.generation += 1
    if (this.rafId) {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
    }
    stopStream(this.stream)
    this.stream = null
    this.video.srcObject = null
    this.engine.reset()
    this.clearOverlay()
    this.lastVideoTime = -1
    this.updateStatus({
      phase: 'stopped',
      delegate: null,
      error: null,
      handCount: 0,
      activeGestures: [],
      scaling: false
    })
  }

  dispose(): void {
    if (this.disposed) return
    // Se silencian los callbacks antes de detener para no notificar a un
    // componente React que ya se está desmontando.
    this.onGestures = undefined
    this.onFrame = undefined
    this.onStatus = undefined
    this.stop()
    this.disposed = true
    try {
      this.landmarker?.close()
    } catch {
      // Ignorar errores al cerrar el landmarker.
    }
    this.landmarker = null
    this.delegate = null
    this.clearOverlay()
  }

  /* ---------------------------------------------------------------------- */
  /*  MediaPipe                                                             */
  /* ---------------------------------------------------------------------- */

  private async createLandmarker(): Promise<{
    landmarker: HandLandmarker
    delegate: HandTrackerDelegate
  }> {
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_PATH)

    const options = (delegate: HandTrackerDelegate) => ({
      baseOptions: {
        modelAssetPath: MODEL_ASSET_PATH,
        delegate
      },
      runningMode: 'VIDEO' as const,
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.5
    })

    try {
      const landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'))
      return { landmarker, delegate: 'GPU' }
    } catch (gpuError) {
      console.warn('[MOYA] Delegate GPU no disponible; usando CPU para manos:', gpuError)
      const landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'))
      return { landmarker, delegate: 'CPU' }
    }
  }

  private processFrame(generation: number, _time: number): void {
    if (this.disposed || !this.running || generation !== this.generation) return

    const video = this.video
    const landmarker = this.landmarker

    if (landmarker && video.readyState >= 2 && video.videoWidth > 0) {
      if (video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime
        try {
          const timestamp = performance.now()
          const result = landmarker.detectForVideo(video, timestamp)
          this.handleResult(result, timestamp)
        } catch (error) {
          // Un frame fallido no debe tumbar el bucle de seguimiento.
          console.error('[MOYA] Error detectando manos en el frame:', error)
        }
      }
    }

    if (this.running && generation === this.generation) {
      this.rafId = requestAnimationFrame((time) => this.processFrame(generation, time))
    }
  }

  private handleResult(result: HandLandmarkerResult, timestamp: number): void {
    this.drawOverlay(result.landmarks)

    const hands: HandObservation[] = []
    const seen = new Map<string, number>()

    for (let index = 0; index < result.landmarks.length; index += 1) {
      const landmarks = result.landmarks[index]
      if (!landmarks || landmarks.length < 21) continue

      const category = result.handedness?.[index]?.[0] ?? result.handednesses?.[index]?.[0]
      const rawLabel = category?.categoryName
      const base = rawLabel === 'Left' || rawLabel === 'Right' ? rawLabel : `Unknown#${index + 1}`
      const count = (seen.get(base) ?? 0) + 1
      seen.set(base, count)
      const handId = count === 1 ? base : `${base}#${count}`

      const points: LandmarkPoint[] = landmarks.map((point) => ({
        x: point.x,
        y: point.y,
        z: point.z
      }))

      hands.push({
        handId,
        handedness: rawLabel ?? null,
        landmarks: points,
        confidence: typeof category?.score === 'number' ? category.score : 0.5,
        timestamp
      })
    }

    let events: GestureEvent[] = []
    if (hands.length > 0 || this.engine.getStatus().handCount > 0) {
      events = this.engine.update(hands, timestamp)
    }

    if (events.length > 0) {
      try {
        this.onGestures?.(events)
      } catch (error) {
        console.error('[MOYA] Error procesando gestos:', error)
      }
    }

    try {
      this.onFrame?.({ hands, events, timestamp })
    } catch (error) {
      console.error('[MOYA] Error actualizando la guía de práctica:', error)
    }

    const engineStatus = this.engine.getStatus()
    this.updateStatus({
      handCount: hands.length,
      activeGestures: engineStatus.activeGestures,
      scaling: engineStatus.scaling
    })
  }

  /* ---------------------------------------------------------------------- */
  /*  Overlay de landmarks                                                  */
  /* ---------------------------------------------------------------------- */

  private clearOverlay(): void {
    const canvas = this.overlay
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
  }

  private drawOverlay(landmarks: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>): void {
    const canvas = this.overlay
    if (!canvas) return
    if (!this.skeletonVisible) {
      this.clearOverlay()
      return
    }
    const width = this.video.videoWidth || 640
    const height = this.video.videoHeight || 480
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height

    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)

    const palette = ['#38bdf8', '#a78bfa']
    context.lineCap = 'round'
    context.lineJoin = 'round'

    for (let handIndex = 0; handIndex < landmarks.length; handIndex += 1) {
      const points = landmarks[handIndex]
      if (!points || points.length < 21) continue
      const color = palette[handIndex % palette.length]!

      // Conexiones
      context.strokeStyle = color
      context.globalAlpha = 0.8
      context.lineWidth = Math.max(2, width / 300)
      context.shadowColor = color
      context.shadowBlur = 8
      context.beginPath()
      for (const [from, to] of HAND_CONNECTIONS) {
        const a = points[from]
        const b = points[to]
        if (!a || !b) continue
        context.moveTo(a.x * width, a.y * height)
        context.lineTo(b.x * width, b.y * height)
      }
      context.stroke()

      // Articulaciones
      context.shadowBlur = 0
      context.fillStyle = '#f8fafc'
      context.globalAlpha = 0.95
      for (const point of points) {
        context.beginPath()
        context.arc(point.x * width, point.y * height, Math.max(2.2, width / 260), 0, Math.PI * 2)
        context.fill()
      }

      // Destacar pulgar (4) e índice (8): puntos clave de la pinza.
      context.fillStyle = '#fbbf24'
      context.strokeStyle = '#fbbf24'
      context.lineWidth = Math.max(1.5, width / 420)
      for (const tipIndex of [4, 8]) {
        const tip = points[tipIndex]
        if (!tip) continue
        context.beginPath()
        context.arc(tip.x * width, tip.y * height, Math.max(5, width / 120), 0, Math.PI * 2)
        context.stroke()
      }
    }

    context.globalAlpha = 1
    context.shadowBlur = 0
  }

  /* ---------------------------------------------------------------------- */
  /*  Estado                                                                */
  /* ---------------------------------------------------------------------- */

  private updateStatus(patch: Partial<HandTrackerStatus>): void {
    const next: HandTrackerStatus = {
      ...this.status,
      ...patch,
      activeGestures: patch.activeGestures ? [...patch.activeGestures] : this.status.activeGestures
    }

    const unchanged =
      next.phase === this.status.phase &&
      next.delegate === this.status.delegate &&
      next.error === this.status.error &&
      next.handCount === this.status.handCount &&
      next.scaling === this.status.scaling &&
      arraysEqual(next.activeGestures, this.status.activeGestures)

    this.status = next
    if (unchanged || this.disposed) return
    this.onStatus?.({ ...next, activeGestures: [...next.activeGestures] })
  }
}
