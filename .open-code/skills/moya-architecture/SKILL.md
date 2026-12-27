---
name: moya-architecture
description: Arquitectura de MOYA (Electron + TypeScript + Three.js + React + Zustand). Usar al modificar scaffold, proceso principal, preload, IPC, escena, store, UI, protocolo moya://, CSP, build o empaquetado.
---

# MOYA — Arquitectura

## Cuándo usar esta skill

Añadir/cambiar canales IPC, ventana o seguridad en Main, preload, protocolo
`moya://`, CSP, escena Three.js, store Zustand, componentes React, configuración
de Vite/electron-builder o scripts de empaquetado.

## Stack y versiones

- Electron 45.x, electron-vite 6, Vite 6, TypeScript 5.9 (estricto).
- Renderer: React 18, Tailwind 3.4, Zustand 5, lucide-react, Three.js 0.188
  (WebGL2, `OrbitControls`, `TransformControls`).
- MediaPipe Tasks Vision 1.5 con assets locales; Vitest 5 para lógica pura.
- electron-builder 26: Windows x64, targets NSIS + portable, `asar: true`.

## Capas y flujo

```
Renderer (React + Zustand)
   │  acciones del store
   ▼
SceneController (único dueño de Three.js)
   ├─ ModelLoader      bytes → THREE.Group (GLB/GLTF+Draco, DAE, OBJ+MTL, STL)
   ├─ LayerManager     normaliza, crea mitades A/B y registra piezas
   ├─ ExplodeManager   offsets radiales + transformaciones manuales
   └─ DualClipManager  corte Nivel 2A por planos de recorte

HandTracker (MediaPipe) → GestureEngine → eventos → SceneController.handleGesture
Main (ConnectivityMonitor, IPC, protocolo moya://) ⇄ Preload (window.moyaAPI)
```

- **Main:** ventana única, `requestSingleInstanceLock`, `protocol.handle('moya')`,
  permisos de cámara solo para orígenes confiables, navegación bloqueada, menú
  oculto, `ConnectivityMonitor` cada 25 s.
- **Preload:** expone `window.moyaAPI` (tipada en `shared/types.ts`):
  `openModelFiles`, `getConnectivity`, `onConnectivityChanged`, `getAppInfo`,
  `getMetrics`. No expongas `ipcRenderer` ni APIs nuevas sin actualizar el tipo.
- **Main IPC (`src/main/ipcHandlers.ts`):** `dialog:openModelFiles` (diálogo
  multi-selección; límites 200 MB/archivo, 300 MB total, 24 archivos; devuelve
  `{name, ext, size, data: Uint8Array}[]`), `connectivity:get`,
  `app:getInfo`, `metrics:get` (`app.getAppMetrics`).
- **Renderer:** `App.tsx` monta `sceneController` una vez; `TopBar`, `Sidebar`
  (pestañas Capas/Pieza/Corte), overlays y `BiometricMonitor` leen el store.
  El store es la fuente de verdad de UI y estado de alto nivel; la escena se
  sincroniza por suscripción (`SceneController.subscribeToStore`).

## Puntos clave del renderer

- `SceneController` usa `WebGLRenderer` con `setPixelRatio(min(dpr, 1.5))`,
  `localClippingEnabled = true`, tone mapping ACES, `setAnimationLoop`.
  `TransformControls` se añade a la escena mediante `getHelper()`.
- En `unmount`/`clearCurrentModel` se libera jerarquía con `disposeHierarchy`
  (Sets para no liberar dos veces geometrías/texturas compartidas A/B), se
  revocan blob URLs y se limpian caches de render.
- `loadFiles` valida en Main y en `ModelLoader`; formatos primarios: `glb`,
  `gltf`, `dae`, `obj`, `stl`. Recursos auxiliares (`bin`, `mtl`, texturas) se
  resuelven por nombre de archivo con blob URLs mediante `LoadingManager`.
- El despiece (`0..2`) y las transformaciones manuales actualizan el store; ver
  skill `moya-3d-cutting` para las reglas de posición base vs. actual.
- La selección se hace por clic (raycast), por lista de capas o por gestos. El
  gizmo se adjunta a la malla visible de la pieza (A o B).

## Protocolo `moya://` y CSP

- Esquema privilegiado registrado antes de `whenReady`: `standard`, `secure`,
  `supportFetchAPI`, `corsEnabled`, `stream`.
- `moya://<host><path>` → `<root>/<host><path>`. Desarrollo:
  `<cwd>/public`; empaquetado: `<dirname>/../renderer` (Vite copia `public/`).
  Protección contra path traversal con `resolve`/`startsWith` y comprobación de
  prefijo. MIME por extensión, `Access-Control-Allow-Origin: *`.
- URLs usadas: `moya://mediapipe/wasm` (base de
  `vision_wasm_internal.js/.wasm`), `moya://mediapipe/hand_landmarker.task`,
  `moya://draco/`.
- CSP en `src/renderer/index.html`: `script-src` incluye `'wasm-unsafe-eval'`,
  `blob:` y `moya:` (más `'unsafe-inline'` por el preamble de Vite en dev);
  `connect-src` incluye `moya:`, `data:`, `blob:` y localhost/ws solo para dev;
  `media-src` incluye `moya:` para clips tutoriales locales.
  No uses CDNs ni añadas orígenes remotos sin justificarlo.

## Build y empaquetado

- `electron.vite.config.ts`: main y preload con `externalizeDeps: true`; el
  renderer se empaqueta completo (Three, React, MediaPipe…), por eso el asar no
  necesita `node_modules`.
- `electron-builder.yml`: `files: out/**/*`, `package.json`,
  `!node_modules/**/*`; `asar: true`; salida `dist/`; targets NSIS y portable.
  Icono de marca: `build/icon.ico` para artefactos Windows y
  `public/brand/moya-logo.png` para ventana e interfaz offline.
- Main incluye `moya://` + `ConnectivityMonitor` + IPC. `process.loadEnvFile`
  se usa en desarrollo con `.env` de la raíz; empaquetado leería `.env` en
  `userData` (previsto Sprint 2/3). No hay claves en Sprint 1.
- Comprobación útil: `node -e "require('@electron/asar').listPackage('dist/win-unpacked/resources/app.asar')"`
  debe mostrar solo `out/**` y `package.json` (sin `node_modules`).
- `public/models/demo-gestos.glb` se carga solo por petición del usuario. Los
  clips opcionales viven en `public/tutorials/`; `GestureMedia` debe conservar el
  fallback SVG cuando falte un archivo o no se pueda reproducir.

## Errores frecuentes

- Electron sin binario tras `npm install` en npm 11 → ejecutar
  `node node_modules/electron/install.js`.
- Un asset nuevo en `public/` no aparece en el empaquetado → confirmar que está
  dentro de `public/` y reconstruir; Vite lo copia a `out/renderer`.
- `TransformControls` no es un `Object3D` en Three r188 → usar `getHelper()`.
- No usar `hold`/bucles de render extra; un solo `setAnimationLoop`.
