# Proyecto_3D_ing_software — MOYA

**MOYA** (*Visor 3D interactivo*) es una aplicación de escritorio para Windows
construida con **Electron + TypeScript + Three.js** que permite inspeccionar
modelos 3D locales con capas, despiece, transformaciones por pieza, cortes
libres en tiempo real y control gestual por cámara. El núcleo funciona
**100 % sin conexión**.

> Estado: **Sprint 1 (núcleo local) implementado**. La voz offline, el agente IA
> con OpenRouter, el corte CSG Nivel 2B, el auto-actualizador y la firma de
> código pertenecen a Sprint 2/3 o a etapas post-MVP; en el repositorio solo
> existen sus contratos de tipos reservados.

## Funcionalidades del Sprint 1

- **Carga local de modelos:** `.glb`, `.gltf` (con Draco), `.dae` (Collada),
  `.obj` (+ `.mtl`) y `.stl`. Permite seleccionar en el mismo diálogo los
  archivos auxiliares (texturas, `.bin`, `.mtl`). Los archivos se leen en el
  proceso principal y nunca se suben a Internet.
- **Normalización automática:** el modelo se centra en el origen y se escala de
  forma uniforme a un tamaño máximo de 3,2 unidades.
- **Capas:** lista de piezas con visibilidad individual, «Ocultar todo/Mostrar
  todo», opacidad (0–100 %), color y contador de triángulos.
- **Despiece (vista explotada):** factor 0–200 % con slider y presets
  (0/50/100/150 %); cada pieza se separa radialmente desde el centro y conserva
  sus transformaciones manuales.
- **Manipulación por pieza:** selección por clic, lista o gesto; gizmo
  traducir/rotar/escalar; campos numéricos X/Y/Z de posición, rotación (grados)
  y escala; eje de gesto global (`libre`, X, Y, Z).
- **Corte libre Nivel 2A:** doble plano de recorte GPU sincronizado con las
  mitades A/B del modelo (`THREE.Plane` + `applyMatrix4`). Normal por ejes o
  azimut/elevación, inversión, offset ±2,5, separación (`gap`) 0–1,5 y
  visibilidad independiente de cada mitad, sin reconstruir geometría.
- **Control gestual offline:** MediaPipe HandLandmarker con WASM y modelo
  `.task` locales (delegate GPU con caída automática a CPU), cámara 640×480 a
  30 FPS, filtro One Euro, pinza, puño/arrastre, swipe con palma abierta y
  escala a dos manos, con debounce de 400–450 ms.
- **Monitor biométrico:** vista previa de cámara con landmarks, estado del
  seguimiento, delegate activo, nº de manos, FPS del render, RAM y CPU de los
  procesos de Electron, y último gesto detectado.
- **Offline-first:** sin red la app sigue siendo totalmente funcional; solo se
  muestra el indicador «Modo Offline». La conectividad se comprueba cada 25 s
  sin consumir ninguna clave.
- **Seguridad:** `contextIsolation`, `sandbox`, sin `nodeIntegration`, preload
  mínimo (`window.moyaAPI`), CSP estricta, permisos de cámara limitados al
  origen de la app, navegación y ventanas nuevas bloqueadas.
- **Empaquetado Windows:** instalador NSIS y ejecutable portable (`x64`).

## Requisitos

- Windows 10/11 x64.
- Node.js 20+ y npm (verificado con Node 26 / npm 11).
- Cámara web opcional (sin ella el visor y el ratón siguen funcionando).
- No se usa Python: `venv_moya/` es un entorno legado del repositorio y está
  ignorado por git.

## Instalación y uso

```bash
npm install
# Si npm 11 bloquea el script postinstall de Electron y falta el binario:
node node_modules/electron/install.js

npm run dev          # inicia la app en desarrollo con recarga en caliente
```

Al arrancar, el monitor biométrico solicita la cámara automáticamente si está
disponible y puede pausarse desde su botón. Pulsa **Abrir modelo** y selecciona
un archivo principal (y sus recursos asociados, si los tiene). El menú de
archivos admite selección múltiple.

### Scripts

| Script | Descripción |
| --- | --- |
| `npm run dev` | Desarrollo con `electron-vite`. |
| `npm run typecheck` | Comprobación de tipos (`tsc --noEmit`). |
| `npm test` | Pruebas unitarias con Vitest. |
| `npm run build` | `typecheck` + build de main, preload y renderer en `out/`. |
| `npm run build:unpack` | Carpeta desempaquetada `dist/win-unpacked/MOYA.exe`. |
| `npm run build:nsis` | Instalador NSIS en `dist/`. |
| `npm run build:portable` | Ejecutable portable en `dist/`. |
| `npm run build:win` | Empaqueta ambos targets de Windows. |

El paquete `asar` incluye solo `out/**` y `package.json` (el renderer ya lleva
empaquetadas sus dependencias; no se incluye `node_modules`). MOYA usa el logo de
marca en la interfaz, la ventana y los ejecutables de Windows. El instalador aún
no está firmado digitalmente.

## Controles

### Ratón

- Arrastrar en vacío: orbitar la cámara.
- Rueda: acercar/alejar.
- Clic en una pieza: seleccionarla (clic en vacío: deseleccionar).
- Gizmo de la pieza seleccionada: trasladar, rotar o escalar según el modo.
- Panel **Capas**: visibilidad, opacidad y color por pieza.
- Panel **Pieza**: despiece, posición/rotación/escala, eje de gesto y aspecto.
- Panel **Corte**: activar/desactivar, normal, offset, separación y mitades A/B.

