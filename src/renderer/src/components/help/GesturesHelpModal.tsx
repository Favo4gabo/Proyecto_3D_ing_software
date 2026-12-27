import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CircleHelp, Hand, Layers3, Move3D, Rotate3D, Scissors, Target, X } from 'lucide-react'
import type { GestureTutorialStep } from '../../shared/types'
import { es } from '../../i18n/es'
import { PRACTICE_STEPS } from '../../practice/practiceSteps'
import { GestureMedia } from './GestureMedia'

interface GesturesHelpModalProps {
  hasUserModel: boolean
  loading: boolean
  onClose: () => void
  onLoadDemo: () => void
  onStartPractice: () => void
}

const STEP_ICONS = {
  apuntar: Target,
  pinza: Hand,
  rotar: Rotate3D,
  despiece: Layers3,
  corte: Scissors,
  restablecer: CircleHelp
} satisfies Record<GestureTutorialStep, typeof Target>

export function GesturesHelpModal({
  hasUserModel,
  loading,
  onClose,
  onLoadDemo,
  onStartPractice
}: GesturesHelpModalProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const [activeStep, setActiveStep] = useState<GestureTutorialStep>('apuntar')
  const [pendingAction, setPendingAction] = useState<'free' | 'practice' | null>(null)
  const copy = es.tutorial.steps[activeStep]
  const stepIndex = PRACTICE_STEPS.findIndex((step) => step.id === activeStep)
  const Icon = STEP_ICONS[activeStep]

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  const requestAction = (action: 'free' | 'practice'): void => {
    if (hasUserModel) {
      setPendingAction(action)
      return
    }
    if (action === 'free') onLoadDemo()
    else onStartPractice()
  }

  const confirmAction = (): void => {
    if (pendingAction === 'free') onLoadDemo()
    if (pendingAction === 'practice') onStartPractice()
    setPendingAction(null)
  }

  const moveStep = (direction: -1 | 1): void => {
    const next = (stepIndex + direction + PRACTICE_STEPS.length) % PRACTICE_STEPS.length
    setActiveStep(PRACTICE_STEPS[next]!.id)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="gesture-help-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
      className="m-auto max-h-[90vh] w-[min(940px,calc(100vw-24px))] max-w-none overflow-hidden rounded-2xl border border-slate-700/80 bg-[#080f1b] p-0 text-slate-100 shadow-[0_40px_140px_-35px_rgba(0,0,0,0.95)] backdrop:bg-slate-950/75 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-200">
              <CircleHelp size={20} />
            </span>
            <div>
              <h2 id="gesture-help-title" className="text-base font-bold">{es.tutorial.title}</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">{es.tutorial.subtitle}</p>
            </div>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label={es.tutorial.close} className="icon-btn">
            <X size={17} />
          </button>
        </header>

        <div className="scroll-moya grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[245px_minmax(0,1fr)] md:p-5">
          <nav aria-label={es.tutorial.title} className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
            {PRACTICE_STEPS.map((step, index) => {
              const StepIcon = STEP_ICONS[step.id]
              const selected = activeStep === step.id
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveStep(step.id)}
                  aria-current={selected ? 'step' : undefined}
                  className={`flex min-w-[190px] items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors md:min-w-0 ${selected ? 'border-sky-400/40 bg-sky-400/10 text-sky-100' : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'}`}
                >
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${selected ? 'bg-sky-400/15' : 'bg-slate-800/70'}`}>
                    <StepIcon size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[9px] font-semibold uppercase tracking-widest text-slate-500">{String(index + 1).padStart(2, '0')}</span>
                    <span className="block truncate text-[11px] font-semibold">{es.tutorial.steps[step.id].title}</span>
                  </span>
                </button>
              )
            })}
          </nav>

          <section className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/35 p-4 md:p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="section-label mb-1 text-sky-300/80">{es.tutorial.gestureLabel} · {stepIndex + 1}/{PRACTICE_STEPS.length}</p>
                <h3 className="text-lg font-bold text-white">{copy.title}</h3>
                <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-slate-400">{copy.description}</p>
              </div>
              <Icon size={20} className="mt-1 shrink-0 text-sky-300" />
            </div>

            <GestureMedia step={activeStep} fileName={copy.media} />
            <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] font-medium text-slate-300">
              {copy.instruction}
            </p>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button type="button" className="btn-secondary" onClick={() => moveStep(-1)}>
                <ArrowLeft size={14} />{es.tutorial.previous}
              </button>
              <button type="button" className="btn-secondary" onClick={() => moveStep(1)}>
                {es.tutorial.next}<ArrowRight size={14} />
              </button>
            </div>
          </section>
        </div>

        {pendingAction ? (
          <div className="border-t border-amber-400/20 bg-amber-400/[0.06] px-5 py-3">
            <p className="text-[12px] text-amber-100">{es.tutorial.replacingModel}</p>
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPendingAction(null)}>{es.tutorial.cancelReplace}</button>
              <button type="button" className="btn-primary" disabled={loading} onClick={confirmAction}>{es.tutorial.confirmReplace}</button>
            </div>
          </div>
        ) : (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-3 md:px-5">
            <button type="button" className="btn-secondary" disabled={loading} onClick={() => requestAction('free')}>
              <Move3D size={14} />{es.tutorial.loadDemo}
            </button>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={onClose}>{es.tutorial.continue}</button>
              <button type="button" className="btn-primary" disabled={loading} onClick={() => requestAction('practice')}>
                {loading ? <span className="animate-pulse">{es.loading.title}</span> : <>{es.tutorial.practice}<ArrowRight size={14} /></>}
              </button>
            </div>
          </footer>
        )}
      </div>
    </dialog>
  )
}
