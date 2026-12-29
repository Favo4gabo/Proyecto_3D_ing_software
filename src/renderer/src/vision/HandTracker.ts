import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'
import type { GestureEvent } from '../shared/types'
import {
  GestureEngine,
  type HandObservation,
  type HandPointerMode,
  type HandPointerSummary,
  type LandmarkPoint
} from './GestureEngine'
import HandTrackerWorker from './handTrackerWorker?worker&inline'
import type {
  HandWorkerRequest,
  HandWorkerResponse,
  WorkerDetectedHand
} from './handTrackerWorker'

/* -------------------------------------------------------------------------- */
/*  Recursos offline servidos por el protocolo local `moya://`                */
/* -------------------------------------------------------------------------- */

const WASM_BASE_PATH = 'moya://mediapipe/wasm'
const MODEL_ASSET_PATH = 'moya://mediapipe/hand_landmarker.task'

const INFERENCE_WIDTH = 256
const INFERENCE_HEIGHT = 192
const OVERLAY_WIDTH = 320
const OVERLAY_HEIGHT = 240
const WORKER_MIN_INTERVAL_MS = 30
const FALLBACK_MIN_INTERVAL_MS = 50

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

export type { HandPointerMode }
export type HandPointerState = HandPointerSummary

export interface HandTrackerStatus {
  phase: HandTrackerPhase
  delegate: HandTrackerDelegate | null
  error: HandTrackerErrorCode | null
  handCount: number
  activeGestures: string[]
  scaling: boolean
}

export interface HandTrackerOptions {
  video: HTMLVideoElement
  overlay?: HTMLCanvasElement | null
  deviceId?: string | null
  preferredDelegate?: HandTrackerDelegate
  onGestures?: (events: GestureEvent[]) => void
  onPointers?: (pointers: HandPointerState[]) => void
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
  if (!stream) {
    return
  }
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      // Ignorar errores al liberar pistas.
    }
  }
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false
    }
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

function extractHandsFromResult(result: HandLandmarkerResult): WorkerDetectedHand[] {
  const hands: WorkerDetectedHand[] = []

  for (let index = 0; index < result.landmarks.length; index += 1) {
    const landmarks = result.landmarks[index]
    if (!landmarks || landmarks.length < 21) {
      continue
    }

    const category = result.handedness?.[index]?.[0] ?? result.handednesses?.[index]?.[0]
    const handedness = category?.categoryName ?? null
    const confidence = typeof category?.score === 'number' ? category.score : 0.5

    hands.push({
      landmarks: landmarks.map((point) => ({
        x: point.x,
        y: point.y,
        z: point.z
      })),
      handedness,
      confidence
    })
  }

  return hands
}

/**
 * Captura de cámara + MediaPipe HandLandmarker 100 % offline en Web Worker.
 *
 * - La cámara se abre a 640×480 @ 30 FPS (ideal) con `getUserMedia`.
 * - La inferencia corre en `handTrackerWorker.ts` priorizando GPU en worker
 *   (con respaldo CPU en worker y CPU en hilo principal) sobre `ImageBitmap`
 *   transferido a 256×192.
 * - Usa `requestVideoFrameCallback` (con respaldo `setInterval`) sin crear
 *   bucles `requestAnimationFrame` paralelos al render 3D.
 */
export class HandTracker {
  private readonly video: HTMLVideoElement
  private readonly overlay: HTMLCanvasElement | null
  private readonly engine: GestureEngine
  private onGestures?: (events: GestureEvent[]) => void
  private onPointers?: (pointers: HandPointerState[]) => void
  private onStatus?: (status: HandTrackerStatus) => void
  private deviceId: string | null = null
  private preferredDelegate: HandTrackerDelegate = 'GPU'

  private worker: Worker | null = null
  private workerReady = false
  private workerBusy = false
  private inFlightGeneration = 0
  private pendingWorkerInit:
    | {
        resolve: (delegate: HandTrackerDelegate) => void
        reject: (error: Error) => void
      }
    | null = null
  private fallbackLandmarker: HandLandmarker | null = null
  private delegate: HandTrackerDelegate | null = null

  private stream: MediaStream | null = null
  private videoFrameHandle = 0
  private fallbackTimerId = 0
  private lastVideoTime = -1
  private lastDispatchTime = 0
  private running = false
  private generation = 0
  private disposed = false
  private status: HandTrackerStatus = { ...INITIAL_STATUS }

