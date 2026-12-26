import { useState } from 'react'
import { Layers, Scissors, SlidersHorizontal } from 'lucide-react'
import { es } from '../i18n/es'
import { useMoyaStore } from '../store/useMoyaStore'
import { LayerPanel } from './panels/LayerPanel'
import { ClipPanel } from './panels/ClipPanel'
import { TransformPanel } from './panels/TransformPanel'

type TabId = 'layers' | 'part' | 'clip'

const TABS: Array<{ id: TabId; label: string; Icon: typeof Layers }> = [
  { id: 'layers', label: es.sidebar.tabs.layers, Icon: Layers },
  { id: 'part', label: es.sidebar.tabs.part, Icon: SlidersHorizontal },
  { id: 'clip', label: es.sidebar.tabs.clip, Icon: Scissors }
]

export function Sidebar(): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>('layers')
  const clipEnabled = useMoyaStore((state) => state.clip.enabled)
  const hasSelection = useMoyaStore((state) => state.selectedPartId !== null)

  return (
    <aside
      aria-label={es.app.aria.sidebar}
      className="glass-panel flex w-[338px] shrink-0 flex-col overflow-hidden xl:w-[352px]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800/70 px-4 py-3">
        <div>
          <h2 className="text-[13px] font-semibold tracking-wide text-slate-100">
            {es.sidebar.title}
          </h2>
          <p className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-slate-500">
            {es.sidebar.subtitle}
          </p>
        </div>
        <div className="flex h-8 items-end gap-[3px] rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-2">
          {[0.55, 0.9, 0.4, 0.7, 0.5].map((height, index) => (
            <span
              key={index}
              className="eq-bar w-[3px] rounded-full bg-gradient-to-t from-sky-500 to-indigo-300"
              style={{ height: `${height * 100}%`, animationDelay: `${index * 0.11}s` }}
            />
          ))}
        </div>
      </div>

      <div className="shrink-0 px-3 pt-3">
        <div
          role="tablist"
          aria-label={es.sidebar.title}
          className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800/80 bg-slate-950/60 p-1"
        >
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id
            const dot =
              (id === 'clip' && clipEnabled) || (id === 'part' && hasSelection)
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`relative flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[12px] font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-b from-sky-500/25 to-indigo-500/15 text-sky-100 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.3)]'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                <Icon size={14} />
                {label}
                {dot ? (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden p-3">
        {activeTab === 'layers' ? <LayerPanel /> : null}
        {activeTab === 'part' ? <TransformPanel /> : null}
        {activeTab === 'clip' ? <ClipPanel /> : null}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-slate-800/70 px-4 py-2.5 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-600">
        <span>{es.sidebar.footerLeft}</span>
        <span className="text-emerald-500/70">{es.sidebar.footerRight}</span>
      </div>
    </aside>
  )
}
