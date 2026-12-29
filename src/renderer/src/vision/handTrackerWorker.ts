import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'

export type WorkerDelegate = 'CPU' | 'GPU'

export interface WorkerLandmarkPoint {
  x: number
  y: number
  z: number
}

export interface WorkerDetectedHand {
  landmarks: WorkerLandmarkPoint[]
  handedness: string | null
  confidence: number
}

export type HandWorkerRequest =
  | {
      type: 'init'
      wasmBasePath: string
      modelAssetPath: string
      preferredDelegate?: WorkerDelegate
    }
  | { type: 'detect'; bitmap: ImageBitmap; timestamp: number }
  | { type: 'dispose' }

export type HandWorkerResponse =
  | { type: 'ready'; delegate: WorkerDelegate }
  | { type: 'result'; hands: WorkerDetectedHand[]; timestamp: number }
  | { type: 'error'; stage: 'init' | 'detect'; message: string }

interface WorkerScope {
  onmessage: ((event: MessageEvent<HandWorkerRequest>) => void) | null
  postMessage(message: HandWorkerResponse): void
  importScripts?: (...urls: string[]) => void
}

const workerScope = self as unknown as WorkerScope

let landmarker: HandLandmarker | null = null
let lastTimestamp = -1
let initSequence = 0

function isClassicWorker(): boolean {
  if (typeof workerScope.importScripts !== 'function') {
    return false
  }
  try {
    workerScope.importScripts()
    return true
  } catch {
    return false
  }
}

async function resolveOfflineFileset(wasmBasePath: string): Promise<{
  fileset: { wasmLoaderPath: string; wasmBinaryPath: string }
  revoke: () => void
}> {
  const fileset = await FilesetResolver.forVisionTasks(wasmBasePath)

  // En workers clasicos (IIFE empaquetado), importScripts carga vision_wasm_internal.js
  // directamente en el ambito global y define self.ModuleFactory.
  if (isClassicWorker()) {
    return {
      fileset,
      revoke: () => {}
    }
  }

  // En workers de modulo (Vite dev), importScripts no esta soportado y MediaPipe cae a
  // import(); se expone ModuleFactory en self mediante un Blob temporal revocado al terminar.
  const response = await fetch(fileset.wasmLoaderPath)
  if (!response.ok) {
    throw new Error(`Error cargando cargador WASM (${response.status})`)
  }
  const source = await response.text()
  const wrapped = `${source}\nself.ModuleFactory = ModuleFactory;\n`
  const blobUrl = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript' }))

  return {
    fileset: {
      wasmLoaderPath: blobUrl,
      wasmBinaryPath: fileset.wasmBinaryPath
    },
    revoke: () => {
      URL.revokeObjectURL(blobUrl)
    }
  }
}

async function createOfflineLandmarker(
  wasmBasePath: string,
  modelAssetPath: string,
  preferredDelegate: WorkerDelegate = 'GPU'
): Promise<{ landmarker: HandLandmarker; delegate: WorkerDelegate }> {
  const { fileset, revoke } = await resolveOfflineFileset(wasmBasePath)

  const buildOptions = (delegate: WorkerDelegate) => ({
    baseOptions: {
      modelAssetPath,
      delegate
    },
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5
  })

  const primary: WorkerDelegate = preferredDelegate === 'CPU' ? 'CPU' : 'GPU'
  const fallback: WorkerDelegate = primary === 'GPU' ? 'CPU' : 'GPU'

  try {
    try {
      const instance = await HandLandmarker.createFromOptions(fileset, buildOptions(primary))
      return { landmarker: instance, delegate: primary }
    } catch (primaryError) {
      console.warn(
        `[MOYA] Delegate ${primary} no disponible en worker; usando ${fallback}:`,
        primaryError
      )
      const instance = await HandLandmarker.createFromOptions(fileset, buildOptions(fallback))
      return { landmarker: instance, delegate: fallback }
    }
  } finally {
    revoke()
  }
}

function serializeResult(result: HandLandmarkerResult): WorkerDetectedHand[] {
  const hands: WorkerDetectedHand[] = []

  for (let index = 0; index < result.landmarks.length; index += 1) {
    const rawLandmarks = result.landmarks[index]
    if (!rawLandmarks || rawLandmarks.length < 21) {
      continue
    }

    const category = result.handedness?.[index]?.[0] ?? result.handednesses?.[index]?.[0]
    const handedness = category?.categoryName ?? null
    const confidence = typeof category?.score === 'number' ? category.score : 0.5

    const landmarks: WorkerLandmarkPoint[] = rawLandmarks.map((point) => ({
      x: point.x,
      y: point.y,
      z: point.z
    }))

    hands.push({
      landmarks,
      handedness,
      confidence
    })
  }

  return hands
}

function closeLandmarker(): void {
  if (!landmarker) {
    return
  }
  try {
    landmarker.close()
  } catch {
    // Ignorar errores al liberar el landmarker.
  }
  landmarker = null
  lastTimestamp = -1
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message
  }
  return String(error)
}

workerScope.onmessage = (event: MessageEvent<HandWorkerRequest>): void => {
  const message = event.data

  if (message.type === 'init') {
    const token = ++initSequence
    closeLandmarker()
    const preferred = message.preferredDelegate ?? 'GPU'
    void createOfflineLandmarker(message.wasmBasePath, message.modelAssetPath, preferred)
      .then((created) => {
        if (token !== initSequence) {
          try {
            created.landmarker.close()
          } catch {
            // Ignorar si ya fue liberado.
          }
          return
        }
        landmarker = created.landmarker
        lastTimestamp = -1
        workerScope.postMessage({
          type: 'ready',
          delegate: created.delegate
        })
      })
      .catch((error: unknown) => {
        if (token !== initSequence) {
          return
        }
        closeLandmarker()
        workerScope.postMessage({
          type: 'error',
          stage: 'init',
          message: errorMessage(error)
        })
      })
    return
  }

  if (message.type === 'detect') {
    const { bitmap, timestamp } = message
    try {
      if (!landmarker) {
        workerScope.postMessage({
          type: 'result',
          hands: [],
          timestamp
        })
        return
      }

      const safeTimestamp = timestamp > lastTimestamp ? timestamp : lastTimestamp + 1
      lastTimestamp = safeTimestamp

      const result = landmarker.detectForVideo(bitmap, safeTimestamp)
      const hands = serializeResult(result)
      workerScope.postMessage({
        type: 'result',
        hands,
        timestamp
      })
    } catch (error) {
      workerScope.postMessage({
        type: 'error',
        stage: 'detect',
        message: errorMessage(error)
      })
    } finally {
      bitmap.close()
    }
    return
  }

  if (message.type === 'dispose') {
    initSequence += 1
    closeLandmarker()
  }
}