  constructor(options: HandTrackerOptions) {
    this.video = options.video
    this.overlay = options.overlay ?? null
    this.engine = options.engine ?? new GestureEngine()
    this.deviceId = options.deviceId ? options.deviceId : null
    this.preferredDelegate = options.preferredDelegate ?? 'GPU'
    this.onGestures = options.onGestures
    this.onPointers = options.onPointers
    this.onStatus = options.onStatus
  }

  getStatus(): HandTrackerStatus {
    return { ...this.status, activeGestures: [...this.status.activeGestures] }
  }

  isRunning(): boolean {
    return this.running
  }

  getDeviceId(): string | null {
    return this.deviceId
  }

  async setDeviceId(deviceId: string | null): Promise<void> {
    const normalized = deviceId ? deviceId : null
    if (normalized === this.deviceId) {
      return
    }
    this.deviceId = normalized
    if (this.running) {
      this.stop()
      await this.start()
    }
  }

  async setPreferredDelegate(delegate: HandTrackerDelegate): Promise<void> {
    if (delegate === this.preferredDelegate && delegate === this.delegate) {
      return
    }
    this.preferredDelegate = delegate

    if (this.disposed || !this.worker) {
      return
    }

    const generation = this.generation
    this.workerReady = false
    this.workerBusy = false
    this.updateStatus({ phase: 'loading-model' })

    try {
      const actual = await this.sendWorkerInit(this.worker, delegate)
      if (this.disposed || generation !== this.generation || !this.worker) {
        return
      }
      this.workerReady = true
      this.delegate = actual
      this.updateStatus({
        phase: this.running ? 'ready' : this.status.phase,
        delegate: actual,
        error: null
      })
    } catch (error) {
      if (this.disposed || generation !== this.generation) {
        return
      }
      console.warn(
        '[MOYA] Error cambiando delegate en worker; usando respaldo CPU en hilo principal:',
        error
      )
      this.terminateWorker()
      try {
        const landmarker = await this.createFallbackCpuLandmarker()
        if (this.disposed || generation !== this.generation) {
          landmarker.close()
          return
        }
        this.fallbackLandmarker = landmarker
        this.delegate = 'CPU'
        this.updateStatus({
          phase: this.running ? 'ready' : this.status.phase,
          delegate: 'CPU',
          error: null
        })
      } catch (fallbackError) {
        console.error('[MOYA] Error al crear respaldo CPU:', fallbackError)
        this.updateStatus({
          phase: 'error',
          delegate: null,
          error: 'model'
        })
      }
    }
  }

  async start(): Promise<void> {
    if (this.disposed || this.running) {
      return
    }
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
        const unsupported = new Error('getUserMedia no esta disponible')
        unsupported.name = 'NotSupportedError'
        throw unsupported
      }

      const stream = await this.requestCameraStream()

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

      if (this.disposed || !this.running || generation !== this.generation) {
        return
      }

      if (!this.workerReady && !this.fallbackLandmarker) {
        stage = 'model'
        this.updateStatus({ phase: 'loading-model' })
        await this.initializeInferenceBackend(generation)

        if (this.disposed || !this.running || generation !== this.generation) {
          return
        }
      }

      this.lastVideoTime = -1
      this.lastDispatchTime = 0

