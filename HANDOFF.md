# HANDOFF — EmotioX V3

Actualizado: 2026-11-18 · Producción = `main`. Backend desplegado en `1f44fa3` (2026-11-17); frontends sin cambios en esta sesión.

## Sesión 2026-11-17 — Emotion API + SDK (v0.99.78)

Objetivo: exponer el motor de análisis de emociones como servicio para webs de clientes. Referencia completa: `docs/emotion-api.md`.

Hecho, desplegado (backend) y verificado en vivo (commits `069bf0e` → `1f44fa3`):
- **Motor único:** `backend/src/modules/analytics/emotion-metrics.ts`. Emotion Analysis ya no duplica la agregación.
- **API keys por enterprise:** tabla `api_keys` (migración `038`, **aplicada en prod**, vacía). Rutas solo admin: `GET/POST /enterprises/:id/api-keys` y `DELETE .../:keyId`.
- **Endpoint:** `POST /api/v1/emotions/analyze` con `X-Api-Key`. Es stateless, acepta hasta 10.000 muestras y 120 req/min por llave.
- **SDK:** `GET /api/v1/sdk/emotions.js`, con `EmotioX.start({apiKey, video?})` y `EmotioX.stop()`. La inferencia corre en el navegador del visitante. Comparte código con el snippet de tracking (`face-emotion-js.ts`).
- **Pruebas en vivo:** health 200; preflight `/v1` 204 con `*`; 401 sin llave y con llave falsa; SDK 200; modelos 200; snippet real de tracking válido.
- **Tests backend:** 762 → 784, 0 fallos.

Falta (siguiente sesión):
1. **Prueba end-to-end con una llave real.** Hay que crear una llave para alguna de las 23 enterprises: el usuario con su sesión de admin, o Claude por SQL con autorización (escribe en prod). Después, cargar el SDK desde una página externa, hacer `start`/`stop` y revocar la llave.
2. **UI de admin en research-frontend** para crear, listar y revocar llaves. La llave en texto plano se muestra una sola vez.
3. **Revisión legal** de los pesos de FaceExpressionNet. El código es MIT, pero el dataset de entrenamiento no está documentado.
4. **Consentimiento del visitante:** hoy queda a cargo del cliente. Definir si va en contrato o en documentación pública.

Preguntas abiertas:
- ¿Quién crea la primera llave de prueba y para qué enterprise?
- ¿Hace falta restringir llaves por dominio (como `allowedDomains` en tracking)? La llave es visible en el navegador del cliente; hoy la protegen el rate limit y la revocación.

Working tree: `docs/prowash.jpeg` borrado y PNG de emociones en `docs/` siguen sin tocar (son del usuario).

## Sesión 2026-11-14 — feedback UserEmotion "Emotio - Eye Tracking.pdf" + capturas del Desktop

Hecho y desplegado (commits `9c56534` → `d3fe433`):
- **Resultados:**
  - Pestañas con nombre propio: IAT por paradigma y Eye Tracking como Shelf o Stand Alone.
  - Modo análisis (`?mode=analysis`) oculta el panel izquierdo.
  - Los filtros usan `ResultsFiltersLayout` en las 5 pestañas: columna fija desde 1536 px (`2xl`) y botón "Filtros" con drawer por debajo.
- **Mapa de calor de Eye Tracking:**
  - Perfil `gaze` en `paintHeatmap.ts`: densidad gaussiana con halo cian→rojo. La capa negra queda solo bajo el calor.
  - Sliders rápidos gracias a una caché de densidad: de 60 ms a 28 ms (Blur/Exposure) y de 67 ms a 6 ms (capa negra/opacidad).
  - El Replay acumulado usa una escala fija con el pico de la sesión y por defecto muestra todos los participantes. La etiqueta indica a quién corresponde el replay exportado.
- **Vistas de Eye Tracking:**
  - Scan Path: vista con o sin conexiones.
  - First Look: acumula fijaciones y atenúa las que vienen después de la primera.
  - AOI: una sola lista con las métricas en línea y tooltips.
  - Video: heatmap de densidad, redibujo con el video en pausa y curva de emociones sincronizada bajo el video.
  - Las emociones respetan los filtros (backend).
- **Shelf:** las respuestas sin `shelfColumnOrder` (anteriores al 23-oct) se excluyen de la mirada y se muestra un aviso con cuántas son. En el estudio "IAT Bebidas - Eye Tracking Only" son 5 de 16.
- **Rendimiento:**
  - gzip en las respuestas JSON (`backend/src/utils/send-json.ts`, montado en las dos entradas de cPanel).
  - `/cognitive-tasks` carga solo sus módulos: de 1,7 MB a menos de 1 KB.
  - React Query cachea los datos entre pestañas.

