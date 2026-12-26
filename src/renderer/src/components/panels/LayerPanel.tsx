import { Eye, EyeOff, Layers } from 'lucide-react'
import { es } from '../../i18n/es'
import { useMoyaStore } from '../../store/useMoyaStore'

export function LayerPanel(): JSX.Element {
  const model = useMoyaStore((state) => state.model)
  const selectedPartId = useMoyaStore((state) => state.selectedPartId)
  const setSelectedPart = useMoyaStore((state) => state.setSelectedPart)
  const updatePartState = useMoyaStore((state) => state.updatePartState)
  const setAllPartsVisible = useMoyaStore((state) => state.setAllPartsVisible)

  if (!model || model.parts.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="grid h-12 w-12 place-items-center rounded-2xl border border-slate-800 bg-slate-900/70 text-slate-500">
          <Layers size={22} />
        </div>
        <p className="text-[13px] font-medium text-slate-300">{es.layers.emptyTitle}</p>
        <p className="max-w-[220px] text-[12px] leading-relaxed text-slate-500">
          {es.layers.noModel}
        </p>
      </div>
    )
  }

  const visibleCount = model.parts.reduce((count, part) => count + (part.visible ? 1 : 0), 0)
  const allVisible = visibleCount === model.parts.length

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-400">
          {es.layers.counter(visibleCount, model.parts.length)}
        </span>
        <button
          type="button"
          className="rounded-lg border border-slate-700/70 bg-slate-800/50 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition-colors hover:border-sky-400/40 hover:text-sky-200"
          onClick={() => setAllPartsVisible(!allVisible)}
        >
          {allVisible ? es.actions.hideAll : es.actions.showAll}
        </button>
      </div>

      <ul
        aria-label={es.layers.listAria}
        className="scroll-moya -mr-1.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1.5"
      >
        {model.parts.map((part) => {
          const selected = part.id === selectedPartId
          const opacityPercent = Math.round(part.opacity * 100)
          return (
            <li key={part.id}>
              <div
                className={`group flex items-center gap-1.5 rounded-xl border px-1.5 py-1.5 transition-all ${
                  selected
                    ? 'border-sky-400/45 bg-sky-400/[0.08] shadow-[0_0_0_1px_rgba(56,189,248,0.08)]'
                    : 'border-slate-800/70 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70'
                }`}
              >
                <button
                  type="button"
                  className={`icon-btn h-7 w-7 ${
                    part.visible ? 'text-sky-300' : 'text-slate-600 hover:text-slate-300'
                  }`}
                  onClick={() => updatePartState(part.id, { visible: !part.visible })}
                  title={es.layers.toggleVisibleTitle(part.name, part.visible)}
                  aria-label={es.layers.toggleVisibleTitle(part.name, part.visible)}
                  aria-pressed={part.visible}
                >
                  {part.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPart(part.id)}
                  title={es.layers.selectTitle(part.name)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-0.5 text-left"
                >
                  <span
                    aria-hidden="true"
                    className={`h-2.5 w-2.5 shrink-0 rounded-full border border-white/20 ${
                      part.visible ? '' : 'opacity-30 grayscale'
                    }`}
                    style={{ backgroundColor: part.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[12px] font-medium ${
                        part.visible ? 'text-slate-200' : 'text-slate-500 line-through decoration-slate-600'
                      }`}
                    >
                      {part.name}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                      <span className="font-mono">
                        {part.triangleCount.toLocaleString('es-ES')} {es.layers.triangleUnit}
                      </span>
                      {opacityPercent < 100 ? (
                        <>
                          <span className="h-1 w-1 rounded-full bg-slate-600" />
                          <span className="font-mono text-sky-400/80">
                            {es.layers.opacityShort} {opacityPercent}%
                          </span>
                        </>
                      ) : null}
                    </span>
                  </span>
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
