import { Expand, Maximize, MousePointer2, Move, Palette, RotateCw, Undo2 } from 'lucide-react'
import { es } from '../../i18n/es'
import type { GestureAxis, PartMeta, TransformMode, TransformState, Vec3 } from '../../shared/types'
import { EXPLODE_MAX_FACTOR } from '../../engine/ExplodeManager'
import { useMoyaStore } from '../../store/useMoyaStore'
import { NumberField } from '../NumberField'
import { Toggle } from '../Toggle'

const MODE_ITEMS: Array<{
  value: TransformMode
  label: string
  Icon: typeof Move
}> = [
  { value: 'translate', label: es.transform.modes.translate, Icon: Move },
  { value: 'rotate', label: es.transform.modes.rotate, Icon: RotateCw },
  { value: 'scale', label: es.transform.modes.scale, Icon: Maximize }
]

const AXIS_ITEMS: Array<{ key: 'x' | 'y' | 'z'; index: 0 | 1 | 2; tone: 'x' | 'y' | 'z' }> = [
  { key: 'x', index: 0, tone: 'x' },
  { key: 'y', index: 1, tone: 'y' },
  { key: 'z', index: 2, tone: 'z' }
]

const GESTURE_AXES: GestureAxis[] = ['free', 'x', 'y', 'z']

function replaceComponent(vector: Vec3, index: 0 | 1 | 2, value: number): Vec3 {
  return index === 0
    ? [value, vector[1], vector[2]]
    : index === 1
      ? [vector[0], value, vector[2]]
      : [vector[0], vector[1], value]
}

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

