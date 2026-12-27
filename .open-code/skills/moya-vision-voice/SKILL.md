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
getUserMedia 640×480 @30fps
  → HandLandmarker (VIDEO, numHands: 2, GPU con fallback CPU)
  → HandObservation[] (21 landmarks normalizados por mano)
  → GestureEngine.update(observaciones, performance.now())
  → GestureEvent[] → HandTracker.onGestures + HandTracker.onFrame
  → BiometricMonitor → SceneController y PracticeEngine
```

- **Assets 100 % offline** vía `moya://`:
  - `moya://mediapipe/wasm` → `public/mediapipe/wasm/vision_wasm_internal.js`
    y `.wasm` (MediaPipe 1.5, variante interna/SIMD; no hace falta nosimd).
  - `moya://mediapipe/hand_landmarker.task` →
    `public/mediapipe/hand_landmarker.task`.
  - No usar `https://www.gstatic.com` ni CDNs. `FilesetResolver.forVisionTasks(base)`
    construye `${base}/vision_wasm_internal.{js,wasm}`.
- **HandTracker** (`src/renderer/src/vision/HandTracker.ts`):
  - Ciclo `start/stop/dispose` con contador `generation` para descartar starts
    obsoletos; `dispose` silencia callbacks antes de `stop()` y cierra el
    landmarker.
  - Devuelve estados (`HandTrackerStatus`): `idle`, `requesting-camera`,
    `loading-model`, `ready`, `stopped`, `error` (+ código de error y delegate
    `GPU`/`CPU`). `BiometricMonitor` traduce con `es.monitor.phases/errors`.
  - `detectForVideo` solo se ejecuta cuando cambia `video.currentTime`; un frame
    fallido no detiene el bucle. Los errores de cámara se mapean a
    `permission | no-camera | camera-busy | unknown`; si falla el modelo →
    `model`.
  - Overlay en canvas 2D con conexiones de mano, articulaciones y pulgar/índice
    destacados. Vídeo y canvas se espejan con CSS (`scale-x-[-1]`).
  - En `HandTracker.handleResult`, `handedness` se lee de
    `result.handedness` o `result.handednesses` (compatibilidad); el `handId`
    estable es `Left`/`Right` (con sufijo `#n` si se repite).
- **OneEuroFilter** (`OneEuroFilter.ts`): filtro adaptativo por eje; primer
  valor exacto; ignora `NaN`/infinitos; `Vec2OneEuroFilter` expone `last`.
- **GestureEngine** (`GestureEngine.ts`): máquina pura sin DOM, con umbrales
  configurables (`DEFAULT_GESTURE_CONFIG`) y pruebas en
  `tests/GestureEngine.test.ts` (22 casos). `handFeatures.ts` centraliza las
  métricas y `poseClassifier.ts` clasifica poses para la guía sin otro modelo.
  Reglas:
  - Coordenadas: entrada cruda de cámara; salida espejada en X (`1-x`).
  - **Pinza:** ratio distancia pulgar(4)-índice(8) / escala de mano (muñeca 0 →
    MCP medio 9); entra ≤ 0.32, sale > 0.44. Emite `pinch_start` (posición),
    `pinch_move` (`delta` respecto a la última muestra; primera `delta` contra
    la posición inicial real) y `pinch_end` (al soltar o perder la mano).
    Prioridad sobre puño. Pinzas independientes por mano.
  - **Puño (grab):** dedos extendidos ≤ 1 entra (con histéresis; sale con ≥ 3)
    y no estando en pinza. `grab_start`, `grab_move`, `grab_end`.
  - **Dos manos (escala):** dos pinzas simultáneas → `two_hand_scale_start`,
    `two_hand_scale_move` (`scale` = ratio de distancia entre muestras) y
    `two_hand_scale_end`. Cierra pinzas individuales activas al entrar; si una
    mano desaparece termina la escala.
  - **Swipe con palma abierta:** ≥ 4 dedos extendidos, sin escala activa;
    muestras cada frame durante 260 ms; referencia con antigüedad ≥ 70 ms y
    objetivo 100 ms; umbrales `swipeThresholdX = 0.17`, `swipeThresholdY = 0.15`;
    emite `swipe_left|right|up|down` una vez y aplica cooldown de 450 ms.
  - **Apuntar:** índice extendido, demás dedos recogidos; exige 400 ms estable y
    emite `point_start/move/end` con posición normalizada espejada.
  - **Canto de corte:** tres o más dedos extendidos y juntos; exige 400 ms y
    emite `cut_edge_start/move/end`.
  - **Restablecer:** palma abierta quieta durante 1,4 s emite `reset_hold` una vez.
  - **Debounce:** eventos discretos (flancos de inicio y swipe) con cooldown de
    400 ms (`GESTURE_TIMING.eventCooldownMs`); los `end` no se bloquean.
    `reset()` limpia estado y cooldowns.
- **Mapeo en SceneController.handleGesture:**
  - `pinch_start`: selecciona la pieza bajo el punto normalizado (raycast) o
    inicia órbita de cámara si el espacio está vacío.
  - `pinch_move`: arrastra la pieza de la sesión o hace órbita.
    Si el modo de transformación del store es `rotate`, la pinza gira la pieza.
  - `point_start/move`: raycast por la punta del índice y selección de pieza.
  - `cut_edge_start/move`: activa el corte y desplaza su offset en X.
  - `reset_hold`: centra cámara, quita despiece y desactiva corte.
  - `grab_start/grab_move`: selecciona/arrastra la pieza (o la seleccionada).
  - `pinch_end/grab_end`: cierra sesión y vuelca la transformación al store.
  - `two_hand_scale_move`: dolly de cámara con el ratio (limitado 0.8..1.25).
  - `swipe_left/right`: cicla pieza seleccionada; `swipe_up/down`: ajusta
    `explodeFactor` ±0.2.
  - `lastGesture` del store solo se actualiza con eventos que no son
    `_move`/`_end` (se muestra en el HUD).
- **BiometricMonitor:** inicia el tracker automáticamente al montar, mantiene el
  elemento de vídeo montado fuera de pantalla al minimizar/ocultar la UI, permite
  pausar/reanudar cámara de forma independiente, integra `PracticeEngine` y
  `PracticeGuideOverlay`, consulta
  `window.moyaAPI.getMetrics()` cada 1.5 s y muestra FPS del render, RAM, CPU,
  delegate, nº de manos y último gesto. La cámara es opcional: si falla, el
  visor y el ratón siguen funcionando.

## Pruebas y verificación

- `tests/OneEuroFilter.test.ts`, `GestureEngine.test.ts`, `poseClassifier.test.ts`
  y `PracticeEngine.test.ts` usan landmarks sintéticos (`tests/helpers/hand.ts`)
  sin cámara ni MediaPipe.
- Smoke test manual: `dist/win-unpacked/MOYA.exe` o `npm run dev`; comprobar
  vista previa de cámara, overlay de landmarks, delegate GPU/CPU, pinza/puño/
  swipe/escala y que el HUD muestre el último gesto. La cámara real del usuario
  puede estar activa: no grabes ni publiques imágenes de la vista previa.
- Si cambias umbrales o timings, actualiza pruebas y este documento.

## Voz/NLU (Sprint 2/3 — NO implementado)

Contratos reservados en `shared/types.ts`: `VoiceIntent` y `VoiceCommand`.
`GestureEvent` ya es el contrato activo de la cámara y el motor. Diseño previsto:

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