Tests al cierre: research 768, backend 736. Todos pasando.

Decisiones:
- Mapa alpha (captura-1, recuadro verde): se deja como está, porque producción ya coincide píxel a píxel con lo pedido. Si el cliente pide que la capa negra "revele" el producto donde se miró, eso sería otra mejora.

Falta:
- Ver en un teléfono real Screener, IAT y SmartVOC con el drawer de filtros (no se pudo verificar visualmente).
- Responder al cliente sobre las abreviaturas IAT (RTT, CT…). Son solo texto en `IAT_TYPE_TITLES` (`research-frontend/src/utils/implicitAssociationBuilder.ts`).
- Working tree sin tocar: `docs/prowash.jpeg` borrado y PNG de emociones nuevos en `docs/`, ambos del usuario.

Ficheros clave: `paintHeatmap.ts`, `components/results/eye-tracking/*` (`StimulusCard`, `GazeReplayPanel`, `VideoGazePlayer`, `emotionCurve.ts`, `firstLook.ts`, `scanpathConnections.ts`), `components/results/shared/ResultsFiltersLayout.tsx`, `backend/src/modules/analytics/eye-tracking.analytics.ts`.

## Sesión 2026-11-02
- v0.99.67: caras de Action Units rediseñadas (`ActionUnitFace.tsx`), research desplegado. Falta verlas dentro de Resultados.
- Feedback "sale Fair, no hay auto-focus ni zoom al rostro": la sesión de escritorio (`kiosk-18`, 01-nov) tuvo un error de 193 px / 1698 px = 11,4 % (Fair empieza en 10 %), la mejor de escritorio registrada. Zoom/auto-focus nunca existió; la guía de rostro (`FacePositionPhase`) sí. Decisión: no hacer zoom de cámara (no mejora la precisión). Pendiente si se quiere zoom visual en el círculo de la guía.
- v0.99.68 (desplegado en los 3): cortes de precisión 15 % / 25 %, nombres alta/media/básica en azul/gris, y `faceDetectedPercent` por sesión con mediana por dispositivo en Resultados.
- **Siguiente:** juntar sesiones nuevas en escritorio y móvil, comparar % de rostro detectado. Si escritorio queda claramente bajo, implementar recorte de la cara (ROI) antes de MediaPipe.
- SSH de cPanel corta conexiones seguidas (timeouts). Desplegar con un wrapper `ssh` con `ControlMaster` en el PATH (ver sesión); el `scp` del deploy de research no lo usa y puede requerir reintento.

## Hecho en esta sesión (v0.99.39 → v0.99.58)

Resultados:
- Progreso: el Screener cuenta solo si tiene respuesta real; ningún participante quedaba al 100 %.
- Aviso "ningún participante cumple el filtro" en IAT, SmartVOC, Cognitive Tasks, Eye Tracking y Screener. El Screener respeta los filtros (0–100 %).

Protección de datos (Ley 21.719 / GDPR), Eye Tracking y Website Tracking, uno a la vez:
- **Consentimiento:** se registra en `consent_records` (migración 034) con el texto exacto, su sha256, el idioma y la decisión (acepta, rechaza o retira). Tiene botón de rechazo en Eye Tracking y Emotion Analysis, y casilla de mayoría de edad antes de la cámara y del tracking.
- **Aviso de privacidad por estudio:** responsable, email y URL de la política. Se configura en `PrivacyContactSection`.
- **Retención:**
  - Cron diario 03:30 con `dist/scripts/purge-expired-data.js`. Tracking 90 días por defecto; biometría 12 meses, configurable a 3, 6, 12 o 24 meses.
  - Respaldo gzip NDJSON en `~/retention-backups`, que se borra a los 7 días (solo archivos `retention-*`).
- **Snippet de Website Tracking:**
  - Solo graba después de aceptar, con texto enmascarado y sin `targetText`.
  - El visitante puede "Borrar mis datos".
  - La config pública se eliminó.
- **Pase de revisión:** "Ver como participante" usa un JWT de 30 minutos en el fragmento de la URL. Si caduca, se muestra un aviso (v0.99.57).
- **Endpoints públicos:**
  - Límite de 1000 peticiones por minuto por IP.
  - Las respuestas del progreso público van con alias.
