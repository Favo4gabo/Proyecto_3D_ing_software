# MOYA: guía animada de gestos para OpenCode

Preparado con Claude, 27 de diciembre de 2026

## Cómo usarlo

1. Descarga este documento como Markdown, guárdalo como `guia-gestos.md` en la raíz del proyecto y abre OpenCode allí.
2. Escribe `/models` y elige **GPT-6 Luna** (ID `gpt-6-luna`).
3. Pega el prompt de la siguiente sección.

## Prompt para OpenCode

```text
Lee guia-gestos.md e implementa SOLO la guía animada de gestos en Proyecto_3D_ing_software.

1. Reemplaza src/renderer/src/components/PracticeGuideOverlay.tsx con el "Código 1".
2. En src/renderer/src/styles/index.css elimina @keyframes moya-gesture-guide y .animate-gesture-guide (también en reduced-motion). Conserva moya-gesture-check y .gesture-check-pop. Agrega el "Código 2".
3. En src/renderer/src/components/BiometricMonitor.tsx aplica el "Código 3".

Reglas:
- Copia el código tal cual. Mantén la estética actual (fondo azul oscuro, bordes celestes, verde al completar).
- No cambies PracticeEngine, tiempos (420/850 ms), layout ni otros componentes. No agregues dependencias.
- No implementes las "Sugerencias".
- Ejecuta el typecheck y el build del proyecto. Si GestureTutorialStep tiene pasos que el componente no cubre o los nombres no coinciden, haz el ajuste mínimo y avísame.
- Al final, resume los archivos cambiados.
```

## Código 1: PracticeGuideOverlay.tsx

