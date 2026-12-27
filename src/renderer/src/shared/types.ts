// ============================================================================
// MOYA — Contrato de tipos compartido (Main / Preload / Renderer / Workers)
// Única fuente de verdad para IPC, estado Zustand, gestos y voz/IA futuras.
// No importar módulos de Node ni de DOM en este archivo.
// ============================================================================

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

/* -------------------------------------------------------------------------- */
/*  Canales IPC                                                               */
/* -------------------------------------------------------------------------- */

export const IPC_CHANNELS = {
  openModelFiles: 'dialog:openModelFiles',
  connectivityGet: 'connectivity:get',
  connectivityChanged: 'connectivity:changed',
  appInfo: 'app:getInfo',
  metricsGet: 'metrics:get'
} as const

export const MODEL_EXTENSIONS = [
  'glb',
  'gltf',
  'dae',
  'obj',
  'stl',
  'mtl',
  'bin',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'ktx2'
] as const

export const PRIMARY_MODEL_EXTENSIONS = ['glb', 'gltf', 'dae', 'obj', 'stl'] as const

export type PrimaryModelFormat = (typeof PRIMARY_MODEL_EXTENSIONS)[number]

/* -------------------------------------------------------------------------- */
/*  IPC: archivos, conectividad, métricas                                     */
/* -------------------------------------------------------------------------- */

export interface SelectedModelFile {
  name: string
  ext: string
  size: number
  data: Uint8Array
}

export interface OpenModelFilesResult {
  canceled: boolean
  files: SelectedModelFile[]
  error?: string
}

export interface AppInfo {
  version: string
  platform: string
  electron: string
  chrome: string
  isPackaged: boolean
}

export interface SystemMetrics {
  /** Suma del working set de todos los procesos de Electron (MB). */
  ramMB: number
  /** Uso de CPU agregado de los procesos de Electron (%). */
  cpuPercent: number
  processCount: number
}

export interface MoyaConnectivityState {
  online: boolean
  checkedAt: number
}

/** API expuesta por el preload mediante contextBridge (`window.moyaAPI`). */
export interface MoyaAPI {
  openModelFiles(): Promise<OpenModelFilesResult>
  getConnectivity(): Promise<MoyaConnectivityState>
  onConnectivityChanged(callback: (state: MoyaConnectivityState) => void): () => void
  getAppInfo(): Promise<AppInfo>
  getMetrics(): Promise<SystemMetrics>
}

/* -------------------------------------------------------------------------- */
/*  Modelo 3D, capas y transformaciones                                       */
/* -------------------------------------------------------------------------- */

export type TransformMode = 'translate' | 'rotate' | 'scale'
/** Eje restringido para el arrastre gestual de piezas. */
export type GestureAxis = 'x' | 'y' | 'z' | 'free'
export type GestureTutorialStep = 'apuntar' | 'pinza' | 'rotar' | 'despiece' | 'corte' | 'restablecer'
export type SilhouetteMode = 'guia' | 'esqueleto' | 'ocultar'
export type BiometricsView = 'expandido' | 'minimizado' | 'cerrado'
export type ModelSource = 'none' | 'user' | 'practice'

export interface TransformState {
  /** Posición local de la pieza en el espacio normalizado del visor. */
  position: Vec3
  /** Rotación Euler XYZ en radianes. */
  rotation: Vec3
  scale: Vec3
}

export interface PartMeta {
  id: string
  name: string
  visible: boolean
  /** 0..1 */
  opacity: number
  /** Color base en formato #rrggbb. */
  color: string
  triangleCount: number
  transform: TransformState
}

export interface BoundingBox {
  min: Vec3
  max: Vec3
}

export interface ModelMeta {
  id: string
  name: string
  format: PrimaryModelFormat
  sizeBytes: number
  parts: PartMeta[]
  bounds: BoundingBox
  triangleCount: number
  loadedAt: number
}

/* -------------------------------------------------------------------------- */
/*  Corte libre — Nivel 2A (doble plano sincronizado)                         */
/* -------------------------------------------------------------------------- */

/**
 * El corte se define en el espacio local normalizado del modelo:
 *  - `normal`: normal unitaria del plano de corte.
 *  - `offset`: desplazamiento del plano respecto al centro, a lo largo de la normal.
 *  - `gap`: separación total entre Mitad A (+normal) y Mitad B (-normal).
 *  - Mitad A conserva el semiespacio positivo; Mitad B el negativo.
 */
