import { useCallback, useEffect, useRef } from 'react'
import {
  AlertTriangle,
  Box,
  FolderOpen,
  Hand,
  Loader2,
  Scissors,
  X
} from 'lucide-react'
import { es } from './i18n/es'
import { sceneController } from './engine/SceneController'
import { useMoyaStore } from './store/useMoyaStore'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { EmptyState } from './components/EmptyState'
import { BiometricMonitor } from './components/BiometricMonitor'
import { GesturesHelpModal } from './components/help/GesturesHelpModal'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function App(): JSX.Element {
  const model = useMoyaStore((state) => state.model)
  const loading = useMoyaStore((state) => state.loading)
  const loadError = useMoyaStore((state) => state.loadError)
  const clearLoadError = useMoyaStore((state) => state.clearLoadError)
  const clip = useMoyaStore((state) => state.clip)
  const explodeFactor = useMoyaStore((state) => state.explodeFactor)
  const modalAyuda = useMoyaStore((state) => state.modalAyuda)
  const modelSource = useMoyaStore((state) => state.modelSource)

  const viewportRef = useRef<HTMLDivElement | null>(null)

  /* Montaje del motor Three.js (renderer, cámara, luces, gizmos) */
  useEffect(() => {
    const container = viewportRef.current
    if (!container) return undefined
    sceneController.mount(container)
    return () => {
      sceneController.unmount()
    }
  }, [])

  /* Conectividad (main → IPC). Sin red la app sigue siendo 100 % funcional. */
  useEffect(() => {
    const api = window.moyaAPI
    if (!api) {
      useMoyaStore.getState().setLoading(false, es.errors.noBridge)
      return undefined
    }

    let active = true
    void api
      .getConnectivity()
      .then((state) => {
        if (active) useMoyaStore.getState().setOnline(state.online, state.checkedAt)
      })
      .catch(() => {
        // El monitor de conectividad reintentará; no es un error bloqueante.
      })

    const unsubscribe = api.onConnectivityChanged((state) => {
      useMoyaStore.getState().setOnline(state.online, state.checkedAt)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const openModel = useCallback(async (): Promise<void> => {
    const store = useMoyaStore.getState()
    const api = window.moyaAPI
    if (!api) {
      store.setLoading(false, es.errors.noBridge)
      return
    }

    let result
    try {
      result = await api.openModelFiles()
    } catch (error) {
      const message = error instanceof Error ? error.message : es.errors.dialogFailed
      store.setLoading(false, message)
      return
    }

    if (result.canceled) return
    if (result.error) {
      store.setLoading(false, result.error)
      return
    }
    if (result.files.length === 0) {
      store.setLoading(false, es.errors.emptySelection)
      return
    }

    await sceneController.loadFiles(result.files, 'user')
  }, [])

  const loadDemo = useCallback(async (withPractice: boolean): Promise<void> => {
    const store = useMoyaStore.getState()
    if (store.loading) return
    store.setModalAyuda(false)
    store.setLoading(true, null)

    try {
      const response = await fetch('moya://models/demo-gestos.glb')
      if (!response.ok) throw new Error(es.tutorial.modelError)
      const data = new Uint8Array(await response.arrayBuffer())
      if (data.byteLength === 0 || data.byteLength > 2 * 1024 * 1024) {
        throw new Error(es.tutorial.modelError)
      }
      const loaded = await sceneController.loadFiles(
        [{ name: 'demo-gestos.glb', ext: 'glb', size: data.byteLength, data }],
        'practice'
      )
      if (!loaded) return

      const current = useMoyaStore.getState()
      current.setModoPractica(withPractice)
      if (withPractice) current.setBiometriaEstado('expandido')
    } catch (error) {
      const message = error instanceof Error ? error.message : es.tutorial.modelError
      useMoyaStore.getState().setLoading(false, message)
    }
  }, [])

  const handleOpenModel = useCallback((): void => {
    void openModel()
  }, [openModel])

  const handleResetCamera = useCallback((): void => {
    useMoyaStore.getState().requestCameraReset()
  }, [])

  const handleCloseModel = useCallback((): void => {
    sceneController.unloadModel()
  }, [])

  const showEmpty = !model && !loading && !loadError
  const showError = !model && !loading && Boolean(loadError)
  const explodePercent = Math.round(explodeFactor * 100)

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#050910] text-slate-100">
      {/* Fondo ambiental */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-48 -top-48 h-[520px] w-[520px] rounded-full bg-sky-500/[0.08] blur-[140px]" />
        <div className="absolute -bottom-56 right-1/3 h-[560px] w-[560px] rounded-full bg-indigo-600/[0.09] blur-[150px]" />
      </div>

      <TopBar
        onOpenModel={handleOpenModel}
        onResetCamera={handleResetCamera}
        onCloseModel={handleCloseModel}
      />

      {modalAyuda ? (
        <GesturesHelpModal
          hasUserModel={Boolean(model && modelSource === 'user')}
          loading={loading}
          onClose={() => useMoyaStore.getState().setModalAyuda(false)}
          onLoadDemo={() => void loadDemo(false)}
          onStartPractice={() => void loadDemo(true)}
        />
      ) : null}

      <div className="relative z-10 flex min-h-0 flex-1 gap-3 p-3">
        {/* Visor 3D */}
        <main
          aria-label={es.app.aria.mainRegion}
          className="viewport-grid relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-slate-700/60 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]"
        >
          <div ref={viewportRef} className="absolute inset-0 z-0" />

          {/* Viñeta / profundidad (no intercepta el puntero) */}
          <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_center,transparent_42%,rgba(2,6,15,0.55)_100%)]" />

          {/* Información del modelo */}
          {model ? (
            <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-310px)] flex-wrap items-center gap-2">
              <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-700/60 bg-[#080f1b]/85 px-3 py-2 backdrop-blur-md">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-sky-400/25 bg-sky-400/10 text-sky-300">
                  <Box size={16} />
                </span>
                <div className="min-w-0">
                  <p
                    className="truncate text-[13px] font-semibold text-white"
                    title={model.name}
                  >
                    {model.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap font-mono text-[10px] text-slate-400">
                    <span>.{model.format.toUpperCase()}</span>
                    <span className="h-1 w-1 rounded-full bg-slate-600" />
                    <span>
                      {model.parts.length} {es.modelInfo.parts}
                    </span>
                    <span className="h-1 w-1 rounded-full bg-slate-600" />
                    <span>
                      {model.triangleCount.toLocaleString('es-ES')} {es.modelInfo.triangles}
                    </span>
                    <span className="hidden h-1 w-1 rounded-full bg-slate-600 sm:block" />
                    <span className="hidden sm:inline">{formatBytes(model.sizeBytes)}</span>
                  </p>
                </div>
              </div>

              {clip.enabled ? (
                <span className="chip chip-sky border-sky-400/30 bg-[#080f1b]/85 backdrop-blur-md">
                  <Scissors size={11} />
                  {es.viewport.clipActive}
                </span>
              ) : null}

              {explodePercent > 0 ? (
                <span className="chip border-indigo-400/25 bg-[#080f1b]/85 text-indigo-200 backdrop-blur-md">
                  {es.viewport.explodeActive(explodePercent)}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Estado vacío / error */}
          {showEmpty || showError ? (
            <div className="absolute inset-y-0 left-0 right-[304px] z-10 grid place-items-center p-4">
              {showEmpty ? (
                <EmptyState
                  onOpenModel={handleOpenModel}
                  onOpenDemo={() => void loadDemo(false)}
                  disabled={loading}
                />
              ) : null}
              {showError ? (
                <div className="animate-fade-up w-full max-w-[480px] rounded-3xl border border-amber-400/20 bg-[#0b101b]/90 p-7 text-center shadow-[0_40px_120px_-40px_rgba(245,158,11,0.25)] backdrop-blur-2xl">
                  <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-amber-400/25 bg-amber-400/10 text-amber-300">
                    <AlertTriangle size={26} />
                  </div>
                  <p className="section-label mb-2 text-amber-300/80">{es.errors.eyebrow}</p>
                  <h2 className="mb-2 text-[21px] font-bold tracking-tight text-white">
                    {es.errors.title}
                  </h2>
                  <p className="mx-auto mb-5 max-w-[400px] break-words rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-300">
                    {loadError ?? es.errors.generic}
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button type="button" className="btn-primary" onClick={handleOpenModel}>
                      <FolderOpen size={15} />
                      {es.actions.retry}
                    </button>
                    <button type="button" className="btn-secondary" onClick={clearLoadError}>
                      <X size={15} />
                      {es.actions.dismiss}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Error no bloqueante cuando ya hay un modelo en pantalla */}
          {loadError && model && !loading ? (
            <div className="absolute left-1/2 top-3 z-30 flex max-w-[520px] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-amber-400/25 bg-[#140f08]/95 px-3 py-2 text-left shadow-xl backdrop-blur-md">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-300" />
              <p className="text-[11px] leading-snug text-amber-100">{loadError}</p>
              <button
                type="button"
                onClick={clearLoadError}
                aria-label={es.actions.dismiss}
                title={es.actions.dismiss}
                className="ml-1 grid h-5 w-5 shrink-0 place-items-center rounded-md text-amber-300/70 hover:bg-amber-400/10 hover:text-amber-100"
              >
                <X size={13} />
              </button>
            </div>
          ) : null}

          {/* Cargando */}
          {loading ? (
            <div className="absolute inset-0 z-20 grid place-items-center bg-[#040811]/55 backdrop-blur-[3px]">
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-sky-400/20 bg-[#080f1b]/90 px-7 py-6 shadow-[0_30px_80px_-30px_rgba(56,189,248,0.45)]">
                <div className="relative grid h-12 w-12 place-items-center">
                  <span className="absolute inset-0 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
                  <Loader2 size={19} className="animate-spin text-sky-300" />
                </div>
                <div className="text-center">
                  <p className="text-[13px] font-semibold text-white">{es.loading.title}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{es.loading.subtitle}</p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Leyenda de gestos */}
          {model ? (
            <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden w-[300px] rounded-xl border border-slate-700/60 bg-[#070d18]/85 p-3 backdrop-blur-md lg:block">
              <div className="mb-2 flex items-center gap-1.5">
                <Hand size={13} className="text-sky-300" />
                <p className="section-label text-slate-400">{es.gestures.legendTitle}</p>
              </div>
              <ul className="space-y-1.5">
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[86px] shrink-0 rounded-md border border-sky-400/20 bg-sky-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-sky-200">
                    {es.gestures.pinch}
                  </span>
                  <span className="text-slate-400">{es.gestures.pinchDesc}</span>
                </li>
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[86px] shrink-0 rounded-md border border-indigo-400/20 bg-indigo-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-indigo-200">
                    {es.gestures.fist}
                  </span>
                  <span className="text-slate-400">{es.gestures.fistDesc}</span>
                </li>
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[86px] shrink-0 rounded-md border border-emerald-400/20 bg-emerald-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-emerald-200">
                    {es.gestures.palm}
                  </span>
                  <span className="text-slate-400">{es.gestures.palmDesc}</span>
                </li>
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[86px] shrink-0 rounded-md border border-violet-400/20 bg-violet-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-violet-200">
                    2 × {es.gestures.pinch}
                  </span>
                  <span className="text-slate-400">{es.gestures.twoHandsDesc}</span>
                </li>
              </ul>
              <p className="mt-2 border-t border-slate-800/80 pt-2 text-[10px] leading-snug text-slate-500">
                {es.viewport.quickHelp}
              </p>
            </div>
          ) : null}

          {/* Monitor biométrico */}
          <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2">
            <BiometricMonitor />
          </div>
        </main>

        <Sidebar />
      </div>
    </div>
  )
}