```tsx
import { Check } from 'lucide-react'
import type { GestureTutorialStep, SilhouetteMode } from '../shared/types'

interface PracticeGuideOverlayProps {
  step: GestureTutorialStep
  mode: SilhouetteMode
  progress: number
  completed: boolean
}

// Mano: viewBox 90x90, base de los dedos en y=48
const PALM = 'M39 48h32v12c0 10-7 17-17 17h-6c-6 0-10-2-13-6L25 58l12 4V50z'
const INDEX = 'M43 48V18'
const OTHERS_OPEN = 'M52 47V15 M61 47V18 M69 49V24'
const OTHERS_FOLDED = 'M52 47V40 M61 47V40 M69 48V42'
const THUMB_OPEN = 'M37 62 22 46'
const THUMB_FOLDED = 'M37 62 45 54'

function Pinch({ animated }: { animated: boolean }): JSX.Element {
  return (
    <>
      <path d={PALM} />
      <path d={OTHERS_FOLDED} />
      <path className={animated ? 'gg-pinch-index' : undefined} d="M43 48Q42 32 30 37" />
      <path className={animated ? 'gg-pinch-thumb' : undefined} d="M37 62Q24 54 28 40" />
      <circle className={animated ? 'gg-contact' : undefined} cx="29" cy="38.5" r="4" stroke="#fbbf24" />
    </>
  )
}

function GestureArt({ step }: { step: GestureTutorialStep }): JSX.Element {
  switch (step) {
    case 'apuntar':
      return (
        <>
          <path d={PALM} />
          <path d={OTHERS_FOLDED} />
          <path d={THUMB_FOLDED} />
          <path className="gg-point-index" d={INDEX} />
          <circle className="gg-point-pulse" cx="43" cy="18" r="7" stroke="#7dd3fc" />
        </>
      )
    case 'pinza':
      return (
        <g className="gg-drag">
          <Pinch animated />
        </g>
      )
    case 'rotar':
      return (
        <>
          <g transform="translate(11 14) scale(.74)">
            <Pinch animated={false} />
          </g>
          <g className="gg-orbit" stroke="#fbbf24">
            <path d="M45 8a37 37 0 0 1 37 37 M76 40l6 6 5-7" />
          </g>
        </>
      )
    case 'despiece':
      return (
        <>
          <g className="gg-lift">
            <path d={`${PALM} ${INDEX} ${OTHERS_OPEN} ${THUMB_OPEN}`} />
          </g>
          <path className="gg-split-left" d="M19 30H7m5-5-5 5 5 5" stroke="#7dd3fc" />
          <path className="gg-split-right" d="M77 30h9m-5-5 5 5-5 5" stroke="#7dd3fc" />
        </>
      )
    case 'corte':
      return (
        <>
          <path d="M8 66h74" stroke="#fb7185" strokeDasharray="4 5" />
          <g className="gg-slice">
            {/* mano de canto */}
            <path d="M40 70V26c0-7 10-7 10 0v24l6 8c2 3 0 6-2 8l-4 6z M45 30v30" />
          </g>
        </>
      )
    case 'restablecer':
      return (
        <>
          <g transform="translate(9 10) scale(.78)">
            <path d={`${PALM} ${INDEX} ${OTHERS_OPEN} ${THUMB_OPEN}`} />
          </g>
          <circle className="gg-reset-ring" cx="45" cy="45" r="36" pathLength="100" stroke="#7dd3fc" />
        </>
      )
  }
}

export function PracticeGuideOverlay({
  step,
  mode,
  progress,
  completed
}: PracticeGuideOverlayProps): JSX.Element {
  const showFrame = mode !== 'ocultar'
  const showGhost = mode === 'guia'
  const amount = completed ? 1 : Math.max(0, Math.min(1, progress))

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden="true">
      {showFrame ? (
        <svg viewBox="0 0 640 480" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <path d="M32 20H16v16m592-16h16v16M32 460H16v-16m592 16h16v-16" fill="none" stroke="#38bdf8" strokeDasharray="5 6" strokeOpacity=".42" strokeWidth="3" />
        </svg>
      ) : null}

      {showGhost ? (
        <div className="absolute bottom-8 right-2 h-20 w-20 rounded-xl border border-sky-300/30 bg-slate-950/80 shadow-lg backdrop-blur-sm">
          <svg viewBox="0 0 90 90" className="h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
            {/* key: la animación empieza desde cero en cada paso */}
            <g key={step} transform="translate(6.75 6.75) scale(.85)" stroke="#a5b4fc" strokeWidth="3.8">
              <GestureArt step={step} />
            </g>
            {amount > 0 ? (
              <circle
                className="gg-progress"
                cx="45"
                cy="45"
                r="42"
                pathLength="100"
                transform="rotate(-90 45 45)"
                stroke={completed ? '#34d399' : '#38bdf8'}
                strokeWidth="4"
                strokeDasharray="100"
                strokeDashoffset={100 - amount * 100}
              />
            ) : null}
          </svg>
          {completed ? (
            <span className="gesture-check-pop absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-slate-950">
              <Check size={13} strokeWidth={3} />
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
```

## Código 2: estilos para index.css

