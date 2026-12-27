import { useEffect, useState } from 'react'
import type { GestureTutorialStep } from '../../shared/types'
import { es } from '../../i18n/es'
import { GestureFallbackArt } from './GestureFallbackArt'

interface GestureMediaProps {
  step: GestureTutorialStep
  fileName: string
}

export function GestureMedia({ step, fileName }: GestureMediaProps): JSX.Element {
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setFailed(false)
    setReady(false)
  }, [fileName])

  return (
    <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-700/70 bg-[#030812]">
      <div className="absolute inset-0">
        <GestureFallbackArt step={step} />
      </div>
      {!failed ? (
        <video
          key={fileName}
          muted
          loop
          autoPlay
          playsInline
          preload="metadata"
          aria-label={es.tutorial.videoLabel}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
          onLoadedData={() => setReady(true)}
          onError={() => setFailed(true)}
        >
          <source src={`moya://tutorials/${fileName}`} type={fileName.endsWith('.webm') ? 'video/webm' : 'video/mp4'} />
        </video>
      ) : null}
      {failed || !ready ? (
        <span className="absolute bottom-2 left-2 rounded-md border border-slate-600/70 bg-slate-950/80 px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {es.tutorial.fallbackLabel}
        </span>
      ) : null}
    </div>
  )
}
