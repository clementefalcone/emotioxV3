# Emotion API + SDK

Motor de análisis de emociones de EmotioX expuesto a clientes externos (v0.99.78, 2026-11-17).

## Arquitectura

```
Web del cliente                          emotio.cx/api
┌──────────────────────────────┐         ┌───────────────────────────────────────┐
│ <script src=".../v1/sdk/     │  GET    │ GET /v1/sdk/emotions.js (sin auth)     │
│   emotions.js">              │────────▶│   emotion-sdk.ts + face-emotion-js.ts  │
│                              │         │                                       │
│ EmotioX.start({apiKey})      │  GET    │ /media/face-api-models/* (pesos)       │
│  cámara → face-api (browser) │────────▶│                                       │
│  → EmotionSample[] cada 50ms │         │                                       │
│                              │  POST   │ POST /v1/emotions/analyze              │
│ EmotioX.stop()               │────────▶│   X-Api-Key → api_keys (sha256)        │
│  ← distribución, V/A, micro  │◀────────│   emotion-metrics.ts (stateless)       │
└──────────────────────────────┘         └───────────────────────────────────────┘
```

- La inferencia facial corre en el navegador del visitante. Al servidor solo llegan muestras (emoción, confianza, probabilidades, AUs), nunca imágenes.
- La API no guarda nada. Solo actualiza `api_keys.last_used_at`.

## Uso (cliente)

```html
<script src="https://emotio.cx/api/v1/sdk/emotions.js"></script>
<script>
  await EmotioX.start({ apiKey: 'emx_...' });          // abre cámara oculta
  // o: EmotioX.start({ apiKey, video: miVideoElement }) — no abre ni apaga la cámara
  const result = await EmotioX.stop();                  // apaga cámara, POST, devuelve análisis
</script>
```

Errores del SDK (Promise rechazada): `requires apiKey`, `already running`, `not running`, `no face detected during capture`, `EmotioX: <status> <message de la API>`.

## Endpoint

`POST /api/v1/emotions/analyze`, cabecera `X-Api-Key: emx_...`, body `{ "samples": EmotionSample[] }` (1–10.000).

```ts
EmotionSample = { timestamp: number; emotion: 'joy'|'sadness'|'surprise'|'anger'|'disgust'|'fear'|'neutral';
                  confidence: number; expressions?: Record<emotion, number>; actionUnits?: Record<string, number> }
```

Respuesta 200: `totalSamples`, `dominantEmotion`, `distribution` (%), `meanIntensity` (%), `avgConfidence`, `valenceArousal {valence, arousal}`, `microExpressions[]` (detectadas en servidor), `timeline[]` (buckets 1 s). El SDK agrega `failedFrames`.

| Código | Causa |
|---|---|
| 400 | JSON inválido, `samples` vacío o > 10.000, `samples[i] is invalid` |
| 401 | Falta `X-Api-Key`, llave inexistente o revocada |
| 429 | > 120 peticiones/min por llave (sin llave: por IP) |

CORS abierto (`*`) solo en `/v1/*` (`api-v1-middleware.ts`, montado en `server-cpanel.js` y `src/server-cpanel.ts`).

## API keys (admin global)

Los usuarios no pertenecen a enterprises, así que las llaves las gestiona el admin global. No hay UI todavía.

| Método | Ruta | Resultado |
|---|---|---|
| GET | `/api/enterprises/:id/api-keys` | Lista (sin hash) |
| POST | `/api/enterprises/:id/api-keys` `{name}` | 201 + `plaintextKey` **una sola vez** |
| DELETE | `/api/enterprises/:id/api-keys/:keyId` | Revoca (`revoked_at`), no borra |

Tabla `api_keys` (migración `038_api_keys.sql`, aplicada en prod 2026-11-17): `key_hash` = sha256 de `emx_` + 32 bytes base64url; `key_prefix` = 12 primeros caracteres.

## Ficheros

| Pieza | Archivo |
|---|---|
| Motor (puro, compartido con Eye Tracking, Emotion Analysis y Tracking) | `backend/src/modules/analytics/emotion-metrics.ts` |
| Endpoint + SDK route | `backend/src/modules/emotion-api/emotion-api.controller.ts` |
| SDK (JS generado) | `backend/src/modules/emotion-api/emotion-sdk.ts` |
| Captura facial compartida con el snippet de tracking | `backend/src/modules/emotion-api/face-emotion-js.ts` |
| API keys | `backend/src/modules/api-keys/api-keys.service.ts`, rutas en `enterprises.controller.ts` |
| CORS + rate limit `/v1` | `backend/src/api-v1-middleware.ts` |

## Pendiente

1. Prueba end-to-end con una llave real (no hecha).
2. UI de admin para crear/listar/revocar llaves.
3. Revisión legal de los pesos de FaceExpressionNet (código MIT; dataset de entrenamiento no documentado con licencia).
4. Consentimiento/aviso de privacidad del visitante: hoy responsabilidad del cliente; dejarlo en contrato o docs públicas.
5. `src/server-cpanel.ts` (no usado en prod) rechaza orígenes externos en su `cors()`; prod (`server-cpanel.js`) los acepta. Divergencia previa.