```css
.gg-point-index, .gg-point-pulse, .gg-pinch-index, .gg-pinch-thumb, .gg-contact,
.gg-drag, .gg-orbit, .gg-lift, .gg-split-left, .gg-split-right, .gg-slice, .gg-reset-ring {
  transform-box: view-box;
  animation: 1.8s ease-in-out infinite;
}

.gg-point-index { transform-origin: 43px 48px; animation-name: gg-point-index; }
.gg-point-pulse { transform-origin: 43px 18px; animation-name: gg-point-pulse; }
.gg-pinch-index { transform-origin: 43px 48px; animation-name: gg-pinch-index; }
.gg-pinch-thumb { transform-origin: 37px 62px; animation-name: gg-pinch-thumb; }
.gg-contact     { animation-name: gg-contact; }
.gg-drag        { animation-name: gg-drag; }
.gg-orbit       { transform-origin: 45px 45px; animation-name: gg-orbit; animation-timing-function: linear; }
.gg-lift        { animation-name: gg-lift; }
.gg-split-left  { animation-name: gg-split-left; }
.gg-split-right { animation-name: gg-split-right; }
.gg-slice       { animation-name: gg-slice; }
.gg-reset-ring  { transform-origin: 45px 45px; transform: rotate(-90deg); stroke-dasharray: 100; animation-name: gg-reset-ring; }

.gg-progress { transition: stroke-dashoffset 100ms linear; }

@keyframes gg-point-index {
  0%, 100% { transform: scaleY(0.25); }
  40%, 80% { transform: scaleY(1); }
}
@keyframes gg-point-pulse {
  0%, 35% { opacity: 0; transform: scale(0.4); }
  55%     { opacity: 1; }
  90%, 100% { opacity: 0; transform: scale(1.4); }
}
@keyframes gg-pinch-index {
  0%, 100% { transform: rotate(18deg); }
  35%, 80% { transform: rotate(0deg); }
}
@keyframes gg-pinch-thumb {
  0%, 100% { transform: rotate(-18deg); }
  35%, 80% { transform: rotate(0deg); }
}
@keyframes gg-contact {
  0%, 30%, 90%, 100% { opacity: 0; }
  40%, 80% { opacity: 1; }
}
@keyframes gg-drag {
  0%, 40%, 100% { transform: translateX(0); }
  75% { transform: translateX(10px); }
}
@keyframes gg-orbit { to { transform: rotate(360deg); } }
@keyframes gg-lift {
  0%, 100% { transform: translateY(8px); }
  50%, 75% { transform: translateY(-3px); }
}
@keyframes gg-split-left {
  0%, 100% { transform: translateX(6px); opacity: 0.3; }
  50%, 75% { transform: translateX(-2px); opacity: 1; }
}
@keyframes gg-split-right {
  0%, 100% { transform: translateX(-6px); opacity: 0.3; }
  50%, 75% { transform: translateX(2px); opacity: 1; }
}
@keyframes gg-slice {
  0%, 15%  { transform: translateX(-24px); }
  75%, 100% { transform: translateX(22px); }
}
@keyframes gg-reset-ring {
  0%   { stroke-dashoffset: 100; }
  75%, 100% { stroke-dashoffset: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .gg-point-index, .gg-point-pulse, .gg-pinch-index, .gg-pinch-thumb, .gg-contact,
  .gg-drag, .gg-orbit, .gg-lift, .gg-split-left, .gg-split-right, .gg-slice, .gg-reset-ring {
    animation: none;
  }
  .gg-point-pulse { opacity: 0; }
  .gg-progress { transition: none; }
}
```

## Código 3: cambios en BiometricMonitor.tsx

Pasa el progreso a la guía:

```tsx
<PracticeGuideOverlay
  step={pasoGesto}
  mode={siluetaVisible}
  progress={practice.progress}
  completed={practice.completed}
/>
```

En `onFrame`, agrega la segunda línea después del `if` existente para que el check no se borre antes de avanzar:

```tsx
if (!state.modoPractica || state.modelSource !== 'practice' || state.camaraPausada) return
if (completedStepRef.current === state.pasoGesto) return
```

## Sugerencias

Salen de tu captura y son para después; el prompt las deja fuera.

- **Último gesto:** muestra “Puño” mientras el contador marca 0 manos. Convendría mostrar un guion o atenuarlo cuando no hay mano.
- **Leyenda de gestos:** lista Pinza, Puño, Palma abierta y 2 × Pinza, mientras la práctica usa pasos como apuntar o corte. Revisa que nombres y acciones coincidan en ambos sitios.
- **Panel de corte:** “Separación entre mitades” queda cortado abajo. Compactar la descripción de “Corte libre” daría más espacio.
- **Legibilidad:** los textos grises pequeños sobre azul oscuro se leen con dificultad. Súbeles un poco el contraste y el tamaño.
- **Modal de ayuda:** reutilizar las nuevas animaciones en `GestureFallbackArt` para que la guía se vea igual en ambos lugares.

## Cómo comprobarlo

El código no se ha compilado ni probado dentro del proyecto. Después de ejecutarlo, abre la práctica en modo guía y revisa que cada paso tenga su animación, que el anillo se llene al sostener el gesto y que el check siga visible aunque sueltes la mano antes de avanzar.