export interface ClipState {
  enabled: boolean
  normal: Vec3
  offset: number
  gap: number
  showHalfA: boolean
  showHalfB: boolean
  mode: '2A'
  /** Reservado para el Nivel 2B (CSG real en Web Worker). */
  csgPending?: boolean
}

export const DEFAULT_CLIP_STATE: ClipState = {
  enabled: false,
  normal: [1, 0, 0],
  offset: 0,
  gap: 0.6,
  showHalfA: true,
  showHalfB: true,
  mode: '2A'
}

/* -------------------------------------------------------------------------- */
/*  Estado global (Zustand)                                                   */
/* -------------------------------------------------------------------------- */

export interface ViewerStats {
  fps: number
  triangles: number
  drawCalls: number
  geometries: number
  textures: number
}

export interface MoyaStoreState {
  model: ModelMeta | null
  loading: boolean
  loadError: string | null

  selectedPartId: string | null
  transformMode: TransformMode
  gestureAxis: GestureAxis

  /** 0 = ensamblado; 1..2 = despiece progresivo. */
  explodeFactor: number
  clip: ClipState

  viewerStats: ViewerStats
  systemMetrics: SystemMetrics

  online: boolean
  connectivityCheckedAt: number | null

  lastGesture: GestureEvent | null
  /** Cambia para solicitar a SceneController que recentre la cámara. */
  cameraResetTick: number

  /** Preferencias efímeras del tutorial y del monitor biométrico. */
  modalAyuda: boolean
  modoPractica: boolean
  pasoGesto: GestureTutorialStep
  siluetaVisible: SilhouetteMode
  biometriaEstado: BiometricsView
  /** Refleja el estado del stream; ocultar la UI no cambia este valor. */
  camaraPausada: boolean
  modelSource: ModelSource
}

export interface MoyaStoreActions {
  setModel(model: ModelMeta | null): void
  setLoading(loading: boolean, error?: string | null): void
  clearLoadError(): void

  setSelectedPart(id: string | null): void
  setTransformMode(mode: TransformMode): void
  setGestureAxis(axis: GestureAxis): void

  setExplodeFactor(factor: number): void
  updatePartTransform(id: string, transform: TransformState): void
  updatePartState(
    id: string,
    patch: Partial<Pick<PartMeta, 'visible' | 'opacity' | 'color'>>
  ): void
  setAllPartsVisible(visible: boolean): void
  setClip(patch: Partial<ClipState>): void

  setViewerStats(patch: Partial<ViewerStats>): void
  setSystemMetrics(metrics: SystemMetrics): void
  setOnline(online: boolean, checkedAt: number): void
  setLastGesture(gesture: GestureEvent | null): void
  requestCameraReset(): void
  setModalAyuda(open: boolean): void
  setModoPractica(enabled: boolean): void
  setPasoGesto(step: GestureTutorialStep): void
  setSiluetaVisible(mode: SilhouetteMode): void
  setBiometriaEstado(view: BiometricsView): void
  setCamaraPausada(paused: boolean): void
  setModelSource(source: ModelSource): void
}

export interface MoyaStore extends MoyaStoreState, MoyaStoreActions {}

/* -------------------------------------------------------------------------- */
/*  Gestos (debounce de flancos: 350–450 ms)                                  */
/* -------------------------------------------------------------------------- */

export type SwipeDirection = 'left' | 'right' | 'up' | 'down'

export type GestureType =
  | 'pinch_start'
  | 'pinch_move'
  | 'pinch_end'
  | 'grab_start'
  | 'grab_move'
  | 'grab_end'
  | 'two_hand_scale_start'
  | 'two_hand_scale_move'
  | 'two_hand_scale_end'
  | 'point_start'
  | 'point_move'
  | 'point_end'
  | 'cut_edge_start'
  | 'cut_edge_move'
  | 'cut_edge_end'
  | 'reset_hold'
  | 'swipe_left'
  | 'swipe_right'
  | 'swipe_up'
  | 'swipe_down'

export const GESTURE_TIMING = {
  /** Cooldown/debounce de flancos para eventos discretos (ms). */
  eventCooldownMs: 400,
  /** Cooldown específico tras detectar un swipe (ms). */
  swipeCooldownMs: 450
} as const