- **Páginas `/test/*` y `/eye-tracking-hybrid`:** solo en desarrollo (v0.99.51).
- **JWT del investigador:** ya no viaja en la URL. El SSE del monitor y el iframe del heatmap usan la cookie httpOnly. Se borró `/tracking/:id/live/stream`, que no tenía uso (v0.99.52).
- **User agent de tracking:** se guarda resumido (`desktop · macOS · Chrome`). Las 934 sesiones antiguas están reescritas, con respaldo (v0.99.53).
- **GPS del participante:** eliminado, junto con el interruptor "Track respondents location". Nunca se enviaba al servidor. Para la ubicación se usa la pregunta demográfica Country & City (v0.99.54).
- **Derecho de acceso:** botón "Exportar datos" en la ficha del participante, que descarga un JSON con respuestas, demografía, invitación y consentimientos (v0.99.55).
- **Registro de consentimientos:** sección en Settings y en la config de Website Tracking, con totales, últimos 10 y CSV completo (v0.99.58).
- **Cerulean:** apagado en producción (sin variables `CERULEAN_*`). No envía datos.

Errores corregidos:
- `participants.service.ts` leía `affectedRows` en vez de `rowCount`. Borrar un participante del panel respondía 404 y borrar todos decía 0 (v0.99.56).

Tests al cierre: backend 711, research 708, participant 1162. Todos pasando.

## Qué falta

1. **Probar con una sesión real** (no se pudo desde aquí):
   - el tiempo real de SmartVOC y el iframe del heatmap tras el cambio a cookie;
   - "Exportar datos";
   - "Registro de consentimientos".
2. **934 grabaciones antiguas de Website Tracking sin enmascarar:** decidido esperar (2026-11-01); la retención de 90 días las borra sola.
3. **Respaldos en `~/retention-backups`:** el del 30-oct es de 101 MB y se borra solo el 6 y 7 de noviembre.
4. **Inodos del hosting resueltos (2026-11-01):** de 294.632 a 172.953 archivos. Se borraron `backend/node_modules.backup`, la copia vieja `~/emotioxV3` y el entorno dev muerto (`backend-dev` + `public_html/dev`). Respaldos en `~/cleanup-backups-2026-11-01`. Base de datos `emotvehe_emotiox_dev` borrada (era una copia vieja: 16 usuarios y 8 empresas, todos existentes en producción; volcado en `~/cleanup-backups-2026-11-01/emotiox_dev.sql.gz`). **Falta quitar el subdominio `dev.emotio.cx` desde la interfaz de cPanel** (Dominios); desde la terminal no se puede por CageFS. Hoy responde 404.
5. **Pendientes anteriores sin revisar en esta sesión:**
   - precisión de mirada: medida en producción (error mediano 30 % del ancho en escritorio, 38 % en móvil; techo físico en teléfonos). v0.99.63–65: zonas y mapa de calor ponderados por el error de cada sesión, y aviso del margen por dispositivo. Falta la medición de campo de v0.99.33 (no hay sesiones posteriores).
   - (resuelto en v0.99.61: AbortError del segundo módulo de Eye Tracking y cámara que no se apagaba al salir a mitad de módulo). `EmotionAnalysisRenderer` corregido en v0.99.62 (no registraba emociones y dejaba la cámara encendida; ningún estudio en producción lo usa).
   - (resuelto en v0.99.60: el Export CSV ya no traga errores, incluye el Screener y el atributo del IAT). El export a PPTX aún omite secciones que fallan sin avisar.
6. **`monitor/handler.ts` (WebSocket de AWS heredado):** aún lee el token por query. No está desplegado en cPanel.

## Ficheros clave

| Tema | Archivo |
|---|---|
| Consentimiento (público) | `backend/src/modules/public/public.consent.ts`, `participant-frontend/src/hooks/useConsentRecorder.ts` |
| Registro para investigadores | `backend/src/modules/research/research-consent-records.ts`, `research-frontend/src/components/research/ConsentRecordsSection.tsx` |
| Exportar datos de participante | `backend/src/modules/research/participant-data-export.ts` |
| Retención | `backend/src/modules/retention/retention.service.ts`, `backend/src/scripts/purge-expired-data.ts` |
| Aviso de privacidad | `backend/src/modules/research/research-privacy.ts` |
| Snippet tracking | `backend/src/modules/tracking/tracking-snippet.ts`, `tracking/user-agent.ts` |
| Rate limit | `backend/src/public-rate-limit.ts` (montado en las dos entradas cPanel) |
| Auth (cookie, pase de revisión) | `backend/src/utils/auth.local.ts` |
| CSV compartido | `research-frontend/src/utils/csvDownload.ts` |

## Preguntas abiertas

- Ninguna. Decidido el 2026-11-01: no habrá estudios con menores (basta la casilla de 18+). Las imágenes `docs/emociones.jpeg`, `net.jpeg` y `problema1.jpeg` se movieron a la Papelera del Mac; `emociones.jpeg` es la pirámide de valor emocional citada en el CHANGELOG (NEV).
