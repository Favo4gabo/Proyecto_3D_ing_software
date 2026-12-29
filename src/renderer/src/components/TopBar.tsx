import { Boxes, FolderOpen, Loader2, RotateCcw, Undo2, Wifi, WifiOff, X } from 'lucide-react'
import { es } from '../i18n/es'
import { useMoyaStore } from '../store/useMoyaStore'

interface TopBarProps {
  onOpenModel: () => void
  onResetCamera: () => void
  onCloseModel: () => void
}

export function TopBar({ onOpenModel, onResetCamera, onCloseModel }: TopBarProps): JSX.Element {
  const loading = useMoyaStore((state) => state.loading)
  const model = useMoyaStore((state) => state.model)
  const online = useMoyaStore((state) => state.online)
  const requestReassemble = useMoyaStore((state) => state.requestReassemble)

  return (
    <header className="relative z-20 flex h-[62px] shrink-0 items-center justify-between gap-4 border-b border-slate-800/70 bg-[#070c16]/95 px-4">
      {/* Marca */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-400 via-sky-500 to-indigo-600 text-white shadow-[0_10px_28px_-8px_rgba(56,189,248,0.9)]">
          <Boxes size={21} strokeWidth={2.1} />
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#070c16] bg-emerald-400" />
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex items-baseline gap-2">
            <h1 className="bg-gradient-to-r from-white via-sky-100 to-sky-300 bg-clip-text text-[19px] font-extrabold tracking-[0.22em] text-transparent">
              {es.app.name}
            </h1>
            <span className="hidden text-[11px] font-medium text-slate-400 xl:inline">
              {es.app.tagline}
            </span>
          </div>
          <p className="truncate text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
            {es.app.sprint}
          </p>
        </div>
      </div>

      {/* Acciones */}
      <div className="flex items-center gap-2">
        <span
          className={`chip ${online ? 'chip-online' : 'chip-offline'}`}
          title={online ? es.connectivity.online : es.connectivity.offline}
        >
          {online ? <Wifi size={12} /> : <WifiOff size={12} />}
          {online ? es.connectivity.online : es.connectivity.offline}
        </span>

        <div className="mx-1 hidden h-6 w-px bg-slate-800 sm:block" />

        <button
          type="button"
          className="btn-secondary"
          onClick={onResetCamera}
          disabled={!model}
          title={es.actions.resetCamera}
        >
          <RotateCcw size={14} />
          <span className="hidden lg:inline">{es.actions.resetCamera}</span>
        </button>

        <button
          type="button"
          className="btn-secondary"
          onClick={requestReassemble}
          disabled={!model}
          title={es.actions.reassembleTitle}
        >
          <Undo2 size={14} />
          <span className="hidden lg:inline">{es.actions.reassemble}</span>
        </button>

        {model ? (
          <button
            type="button"
            className="btn-danger-ghost"
            onClick={onCloseModel}
            title={es.actions.closeModel}
          >
            <X size={15} />
            <span className="hidden xl:inline">{es.actions.closeModel}</span>
          </button>
        ) : null}

        <button
          type="button"
          className="btn-primary"
          onClick={onOpenModel}
          disabled={loading}
          title={es.toolbar.openTitle}
        >
          {loading ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <FolderOpen size={15} />
          )}
          <span>{loading ? es.toolbar.loading : model ? es.actions.changeModel : es.actions.openModel}</span>
        </button>
      </div>
    </header>
  )
}
