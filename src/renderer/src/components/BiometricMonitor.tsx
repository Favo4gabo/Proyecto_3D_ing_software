import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Cpu, Gauge, Hand, Loader2, MemoryStick } from 'lucide-react'
import { es } from '../i18n/es'
import { sceneController } from '../engine/SceneController'
import { useMoyaStore } from '../store/useMoyaStore'
import { HandTracker, type HandTrackerStatus } from '../vision/HandTracker'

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
export function BiometricMonitor(): JSX.Element {
  const [status, setStatus] = useState<HandTrackerStatus>(INITIAL_STATUS)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const trackerRef = useRef<HandTracker | null>(null)

  const fps = useMoyaStore((state) => state.viewerStats.fps)
  const ramMB = useMoyaStore((state) => state.systemMetrics.ramMB)
  const cpuPercent = useMoyaStore((state) => state.systemMetrics.cpuPercent)
  const lastGesture = useMoyaStore((state) => state.lastGesture)
  const online = useMoyaStore((state) => state.online)

  /* Cámara + MediaPipe offline + gestos */
  useEffect(() => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video) return undefined

    const tracker = new HandTracker({
      video,
      overlay,
      onStatus: (next) => setStatus(next),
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
    if (!tracker) return
    if (RUNNING_PHASES.includes(tracker.getStatus().phase)) {
      tracker.stop()
    } else {
      void tracker.start()
    }
  }

  return (
    <section className="pointer-events-auto w-[292px] rounded-2xl border border-slate-700/60 bg-[#080f1b]/90 p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)] backdrop-blur-xl">
      {/* Cabecera */}
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border ${
              isReady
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
            <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-slate-950/70 px-2 py-0.5 backdrop-blur-sm">
              <span className="dot-pulse h-1.5 w-1.5 rounded-full bg-emerald-400 text-emerald-400" />
              <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-emerald-200">
                {phaseLabel}
              </span>
            </div>
            <div className="absolute right-2 top-2 rounded-full border border-sky-400/25 bg-slate-950/70 px-2 py-0.5 font-mono text-[9px] font-semibold text-sky-200 backdrop-blur-sm">
              {status.delegate ? es.monitor.delegate[status.delegate] : '—'}
            </div>
            <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-950/70 px-2 py-0.5 backdrop-blur-sm">
              <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                {es.monitor.stats.hands}
              </span>
              <span className="font-mono text-[10px] font-bold text-sky-200">
                {status.handCount}
              </span>
            </div>
            {online ? null : (
              <div className="absolute bottom-2 right-2 rounded-full border border-amber-400/25 bg-slate-950/70 px-2 py-0.5 text-[9px] font-semibold text-amber-200 backdrop-blur-sm">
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