interface GestureEventBase<T extends GestureType, P> {
  type: T
  /** Identificador estable de la mano («Left», «Right», «Unknown#1»…). */
  handId: string
  /** performance.now() en el momento de la detección. */
  timestamp: number
  /** 0..1 */
  confidence: number
  payload: P
}

export interface PointPayload {
  /** Coordenadas normalizadas [0..1] ya espejadas para coincidir con la UI. */
  position: Vec2
}

export interface MovePayload extends PointPayload {
  delta: Vec2
}

export interface ScaleStartPayload {
  center: Vec2
  initialDistance: number
}

export interface ScaleMovePayload {
  center: Vec2
  /** Ratio de distancia entre esta muestra y la anterior (~1 = sin cambio). */
  scale: number
}

export interface ScaleEndPayload {
  center: Vec2
}

export interface SwipePayload extends PointPayload {
  direction: SwipeDirection
}

export type GestureEvent =
  | GestureEventBase<'pinch_start', PointPayload>
  | GestureEventBase<'pinch_move', MovePayload>
  | GestureEventBase<'pinch_end', PointPayload>
  | GestureEventBase<'grab_start', PointPayload>
  | GestureEventBase<'grab_move', MovePayload>
  | GestureEventBase<'grab_end', PointPayload>
  | GestureEventBase<'two_hand_scale_start', ScaleStartPayload>
  | GestureEventBase<'two_hand_scale_move', ScaleMovePayload>
  | GestureEventBase<'two_hand_scale_end', ScaleEndPayload>
  | GestureEventBase<'point_start', PointPayload>
  | GestureEventBase<'point_move', MovePayload>
  | GestureEventBase<'point_end', PointPayload>
  | GestureEventBase<'cut_edge_start', PointPayload>
  | GestureEventBase<'cut_edge_move', MovePayload>
  | GestureEventBase<'cut_edge_end', PointPayload>
  | GestureEventBase<'reset_hold', PointPayload>
  | GestureEventBase<'swipe_left', SwipePayload>
  | GestureEventBase<'swipe_right', SwipePayload>
  | GestureEventBase<'swipe_up', SwipePayload>
  | GestureEventBase<'swipe_down', SwipePayload>

export interface GestureStatus {
  handCount: number
  activeGestures: string[]
  scaling: boolean
}

/* -------------------------------------------------------------------------- */
/*  Voz offline (Sprint 2/3 — contrato reservado)                             */
/* -------------------------------------------------------------------------- */

export type VoiceIntent =
  | 'load_model'
  | 'unload_model'
  | 'show_layer'
  | 'hide_layer'
  | 'toggle_layer'
  | 'set_opacity'
  | 'set_color'
  | 'explode'
  | 'implode'
  | 'reset_transform'
  | 'move_part'
  | 'rotate_part'
  | 'scale_part'
  | 'clip_enable'
  | 'clip_disable'
  | 'clip_move'
  | 'clip_rotate'
  | 'screenshot'
  | 'reset_camera'
  | 'ai_query'
  | 'help'

export interface VoiceCommand {
  intent: VoiceIntent
  entities: Record<string, string | number | boolean>
  rawText: string
  confidence: number
}

/* -------------------------------------------------------------------------- */
/*  Agente IA (Sprint 2/3 — contrato reservado)                               */
/* -------------------------------------------------------------------------- */

export interface AiContext {
  modelMeta: ModelMeta | null
  selectedPartId: string | null
  clip: ClipState
  /** 3–4 capturas 512x512 JPEG en data URL. Nunca salen del Main si está offline. */
  screenshots: string[]
}

export interface AiRequest {
  question: string
  context: AiContext
}

export interface AiResponse {
  ok: boolean
  answer?: string
  error?: string
  model?: string
}

/* -------------------------------------------------------------------------- */
/*  Workers (Sprint 2/3 — contrato reservado)                                 */
/* -------------------------------------------------------------------------- */

export interface CadWorkerRequest {
  type: 'convert'
  payload: { fileName: string; data: ArrayBuffer }
}

export interface CadWorkerResponse {
  type: 'result' | 'error'
  payload: { glb: ArrayBuffer; fileName: string } | { message: string }
}

export interface CsgWorkerRequest {
  type: 'cut'
  payload: {
    meshA: { positions: Float32Array; indices: Uint32Array }
    meshB: { positions: Float32Array; indices: Uint32Array }
    operation: 'subtract' | 'intersect' | 'union'
  }
}
