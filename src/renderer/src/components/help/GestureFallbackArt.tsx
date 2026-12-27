import type { GestureTutorialStep } from '../../shared/types'
import { es } from '../../i18n/es'

interface GestureFallbackArtProps {
  step: GestureTutorialStep
}

export function GestureFallbackArt({ step }: GestureFallbackArtProps): JSX.Element {
  const fingers = step === 'apuntar' ? [false, true, false, false] : step === 'corte' ? [true, true, true, true] : [true, true, true, true]
  const isPinch = step === 'pinza' || step === 'rotar'

  return (
    <svg
      role="img"
      aria-label={es.tutorial.fallbackLabel}
      viewBox="0 0 320 180"
      className="h-full w-full"
      fill="none"
    >
      <defs>
        <linearGradient id="hand-fill" x1="105" x2="216" y1="46" y2="156" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38bdf8" stopOpacity=".2" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity=".12" />
        </linearGradient>
      </defs>
      <rect x="10" y="10" width="300" height="160" rx="18" stroke="#334155" strokeDasharray="5 7" />
      <circle cx="160" cy="92" r="59" fill="#0b1321" stroke="#1e293b" />
      <g className="animate-pulse" stroke="#a5b4fc" strokeLinecap="round" strokeLinejoin="round" strokeWidth="8">
        <path d="M119 96 103 82c-7-6-16 4-10 11l26 31c7 9 17 14 28 14h22c16 0 28-12 28-28V88c0-9-12-10-14-1V67c0-9-13-10-15-1V58c0-9-13-10-15-1v-5c0-10-14-10-16 0l-2 45" fill="url(#hand-fill)" />
        {fingers.map((extended, index) => {
          const x = 128 + index * 18
          const y = step === 'corte' ? 45 : extended ? 40 + (index % 2) * 8 : 86
          const endY = step === 'corte' ? 52 : extended ? y : 94
          return <path key={index} d={`M${x} 88V${endY}`} opacity={extended ? 1 : 0.4} />
        })}
        {isPinch ? <path d="m105 100 25-18" stroke="#fbbf24" strokeWidth="4" /> : null}
      </g>
      {step === 'rotar' ? <path d="M225 80a42 42 0 0 1-22 53" stroke="#38bdf8" strokeWidth="3" strokeDasharray="5 5" /> : null}
      {step === 'despiece' ? <path d="M69 90h-20m202 0h20M159 30V18m0 148v-12" stroke="#38bdf8" strokeLinecap="round" strokeWidth="3" /> : null}
      {step === 'corte' ? <path d="M72 147 248 48" stroke="#fb7185" strokeDasharray="6 5" strokeWidth="2" /> : null}
      {step === 'restablecer' ? <path d="M227 50a48 48 0 1 1-11-17m-2-3 2 20 19-3" stroke="#34d399" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" /> : null}
    </svg>
  )
}
