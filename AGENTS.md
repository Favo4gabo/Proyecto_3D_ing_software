# AGENTS.md — MOYA (Visor 3D interactivo)

Guía operativa para agentes y desarrolladores que trabajen en este repositorio.
Lee este archivo y las skills de `.open-code/skills/` antes de modificar código.

## Estado del proyecto

- **Sprint 1 (implementado):** núcleo local del visor 3D para Windows.
  Scaffold Electron + TypeScript + Three.js, carga de modelos locales, capas,
  despiece, transformaciones por pieza, corte libre Nivel 2A, seguimiento de
  manos offline con MediaPipe, HUD biométrico, ayuda y práctica gestual opcional
  con demo local, modo offline-first y empaquetado NSIS/portable.
- **Sprint 2/3 (planificado, NO implementado):** voz offline (Vosk), NLU,
  síntesis de voz, agente IA con OpenRouter, capturas para consultas IA,
  Nivel 2B de corte (CSG real en Web Worker), auto-actualizador, firma de código.
  En `src/renderer/src/shared/types.ts` solo existen los *contratos* reservados.
- No añadas código de IA/voz en Sprint 1 salvo que el usuario lo pida
  explícitamente. No inventes integraciones ni claves.

## Comandos

```bash
npm install                         # dependencias
node node_modules/electron/install.js  # si npm bloqueó el postinstall de Electron (npm 11+)
npm run dev                         # desarrollo (electron-vite dev)
npm run typecheck                   # tsc --noEmit
npm test                            # Vitest (lógica pura, sin cámara ni ventana)
npm run build                       # typecheck + electron-vite build (out/)
npm run build:unpack                # dist/win-unpacked (prueba rápida de empaquetado)
npm run build:nsis                  # instalador NSIS en dist/
npm run build:portable              # ejecutable portable en dist/
npm run build:win                   # ambos targets
```

- Entorno verificado: Windows, Node 26, npm 11. El binario de Electron puede
  requerir el `install.js` manual porque npm 11 bloquea scripts de instalación.
- `npm run build` debe terminar sin errores y `npm test` en verde antes de cerrar
  cualquier tarea. Si cambias lógica pura, añade o actualiza pruebas en `tests/`.

## Mapa de arquitectura

```
src/main/                 Proceso principal (Electron)
  index.ts                Ventana, protocolo moya://, CSP/permisos, ciclo de vida
  ipcHandlers.ts          IPC: abrir modelos, conectividad, appInfo, métricas
  connectivity.ts         Monitor offline-first (net.isOnline + fetch a OpenRouter)
src/preload/index.ts      contextBridge: expone solo window.moyaAPI (tipada)
src/renderer/
  index.html              CSP del renderer
  src/shared/types.ts     ÚNICA fuente de verdad de tipos y contratos
  src/store/useMoyaStore.ts  Estado global Zustand
  src/practice/           PracticeEngine y pasos de tutorial
  src/engine/             SceneController, ModelLoader, LayerManager,
                          ExplodeManager, DualClipManager, clipMath,
                          transformMath, MemoryUtils
  src/vision/             HandTracker, GestureEngine, OneEuroFilter
  src/components/         TopBar, Sidebar, paneles, ayuda gestual, guía de
                          práctica, BiometricMonitor, EmptyState
  src/i18n/es.ts          Todos los textos visibles en español
  src/styles/index.css    Tailwind + clases utilitarias propias
public/                   Assets offline: mediapipe/, draco/, models/demo-gestos.glb,
                          tutorials/ (clips opcionales, fallback SVG)
tests/                    Pruebas Vitest de lógica pura
```

Reglas de dependencia:

- `src/renderer/src/shared/types.ts` no importa Node ni DOM; solo tipos y
  constantes puras. Main, preload y renderer lo importan desde su ruta relativa.
- El renderer **nunca** accede a `fs`, `ipcRenderer` ni `process`; solo
  `window.moyaAPI` (preload con `contextIsolation: true`, `sandbox: true`,
  `nodeIntegration: false`).
- La UI React no toca Three.js directamente: lee el store y llama acciones.
  `SceneController` es el único dueño de renderer, escena, cámara y controles, y
  sincroniza el store con la escena.
- `HandTracker` produce eventos de gesto; `BiometricMonitor` los reenvía a
  `sceneController.handleGesture`. Los gestos no mutan la escena directamente.

## Invariantes que debes respetar

