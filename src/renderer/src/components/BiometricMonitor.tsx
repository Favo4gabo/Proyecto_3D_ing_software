import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Box,
  Camera,
  CameraOff,
  Cpu,
  Gauge,
  Hand,
  Loader2,
  Lock,
  MemoryStick,
  MousePointer2,
  Unlock,
  Video
} from 'lucide-react'
import { es } from '../i18n/es'
import { sceneController } from '../engine/SceneController'
import { useMoyaStore } from '../store/useMoyaStore'
import {
  HandTracker,
  type HandPointerState,
  type HandTrackerStatus
} from '../vision/HandTracker'

interface BiometricMonitorProps {
  onHandPointers?: (pointers: HandPointerState[]) => void
}

const INITIAL_STATUS: HandTrackerStatus = {
  phase: 'idle',
  delegate: null,
  error: null,
  handCount: 0,
  activeGestures: [],
  scaling: false
}

const RUNNING_PHASES: ReadonlyArray<HandTrackerStatus['phase']> = [
  'requesting-camera',
  'loading-model',
  'ready'
]

/**
 * Monitor biométrico: vista previa de cámara con landmarks, estado del
 * HandTracker offline, último gesto detectado y métricas del sistema
 * (FPS del render, RAM y CPU de los procesos de Electron).
 */