      this.updateStatus({
        phase: 'ready',
        delegate: this.delegate,
        error: null,
        handCount: 0,
        activeGestures: [],
        scaling: false
      })
      this.startFrameLoop(generation)
    } catch (error) {
      if (!this.running || generation !== this.generation || this.disposed) {
        return
      }
      this.running = false
      this.stopFrameLoop()
      stopStream(this.stream)
      this.stream = null
      this.video.srcObject = null
      this.engine.reset()
      this.clearOverlay()
      this.emitPointers([])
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
    const isActivePhase =
      this.status.phase === 'ready' ||
      this.status.phase === 'requesting-camera' ||
      this.status.phase === 'loading-model'
    if (!this.running && !isActivePhase) {
      return
    }

    this.running = false
    this.generation += 1
    this.stopFrameLoop()

    // Si se detuvo mientras el worker aun se inicializaba, se termina para no dejarlo huerfano.
    if (this.worker && !this.workerReady) {
      this.terminateWorker()
    }

    stopStream(this.stream)
    this.stream = null
    this.video.srcObject = null
    this.engine.reset()
    this.clearOverlay()
    this.emitPointers([])
    this.lastVideoTime = -1
    this.lastDispatchTime = 0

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
    if (this.disposed) {
      return
    }
    this.emitPointers([])
    // Se silencian los callbacks antes de detener para no notificar a un
    // componente React que ya se está desmontando.
    this.onGestures = undefined
    this.onPointers = undefined
    this.onStatus = undefined
    this.stop()
    this.disposed = true

    this.terminateWorker()
    if (this.fallbackLandmarker) {
      try {
        this.fallbackLandmarker.close()
      } catch {
        // Ignorar errores al cerrar el landmarker de respaldo.
      }
      this.fallbackLandmarker = null
    }
    this.delegate = null
    this.clearOverlay()
  }

  private async requestCameraStream(): Promise<MediaStream> {
    const baseVideo: MediaTrackConstraints = {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30, max: 30 }
    }

    if (!this.deviceId) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...baseVideo,
          facingMode: 'user'
        }
      })
    }

    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...baseVideo,
          deviceId: { exact: this.deviceId }
        }
      })
    } catch (error) {
      const name = (error as { name?: string } | null)?.name ?? ''
      if (name === 'OverconstrainedError' || name === 'NotFoundError') {
        console.warn(
          '[MOYA] Camara seleccionada no disponible; usando camara predeterminada:',
          error
        )
        this.deviceId = null
        return navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            ...baseVideo,
            facingMode: 'user'
          }
        })
      }
      throw error
    }
  }

  private emitPointers(pointers: HandPointerState[]): void {
    if (this.disposed) {
      return
    }
    try {
      this.onPointers?.(pointers)
    } catch (error) {
      console.error('[MOYA] Error actualizando punteros de manos:', error)
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Backend de inferencia (Worker principal + respaldo CPU en hilo)       */
  /* ---------------------------------------------------------------------- */

  private async initializeInferenceBackend(generation: number): Promise<void> {
    try {
      const delegate = await this.initWorker(generation)
      if (this.disposed || !this.running || generation !== this.generation) {
        return
      }
      this.delegate = delegate
      return
    } catch (workerError) {
      this.terminateWorker()
      if (this.disposed || !this.running || generation !== this.generation) {
        return
      }
      console.warn(
        '[MOYA] Worker de manos no disponible; usando respaldo CPU en hilo principal:',
        workerError
      )
    }

    const landmarker = await this.createFallbackCpuLandmarker()
    if (this.disposed || !this.running || generation !== this.generation) {
      try {
        landmarker.close()
      } catch {
        // Sin efecto: el landmarker nunca llego a usarse.
      }
      return
    }
    this.fallbackLandmarker = landmarker
    this.delegate = 'CPU'
  }

  private initWorker(generation: number): Promise<HandTrackerDelegate> {
    this.terminateWorker()

    let worker: Worker
    try {
      worker = new HandTrackerWorker()
    } catch (error) {
      return Promise.reject(error)
    }

    this.worker = worker
    this.workerReady = false
    this.workerBusy = false

    worker.onerror = (event: ErrorEvent): void => {
      if (this.pendingWorkerInit) {
        const pending = this.pendingWorkerInit
        this.pendingWorkerInit = null
        pending.reject(new Error(event.message || 'Error inicializando worker de manos'))
        return
      }
      this.workerBusy = false
      console.error('[MOYA] Error en worker de manos:', event.message)
    }

    worker.onmessage = (event: MessageEvent<HandWorkerResponse>): void => {
      const message = event.data

      if (message.type === 'ready') {
        const pending = this.pendingWorkerInit
        this.pendingWorkerInit = null
        if (pending) {
          pending.resolve(message.delegate)
        }
        return
      }

      if (message.type === 'error' && message.stage === 'init') {
        const pending = this.pendingWorkerInit
        this.pendingWorkerInit = null
        if (pending) {
          pending.reject(new Error(message.message))
        }
        return
      }

      if (message.type === 'result') {
        const isCurrent = this.inFlightGeneration === this.generation
        this.workerBusy = false
        if (isCurrent && !this.disposed && this.running && this.worker === worker) {
          this.handleDetectedHands(message.hands, message.timestamp)
        }
        return
      }

      if (message.type === 'error') {
        this.workerBusy = false
        console.error('[MOYA] Error detectando manos en worker:', message.message)
      }
    }

    return this.sendWorkerInit(worker, this.preferredDelegate).then((delegate) => {
      if (this.disposed || !this.running || generation !== this.generation || this.worker !== worker) {
        if (this.worker === worker) {
          this.terminateWorker()
        } else {
          worker.terminate()
        }
        return delegate
      }
      this.workerReady = true
      return delegate
    })
  }

  private sendWorkerInit(
    worker: Worker,
    preferredDelegate: HandTrackerDelegate
  ): Promise<HandTrackerDelegate> {
    if (this.pendingWorkerInit) {
      this.pendingWorkerInit.reject(new Error('Reinicio de worker reemplazado'))
      this.pendingWorkerInit = null
    }

    return new Promise<HandTrackerDelegate>((resolve, reject) => {
      this.pendingWorkerInit = { resolve, reject }
      const initMessage: HandWorkerRequest = {
        type: 'init',
        wasmBasePath: WASM_BASE_PATH,
        modelAssetPath: MODEL_ASSET_PATH,
        preferredDelegate
      }
      worker.postMessage(initMessage)
    })
  }

  private terminateWorker(): void {
    const worker = this.worker
    this.worker = null
    this.workerReady = false
    this.workerBusy = false
    this.inFlightGeneration = 0
    if (this.pendingWorkerInit) {
      this.pendingWorkerInit.reject(new Error('Worker terminado'))
      this.pendingWorkerInit = null
    }
    if (!worker) {
      return
    }
    worker.onmessage = null
    worker.onerror = null
    try {
      const disposeMessage: HandWorkerRequest = { type: 'dispose' }
      worker.postMessage(disposeMessage)
    } catch {
      // Ignorar si el worker ya estaba cerrado.
    }
    worker.terminate()
  }

  private async createFallbackCpuLandmarker(): Promise<HandLandmarker> {
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_PATH)
    return HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: MODEL_ASSET_PATH,
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.5
    })
  }

  /* ---------------------------------------------------------------------- */
  /*  Bucle de captura de frames (sin requestAnimationFrame paralelo)       */
  /* ---------------------------------------------------------------------- */

  private startFrameLoop(generation: number): void {
    this.stopFrameLoop()

    if (typeof this.video.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (): void => {
        this.videoFrameHandle = 0
        if (this.disposed || !this.running || generation !== this.generation) {
          return
        }
        this.processVideoFrame(generation)
        if (this.running && generation === this.generation && this.video.requestVideoFrameCallback) {
          this.videoFrameHandle = this.video.requestVideoFrameCallback(onVideoFrame)
        }
      }

      this.videoFrameHandle = this.video.requestVideoFrameCallback(onVideoFrame)
      return
    }

    const intervalMs = this.workerReady ? WORKER_MIN_INTERVAL_MS : FALLBACK_MIN_INTERVAL_MS
    this.fallbackTimerId = window.setInterval(() => {
      if (this.disposed || !this.running || generation !== this.generation) {
        this.stopFrameLoop()
        return
      }
      this.processVideoFrame(generation)
    }, intervalMs)
  }

  private stopFrameLoop(): void {
    if (this.videoFrameHandle && typeof this.video.cancelVideoFrameCallback === 'function') {
      try {
        this.video.cancelVideoFrameCallback(this.videoFrameHandle)
      } catch {
        // Ignorar si el video ya fue liberado.
      }
      this.videoFrameHandle = 0
    }
    if (this.fallbackTimerId) {
      window.clearInterval(this.fallbackTimerId)
      this.fallbackTimerId = 0
    }
  }

  private processVideoFrame(generation: number): void {
    const video = this.video
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return
    }

    if (video.currentTime === this.lastVideoTime) {
      return
    }

    const now = performance.now()

    if (this.worker && this.workerReady) {
      if (this.workerBusy || now - this.lastDispatchTime < WORKER_MIN_INTERVAL_MS) {
        return
      }
      this.lastVideoTime = video.currentTime
      this.lastDispatchTime = now
      this.workerBusy = true
      this.inFlightGeneration = generation
      void this.dispatchFrameToWorker(generation, now)
      return
    }

    if (this.fallbackLandmarker) {
      if (now - this.lastDispatchTime < FALLBACK_MIN_INTERVAL_MS) {
        return
      }
      this.lastVideoTime = video.currentTime
      this.lastDispatchTime = now
      try {
        const result = this.fallbackLandmarker.detectForVideo(video, now)
        this.handleDetectedHands(extractHandsFromResult(result), now)
      } catch (error) {
        console.error('[MOYA] Error detectando manos en el frame:', error)
      }
    }
  }

  private async dispatchFrameToWorker(generation: number, timestamp: number): Promise<void> {
    let bitmap: ImageBitmap | null = null
    try {
      bitmap = await createImageBitmap(this.video, {
        resizeWidth: INFERENCE_WIDTH,
        resizeHeight: INFERENCE_HEIGHT,
        resizeQuality: 'low'
      })

      if (
        this.disposed ||
        !this.running ||
        generation !== this.generation ||
        !this.worker ||
        !this.workerReady
      ) {
        bitmap.close()
        this.workerBusy = false
        return
      }

      const detectMessage: HandWorkerRequest = {
        type: 'detect',
        bitmap,
        timestamp
      }
      this.worker.postMessage(detectMessage, [bitmap])
      bitmap = null
    } catch (error) {
      if (bitmap) {
        bitmap.close()
      }
      this.workerBusy = false
      if (!this.disposed && this.running && generation === this.generation) {
        console.error('[MOYA] Error enviando frame al worker de manos:', error)
      }
    }
  }

  private handleDetectedHands(detected: WorkerDetectedHand[], timestamp: number): void {
    this.drawOverlay(detected.map((hand) => hand.landmarks))

    const hands: HandObservation[] = []
    const seen = new Map<string, number>()

    for (let index = 0; index < detected.length; index += 1) {
      const item = detected[index]
      if (!item || item.landmarks.length < 21) {
        continue
      }

      const rawLabel = item.handedness
      const base = rawLabel === 'Left' || rawLabel === 'Right' ? rawLabel : `Unknown#${index + 1}`
      const count = (seen.get(base) ?? 0) + 1
      seen.set(base, count)
      const handId = count === 1 ? base : `${base}#${count}`

      const points: LandmarkPoint[] = item.landmarks.map((point) => ({
        x: point.x,
        y: point.y,
        z: point.z
      }))

      hands.push({
        handId,
        handedness: rawLabel,
        landmarks: points,
        confidence: item.confidence,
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

    const engineStatus = this.engine.getStatus()
    this.emitPointers(this.engine.getHandPointerSummaries())

    this.updateStatus({
      handCount: engineStatus.handCount,
      activeGestures: engineStatus.activeGestures,
      scaling: engineStatus.scaling
    })
  }

  /* ---------------------------------------------------------------------- */
  /*  Overlay de landmarks                                                  */
  /* ---------------------------------------------------------------------- */

  private clearOverlay(): void {
    const canvas = this.overlay
    if (!canvas) {
      return
    }
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.clearRect(0, 0, canvas.width, canvas.height)
  }

  private drawOverlay(landmarks: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>): void {
    const canvas = this.overlay
    if (!canvas) {
      return
    }
    const width = OVERLAY_WIDTH
    const height = OVERLAY_HEIGHT
    if (canvas.width !== width) {
      canvas.width = width
    }
    if (canvas.height !== height) {
      canvas.height = height
    }

    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.clearRect(0, 0, width, height)

    const palette = ['#38bdf8', '#a78bfa']
    context.lineCap = 'round'
    context.lineJoin = 'round'

    for (let handIndex = 0; handIndex < landmarks.length; handIndex += 1) {
      const points = landmarks[handIndex]
      if (!points || points.length < 21) {
        continue
      }
      const color = palette[handIndex % palette.length]!

      // Conexiones
      context.strokeStyle = color
      context.globalAlpha = 0.85
      context.lineWidth = 2
      context.beginPath()
      for (const [from, to] of HAND_CONNECTIONS) {
        const a = points[from]
        const b = points[to]
        if (!a || !b) {
          continue
        }
        context.moveTo(a.x * width, a.y * height)
        context.lineTo(b.x * width, b.y * height)
      }
      context.stroke()

      // Articulaciones
      context.fillStyle = '#f8fafc'
      context.globalAlpha = 0.95
      for (const point of points) {
        context.beginPath()
        context.arc(point.x * width, point.y * height, 2.2, 0, Math.PI * 2)
        context.fill()
      }

      // Destacar pulgar (4) e índice (8): puntos clave de la pinza.
      context.strokeStyle = '#fbbf24'
      context.lineWidth = 1.5
      for (const tipIndex of [4, 8]) {
        const tip = points[tipIndex]
        if (!tip) {
          continue
        }
        context.beginPath()
        context.arc(tip.x * width, tip.y * height, 4.8, 0, Math.PI * 2)
        context.stroke()
      }
    }

    context.globalAlpha = 1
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
    if (unchanged || this.disposed) {
      return
    }
    this.onStatus?.({ ...next, activeGestures: [...next.activeGestures] })
  }
}
