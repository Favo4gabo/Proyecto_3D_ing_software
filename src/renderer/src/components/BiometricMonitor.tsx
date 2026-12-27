import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Check, ChevronLeft, ChevronRight, Cpu, EyeOff, Gauge, Hand, Loader2, Maximize2, MemoryStick, Minimize2 } from 'lucide-react'
import { es } from '../i18n/es'
import { sceneController } from '../engine/SceneController'
import { useMoyaStore } from '../store/useMoyaStore'
import { HandTracker, type HandTrackerStatus } from '../vision/HandTracker'
import { PracticeEngine, type PracticeSnapshot } from '../practice/PracticeEngine'
import { PRACTICE_AUTO_ADVANCE_MS, PRACTICE_STEPS } from '../practice/practiceSteps'
import { PracticeGuideOverlay } from './PracticeGuideOverlay'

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
  const panelRef = useRef<HTMLElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const trackerRef = useRef<HandTracker | null>(null)
  const practiceEngineRef = useRef(new PracticeEngine())
  const advanceTimerRef = useRef<number | null>(null)
  const completedStepRef = useRef<string | null>(null)
  const lastProgressPublishRef = useRef(0)
  const [practice, setPractice] = useState<PracticeSnapshot>({ progress: 0, completed: false })

  const fps = useMoyaStore((state) => state.viewerStats.fps)
  const ramMB = useMoyaStore((state) => state.systemMetrics.ramMB)
  const cpuPercent = useMoyaStore((state) => state.systemMetrics.cpuPercent)
  const lastGesture = useMoyaStore((state) => state.lastGesture)
  const online = useMoyaStore((state) => state.online)
  const biometriaEstado = useMoyaStore((state) => state.biometriaEstado)
  const modoPractica = useMoyaStore((state) => state.modoPractica)
  const modelSource = useMoyaStore((state) => state.modelSource)
  const pasoGesto = useMoyaStore((state) => state.pasoGesto)
  const siluetaVisible = useMoyaStore((state) => state.siluetaVisible)
  const camaraPausada = useMoyaStore((state) => state.camaraPausada)
  const expanded = biometriaEstado === 'expandido'
  const panelVisibility = expanded
    ? 'pointer-events-auto w-[292px] rounded-2xl border border-slate-700/60 bg-[#080f1b]/90 p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)] backdrop-blur-xl'
    : 'pointer-events-none fixed -left-[10000px] top-0 w-[292px] opacity-0'

  /* Cámara + MediaPipe offline + gestos */
  useEffect(() => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video) return undefined

    const tracker = new HandTracker({
      video,
      overlay,
      onStatus: (next) => {
        setStatus(next)
        useMoyaStore.getState().setCamaraPausada(
          next.phase === 'stopped' || next.phase === 'idle' || next.phase === 'error'
        )
      },
      onGestures: (events) => {
        const state = useMoyaStore.getState()
        if (state.modalAyuda && !state.modoPractica) return
        for (const event of events) {
          sceneController.handleGesture(event)
        }
      },
      onFrame: (frame) => {
        const state = useMoyaStore.getState()
        if (!state.modoPractica || state.modelSource !== 'practice' || state.camaraPausada) return
        if (completedStepRef.current === state.pasoGesto) return

        const next = practiceEngineRef.current.update(state.pasoGesto, frame, state.transformMode)
        const now = performance.now()
        const firstCompletion = next.completed && completedStepRef.current !== state.pasoGesto
        if (firstCompletion || (!next.completed && now - lastProgressPublishRef.current >= 80)) {
          lastProgressPublishRef.current = now
          setPractice(next)
        }

        if (next.completed && completedStepRef.current !== state.pasoGesto) {
          completedStepRef.current = state.pasoGesto
          const completedStep = state.pasoGesto
          advanceTimerRef.current = window.setTimeout(() => {
            const current = useMoyaStore.getState()
            if (!current.modoPractica || current.pasoGesto !== completedStep) return
            const index = PRACTICE_STEPS.findIndex((item) => item.id === completedStep)
            current.setPasoGesto(PRACTICE_STEPS[(index + 1) % PRACTICE_STEPS.length]!.id)
          }, PRACTICE_AUTO_ADVANCE_MS)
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

  useEffect(() => {
    trackerRef.current?.setSkeletonVisible(siluetaVisible !== 'ocultar')
  }, [siluetaVisible])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    if (expanded) panel.removeAttribute('inert')
    else panel.setAttribute('inert', '')
  }, [expanded])

  useEffect(() => {
    practiceEngineRef.current.reset(pasoGesto)
    completedStepRef.current = null
    if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current)
    advanceTimerRef.current = null
    lastProgressPublishRef.current = 0
    setPractice({ progress: 0, completed: false })
  }, [modoPractica, pasoGesto, camaraPausada])

  useEffect(() => () => {
    if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current)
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
      useMoyaStore.getState().setCamaraPausada(true)
      tracker.stop()
    } else {
      useMoyaStore.getState().setCamaraPausada(false)
      void tracker.start()
    }
  }

  const practiceStepIndex = PRACTICE_STEPS.findIndex((step) => step.id === pasoGesto)
  const movePracticeStep = (direction: -1 | 1): void => {
    const next = (practiceStepIndex + direction + PRACTICE_STEPS.length) % PRACTICE_STEPS.length
    useMoyaStore.getState().setPasoGesto(PRACTICE_STEPS[next]!.id)
  }

  return (
    <>
    <section ref={panelRef} aria-hidden={!expanded} className={panelVisibility}>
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

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={toggleCamera}
            title={isRunning ? es.actions.pauseCamera : es.actions.startCamera}
            aria-label={isRunning ? es.actions.pauseCamera : es.actions.startCamera}
            className="icon-btn h-7 w-7"
          >
            {isRunning ? <CameraOff size={12} /> : <Camera size={12} />}
          </button>
          <button
            type="button"
            onClick={() => useMoyaStore.getState().setBiometriaEstado('minimizado')}
            title={es.monitor.minimize}
            aria-label={es.monitor.minimize}
            className="icon-btn h-7 w-7"
          >
            <Minimize2 size={13} />
          </button>
          <button
            type="button"
            onClick={() => useMoyaStore.getState().setBiometriaEstado('cerrado')}
            title={es.monitor.hide}
            aria-label={es.monitor.hide}
            className="icon-btn h-7 w-7"
          >
            <EyeOff size={13} />
          </button>
        </div>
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
        {modoPractica && modelSource === 'practice' ? (
          <PracticeGuideOverlay
            step={pasoGesto}
            mode={siluetaVisible}
            progress={practice.progress}
            completed={practice.completed}
          />
        ) : null}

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

      {modoPractica && modelSource === 'practice' ? (
        <div className="mt-2 space-y-1.5">
          <div className={`flex min-h-9 items-center gap-2 rounded-lg border px-2.5 py-2 ${practice.completed ? 'border-emerald-400/30 bg-emerald-400/[0.07]' : 'border-slate-800 bg-slate-950/55'}`}>
            {practice.completed ? (
              <span className="gesture-check-pop grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                <Check size={13} strokeWidth={3} />
              </span>
            ) : (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
            )}
            <p
              className={`min-w-0 flex-1 truncate text-[9px] font-semibold ${practice.completed ? 'text-emerald-200' : isReady ? 'text-slate-300' : 'text-amber-200'}`}
              title={practice.completed ? es.tutorial.completed : isReady ? es.tutorial.steps[pasoGesto].instruction : es.tutorial.cameraRequired}
            >
              {!isReady
                ? es.tutorial.cameraRequired
                : practice.completed
                  ? es.tutorial.completed
                  : es.tutorial.steps[pasoGesto].instruction}
            </p>
            {isReady ? (
              <div
                role="progressbar"
                aria-label={es.tutorial.currentStep}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.max(0, Math.min(1, practice.progress)) * 100)}
                className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-slate-800"
              >
                <div className={`h-full rounded-full transition-[width] duration-100 ${practice.completed ? 'bg-emerald-400' : 'bg-sky-400'}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, practice.progress)) * 100)}%` }} />
              </div>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-1">
            <button type="button" className="icon-btn h-6 w-6" onClick={() => movePracticeStep(-1)} title={es.tutorial.previous} aria-label={es.tutorial.previous}>
              <ChevronLeft size={13} />
            </button>
            <p className="min-w-0 flex-1 truncate text-center text-[9px] font-semibold text-slate-300">
              {practiceStepIndex + 1}/{PRACTICE_STEPS.length} · {es.tutorial.steps[pasoGesto].title}
            </p>
            <button type="button" className="icon-btn h-6 w-6" onClick={() => movePracticeStep(1)} title={es.tutorial.next} aria-label={es.tutorial.next}>
              <ChevronRight size={13} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-slate-950/50 p-1" role="group" aria-label={es.tutorial.title}>
            {(['guia', 'esqueleto', 'ocultar'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => useMoyaStore.getState().setSiluetaVisible(mode)}
                aria-pressed={siluetaVisible === mode}
                className={`rounded-md px-1 py-1 text-[9px] font-semibold transition-colors ${siluetaVisible === mode ? 'bg-sky-400/15 text-sky-100' : 'text-slate-500 hover:text-slate-200'}`}
              >
                {es.tutorial.silhouette[mode]}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            <button type="button" className="btn-secondary flex-1 justify-center px-1.5 py-1.5 text-[9px]" onClick={() => useMoyaStore.getState().setModoPractica(false)}>
              {es.tutorial.skip}
            </button>
            <button type="button" className="btn-danger-ghost flex-1 justify-center px-1.5 py-1.5 text-[9px]" onClick={() => sceneController.unloadModel()}>
              {es.tutorial.exitDemo}
            </button>
          </div>
        </div>
      ) : null}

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
    {biometriaEstado === 'minimizado' ? (
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-slate-700/80 bg-[#080f1b]/95 px-3 py-2 shadow-xl backdrop-blur-xl">
        <span className={`h-2 w-2 rounded-full ${isReady ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-slate-600'}`} />
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">{es.monitor.title}</span>
        <span className="font-mono text-[10px] text-sky-200">{fps > 0 ? `${fps} FPS` : '— FPS'}</span>
        <span className="text-[9px] text-slate-500">{camaraPausada ? es.monitor.cameraPaused : es.monitor.cameraRunning}</span>
        <button
          type="button"
          className="icon-btn h-6 w-6"
          onClick={() => useMoyaStore.getState().setBiometriaEstado('expandido')}
          title={es.monitor.restore}
          aria-label={es.monitor.restore}
        >
          <Maximize2 size={12} />
        </button>
      </div>
    ) : null}
    </>
  )
}
