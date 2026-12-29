import { useEffect, useState } from 'react'
import { Hand, RefreshCw, Scissors } from 'lucide-react'
import { es } from '../../i18n/es'
import type { Vec3 } from '../../shared/types'
import { anglesFromNormal, normalFromAngles } from '../../engine/clipMath'
import { CLIP_GAP_LIMIT, CLIP_OFFSET_LIMIT } from '../../engine/DualClipManager'
import { useMoyaStore } from '../../store/useMoyaStore'
import { Toggle } from '../Toggle'

const AXIS_PRESETS: Array<{ key: 'x' | 'y' | 'z'; normal: Vec3 }> = [
  { key: 'x', normal: [1, 0, 0] },
  { key: 'y', normal: [0, 1, 0] },
  { key: 'z', normal: [0, 0, 1] }
]

function activeAxis(normal: Vec3): 'x' | 'y' | 'z' | null {
  const [x, y, z] = normal
  if (Math.abs(Math.abs(x) - 1) < 0.001) return 'x'
  if (Math.abs(Math.abs(y) - 1) < 0.001) return 'y'
  if (Math.abs(Math.abs(z) - 1) < 0.001) return 'z'
  return null
}

export function ClipPanel(): JSX.Element {
  const model = useMoyaStore((state) => state.model)
  const clip = useMoyaStore((state) => state.clip)
  const gestureCutActive = useMoyaStore((state) => state.gestureCutActive)
  const setClip = useMoyaStore((state) => state.setClip)
  const setGestureCutActive = useMoyaStore((state) => state.setGestureCutActive)

  const derived = anglesFromNormal(clip.normal)
  const [angles, setAngles] = useState(derived)

  // Mantiene los sliders sincronizados si la normal cambia desde fuera (presets,
  // invertir, cambio de estado…), sin pisar el arrastre continuo del usuario.
  useEffect(() => {
    const expected = normalFromAngles(angles.azimuthDeg, angles.elevationDeg)
    const dot =
      expected[0] * clip.normal[0] + expected[1] * clip.normal[1] + expected[2] * clip.normal[2]
    if (dot < 0.9999) {
      setAngles(anglesFromNormal(clip.normal))
    }
  }, [clip.normal, angles.azimuthDeg, angles.elevationDeg])

  const disabled = !model
  const hasModel = Boolean(model)
  const currentAxis = activeAxis(clip.normal)

  const updateAngle = (patch: Partial<{ azimuthDeg: number; elevationDeg: number }>): void => {
    const next = { ...angles, ...patch }
    setAngles(next)
    setClip({ normal: normalFromAngles(next.azimuthDeg, next.elevationDeg) })
  }

  const handleToggleGestureCut = (active: boolean): void => {
    if (active && !clip.enabled) {
      setClip({ enabled: true })
    }
    setGestureCutActive(active)
  }

  return (
    <div className="scroll-moya -mr-1.5 h-full space-y-3 overflow-y-auto pr-1.5">
      {/* Cabecera / activación */}
      <section className="panel-card">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`grid h-9 w-9 place-items-center rounded-xl border transition-colors ${
                clip.enabled && hasModel
                  ? 'border-sky-400/40 bg-sky-400/15 text-sky-200 shadow-[0_0_24px_-8px_rgba(56,189,248,0.8)]'
                  : 'border-slate-700 bg-slate-900/70 text-slate-400'
              }`}
            >
              <Scissors size={17} />
            </span>
            <div>
              <h3 className="text-[13px] font-semibold text-slate-100">{es.clip.title}</h3>
              <span className="mt-0.5 inline-block rounded-md border border-indigo-400/25 bg-indigo-400/10 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.14em] text-indigo-300">
                {es.clip.level}
              </span>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Toggle
              checked={clip.enabled && hasModel}
              onChange={(enabled) => setClip({ enabled })}
              label={es.clip.enableTitle}
              disabled={disabled}
            />
            <span className="text-[10px] font-medium text-slate-500">
              {clip.enabled && hasModel ? es.clip.enabledLabel : es.clip.disabledLabel}
            </span>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{es.clip.description}</p>
        {hasModel ? (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <Hand
                size={13}
                className={gestureCutActive ? 'shrink-0 text-sky-300' : 'shrink-0 text-slate-500'}
              />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-slate-200">
                  {es.clip.gestureCutTitle}
                </p>
                <p className="truncate text-[9px] text-slate-500">{es.clip.gestureCutHint}</p>
              </div>
            </div>
            <Toggle
              checked={gestureCutActive && clip.enabled}
              onChange={handleToggleGestureCut}
              label={es.clip.gestureCutTitle}
              disabled={disabled}
            />
          </div>
        ) : null}
        {!hasModel ? (
          <p className="mt-2.5 rounded-lg border border-amber-400/20 bg-amber-400/5 px-2.5 py-1.5 text-[11px] text-amber-200/80">
            {es.clip.noModel}
          </p>
        ) : !clip.enabled ? (
          <p className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/40 px-2.5 py-1.5 text-[11px] text-slate-500">
            {es.clip.disabledHint}
          </p>
        ) : null}
      </section>

      {/* Normal */}
      <section className={`panel-card space-y-3 ${disabled ? 'opacity-55' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <p className="section-label">{es.clip.normalTitle}</p>
          <span className="rounded-md border border-slate-800 bg-slate-950/60 px-1.5 py-0.5 font-mono text-[10px] text-sky-200/80">
            [{clip.normal.map((component) => component.toFixed(2)).join(', ')}]
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {AXIS_PRESETS.map((preset) => {
            const active = currentAxis === preset.key
            return (
              <button
                key={preset.key}
                type="button"
                disabled={disabled}
                onClick={() => setClip({ normal: preset.normal })}
                aria-pressed={active}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed ${
                  active
                    ? 'border-sky-400/50 bg-sky-400/15 text-sky-100'
                    : 'border-slate-800 bg-slate-950/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {es.clip.axisPresets[preset.key]}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setClip({ normal: [-clip.normal[0], -clip.normal[1], -clip.normal[2]] })}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/40 px-2 py-1.5 text-[11px] font-semibold text-slate-400 transition-colors hover:border-indigo-400/40 hover:text-indigo-200 disabled:cursor-not-allowed"
        >
          <RefreshCw size={12} />
          {es.actions.invertNormal}
        </button>

        <div>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <label htmlFor="moya-clip-azimuth" className="font-medium text-slate-300">
              {es.clip.azimuthLabel}
            </label>
            <span className="font-mono text-[11px] text-sky-200">
              {Math.round(angles.azimuthDeg)}°
            </span>
          </div>
          <input
            id="moya-clip-azimuth"
            type="range"
            min={-180}
            max={180}
            step={1}
            value={angles.azimuthDeg}
            disabled={disabled}
            onChange={(event) => updateAngle({ azimuthDeg: Number(event.target.value) })}
            className="range-moya"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <label htmlFor="moya-clip-elevation" className="font-medium text-slate-300">
              {es.clip.elevationLabel}
            </label>
            <span className="font-mono text-[11px] text-sky-200">
              {Math.round(angles.elevationDeg)}°
            </span>
          </div>
          <input
            id="moya-clip-elevation"
            type="range"
            min={-90}
            max={90}
            step={1}
            value={angles.elevationDeg}
            disabled={disabled}
            onChange={(event) => updateAngle({ elevationDeg: Number(event.target.value) })}
            className="range-moya"
          />
        </div>
      </section>

      {/* Plano y separación */}
      <section className={`panel-card space-y-3.5 ${disabled ? 'opacity-55' : ''}`}>
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="moya-clip-offset" className="text-[12px] font-medium text-slate-300">
              {es.clip.offsetTitle}
            </label>
            <span className="rounded-md border border-slate-800 bg-slate-950/60 px-1.5 py-0.5 font-mono text-[11px] text-sky-200">
              {es.clip.offsetValue(clip.offset)}
            </span>
          </div>
          <input
            id="moya-clip-offset"
            type="range"
            min={-CLIP_OFFSET_LIMIT}
            max={CLIP_OFFSET_LIMIT}
            step={0.01}
            value={clip.offset}
            disabled={disabled}
            onChange={(event) => setClip({ offset: Number(event.target.value) })}
            className="range-moya"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="moya-clip-gap" className="text-[12px] font-medium text-slate-300">
              {es.clip.gapTitle}
            </label>
            <span className="rounded-md border border-slate-800 bg-slate-950/60 px-1.5 py-0.5 font-mono text-[11px] text-sky-200">
              {es.clip.gapValue(clip.gap)}
            </span>
          </div>
          <input
            id="moya-clip-gap"
            type="range"
            min={0}
            max={CLIP_GAP_LIMIT}
            step={0.01}
            value={clip.gap}
            disabled={disabled}
            onChange={(event) => setClip({ gap: Number(event.target.value) })}
            className="range-moya"
          />
        </div>
      </section>

      {/* Mitades */}
      <section className={`panel-card space-y-2.5 ${disabled ? 'opacity-55' : ''}`}>
        <p className="section-label">{es.clip.halvesTitle}</p>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-sky-400/[0.06] px-3 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]" />
            <div>
              <p className="text-[12px] font-semibold text-slate-100">{es.clip.halfA}</p>
              <p className="text-[10px] text-slate-500">{es.clip.halfASub}</p>
            </div>
          </div>
          <Toggle
            checked={clip.showHalfA}
            onChange={(showHalfA) => setClip({ showHalfA })}
            label={es.clip.halfA}
            disabled={disabled}
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-400/20 bg-indigo-400/[0.06] px-3 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400 shadow-[0_0_10px_rgba(129,140,248,0.9)]" />
            <div>
              <p className="text-[12px] font-semibold text-slate-100">{es.clip.halfB}</p>
              <p className="text-[10px] text-slate-500">{es.clip.halfBSub}</p>
            </div>
          </div>
          <Toggle
            checked={clip.showHalfB}
            onChange={(showHalfB) => setClip({ showHalfB })}
            label={es.clip.halfB}
            disabled={disabled}
          />
        </div>

        <p className="pt-1 text-[10px] leading-relaxed text-slate-500">{es.clip.note}</p>
      </section>
    </div>
  )
}