1. **Offline-first:** el visor, la carga de modelos, los gestos y los assets
   (MediaPipe WASM/modelo, Draco) funcionan sin Internet. Sin red solo se
   muestra el chip «Modo Offline»; nada debe fallar ni bloquearse.
2. **Assets offline vía `moya://`:** `public/` se sirve con el protocolo
   `moya://<host><ruta>` en desarrollo (`<cwd>/public`) y empaquetado
   (`out/renderer`, donde electron-vite copia `public/`). No uses CDNs.
   `public/mediapipe/wasm/` debe contener `vision_wasm_internal.js` y `.wasm`;
   `public/draco/` los decodificadores; nunca borres esos assets.
3. **CSP y seguridad:** no debilites la CSP de `src/renderer/index.html` sin
   necesidad comprobada. Permisos de cámara limitados a orígenes confiables,
   navegación bloqueada, ventanas nuevas solo https externo.
4. **Rendimiento y memoria (equipos de 12 GB):** `setPixelRatio(Math.min(dpr, 1.5))`,
   `setAnimationLoop`, `disposeHierarchy` con Sets para recursos compartidos A/B,
   `URL.revokeObjectURL` de recursos auxiliares al descargar modelos. No añadas
   bucles `requestAnimationFrame` paralelos al de la escena.
5. **Corte Nivel 2A:** doble plano GPU con mitades A/B y materiales propios.
   No lo sustituyas por CSG salvo que se implemente el Nivel 2B como modo nuevo
   y se conserve 2A. Ver skill `moya-3d-cutting`.
6. **Modelos:** el repositorio no incluye modelos de prueba ni fixtures de
   modelos. `public/models/` está vacío (solo `.gitkeep`). Para pruebas manuales
   usa archivos temporales fuera del repo.
7. **Idioma:** toda la UI está en español y centralizada en
   `src/renderer/src/i18n/es.ts`. No introduzcas librería de i18n ni textos
   hardcodeados en componentes.
8. **Secretos:** `.env` está ignorado por git; jamás lo añadas ni imprimas su
   contenido. Solo existe `.env.example` versionado. En Sprint 2/3 la clave de
   OpenRouter se leerá en el Main; en producción se guardará con `safeStorage`
   desde Ajustes. Ver skill `moya-ai-guardrails`.
9. **Cambios ajenos:** no borres `README.md` ni `venv_moya/` (entorno Python
   legado ignorado, no se usa). No hagas `git push --force` ni reescribas
   historial sin confirmación.

## Convenciones de código

- TypeScript estricto, sin `any` implícito; componentes funcionales con retorno
  `JSX.Element`. Imports con tipo (`import type`) cuando aplique.
- Estilos con Tailwind y clases propias de `styles/index.css` (`glass-panel`,
  `panel-card`, `btn-primary`, `btn-secondary`, `icon-btn`, `chip-*`,
  `range-moya`, `scroll-moya`, `section-label`). Mantén el lenguaje visual
  oscuro/vidrio existente.
- Iconos con `lucide-react` (comprueba que el icono exista en la versión 1.96).
- Comentarios y nombres de dominio en español; identificadores de código claros
  y consistentes con los existentes.
- Zustand: acciones con validación/saneo (números finitos, rangos, color hex) y
  retorno temprano si el estado no cambia.

## Verificación antes de entregar

1. `npm run typecheck`.
2. `npm test` (63 pruebas: OneEuroFilter, GestureEngine, pose/práctica, clipMath,
   transformMath, store, LayerManager/ExplodeManager/DualClipManager).
3. `npm run build`.
4. Si tocaste empaquetado/main/preload/protocolo: `npm run build:unpack` y, si es
   posible, smoke test manual de `dist/win-unpacked/MOYA.exe` (ventana visible,
   WebGL operativo, cámara/MediaPipe, abrir un modelo, capas, corte).
5. `git status` para asegurar que `.env`, `out/`, `dist/` y `node_modules/` no se
   versionan.

## Skills del proyecto

- `.open-code/skills/moya-architecture/SKILL.md`: arquitectura, IPC, build.
- `.open-code/skills/moya-3d-cutting/SKILL.md`: corte 2A, mitades, despiece y
  transformaciones.
- `.open-code/skills/moya-vision-voice/SKILL.md`: gestos, MediaPipe y diseño de
  voz Sprint 2/3.
- `.open-code/skills/moya-ai-guardrails/SKILL.md`: seguridad de claves, agente
  IA y límites offline/privacidad.
