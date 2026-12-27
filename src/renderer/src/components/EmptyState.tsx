import { FolderOpen, Layers, Lock, Move3D } from 'lucide-react'
import { es } from '../i18n/es'
import { BrandLogo } from './BrandLogo'

interface EmptyStateProps {
  onOpenModel: () => void
  onOpenDemo?: () => void
  disabled?: boolean
}

export function EmptyState({ onOpenModel, onOpenDemo, disabled = false }: EmptyStateProps): JSX.Element {
  return (
    <div className="pointer-events-auto flex w-full justify-center">
      <div className="animate-fade-up w-full max-w-[500px] rounded-3xl border border-sky-400/15 bg-[#08101d]/80 p-7 text-center shadow-[0_40px_120px_-40px_rgba(14,165,233,0.35)] backdrop-blur-2xl">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl border border-violet-300/25 bg-gradient-to-br from-violet-500/20 via-violet-500/5 to-indigo-500/20 shadow-[0_0_45px_-12px_rgba(167,139,250,0.65)]">
          <BrandLogo className="h-14 w-14 object-contain" />
        </div>

        <p className="section-label mb-2 text-sky-400/80">{es.empty.eyebrow}</p>
        <h2 className="mb-2 text-[28px] font-bold tracking-tight text-white">
          {es.empty.title}
        </h2>
        <p className="mx-auto mb-5 max-w-[430px] text-[13px] leading-relaxed text-slate-400">
          {es.empty.description}
        </p>

        <div className="mb-6 flex flex-wrap items-center justify-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-slate-500">
            {es.empty.formatsLabel}:
          </span>
          {es.empty.formats.map((format) => (
            <span
              key={format}
              className="rounded-md border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-200/90"
            >
              .{format}
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenModel}
          disabled={disabled}
          className="btn-primary mx-auto px-6 py-2.5 text-sm"
        >
          <FolderOpen size={16} />
          {es.empty.cta}
        </button>
        {onOpenDemo ? (
          <button
            type="button"
            onClick={onOpenDemo}
            disabled={disabled}
            className="btn-secondary mx-auto mt-2 px-4 py-2 text-[11px]"
          >
            <Move3D size={14} />
            {es.tutorial.loadDemo}
          </button>
        ) : null}

        <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-950/40 p-3 text-left">
          <Layers size={15} className="mt-0.5 shrink-0 text-sky-400/80" />
          <div>
            <p className="text-[12px] font-semibold text-slate-200">
              {es.empty.companionTitle}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
              {es.empty.companionNote}
            </p>
          </div>
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[10px] font-medium text-slate-600">
          <Lock size={11} />
          {es.empty.privacy}
        </p>
      </div>
    </div>
  )
}
