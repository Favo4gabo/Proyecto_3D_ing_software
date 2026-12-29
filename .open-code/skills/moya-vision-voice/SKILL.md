---
name: moya-vision-voice
description: Control gestual offline de MOYA (MediaPipe HandLandmarker, HandTracker, OneEuroFilter, GestureEngine) y diseño reservado de voz/NLU para Sprint 2/3. Usar al tocar visión, gestos, cámara, HUD biométrico o al planificar voz.
---

# MOYA — Visión, gestos y voz

## Cuándo usar esta skill

Cambios en `src/renderer/src/vision/*`, `BiometricMonitor.tsx`,
`SceneController.handleGesture`, assets de `public/mediapipe/`, pruebas de
`GestureEngine`/`OneEuroFilter`, o diseño de la voz offline (Sprint 2/3).

## Pipeline de gestos (Sprint 1, implementado)

```
getUserMedia 640×480 @30fps → requestVideoFrameCallback + ImageBitmap 256×192
  → handTrackerWorker.ts (Web Worker offline, GPU-first con fallback CPU)
  → HandObservation[] (21 landmarks normalizados por mano)
  → GestureEngine.update(observaciones, performance.now())
  → GestureEvent[] + HandPointerSummary[] (retículas duales 0 re-renders)
  → BiometricMonitor → SceneController.handleGesture (suavizado 60 FPS en tick)
```

- **Assets 100 % offline** vía `moya://`:
  - `moya://mediapipe/wasm` → `public/mediapipe/wasm/vision_wasm_internal.js`
    y `.wasm` (MediaPipe 1.5, variante interna/SIMD; no hace falta nosimd).
  - `moya://mediapipe/hand_landmarker.task` →
    `public/mediapipe/hand_landmarker.task`.
  - No usar `https://www.gstatic.com` ni CDNs. `FilesetResolver.forVisionTasks(base)`
    construye `${base}/vision_wasm_internal.{js,wasm}`.
- **Web Worker offline (`handTrackerWorker.ts`) y `HandTracker.ts`**:
  - El worker se empaqueta con `?worker&inline` (compatible con `file://` en `app.asar`).
  - Prioriza **`delegate: 'GPU'`** dentro del worker para alcanzar ~25–30 FPS de
    tracking sin bloquear el hilo principal de Three.js, con respaldo automático a
    `'CPU'` en el worker y cambio en vivo (`setPreferredDelegate`) sin recrear el
    worker ni cerrar la cámara.
  - Si el worker fallara al arrancar, cae al hilo principal **exclusivamente en
    `'CPU'`** (nunca GPU en hilo principal) con throttle de 50 ms.
  - Captura con `video.requestVideoFrameCallback` (respaldo `setInterval`), sin
    bucles `requestAnimationFrame` paralelos, backpressure de 1 frame en vuelo
    (`workerBusy`), throttle de 30 ms y `ImageBitmap` a `256×192` cerrado siempre
    en `finally`.
  - Overlay 2D fijo en `320×240` sin `shadowBlur`. Soporta cambio de cámara
    (`setDeviceId`) con recuperación automática ante desconexión.
  - Emite `onPointers(HandPointerState[])` (0..2 manos) directamente desde
    `GestureEngine.getHandPointerSummaries()` para alimentar las **2 retículas
    independientes** (cian izquierda / violeta derecha) en `App.tsx` vía DOM refs
    (`translate3d`, 0 re-renders), ocultas cuando no hay modelo o `gesturesLocked`.
- **OneEuroFilter** (`OneEuroFilter.ts`): filtro adaptativo por eje y angular;
  primer valor exacto; ignora `NaN`/infinitos; `Vec2OneEuroFilter` expone `last`.
- **GestureEngine** (`GestureEngine.ts`): máquina pura sin DOM, con umbrales
  configurables (`DEFAULT_GESTURE_CONFIG`, `minHandScale: 0.06` contra manos del
  público) y pruebas en `tests/GestureEngine.test.ts`. Reglas:
  - Coordenadas: entrada cruda de cámara; salida espejada en X (`1-x`).
  - **Puño (`grab`) — agarre universal con prioridad absoluta:** dedos
    extendidos ≤ 1 entra (histéresis; sale con ≥ 3). Nunca es bloqueado por
    pinza y emite `grab_start`, `grab_move`, `grab_end` de forma **100 %
    independiente por mano** incluso con dos puños simultáneos.
  - **Señal de paz sostenida (`peace_hold`):** índice + medio extendidos,
    anular + meñique doblados durante ≥ 500 ms (`peaceHoldMs`), cooldown 900 ms
    y requiere salir de la pose antes de volver a disparar.
  - **Cuchilla (`blade_move`):** con palma abierta emite `position`, `delta` y
    `angleRad` (vector muñeca 0 → MCP medio 9 suavizado con `OneEuroFilter`).
  - **Swipe vertical/horizontal:** umbrales altos (`swipeThresholdX = 0.28`,
    `swipeThresholdY = 0.20`, cooldown 450 ms) para evitar disparos accidentales
    al apuntar con manos abiertas.
  - **Pinza (`pinch`) / escala 2 pinzas:** solo activa cuando no hay puño y al
    menos 2 dedos restantes extendidos (conservada por compatibilidad de contrato).
