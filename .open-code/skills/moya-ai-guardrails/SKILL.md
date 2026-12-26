---
name: moya-ai-guardrails
description: Reglas de seguridad y privacidad para el agente IA opcional de MOYA (OpenRouter), manejo de claves, límites offline y alcance Sprint 1. Usar al tocar .env, ajustes, IPC de IA, capturas o cualquier integración con OpenRouter.
---

# MOYA — Guardrails de IA y secretos

## Cuándo usar esta skill

Antes de tocar `.env`/`.env.example`, el proceso Main, ajustes, IPC,
`openrouterClient` o cualquier función de IA (Sprint 2/3), y siempre que se
revise qué datos salen del equipo.

## Regla de alcance Sprint 1

- **Sprint 1 NO incluye IA ni voz.** No añadas cliente OpenRouter, panel de
  asistente, prompts, llamadas de red de IA, ni dependencias de IA al código
  activo. Los tipos `AiContext`, `AiRequest`, `AiResponse` y `Voice*` en
  `shared/types.ts` son solo contratos reservados.
- El único comportamiento de red actual es `ConnectivityMonitor`, que consulta
  `https://openrouter.ai/api/v1/models` (sin clave, solo para saber si hay
  Internet) cada 25 s y falla en silencio.

## Claves y configuración

- `.env` está en `.gitignore`; **nunca** lo añadas al índice, lo imprimas, lo
  subas ni lo incluyas en capturas/logs. Solo `.env.example` se versiona.
- `.env` de la raíz debe existir en local con `OPENROUTER_API_KEY=` vacío para
  que el usuario lo complete cuando llegue Sprint 2/3. Modelo por defecto:
  `OPENROUTER_MODEL=google/gemini-2.5-flash`; base:
  `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`.
- **Desarrollo:** `src/main/index.ts` carga `.env` de la raíz con
  `process.loadEnvFile` en el Main. El renderer jamás debe recibir la clave ni
  `process.env`.
- **Producción (Sprint 2/3):** la clave se configura desde Ajustes de la app y
  se guarda cifrada con `safeStorage` (solo si `safeStorage.isEncryptionAvailable()`)
  en `userData`; nunca en texto plano, never en `localStorage` ni en el asar.
  El Main lee el `.env` de `userData` si existe como alternativa de desarrollo.
- La clave solo se usa en el Main para llamar a OpenRouter (`Authorization:
  Bearer …`). El renderer habla con el Main por IPC tipado; nunca por fetch
  directo a OpenRouter ni con la clave incrustada en el bundle.
- No registres la clave ni cabeceras de autorización en consola, archivos de
  log, mensajes de error IPC ni telemetría. Redacta errores antes de
  devolverlos a la UI.

## Llamadas al agente IA (Sprint 2/3)

- La IA es una función **opcional y explícita** del usuario (pregunta o acción
  solicitada). Sin clave, sin red o si OpenRouter falla, la UI muestra un aviso
  claro y MOYA sigue funcionando 100 % offline. Nunca bloquea el visor ni el
  render.
- La petición se hace desde el Main con timeout y cancelación (`AbortController`);
  limita tamaño de respuesta y número de tokens razonables. Registra solo el
  estado (ok/error, código HTTP) sin contenido sensible.
- **Datos que pueden salir:** solo lo mínimo necesario para responder
  (`AiRequest`: pregunta + `AiContext` con metadatos del modelo, pieza
  seleccionada, estado de corte y capturas opcionales). No envíes rutas locales
  de disco, nombres de usuario, `.env`, API keys, modelos completos ni vídeo de
  cámara. Las capturas (si se usan) son del visor 3D, no de la cámara.
- **Consentimiento y privacidad:** informa en la UI qué se enviará (incluidas
  capturas) antes de la primera consulta con red y permite desactivar la IA.
  En modo offline no sale nada del equipo.
- **Prompt/inyección:** la respuesta del modelo es texto no confiable. No
  ejecutes código ni acciones del sistema a partir de ella. Cualquier acción
  sobre el visor debe pasar por un intérprete de intenciones con lista blanca
  (las mismas acciones que usa la UI). Valida y limita todos los argumentos.
  No muestres HTML crudo en la UI; renderiza texto plano.
- **OpenRouter:** usa el endpoint configurado (`OPENROUTER_BASE_URL`) y el
  modelo configurado, sin hardcodear claves. No envíes encabezados extra con
  datos personales. Si se añade `openrouterClient`, que viva en `src/main/` y
  se pruebe con mocks (sin llamadas reales en tests).

## Seguridad de la app (no romper)

- Mantén `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
  CSP estricta, permisos de cámara limitados al origen de la app y bloqueo de
  navegación/ventanas nuevas.
- Nada de telemetría ni analítica por defecto; no se recomienda añadirla.
- Firma de código y auto-actualizador quedan fuera del MVP (post-MVP); no los
  añadas sin petición.
- Antes de commitear: `git status --short --ignored` debe mostrar `.env` como
  ignorado (`!! .env`) y nunca como `A`/`??`.
