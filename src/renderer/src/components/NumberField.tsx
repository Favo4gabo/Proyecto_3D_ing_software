import { useEffect, useId, useRef, useState } from 'react'

type Tone = 'x' | 'y' | 'z' | 'neutral'

interface NumberFieldProps {
  label: string
  value: number
  onCommit: (value: number) => void
  min?: number
  max?: number
  precision?: number
  suffix?: string
  tone?: Tone
  disabled?: boolean
}

const TONE_TEXT: Record<Tone, string> = {
  x: 'text-rose-300/85',
  y: 'text-emerald-300/85',
  z: 'text-sky-300/85',
  neutral: 'text-slate-400'
}

const TONE_RING: Record<Tone, string> = {
  x: 'focus:border-rose-400/60',
  y: 'focus:border-emerald-400/60',
  z: 'focus:border-sky-400/60',
  neutral: 'focus:border-sky-400/60'
}

function clamp(value: number, min?: number, max?: number): number {
  let result = value
  if (min !== undefined) result = Math.max(min, result)
  if (max !== undefined) result = Math.min(max, result)
  return result
}

function formatValue(value: number, precision: number): string {
  if (!Number.isFinite(value)) return '0'
  return String(Number(value.toFixed(precision)))
}

/**
 * Campo numérico controlado con borrador local: permite escribir "-", "0." o
 * decimales con coma sin que el valor se reinicie a mitad de la edición.
 * Confirma con Enter o al perder el foco; Escape descarta el borrador.
 */
export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  precision = 3,
  suffix,
  tone = 'neutral',
  disabled = false
}: NumberFieldProps): JSX.Element {
  const id = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [draft, setDraft] = useState(() => formatValue(value, precision))

  useEffect(() => {
    setDraft(formatValue(value, precision))
  }, [value, precision])

  const commit = (): void => {
    const normalized = draft.trim().replace(',', '.')
    if (normalized === '' || normalized === '-' || normalized === '.' || normalized === '-.') {
      setDraft(formatValue(value, precision))
      return
    }
    const parsed = Number(normalized)
    if (!Number.isFinite(parsed)) {
      setDraft(formatValue(value, precision))
      return
    }
    const next = clamp(parsed, min, max)
    setDraft(formatValue(next, precision))
    if (Math.abs(next - value) > 1e-9) onCommit(next)
  }

  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1">
      <span
        className={`text-[10px] font-bold uppercase tracking-[0.16em] ${TONE_TEXT[tone]}`}
      >
        {label}
      </span>
      <span className="relative block">
        <input
          id={id}
          ref={inputRef}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              setDraft(formatValue(value, precision))
              event.currentTarget.blur()
            }
          }}
          className={`h-8 w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-2 ${
            suffix ? 'pr-6' : ''
          } text-right font-mono text-[12px] text-slate-100 outline-none transition-colors placeholder:text-slate-600 hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40 ${TONE_RING[tone]}`}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px] text-slate-500">
            {suffix}
          </span>
        ) : null}
      </span>
    </label>
  )
}