### Gestos (cámara)

| Gesto | Acción |
| --- | --- |
| **Pinza** (pulgar + índice) | Tocar una pieza para seleccionarla y arrastrarla; en vacío, orbitar. |
| **Puño** | Desplaza la pieza seleccionada (o la que esté bajo la mano). |
| **Palma abierta + swipe** | Izquierda/derecha: cambia de pieza. Arriba/abajo: ajusta el despiece ±20 %. |
| **2 × Pinza** (una en cada mano) | Acercar/alejar la vista (dolly). |

El seguimiento se apoya en landmarks; el umbral de pinza es 0,32 de ratio
pulgar-índice / escala de mano, con histéresis para evitar parpadeo. Los gestos
discretos tienen debounce (400 ms; swipe 450 ms).

## Variables de entorno

- `.env` (ignorado por git) se crea en la raíz a partir de `.env.example`.
- En Sprint 1 **no se usa ninguna clave**. `.env` queda preparado para Sprint
  2/3 con `OPENROUTER_API_KEY=` vacío, `OPENROUTER_MODEL=google/gemini-2.5-flash`
  y `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`.
- En desarrollo solo el proceso principal lee `.env`; la clave nunca se expone
  al renderer. En producción (Sprint 2/3) se configurará desde Ajustes y se
  guardará cifrada con `safeStorage`. No subas `.env` al repositorio.

## Estructura del proyecto

```text
src/main/                 Proceso principal: ventana, protocolo moya://, IPC, conectividad
src/preload/              Puente seguro window.moyaAPI
src/renderer/
  index.html              CSP del renderer
  src/
    shared/types.ts       Contratos compartidos (IPC, modelo, corte, gestos, voz/IA futuras)
    store/useMoyaStore.ts Estado global Zustand
    engine/               Escena Three.js, carga de modelos, capas, despiece y corte 2A
    vision/               HandTracker (MediaPipe), GestureEngine, OneEuroFilter
    components/           UI React (TopBar, Sidebar, paneles, BiometricMonitor, HUD)
    i18n/es.ts            Todos los textos visibles en español
    styles/index.css      Tailwind y estilos propios
public/
  mediapipe/              WASM y hand_landmarker.task para MediaPipe offline
  draco/                  Decodificadores Draco offline
  models/                 Vacío (.gitkeep); aquí puedes dejar modelos locales si lo deseas
tests/                    Pruebas Vitest de lógica pura
.open-code/skills/        Skills del proyecto para agentes
AGENTS.md                 Guía operativa y convenciones
```

Documentación interna: [`AGENTS.md`](AGENTS.md) y las skills
`.open-code/skills/{moya-architecture,moya-3d-cutting,moya-vision-voice,moya-ai-guardrails}/SKILL.md`.

## Cómo funciona el corte Nivel 2A

1. `LayerManager` construye dos mitades del modelo normalizado: **A** (malla
   original) y **B** (clon profundo con los mismos recursos pero materiales
   propios). B permanece oculta hasta activar el corte.
2. `DualClipManager` asigna un plano de mundo a los materiales de A y otro (con
   normal invertida) a los de B, pasa los materiales a `DoubleSide` mientras el
   corte está activo y desplaza las raíces de las mitades `±normal · gap/2`.
3. Los planos se derivan del plano local del modelo (`punto = normal · offset`)
   transformado con `applyMatrix4(matrixWorld)` y desplazados `±gap/2` en
   unidades locales; se recalculan cada frame si el corte está activo.
4. Al desactivar se restauran `clippingPlanes = null`, el `side` original, la
   visibilidad normal y el desplazamiento nulo. No se genera geometría nueva.

## Pruebas

```bash
npm test
npm run typecheck
```

Sprint 1 incluye 49 pruebas Vitest repartidas en:

- `tests/OneEuroFilter.test.ts`: suavizado, valores no finitos, dt irregular.
- `tests/GestureEngine.test.ts`: pinza, puño, swipe, escala a dos manos,
  debounce/cooldown, manos múltiples y robustez ante datos inválidos.
- `tests/geometryAndMath.test.ts`: planos de corte con rotación/escala/offset,
  normalización de normales, ángulos ↔ normal y conversión mundo→local.
- `tests/layerAndClip.test.ts`: construcción de mitades, visibilidad/color/
  opacidad, despiece, transformaciones manuales, activación/restauración del
  corte y saneo de estado.
- `tests/store.test.ts`: acciones del store, validaciones y límites.

Los modelos 3D reales no se versionan; para probar la carga usa cualquier
modelo local propio. Smoke test recomendado tras empaquetar: `npm run
build:unpack`, abrir `dist/win-unpacked/MOYA.exe`, cargar un modelo multi-pieza,
activar Corte, despiece y probar el gizmo y los gestos.

## Roadmap (Sprint 2/3 y post-MVP)

- **Sprint 2:** voz offline (Vosk + NLU determinista), ajustes de micrófono y
  agente IA opcional con OpenRouter (clave en Main / `safeStorage`), panel de
  asistente, consentimiento de capturas, contratos `VoiceCommand`/`AiRequest`.
- **Sprint 3:** síntesis de voz opcional, ampliación de intenciones NLU,
  integración de voz+gestos.
- **Post-MVP:** corte CSG real Nivel 2B en Web Worker (sustracción/
  intersección/unión), firma de código y auto-actualizador.

## Licencia

MIT.