export function TransformPanel(): JSX.Element {
  const model = useMoyaStore((state) => state.model)
  const selectedPartId = useMoyaStore((state) => state.selectedPartId)
  const explodeFactor = useMoyaStore((state) => state.explodeFactor)
  const transformMode = useMoyaStore((state) => state.transformMode)
  const gestureAxis = useMoyaStore((state) => state.gestureAxis)
  const setExplodeFactor = useMoyaStore((state) => state.setExplodeFactor)
  const requestReassemble = useMoyaStore((state) => state.requestReassemble)
  const setTransformMode = useMoyaStore((state) => state.setTransformMode)
  const setGestureAxis = useMoyaStore((state) => state.setGestureAxis)
  const updatePartTransform = useMoyaStore((state) => state.updatePartTransform)
  const updatePartState = useMoyaStore((state) => state.updatePartState)

  const selectedPart: PartMeta | undefined = model?.parts.find((part) => part.id === selectedPartId)

  if (!model) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="grid h-12 w-12 place-items-center rounded-2xl border border-slate-800 bg-slate-900/70 text-slate-500">
          <Expand size={21} />
        </div>
        <p className="max-w-[220px] text-[12px] leading-relaxed text-slate-500">
          {es.transform.noModel}
        </p>
      </div>
    )
  }

  const patchTransform = (part: PartMeta, patch: Partial<TransformState>): void => {
    updatePartTransform(part.id, { ...part.transform, ...patch })
  }

  const explodePercent = Math.round(explodeFactor * 100)
  const hasModel = Boolean(model)

  return (
    <div className="scroll-moya -mr-1.5 h-full space-y-3 overflow-y-auto pr-1.5">
      {/* Despiece */}
      <section className="panel-card">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg border border-sky-400/20 bg-sky-400/10 text-sky-300">
              <Expand size={14} />
            </span>
            <div>
              <h3 className="text-[13px] font-semibold text-slate-100">
                {es.transform.explodeTitle}
              </h3>
              <p className="text-[10px] text-slate-500">{es.transform.explodeDescription}</p>
            </div>
          </div>
          <span className="rounded-lg border border-sky-400/20 bg-sky-400/10 px-2 py-1 font-mono text-[11px] font-semibold text-sky-200">
            {es.transform.explodeValue(explodePercent)}
          </span>
        </div>

        <input
          type="range"
          aria-label={es.transform.explodeTitle}
          min={0}
          max={EXPLODE_MAX_FACTOR}
          step={0.01}
          value={explodeFactor}
          disabled={!hasModel}
          onChange={(event) => setExplodeFactor(Number(event.target.value))}
          className="range-moya mt-1"
        />

        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
          {es.transform.explodeQuick.map((preset) => {
            const active = Math.abs(explodeFactor - preset.value) < 0.005
            return (
              <button
                key={preset.label}
                type="button"
                disabled={!hasModel}
                onClick={() => setExplodeFactor(preset.value)}
                className={`rounded-lg border px-1 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-sky-400/50 bg-sky-400/15 text-sky-200'
                    : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          disabled={!hasModel}
          onClick={requestReassemble}
          title={es.actions.reassembleTitle}
          className="btn-secondary mt-2 w-full py-1.5 text-[11px]"
        >
          <Undo2 size={13} />
          <span>{es.actions.reassemble}</span>
        </button>
      </section>

      {selectedPart ? (
        <>
          {/* Pieza seleccionada + transformaciones */}
          <section className="panel-card space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="section-label">{es.transform.selectedTitle}</p>
                <h3 className="mt-1 truncate text-[14px] font-semibold text-white" title={selectedPart.name}>
                  {selectedPart.name}
                </h3>
                <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {selectedPart.triangleCount.toLocaleString('es-ES')} {es.transform.trianglesLabel.toLowerCase()}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Toggle
                  checked={selectedPart.visible}
                  onChange={(visible) => updatePartState(selectedPart.id, { visible })}
                  label={es.transform.visibleLabel}
                />
                <span className="text-[10px] font-medium text-slate-500">
                  {selectedPart.visible ? es.transform.visibleOn : es.transform.visibleOff}
                </span>
              </div>
            </div>

            <div>
              <p className="section-label mb-1.5">{es.transform.modeTitle}</p>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950/60 p-1">
                {MODE_ITEMS.map(({ value, label, Icon }) => {
                  const active = transformMode === value
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTransformMode(value)}
                      aria-pressed={active}
                      className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-gradient-to-b from-sky-500/25 to-indigo-500/20 text-sky-100 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.35)]'
                          : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <p className="section-label mb-1.5">{es.transform.positionTitle}</p>
              <div className="grid grid-cols-3 gap-2">
                {AXIS_ITEMS.map((axis) => (
                  <NumberField
                    key={axis.key}
                    label={es.transform.axes[axis.key]}
                    tone={axis.tone}
                    value={selectedPart.transform.position[axis.index]}
                    min={-25}
                    max={25}
                    precision={3}
                    onCommit={(value) =>
                      patchTransform(selectedPart, {
                        position: replaceComponent(selectedPart.transform.position, axis.index, value)
                      })
                    }
                  />
                ))}
              </div>
            </div>

            <div>
              <p className="section-label mb-1.5">{es.transform.rotationTitle}</p>
              <div className="grid grid-cols-3 gap-2">
                {AXIS_ITEMS.map((axis) => (
                  <NumberField
                    key={axis.key}
                    label={es.transform.axes[axis.key]}
                    tone={axis.tone}
                    suffix={es.transform.degrees}
                    value={selectedPart.transform.rotation[axis.index] * RAD_TO_DEG}
                    min={-360}
                    max={360}
                    precision={1}
                    onCommit={(value) =>
                      patchTransform(selectedPart, {
                        rotation: replaceComponent(
                          selectedPart.transform.rotation,
                          axis.index,
                          value * DEG_TO_RAD
                        )
                      })
                    }
                  />
                ))}
              </div>
            </div>

            <div>
              <p className="section-label mb-1.5">{es.transform.scaleTitle}</p>
              <div className="grid grid-cols-3 gap-2">
                {AXIS_ITEMS.map((axis) => (
                  <NumberField
                    key={axis.key}
                    label={es.transform.axes[axis.key]}
                    tone={axis.tone}
                    value={selectedPart.transform.scale[axis.index]}
                    min={0.01}
                    max={20}
                    precision={2}
                    onCommit={(value) =>
                      patchTransform(selectedPart, {
                        scale: replaceComponent(selectedPart.transform.scale, axis.index, value)
                      })
                    }
                  />
                ))}
              </div>
            </div>

            <div>
              <p className="section-label mb-1.5">{es.transform.gestureAxisTitle}</p>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-950/60 p-1">
                {GESTURE_AXES.map((axis) => {
                  const active = gestureAxis === axis
                  return (
                    <button
                      key={axis}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setGestureAxis(axis)}
                      className={`rounded-lg px-1 py-1.5 text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-sky-400/20 text-sky-100 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.4)]'
                          : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                      }`}
                    >
                      {es.transform.gestureAxis[axis]}
                    </button>
                  )
                })}
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                {es.transform.gestureAxisHint}
              </p>
            </div>
          </section>

          {/* Apariencia */}
          <section className="panel-card space-y-3">
            <div className="flex items-center gap-2">
              <Palette size={14} className="text-indigo-300" />
              <h3 className="text-[12px] font-semibold text-slate-200">
                {es.transform.appearanceTitle}
              </h3>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="moya-part-color"
                className="text-[12px] font-medium text-slate-300"
              >
                {es.transform.colorLabel}
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] uppercase text-slate-400">
                  {selectedPart.color.toUpperCase()}
                </span>
                <input
                  id="moya-part-color"
                  type="color"
                  value={selectedPart.color}
                  onChange={(event) =>
                    updatePartState(selectedPart.id, { color: event.target.value })
                  }
                  aria-label={es.transform.colorLabel}
                  className="h-8 w-10 cursor-pointer rounded-lg border border-slate-700 bg-slate-950/70 p-0.5"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="moya-part-opacity"
                  className="text-[12px] font-medium text-slate-300"
                >
                  {es.transform.opacityLabel}
                </label>
                <span className="font-mono text-[11px] text-sky-200">
                  {Math.round(selectedPart.opacity * 100)} %
                </span>
              </div>
              <input
                id="moya-part-opacity"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={selectedPart.opacity}
                onChange={(event) =>
                  updatePartState(selectedPart.id, { opacity: Number(event.target.value) })
                }
                className="range-moya"
              />
            </div>
          </section>
        </>
      ) : (
        <section className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-slate-700/80 bg-slate-900/30 px-5 py-7 text-center">
          <div className="grid h-11 w-11 place-items-center rounded-xl border border-slate-700/80 bg-slate-900/70 text-slate-400">
            <MousePointer2 size={19} />
          </div>
          <h3 className="text-[13px] font-semibold text-slate-200">
            {es.transform.noSelectionTitle}
          </h3>
          <p className="max-w-[250px] text-[12px] leading-relaxed text-slate-500">
            {es.transform.noSelectionText}
          </p>
        </section>
      )}
    </div>
  )
}