export function BiometricMonitor({ onHandPointers }: BiometricMonitorProps): JSX.Element {
  const [status, setStatus] = useState<HandTrackerStatus>(INITIAL_STATUS)
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const trackerRef = useRef<HandTracker | null>(null)
  const onHandPointersRef = useRef<BiometricMonitorProps['onHandPointers']>(onHandPointers)
  onHandPointersRef.current = onHandPointers

  const fps = useMoyaStore((state) => state.viewerStats.fps)
  const ramMB = useMoyaStore((state) => state.systemMetrics.ramMB)
  const cpuPercent = useMoyaStore((state) => state.systemMetrics.cpuPercent)
  const lastGesture = useMoyaStore((state) => state.lastGesture)
  const online = useMoyaStore((state) => state.online)
  const gesturesLocked = useMoyaStore((state) => state.gesturesLocked)
  const gestureTarget = useMoyaStore((state) => state.gestureTarget)
  const preferredDelegate = useMoyaStore((state) => state.preferredDelegate)
  const setGesturesLocked = useMoyaStore((state) => state.setGesturesLocked)
  const setGestureTarget = useMoyaStore((state) => state.setGestureTarget)
  const setPreferredDelegate = useMoyaStore((state) => state.setPreferredDelegate)

  const refreshCameras = useCallback(async (): Promise<void> => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const videoInputs = devices.filter((device) => device.kind === 'videoinput')
      setCameras(videoInputs)

      const activeId = trackerRef.current?.getDeviceId() ?? ''
      if (activeId && !videoInputs.some((device) => device.deviceId === activeId)) {
        setSelectedDeviceId('')
      } else {
        setSelectedDeviceId(activeId)
      }
    } catch {
      // Enumerar dispositivos es opcional; no bloquea el visor.
    }
  }, [])

  /* Cámara + MediaPipe offline + gestos */
  useEffect(() => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video) {
      return undefined
    }

    const tracker = new HandTracker({
      video,
      overlay,
      preferredDelegate: useMoyaStore.getState().preferredDelegate,
      onStatus: (next) => setStatus(next),
      onPointers: (pointers) => {
        onHandPointersRef.current?.(pointers)
      },
      onGestures: (events) => {
        for (const event of events) {
          sceneController.handleGesture(event)
        }
      }
    })
    trackerRef.current = tracker
    setStatus(tracker.getStatus())
    void tracker.start()

    return () => {
      trackerRef.current = null
      tracker.dispose()
    }
  }, [])

  /* Lista de cámaras (se refresca al estar lista la cámara y ante devicechange) */
  useEffect(() => {
    void refreshCameras()

    const mediaDevices = navigator.mediaDevices
    if (!mediaDevices?.addEventListener) {
      return undefined
    }

    const handleDeviceChange = (): void => {
      void refreshCameras()
    }
    mediaDevices.addEventListener('devicechange', handleDeviceChange)

    return () => {
      mediaDevices.removeEventListener('devicechange', handleDeviceChange)
    }
  }, [refreshCameras])

  useEffect(() => {
    if (status.phase === 'ready') {
      void refreshCameras()
    }
  }, [status.phase, refreshCameras])

  /* Métricas del proceso (Main → IPC) */
  useEffect(() => {
    const api = window.moyaAPI
    if (!api) return undefined
    let active = true

    const poll = async (): Promise<void> => {
      try {
        const metrics = await api.getMetrics()
        if (active) useMoyaStore.getState().setSystemMetrics(metrics)
      } catch {
        // Sin métricas no se interrumpe la sesión.
      }
    }

    void poll()
    const timer = window.setInterval(() => {
      void poll()
    }, 1500)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const isRunning = RUNNING_PHASES.includes(status.phase)
  const isBusy = status.phase === 'requesting-camera' || status.phase === 'loading-model'
  const isReady = status.phase === 'ready'
  const phaseLabel = es.monitor.phases[status.phase]
  const errorMessage = status.phase === 'error' && status.error ? es.monitor.errors[status.error] : null
  const lastGestureLabel = lastGesture ? es.gestures.labels[lastGesture.type] : es.gestures.none

  const toggleCamera = (): void => {
    const tracker = trackerRef.current
    if (!tracker) {
      return
    }
    if (RUNNING_PHASES.includes(tracker.getStatus().phase)) {
      tracker.stop()
    } else {
      void tracker.start()
    }
  }

  const handleSelectCamera = (deviceId: string): void => {
    setSelectedDeviceId(deviceId)
    void trackerRef.current?.setDeviceId(deviceId || null)
  }

  const activeDelegate = status.delegate ?? preferredDelegate
  const nextDelegate = activeDelegate === 'GPU' ? 'CPU' : 'GPU'

  const handleToggleDelegate = (): void => {
    setPreferredDelegate(nextDelegate)
    void trackerRef.current?.setPreferredDelegate(nextDelegate)
  }

  return (
    <section className="pointer-events-auto w-[292px] rounded-2xl border border-slate-700/60 bg-[#080f1b]/95 p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]">
      {/* Cabecera */}
      <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border ${
              gesturesLocked
                ? 'border-amber-400/35 bg-amber-400/15 text-amber-300'
                : isReady
                  ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                  : 'border-slate-700/80 bg-slate-800/60 text-slate-400'
            }`}
          >
            <Hand size={13} />
          </span>
          <h2 className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">
            {es.monitor.title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setGesturesLocked(!gesturesLocked)}
            aria-pressed={gesturesLocked}
            aria-label={gesturesLocked ? es.actions.unlockGestures : es.actions.lockGestures}
            title={gesturesLocked ? es.actions.unlockGesturesTitle : es.actions.lockGesturesTitle}
            className={`grid h-6 w-6 place-items-center rounded-lg border transition-colors ${
              gesturesLocked
                ? 'border-amber-400/45 bg-amber-500/20 text-amber-200 hover:border-amber-300/70'
                : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-sky-400/40 hover:text-sky-200'
            }`}
          >
            {gesturesLocked ? <Lock size={12} /> : <Unlock size={12} />}
          </button>

          <button
            type="button"
            onClick={toggleCamera}
            title={isRunning ? es.actions.pauseCamera : es.actions.startCamera}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/60 px-2 py-1 text-[10px] font-semibold text-slate-300 transition-colors hover:border-sky-400/40 hover:text-sky-200"
          >
            {isRunning ? <CameraOff size={12} /> : <Camera size={12} />}
            {isRunning ? es.actions.pauseCamera : es.actions.startCamera}
          </button>
        </div>
      </div>

      {/* Modo gestual: Pieza vs Modelo */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          {es.monitor.gestureTargetLabel}
        </span>
        <div
          role="group"
          aria-label={es.monitor.gestureTargetLabel}
          className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-950/70 p-0.5"
        >
          <button
            type="button"
            aria-pressed={gestureTarget === 'part'}
            title={es.monitor.gestureTargetTitles.part}
            onClick={() => setGestureTarget('part')}
            className={`flex items-center justify-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              gestureTarget === 'part'
                ? 'bg-sky-500/20 text-sky-200 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.4)]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MousePointer2 size={11} />
            <span>{es.monitor.gestureTargets.part}</span>
          </button>
          <button
            type="button"
            aria-pressed={gestureTarget === 'model'}
            title={es.monitor.gestureTargetTitles.model}
            onClick={() => setGestureTarget('model')}
            className={`flex items-center justify-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              gestureTarget === 'model'
                ? 'bg-indigo-500/25 text-indigo-200 shadow-[inset_0_0_0_1px_rgba(129,140,248,0.45)]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Box size={11} />
            <span>{es.monitor.gestureTargets.model}</span>
          </button>
        </div>
      </div>

      {/* Selector de cámara (solo visible con 2 o más dispositivos de vídeo) */}
      {cameras.length >= 2 ? (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2 py-1">
          <Video size={12} className="shrink-0 text-slate-400" />
          <select
            aria-label={es.monitor.cameraSelectLabel}
            value={selectedDeviceId}
            onChange={(event) => handleSelectCamera(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[10px] font-medium text-slate-200 outline-none"
          >
            <option value="" className="bg-[#080f1b] text-slate-200">
              {es.monitor.cameraDefault}
            </option>
            {cameras.map((device, index) => (
              <option
                key={device.deviceId}
                value={device.deviceId}
                className="bg-[#080f1b] text-slate-200"
              >
                {device.label.trim() || es.monitor.cameraFallback(index + 1)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* Vista previa de cámara + landmarks */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-800 bg-[#03060c]">
        <video
          ref={videoRef}
          muted
          autoPlay
          playsInline
          aria-label={es.monitor.cameraAlt}
          className={`h-full w-full scale-x-[-1] object-cover transition-opacity duration-300 ${
            isReady ? 'opacity-100' : 'opacity-25'
          }`}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/40 via-transparent to-slate-950/70" />
        <canvas
          ref={overlayRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 h-full w-full scale-x-[-1] transition-opacity duration-300 ${
            isReady ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Estado superpuesto */}
        {!isReady ? (
          <div className="absolute inset-0 grid place-items-center px-5 text-center">
            {isBusy ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 size={24} className="animate-spin text-sky-400" />
                <p className="text-[11px] font-medium text-sky-100/90">{phaseLabel}</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5">
                <div
                  className={`grid h-10 w-10 place-items-center rounded-xl border ${
                    status.phase === 'error'
                      ? 'border-amber-400/25 bg-amber-400/10 text-amber-300'
                      : 'border-slate-700 bg-slate-900/80 text-slate-500'
                  }`}
                >
                  <CameraOff size={18} />
                </div>
                <p className="text-[11px] font-semibold text-slate-200">{phaseLabel}</p>
                {errorMessage ? (
                  <p className="max-w-[210px] text-[10px] leading-snug text-amber-200/75">
                    {errorMessage}
                  </p>
                ) : status.phase === 'stopped' || status.phase === 'idle' ? (
                  <p className="max-w-[190px] text-[10px] leading-snug text-slate-500">
                    {es.monitor.offlineHint}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {/* Insignias dentro del vídeo */}
        {isReady ? (
          <>
            <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-slate-950/85 px-2 py-0.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  gesturesLocked
                    ? 'bg-amber-400 text-amber-400'
                    : 'dot-pulse bg-emerald-400 text-emerald-400'
                }`}
              />
              <span
                className={`text-[9px] font-semibold uppercase tracking-[0.12em] ${
                  gesturesLocked ? 'text-amber-200' : 'text-emerald-200'
                }`}
              >
                {gesturesLocked ? es.monitor.gesturesLockedBadge : phaseLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleDelegate}
              title={es.monitor.delegateToggleTitle(nextDelegate)}
              className={`absolute right-2 top-2 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold transition-colors ${
                activeDelegate === 'GPU'
                  ? 'border-sky-400/40 bg-slate-950/85 text-sky-200 hover:border-sky-300'
                  : 'border-indigo-400/40 bg-slate-950/85 text-indigo-200 hover:border-indigo-300'
              }`}
            >
              {es.monitor.delegate[activeDelegate]}
            </button>
            <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-950/85 px-2 py-0.5">
              <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                {es.monitor.stats.hands}
              </span>
              <span className="font-mono text-[10px] font-bold text-sky-200">
                {status.handCount}
              </span>
            </div>
            {online ? null : (
              <div className="absolute bottom-2 right-2 rounded-full border border-amber-400/25 bg-slate-950/85 px-2 py-0.5 text-[9px] font-semibold text-amber-200">
                {es.connectivity.offline}
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Métricas */}
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-2 py-1.5">
          <div className="flex items-center gap-1 text-slate-500">
            <Gauge size={11} />
            <span className="text-[9px] font-semibold uppercase tracking-[0.12em]">
              {es.monitor.stats.fps}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[14px] font-semibold leading-none text-sky-200">
            {fps > 0 ? fps : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-2 py-1.5">
          <div className="flex items-center gap-1 text-slate-500">
            <MemoryStick size={11} />
            <span className="text-[9px] font-semibold uppercase tracking-[0.12em]">
              {es.monitor.stats.ram}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[14px] font-semibold leading-none text-indigo-200">
            {ramMB > 0 ? `${Math.round(ramMB)}` : '—'}
            {ramMB > 0 ? <span className="ml-0.5 text-[9px] font-medium text-slate-500">MB</span> : null}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-2 py-1.5">
          <div className="flex items-center gap-1 text-slate-500">
            <Cpu size={11} />
            <span className="text-[9px] font-semibold uppercase tracking-[0.12em]">
              {es.monitor.stats.cpu}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[14px] font-semibold leading-none text-emerald-200">
            {cpuPercent > 0 ? `${Math.round(cpuPercent)}%` : '—'}
          </p>
        </div>
      </div>

      {/* Último gesto */}
      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-950/40 px-2.5 py-1.5">
        <span className="shrink-0 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          {es.monitor.lastGesture}
        </span>
        <span
          className={`truncate text-right text-[11px] font-semibold ${
            lastGesture ? 'text-sky-200' : 'text-slate-600'
          }`}
        >
          {lastGestureLabel}
        </span>
      </div>
    </section>
  )
}