- **Mapeo bimanual e interpolación 60 FPS en `SceneController`:**
  - Todos los deltas gestuales acumulan objetivos suavizados en `tick()` usando
    `alpha = 1 - Math.exp(-16 * dt)` (cámara, piezas A/B y corte), limpiándose al
    instante si interviene el ratón (`OrbitControls`/`TransformControls`).
  - Estabilización de puntería (`registerHandHover`, ventana 180 ms) para no
    perder piezas pequeñas al cerrar el puño.
  - **Modo Corte Gestual (`gestureCutActive` vía ✌️ 0.5 s o `ClipPanel`):**
    muestra el plano guía 3D translúcido (`cutGuideGroup` alineado a `refWorld`);
    1 mano abierta (`blade_move`) inclina y desplaza el plano (`normal` y
    `offset`); 2 puños separan/juntan `clip.gap` en vivo; ✌️ de nuevo sale del
    modo (desactivando `clip.enabled` solo si `gap < 0.05`).
  - **Modo Modelo (`gestureTarget === 'model'`):** 1 puño orbita 360°; 2 puños
    hacen zoom (separar = acercar, juntar = alejar).
  - **Modo Pieza (`gestureTarget === 'part'`):** 1 puño en vacío orbita; 2 puños
    en vacío hacen zoom; 1 puño sobre pieza traslada; **2 puños sobre 2 piezas
    distintas** mueven ambas simultáneamente (anclaje dual independiente); **2
    puños sobre la misma pieza** ejecutan manipulación bimanual todo-en-uno
    (traslación por punto medio + rotación efecto volante con zona muerta 0.02
    rad + escala uniforme con zona muerta 0.015).
  - `swipe_up/down` ajusta `explodeFactor` ±0.2 cuando no hay corte gestual ni
    puños cerrados. `gesturesLocked` bloquea el pipeline y oculta las retículas.
- **BiometricMonitor:** inicia el tracker automáticamente al montar, muestra el
  vídeo 4:3 con overlay, candado de bloqueo de gestos, selector `Pieza`/`Modelo`,
  selector de cámara (con ≥ 2 cámaras), botón `GPU`/`CPU` en vivo, métricas del
  sistema (FPS, RAM, CPU, manos válidas y último gesto). La cámara es opcional.

## Pruebas y verificación

- `tests/OneEuroFilter.test.ts` (6) y `tests/GestureEngine.test.ts` (18) usan
  landmarks sintéticos (`tests/helpers/hand.ts`) sin cámara ni MediaPipe.
- Smoke test manual: `dist/win-unpacked/MOYA.exe` o `npm run dev`; comprobar
  vista previa de cámara, overlay de landmarks, delegate GPU/CPU, pinza/puño/
  swipe/escala y que el HUD muestre el último gesto. La cámara real del usuario
  puede estar activa: no grabes ni publiques imágenes de la vista previa.
- Si cambias umbrales o timings, actualiza pruebas y este documento.

## Voz/NLU (Sprint 2/3 — NO implementado)

Contratos reservados en `shared/types.ts`: `VoiceIntent`, `VoiceCommand`,
`GestureEvent` (no implementar aún salvo petición explícita). Diseño previsto:

- **Reconocimiento offline:** Vosk (modelo español en `userData` o recurso
  local), en un Web Worker o proceso utilitario; nunca bloquear el render.
  Audio del micrófono solo mientras la escucha esté activa; sin subida a red.
- **NLU:** intérprete determinista de comandos (`VoiceCommand`: intención +
  entidades + texto crudo + confianza) que traduce a acciones ya existentes del
  store/SceneController (capas, opacidad, color, despiece, corte, cámara,
  transformaciones, captura). Si la confianza es baja, pedir confirmación o
  mostrar ayuda; no ejecutar acciones destructivas a ciegas.
- **Síntesis de voz:** opcional y desactivable (voces locales de Windows o
  Web Speech local si está disponible); no depender de servicios online.
- **UI:** indicador de escucha, texto reconocido, confirmación/error y ajustes
  de micrófono/modelo; todo en español y centralizado en `es.ts`.
- **Offline-first:** sin modelo o sin micrófono, la voz se desactiva con aviso
  claro y el resto de MOYA sigue operativo. La voz no debe competir con el
  bucle de gestos: pausar reconocimiento mientras el micrófono no se use.
- Añadir pruebas unitarias del NLU (intención → acción/entidades) antes de
  conectar el micrófono.
