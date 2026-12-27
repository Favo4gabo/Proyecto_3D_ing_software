import { Check } from 'lucide-react'
import type { GestureTutorialStep, SilhouetteMode } from '../shared/types'

interface PracticeGuideOverlayProps {
  step: GestureTutorialStep
  mode: SilhouetteMode
  progress: number
  completed: boolean
}

// Mano: viewBox 90x90, base de los dedos en y=48
const PALM = 'M39 48h32v12c0 10-7 17-17 17h-6c-6 0-10-2-13-6L25 58l12 4V50z'
const INDEX = 'M43 48V18'
const OTHERS_OPEN = 'M52 47V15 M61 47V18 M69 49V24'
const OTHERS_FOLDED = 'M52 47V40 M61 47V40 M69 48V42'
const THUMB_OPEN = 'M37 62 22 46'
const THUMB_FOLDED = 'M37 62 45 54'

function Pinch({ animated }: { animated: boolean }): JSX.Element {
  return (
    <>
      <path d={PALM} />
      <path d={OTHERS_FOLDED} />
      <path className={animated ? 'gg-pinch-index' : undefined} d="M43 48Q42 32 30 37" />
      <path className={animated ? 'gg-pinch-thumb' : undefined} d="M37 62Q24 54 28 40" />
      <circle className={animated ? 'gg-contact' : undefined} cx="29" cy="38.5" r="4" stroke="#fbbf24" />
    </>
  )
}

function GestureArt({ step }: { step: GestureTutorialStep }): JSX.Element {
  switch (step) {
    case 'apuntar':
      return (
        <>
          <path d={PALM} />
          <path d={OTHERS_FOLDED} />
          <path d={THUMB_FOLDED} />
          <path className="gg-point-index" d={INDEX} />
          <circle className="gg-point-pulse" cx="43" cy="18" r="7" stroke="#7dd3fc" />
        </>
      )
    case 'pinza':
      return (
        <g className="gg-drag">
          <Pinch animated />
        </g>
      )
    case 'rotar':
      return (
        <>
          <g transform="translate(11 14) scale(.74)">
            <Pinch animated={false} />
          </g>
          <g className="gg-orbit" stroke="#fbbf24">
            <path d="M45 8a37 37 0 0 1 37 37 M76 40l6 6 5-7" />
          </g>
        </>
      )
    case 'despiece':
      return (
        <>
          <g className="gg-lift">
            <path d={`${PALM} ${INDEX} ${OTHERS_OPEN} ${THUMB_OPEN}`} />
          </g>
          <path className="gg-split-left" d="M19 30H7m5-5-5 5 5 5" stroke="#7dd3fc" />
          <path className="gg-split-right" d="M77 30h9m-5-5 5 5-5 5" stroke="#7dd3fc" />
        </>
      )
    case 'corte':
      return (
        <>
          <path d="M8 66h74" stroke="#fb7185" strokeDasharray="4 5" />
          <g className="gg-slice">
            {/* mano de canto */}
            <path d="M40 70V26c0-7 10-7 10 0v24l6 8c2 3 0 6-2 8l-4 6z M45 30v30" />
          </g>
        </>
      )
    case 'restablecer':
      return (
        <>
          <g transform="translate(9 10) scale(.78)">
            <path d={`${PALM} ${INDEX} ${OTHERS_OPEN} ${THUMB_OPEN}`} />
          </g>
          <circle className="gg-reset-ring" cx="45" cy="45" r="36" pathLength="100" stroke="#7dd3fc" />
        </>
      )
  }
}

export function PracticeGuideOverlay({
  step,
  mode,
  progress,
  completed
}: PracticeGuideOverlayProps): JSX.Element {
  const showFrame = mode !== 'ocultar'
  const showGhost = mode === 'guia'
  const amount = completed ? 1 : Math.max(0, Math.min(1, progress))

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden="true">
      {showFrame ? (
        <svg viewBox="0 0 640 480" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <path d="M32 20H16v16m592-16h16v16M32 460H16v-16m592 16h16v-16" fill="none" stroke="#38bdf8" strokeDasharray="5 6" strokeOpacity=".42" strokeWidth="3" />
        </svg>
      ) : null}

      {showGhost ? (
        <div className="absolute bottom-8 right-2 h-20 w-20 rounded-xl border border-sky-300/30 bg-slate-950/80 shadow-lg backdrop-blur-sm">
          <svg viewBox="0 0 90 90" className="h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
            {/* key: la animación empieza desde cero en cada paso */}
            <g key={step} transform="translate(6.75 6.75) scale(.85)" stroke="#a5b4fc" strokeWidth="3.8">
              <GestureArt step={step} />
            </g>
            {amount > 0 ? (
              <circle
                className="gg-progress"
                cx="45"
                cy="45"
                r="42"
                pathLength="100"
                transform="rotate(-90 45 45)"
                stroke={completed ? '#34d399' : '#38bdf8'}
                strokeWidth="4"
                strokeDasharray="100"
                strokeDashoffset={100 - amount * 100}
              />
            ) : null}
          </svg>
          {completed ? (
            <span className="gesture-check-pop absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-slate-950">
              <Check size={13} strokeWidth={3} />
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
