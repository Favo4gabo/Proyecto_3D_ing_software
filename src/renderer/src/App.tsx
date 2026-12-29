import { useCallback, useEffect, useRef } from 'react'
import {
  AlertTriangle,
  Box,
  FolderOpen,
  Hand,
  Loader2,
  Lock,
  Scissors,
  X
} from 'lucide-react'
import { es } from './i18n/es'
import { sceneController } from './engine/SceneController'
import { useMoyaStore } from './store/useMoyaStore'
import type { HandPointerState } from './vision/HandTracker'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { EmptyState } from './components/EmptyState'
import { BiometricMonitor } from './components/BiometricMonitor'

interface ReticleDomRefs {
  container: HTMLDivElement | null
  ring: HTMLSpanElement | null
  label: HTMLSpanElement | null
}

interface HoverLockEntry {
  part: { id: string; name: string } | null
  lastPeekAt: number
}

const RETICLE_HOVER_LOCK_MS = 80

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
  const gesturesLocked = useMoyaStore((state) => state.gesturesLocked)
  const gestureTarget = useMoyaStore((state) => state.gestureTarget)
  const gestureCutActive = useMoyaStore((state) => state.gestureCutActive)
  const setGestureCutActive = useMoyaStore((state) => state.setGestureCutActive)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const leftReticleRef = useRef<ReticleDomRefs>({ container: null, ring: null, label: null })
  const rightReticleRef = useRef<ReticleDomRefs>({ container: null, ring: null, label: null })
  const hoverLockRef = useRef<Map<string, HoverLockEntry>>(new Map())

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

    await sceneController.loadFiles(result.files)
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

  const hideAllReticles = useCallback((): void => {
    if (leftReticleRef.current.container) {
      leftReticleRef.current.container.style.opacity = '0'
    }
    if (rightReticleRef.current.container) {
      rightReticleRef.current.container.style.opacity = '0'
    }
    hoverLockRef.current.clear()
  }, [])

  useEffect(() => {
    if (gesturesLocked || !model) {
      hideAllReticles()
    }
  }, [gesturesLocked, model, hideAllReticles])

  const handleHandPointers = useCallback(
    (pointers: HandPointerState[]): void => {
      const viewport = viewportRef.current
      const state = useMoyaStore.getState()

      if (!viewport || !state.model || state.gesturesLocked || pointers.length === 0) {
        hideAllReticles()
        return
      }

      const rect = viewport.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) {
        hideAllReticles()
        return
      }

      let leftPointer: HandPointerState | null = null
      let rightPointer: HandPointerState | null = null

      for (const pointer of pointers) {
        if (pointer.handedness === 'Left' && !leftPointer) {
          leftPointer = pointer
        } else if (pointer.handedness === 'Right' && !rightPointer) {
          rightPointer = pointer
        } else if (!leftPointer) {
          leftPointer = pointer
        } else if (!rightPointer) {
          rightPointer = pointer
        }
      }

      const grabbingCount = pointers.filter((item) => item.mode === 'grab').length
      const now = performance.now()

      const resolveHover = (pointer: HandPointerState): { id: string; name: string } | null => {
        if (state.gestureCutActive || state.gestureTarget !== 'part') {
          return null
        }
        const cached = hoverLockRef.current.get(pointer.handId)
        if (cached && now - cached.lastPeekAt < RETICLE_HOVER_LOCK_MS) {
          return cached.part
        }
        const hit = sceneController.peekPartAtNormalized(pointer.position)
        hoverLockRef.current.set(pointer.handId, { part: hit, lastPeekAt: now })
        sceneController.registerHandHover(pointer.handId, hit?.id ?? null)
        return hit
      }

      const hoverLeft = leftPointer ? resolveHover(leftPointer) : null
      const hoverRight = rightPointer ? resolveHover(rightPointer) : null
      const samePartBimanual =
        grabbingCount >= 2 &&
        hoverLeft !== null &&
        hoverRight !== null &&
        hoverLeft.id === hoverRight.id

      const applyReticle = (
        refs: ReticleDomRefs,
        pointer: HandPointerState | null,
        hovered: { id: string; name: string } | null,
        baseColor: string,
        baseBg: string
      ): void => {
        const { container, ring, label } = refs
        if (!container || !ring || !label) {
          return
        }
        if (!pointer) {
          container.style.opacity = '0'
          return
        }

        const px = pointer.position[0] * rect.width
        const py = pointer.position[1] * rect.height
        container.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`
        container.style.opacity = '1'

        if (state.gestureCutActive) {
          if (grabbingCount >= 2) {
            label.textContent = es.viewport.reticleCutGap
            ring.style.borderColor = '#fbbf24'
            ring.style.backgroundColor = 'rgba(251, 191, 36, 0.24)'
          } else {
            label.textContent = es.viewport.reticleCutPlane
            ring.style.borderColor = '#38bdf8'
            ring.style.backgroundColor = 'rgba(56, 189, 248, 0.22)'
          }
          return
        }

        if (state.gestureTarget === 'model') {
          if (grabbingCount >= 2) {
            label.textContent = es.viewport.reticleScale
            ring.style.borderColor = '#a78bfa'
            ring.style.backgroundColor = 'rgba(167, 139, 250, 0.24)'
          } else if (pointer.mode === 'grab') {
            label.textContent = es.viewport.reticleOrbit
            ring.style.borderColor = '#fbbf24'
            ring.style.backgroundColor = 'rgba(251, 191, 36, 0.24)'
          } else {
            label.textContent = es.viewport.reticleModelMode
            ring.style.borderColor = baseColor
            ring.style.backgroundColor = baseBg
          }
          return
        }

        if (pointer.mode === 'grab') {
          if (samePartBimanual) {
            label.textContent = `${es.viewport.reticleBimanual} · ${hovered!.name}`
            ring.style.borderColor = '#a78bfa'
            ring.style.backgroundColor = 'rgba(167, 139, 250, 0.24)'
          } else if (grabbingCount >= 2 && !hovered) {
            label.textContent = es.viewport.reticleScale
            ring.style.borderColor = '#a78bfa'
            ring.style.backgroundColor = 'rgba(167, 139, 250, 0.24)'
          } else {
            label.textContent = hovered ? hovered.name : es.viewport.reticleOrbit
            ring.style.borderColor = '#fbbf24'
            ring.style.backgroundColor = 'rgba(251, 191, 36, 0.24)'
          }
          return
        }

        if (hovered) {
          label.textContent = hovered.name
          ring.style.borderColor = '#34d399'
          ring.style.backgroundColor = 'rgba(52, 211, 153, 0.22)'
        } else {
          label.textContent = es.viewport.reticleOrbit
          ring.style.borderColor = baseColor
          ring.style.backgroundColor = baseBg
        }
      }

      applyReticle(
        leftReticleRef.current,
        leftPointer,
        hoverLeft,
        '#38bdf8',
        'rgba(56, 189, 248, 0.16)'
      )
      applyReticle(
        rightReticleRef.current,
        rightPointer,
        hoverRight,
        '#a78bfa',
        'rgba(167, 139, 250, 0.16)'
      )
    },
    [hideAllReticles]
  )

  const showEmpty = !model && !loading && !loadError
  const showError = !model && !loading && Boolean(loadError)
  const explodePercent = Math.round(explodeFactor * 100)

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#050910] text-slate-100">
      <TopBar
        onOpenModel={handleOpenModel}
        onResetCamera={handleResetCamera}
        onCloseModel={handleCloseModel}
      />

      <div className="relative z-10 flex min-h-0 flex-1 gap-3 p-3">
        {/* Visor 3D */}
        <main
          aria-label={es.app.aria.mainRegion}
          className="viewport-grid relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-slate-700/60 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]"
        >
          <div ref={viewportRef} className="absolute inset-0 z-0" />

          {/* Retículas gestuales duales (Mano Izquierda cian, Mano Derecha violeta; 0 re-renders) */}
          <div
            ref={(node) => {
              leftReticleRef.current.container = node
            }}
            aria-hidden="true"
            style={{ opacity: 0, transform: 'translate3d(-100px, -100px, 0)' }}
            className="pointer-events-none absolute left-0 top-0 z-10 flex items-center gap-2 will-change-transform"
          >
            <span
              ref={(node) => {
                leftReticleRef.current.ring = node
              }}
              className="-ml-3 -mt-3 grid h-6 w-6 place-items-center rounded-full border-2 border-sky-400 bg-sky-400/15"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
            </span>
            <span
              ref={(node) => {
                leftReticleRef.current.label = node
              }}
              className="-mt-3 max-w-[170px] truncate rounded-md border border-sky-500/40 bg-[#070d18]/95 px-2 py-0.5 text-[10px] font-semibold text-slate-100"
            />
          </div>

          <div
            ref={(node) => {
              rightReticleRef.current.container = node
            }}
            aria-hidden="true"
            style={{ opacity: 0, transform: 'translate3d(-100px, -100px, 0)' }}
            className="pointer-events-none absolute left-0 top-0 z-10 flex items-center gap-2 will-change-transform"
          >
            <span
              ref={(node) => {
                rightReticleRef.current.ring = node
              }}
              className="-ml-3 -mt-3 grid h-6 w-6 place-items-center rounded-full border-2 border-violet-400 bg-violet-400/15"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
            </span>
            <span
              ref={(node) => {
                rightReticleRef.current.label = node
              }}
              className="-mt-3 max-w-[170px] truncate rounded-md border border-violet-500/40 bg-[#070d18]/95 px-2 py-0.5 text-[10px] font-semibold text-slate-100"
            />
          </div>

          {/* Viñeta / profundidad (no intercepta el puntero) */}
          <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_center,transparent_42%,rgba(2,6,15,0.55)_100%)]" />

          {/* Información del modelo */}
          {model ? (
            <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-310px)] flex-wrap items-center gap-2">
              <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-700/60 bg-[#080f1b]/95 px-3 py-2">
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
                <span className="chip chip-sky border-sky-400/30 bg-[#080f1b]/95">
                  <Scissors size={11} />
                  {es.viewport.clipActive}
                </span>
              ) : null}

              {gestureCutActive ? (
                <button
                  type="button"
                  onClick={() => setGestureCutActive(false)}
                  title={es.viewport.exitGestureCut}
                  className="pointer-events-auto chip border-amber-400/45 bg-[#12100a]/95 text-amber-200 transition-colors hover:border-amber-300"
                >
                  <Scissors size={11} />
                  <span>{es.viewport.gestureCutActive}</span>
                  <X size={11} />
                </button>
              ) : null}

              {explodePercent > 0 ? (
                <span className="chip border-indigo-400/25 bg-[#080f1b]/95 text-indigo-200">
                  {es.viewport.explodeActive(explodePercent)}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Estado vacío / error */}
          {showEmpty || showError ? (
            <div className="absolute inset-y-0 left-0 right-[304px] z-10 grid place-items-center p-4">
              {showEmpty ? (
                <EmptyState onOpenModel={handleOpenModel} disabled={loading} />
              ) : null}
              {showError ? (
                <div className="animate-fade-up w-full max-w-[480px] rounded-3xl border border-amber-400/20 bg-[#0b101b]/95 p-7 text-center shadow-[0_40px_120px_-40px_rgba(245,158,11,0.25)]">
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
            <div className="absolute left-1/2 top-3 z-30 flex max-w-[520px] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-amber-400/25 bg-[#140f08]/95 px-3 py-2 text-left shadow-xl">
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
            <div className="absolute inset-0 z-20 grid place-items-center bg-[#040811]/80">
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
            <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden w-[320px] rounded-xl border border-slate-700/60 bg-[#070d18]/95 p-3 lg:block">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Hand size={13} className="text-sky-300" />
                  <p className="section-label text-slate-400">{es.gestures.legendTitle}</p>
                </div>
                {gesturesLocked ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-amber-200">
                    <Lock size={10} />
                    {es.viewport.gesturesLockedStatus}
                  </span>
                ) : gestureCutActive ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-400/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-sky-200">
                    <Scissors size={10} />
                    {es.viewport.gestureCutActive}
                  </span>
                ) : (
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] ${
                      gestureTarget === 'model'
                        ? 'border-indigo-400/35 bg-indigo-400/15 text-indigo-200'
                        : 'border-sky-400/30 bg-sky-400/10 text-sky-200'
                    }`}
                  >
                    {gestureTarget === 'model'
                      ? es.viewport.gestureModeModel
                      : es.viewport.gestureModePart}
                  </span>
                )}
              </div>
              <ul className="space-y-1.5">
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[108px] shrink-0 rounded-md border border-sky-400/20 bg-sky-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-sky-200">
                    {es.gestures.fist}
                  </span>
                  <span className="text-slate-400">
                    {gestureTarget === 'model'
                      ? es.gestures.fistModelDesc
                      : es.gestures.fistPartDesc}
                  </span>
                </li>
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[108px] shrink-0 rounded-md border border-violet-400/20 bg-violet-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-violet-200">
                    {es.gestures.twoFistsEmpty}
                  </span>
                  <span className="text-slate-400">{es.gestures.twoFistsEmptyDesc}</span>
                </li>
                {gestureTarget === 'part' ? (
                  <>
                    <li className="flex items-start gap-2 text-[11px] leading-snug">
                      <span className="mt-[1px] w-[108px] shrink-0 rounded-md border border-indigo-400/20 bg-indigo-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-indigo-200">
                        {es.gestures.twoFistsDual}
                      </span>
                      <span className="text-slate-400">{es.gestures.twoFistsDualDesc}</span>
                    </li>
                    <li className="flex items-start gap-2 text-[11px] leading-snug">
                      <span className="mt-[1px] w-[108px] shrink-0 rounded-md border border-emerald-400/20 bg-emerald-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-emerald-200">
                        {es.gestures.twoFistsSame}
                      </span>
                      <span className="text-slate-400">{es.gestures.twoFistsSameDesc}</span>
                    </li>
                  </>
                ) : null}
                <li className="flex items-start gap-2 text-[11px] leading-snug">
                  <span className="mt-[1px] w-[108px] shrink-0 rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-amber-200">
                    {es.gestures.peaceCut}
                  </span>
                  <span className="text-slate-400">{es.gestures.peaceCutDesc}</span>
                </li>
              </ul>
              <p className="mt-2 border-t border-slate-800/80 pt-2 text-[10px] leading-snug text-slate-500">
                {es.viewport.quickHelp}
              </p>
            </div>
          ) : null}

          {/* Monitor biométrico */}
          <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2">
            <BiometricMonitor onHandPointers={handleHandPointers} />
          </div>
        </main>

        <Sidebar />
      </div>
    </div>
  )
}
