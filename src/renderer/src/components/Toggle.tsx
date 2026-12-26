interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  title?: string
  disabled?: boolean
}

/** Interruptor accesible con apariencia de píldora (role="switch"). */
export function Toggle({ checked, onChange, label, title, disabled = false }: ToggleProps): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onChange(!checked)
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked
          ? 'border-sky-400/60 bg-gradient-to-r from-sky-500/80 to-indigo-500/80 shadow-[0_0_18px_-4px_rgba(56,189,248,0.8)]'
          : 'border-slate-700 bg-slate-800/80'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  )
}
