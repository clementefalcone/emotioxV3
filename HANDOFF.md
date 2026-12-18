# HANDOFF — EmotioX V3

Actualizado: 2026-12-17 · Producción = `main`. Backend y research-frontend desplegados desde el árbol local que luego se commiteó como `1c5080d`..`05511f2` (2026-12-17). Todo pusheado a `origin/main`.

## Sesión 2026-12-17 — Feedback Website Tracking (selector "Page")

- **Pedido del cliente (evidencia1.jpeg):** en Heatmaps, el selector "Page" no permitía distinguir páginas (solo título) ni eliminar registros.
- **`27df681`:** cada opción muestra `URL · título — N views`.
- **`957fd13`:** botón papelera junto al selector → `ConfirmationModal` → `DELETE /tracking/:id/pages?url=…` (`deleteTrackedPage`: borra `tracking_pages` + `tracking_sessions` en una transacción; eventos caen por FK cascade). 400 sin `url`, 404 si no existe, viewer bloqueado.
- **Desplegado junto con trabajo previo sin commitear** (a pedido de Clemente): `1c5080d` (proxy de heatmap resuelve assets contra URL final / `<base>`), `72d1bd1` (capa oscura en settings de heatmap), `62f46d8` (emoción proyectada por AOI), `05511f2` (comparación predicción vs mirada real).
- **Verificado:** backend 368 tests tracking, research 832/832, tsc/eslint limpios. En producción: `dist` contiene `deleteTrackedPage`, `DELETE` responde 401 sin token, bundle con el botón.
- **Falta:**
  1. Probar el borrado en la UI con login (borra datos reales).
  2. Probar en producción los cambios previos (proxy tracking, capa oscura, emoción proyectada, acuerdo predicción/mirada); no se verificaron en esta sesión.
  3. Búsqueda por texto dentro del desplegable: no implementada (el cliente pidió "buscar por URL"; hoy la URL se ve, no se filtra). Confirmar si basta.

## Sesión 2026-12-07 — Video de predicción que no avanzaba

- **Caso:** estudio "viedo" (`7f951b99…`), `RESUMEN_comprimido.mp4`: 3:54, 1080p, 24 fps, H.264 4:2:2 10-bit, 20 MB. Subido por la vía normal (render DINO en servidor).
- **Causa:** se lanzaron dos renders con 1 s de diferencia y LVE mató ambos (`code null`) durante el downscale. Un solo decode usa 322 MB.
- **`3a407ab`:** `video-predict` responde 409 si ya hay un job en proceso (`findProcessingJobId`). El guard vive en memoria, por proceso de Node; si Passenger levanta más de un proceso, no los cubre.
- **`0acd757`:** el poll de respaldo espera hasta 60 min (antes 3) e ignora `processedAt`/`predictionError` previos al run.
- **Tests:** backend 804 → 805, research 813 → 813. Ambos con 0 fallos.
- **Falta:**
  1. **Heatmap de "viedo" generado (2026-12-08 01:03 UTC)**, verificado en la UI: video heatmap de 3:54, error borrado, "Analyze with AI" habilitado. Tardó ~1 h 47 min (ffmpeg 3,5 min + DINO a ~54 % de CPU por la carga del servidor; ~846 MB RSS). Hicieron falta `d243335` (keep-alive: LiteSpeed mataba lsnode a los 300 s sin requests) y `80e1625` (downscale con ffmpeg antes de Python; con OpenCV, LVE mataba el proceso en el keyframe 1). Ambos desplegados.
  - **Error viejo durante el render, resuelto** (`963c6e8` backend + `6ba0d0a` frontend, ambos desplegados): al iniciar un job se borra `predictionError` y se guarda `predictionStartedAt`; `isPredictionRunning` muestra un aviso azul con la hora de inicio. No se probó con un render real (el de "viedo" ya había terminado).
  - **Memoria de la cuenta cPanel — resuelto (`8c22f12`):** uvicorn :8001 apagado; quitada la línea de `watchdog.sh` del crontab (backup en `~/crontab.backup.20261208`); el workflow de python-saliency ya no lo levanta. Memoria de la cuenta: ~620 MB → ~108 MB.
  2. **Línea de tiempo de AOIs para video (`fb1750b` + fixes `5b36abf`, `1bcf1c4`, `3cb630c`; desplegado y verificado en emotio.cx):** el AOI Editor reproduce el video, con una línea de tiempo estilo Cooltool (miniaturas `#t=`, cabezal y varios tramos por AOI con `timeRanges[]`). Cada caja es fija y solo se ve dentro de sus tramos. Se borró `extractVideoThumbnail`.
  3. **% por AOI según sus tramos, hecho y desplegado** (`45cf70b` backend+Python, `46c0fb4` refactor del hook, `86d9f94` frontend). `render_cli.py` emite la atención CLS 14×14 por keyframe (`attention_frames`) y Node la guarda como `attention-grid-v1` (`writeAttentionGridFile`, `attentionGridUrl` en el stimulus). `computeAoiGridShare` promedia la atención dentro de la AOI (cubrimiento por área de celda) solo en los keyframes de sus tramos. Probado: e2e local (grilla válida con `parseAttentionGrid`) y `render_cli` en cPanel con un recorte de 3 s. Python 47 → 49 tests (3 fallos previos), research 805. **Verificado en producción (2026-12-08):** el render de "viedo" terminó en ~1 h 43 min y guardó la grilla (5.637 frames, 2,9 MB). "Zone 1" (tramo 0–11,7 s) muestra 6,5 % en el AOI Editor, igual que un cálculo independiente en Python (282 frames). Con el video completo sería 19,5 %. Quedan sin uso `heatmap_1796685374007*.mp4` (~10 MB, del render anterior): al regenerar no se borra el video viejo. Borrarlos requiere el OK de Clemente.
  4. **Indicador de dispersión de la atención (basado en Saliency-guided Emotion Modeling 2025)**, sin modelos nuevos (HD2S y EASal descartados por licencias):
     - `b9cce06`: `attentionSpread.ts` (celdas ≥128 = salientes, regiones 4-conexas) + `AttentionSpreadChart` bajo el video en la tab Heatmap (tooltip, clic = seek, rotulado "Estimated from the stimulus, not a measured emotion"). Verificado en emotio.cx: pico 3:02 = 9 regiones (lámina "Feedback Consciente").
     - `1b20ee3` (backend) + `eced15f` (frontend): el análisis IA recibe por AOI `timeRanges` + `attentionPercent` y 12 segmentos de dispersión; el prompt los enmarca como hipótesis. Payload verificado en el navegador. **Problema abierto:** la respuesta de la IA (2026-12-08 18:52) no usa esos datos (el schema JSON no tiene dónde ponerlos) y describe la portada del video, aunque `extractVideoFrame` probado en cPanel devuelve el frame de 1:57 (otra lámina). No se pudo ver qué imagen recibió el modelo (el thumb se borra al terminar).
     - `95c4875` (commit "log the image sent to AI analysis", desplegado): agrega logs `video_frame_extracted` y `ai_analysis_input` con `console.info`, **pero bajo LiteSpeed solo se guarda `stderr.log`: stdout se pierde**, así que esos logs (y otros `console.info` ya existentes, como `attention_grid_stored`) no se ven en producción. Re-análisis de 18:59 volvió a describir la portada. Reproducido a mano en cPanel con el `MEDIA_BASE_DIR` real: `extractVideoFrame` elige 117,44 s de 234,88 s y devuelve la lámina "Los beneficios funcionales eclipsan la marca principal". Sin confirmar si el modelo recibe esa imagen y alucina, o si recibe otra.
     - **Resuelto (`13a0ea5`):** bajo LiteSpeed `child_process.execFile` está reemplazado y `promisify(execFile)` resuelve solo stdout (string), así que `extractVideoFrame` leía `stderr` indefinido, el catch silencioso caía a 2 s y la IA recibía siempre el frame de 1 s (portada). Confirmado guardando temporalmente la imagen enviada (`/tmp/ai-input-last.jpg`, código ya retirado). Ahora lee stderr del callback y registra `video_duration_probe_failed` en stderr. Test reproduce el bug (2 fallan con el código viejo). Verificado: el análisis de 19:15 describe la lámina de 1:57.
     - **`0f76183` + `daf2673`:** la IA devuelve `videoAttention` (resumen + momentos concentrated/distributed) validado por `sanitizeVideoAttention`; el panel IA lo muestra en "Atención a lo largo del video". Verificado en emotio.cx (19:20). Primera versión con calidad insuficiente (inglés, patrones mal leídos, tramos que no veía). **Resuelto y verificado (2026-12-08 19:34):**
       - `e1175d5`: el código elige los 2 tramos más concentrados y los 2 más repartidos (`selectAttentionMoments`, de los 12 segmentos) y fija el patrón; la IA solo aporta la interpretación (`sanitizeVideoAttention` une por índice). La regla de español pasó al prompt de usuario: un criterio propio del estudio reemplazaba el system prompt que la tenía.
       - `d9f67bb` "caption each frame": cada frame va precedido de su etiqueta (la IA había corrido la numeración en uno).
       - `c7492ab`: los frames de momentos van en un **segundo pedido** (con todos juntos, el análisis principal describía la portada). Los proveedores reciben el system prompt explícito; se eliminó la global `activeSystemPrompt`.
       - Resultado en "viedo": análisis principal sobre el frame de 1:57; momentos 0:00–0:19 repartida (portada), 0:39–0:58 concentrada (metodología), 2:17–2:36 concentrada (texto resaltado), 2:56–3:15 repartida (Feedback Consciente), todos en español y coherentes con su frame. Regiones citadas = cálculo independiente (4,6 / 2,0 / 1,8 / 7,3). Costo estimado +~US$ 0,002 por análisis (no medido).
     - **Gap de observabilidad resuelto (`70fed6b`):** lsnode apunta stdout a `/dev/null` (verificado en `/proc/<pid>/fd/1`). `server-cpanel.js` redirige `process.stdout.write` a stderr, así que `console.log`/`console.info` llegan a `stderr.log`. `b2159a4` quitó los logs que se escribían en cada petición y cada query (router, `[DB Router]`, `[Public API]`). `stderr.log` no rota: vigilar tamaño (2,3 MB al 2026-12-08).
     - Heatmap viejo `heatmap_1796685374007*` (3 archivos, ~14 MB) borrado el 2026-12-08 tras verificar que ningún estudio lo referencia.
  5. **Resuelto (`55bf924`):** el dev server local cargaba en blanco porque `sw.js` servía módulos `/src` viejos desde caché en localhost (en emotio.cx no hacía nada). `sw.js` ahora borra sus cachés y se desregistra; ya no se registra. `emotiox-models` se conserva.
  - **Heatmaps viejos — resuelto (`ba9ade3`):** al regenerar se borran `heatmap_<ts>.mp4`, `_only.mp4` y `.meta.json` anteriores (solo dentro de `research/<id>/`). Borrados además 149 huérfanos (855 MB) no referenciados en ninguna tabla; quedan los 9 en uso.
  - **`stderr.log` — resuelto (`1d6b781`):** al arrancar, si pasa 20 MB se recorta a los últimos 5 MB.
  6. **Resuelto (`bc3d221`, `e3381f8`):** "Long video" usa la misma `AttentionPredictionCard` que el video subido. `LocalVideoAttentionCard` quedó como barra superior (archivo, keyframes, procesar) y entrega la URL local vía `renderViewer`. Heatmap = `AttentionGridVideo` (grilla pintada sobre el video). IA: el navegador captura 13 JPEG (`captureVideoFrames`: mitad + mitad de cada tramo) y los manda como `videoFrames`; el backend (`browser-video-frames.ts`, `resolveAnalysisSource`) los valida (≤13, JPEG, ≤1,5 MB) y usa el más cercano donde antes llamaba a ffmpeg. Probado en emotio.cx con `05-link.mp4` (32 s): grilla, AOI 12,7 %, análisis y momentos en español correctos; stimulus de prueba borrado.

## Sesión 2026-12-03 (tarde) — Fases 1 y 2: contrato + endpoint (commit `233dea8`, sin push ni deploy)

- **Contrato** en `backend/src/modules/attention-prediction/attention-grid.ts`:
  - Formato `attention-grid-v1`: `{ version, durationS, intervalS (≤10), gridSize: 14, frames: [{ t, v: uint8[196] }] }`.
  - Hasta 10.800 frames, que en el peor caso suman unos 8,6 MB de JSON. Así cabe en el límite de 10 MB de `express.json`.
  - `t` tiene que ir en orden estrictamente creciente y estar entre 0 y `durationS`. Los campos extra se descartan.
- **Endpoint:** `POST /attention-prediction/research/:id/video-attention/:mediaId`, despachado por el router normal.
  - Exige JWT y permiso de escritura, con la misma verificación de acceso del resto del controller. Un viewer recibe 403.
  - Si el grid es inválido responde 400 indicando el campo. Si el stimulus no está en el estudio, 404.
  - Guarda el archivo en `media/research/{id}/attention-grid_{mediaId}.json`. Si se reprocesa, lo sobrescribe.
  - En el stimulus deja solo `attentionGridUrl`, `attentionGridPath`, `attentionGridMeta {durationS, intervalS, frameCount}` y `processedAt`.
- **Tests:** `attentionGrid.test.ts` (13 casos) y `attentionGridRoute.test.ts` (5). Backend: 784 → 802 tests, 0 fallos. `tsc` sin errores y el pre-commit pasó.
- **Modelo alojado en la VPS Saturnus:** `https://server1.useremotion.com/models/dino-vitb16-fp16-v1.onnx`.
  - Pesa 172 MB; sha256 `5b8fbc59…b678`, verificado con una descarga completa.
  - nginx sirve `location ^~ /models/` con `alias /var/www/emotiox-models/` y estos headers: CORS para `https://emotio.cx`, CORP `cross-origin`, `Cache-Control: immutable` a 1 año. Acepta peticiones parciales (206) y no lista el directorio (403).
  - Backup previo del archivo de nginx en `~/saturnus-server1.bak-20261203-models`. Se validó con `nginx -t` y saliency sigue respondiendo 200.
  - Si cambia el modelo, se sube con otro nombre; nunca se sobrescribe el archivo.
- **Solo se usa fp16, también en WASM:** en el spike midió 198 ms/frame contra 216 de int8. No hace falta subir int8.
- **nginx (CORS del modelo):** `map $http_origin $emotiox_models_origin` con claves regex que aceptan `https://emotio.cx` y `http://localhost:5173`; para cualquier otro origen el header no se envía.
  - El primer intento usó claves literales y falló en `nginx -t` (`map_hash_bucket_size`). Restauré desde `~/saturnus-server1.bak-20261203-models-cors` antes de cualquier recarga.

## Sesión 2026-12-03 (noche) — Fase 3: procesador en el navegador (sin commit)

- **`research-frontend/src/utils/videoAttentionGrid.ts`:** `computeAttentionGrid(videoUrl, { intervalS, signal, onProgress })` devuelve un `AttentionGrid`.
  - Carga ORT 1.27.0 desde jsDelivr, igual que participant-frontend, y lo usa global.
  - El modelo se descarga una vez y queda en la Cache API (`emotiox-models`).
  - Usa WebGPU; si no hay, cae a WASM con `proxy` y varios hilos solo cuando la página está aislada (crossOriginIsolated). No hay Worker propio.
  - Avanza por keyframes del video con seek, reduce el frame **en pasos de a la mitad** (`buildHalvingSteps`), aplica normalización ImageNet, corre DINO y escala cada frame a 0–255 con min-max.
- **`mediaService.uploadVideoAttentionGrid`:** hace el POST al endpoint de la fase 2.
- **Verificado en Chrome (M4)** con un harness temporal, ya borrado, sobre un video de 14 s armado con `docs/*.png`:
  - WebGPU, 14 frames en 727 ms, grillas válidas y el `AbortError` funciona.
  - Correlación contra PyTorch de 0,994 mín / 0,996 media.
  - Reduciendo directo con `drawImage` daba 0,955. Una prueba en Python confirmó que la causa era reducir sin antialias: bilineal directo 0,958, por área 0,998.
- **No verificado:** el fallback WASM dentro del módulo; solo lo probé en el spike.
- **Tests:** 7 nuevos. Frontend: 802 → 809, 0 fallos. `tsc` y lint OK.
- **Sin commit:** se commitea junto con la fase 4.

## Sesión 2026-12-03 (noche) — Fase 4: interfaz para videos largos locales (sin commit ni deploy)

Decisión de Clemente: **opción A**. El video queda en el computador del investigador; para verlo, vuelve a seleccionar el archivo.
- **`LocalVideoPicker`:** opción "Long video (any size)", disponible en el estado vacío y en el modal "Add Stimulus". Crea un stimulus `{ url: '', mediaId: randomUUID, isVideo: true, isLocalVideo: true }` sin subir nada y navega a él.
- **`LocalVideoAttentionCard`** (aparte de `AttentionPredictionCard`, que no se tocó). Tiene:
  - selector del archivo y selector de keyframe (1 s o 0,5 s);
  - botón Process, con progreso, cancelación y Reprocess;
  - `<video>` con un canvas encima que pinta en cada frame la grilla del keyframe vigente, escalada con suavizado y la paleta `lab` (cálida).
  - Avisa si el nombre del archivo no coincide con el stimulus o si la duración difiere más de 1 s de la grilla guardada.
- **`utils/localVideoRegistry.ts`:** guarda en memoria, por `mediaId`, el object URL del archivo seleccionado. Dura solo la sesión de la pestaña.
- **`utils/attentionGridOverlay.ts`:** `findFrameIndexAt` (búsqueda binaria), `buildGridPixels` y `paintGridFrame`.
- **`paintHeatmap.ts`:** `buildGazePalette` pasó a ser `buildHeatmapPalette(profile)`, exportada.
- **Limitaciones de esta versión:** los videos locales no tienen editor de AOIs, Grid AOIs ni análisis IA. El panel de IA se oculta para ellos.
- **Tests:** frontend 813, 0 fallos. `tsc` y lint OK.
- **Commits** `a3d3ba8` (fases 3+4), `17f9441` (CSP) y `ac6beb1` (sw.js). **Desplegados** el backend y el research-frontend (2026-12-03, ~19:30). Sin push.
- **Problemas encontrados en producción y corregidos:**
  - La CSP de `index.html` no permitía `server1.useremotion.com` en `connect-src` y daba "Failed to fetch". También agregué jsDelivr a `worker-src` para el fallback WASM.
  - `sw.js` borraba al activarse todas las cachés ajenas, incluida `emotiox-models`. Ahora solo borra sus propias versiones viejas (`app-shell-*` y `runtime-*`).
- **Verificado en producción**, en el estudio "Prediccion Coca-cola", con `check.mp4` (14 s):
  - Al crear el stimulus, se guardó `url: ''` y `isLocalVideo: true`.
  - El proceso generó 14 keyframes y guardó `attentionGridUrl` y la meta.
  - El overlay cambia al buscar otro momento del video (seek a 5 s), y al recargar la página pide volver a seleccionar el archivo.
  - Los otros 4 estímulos quedaron intactos.
  - Al terminar borré el stimulus y el JSON de la grilla en el servidor.
- **Pendientes 1–4 resueltos** (commits `e78b754` y `a57ae1e`, backend y frontend desplegados y verificados en producción):
  1. **Señal del heatmap:** la media de los features por parche ponía el 64 % del peso en las franjas negras, que son el 57 % del área. La atención CLS de la última capa pone solo el 4 %.
     - Modelo nuevo `dino-vitb16-cls-fp16-v2.onnx` (160 MB, sha256 `caeee55d…81af3`) en la VPS. Para convertirlo a fp16 hubo que dejar Softmax y Cast en fp32, usando el converter de `onnxruntime.transformers`.
     - Correlación contra PyTorch: 1,0000 en ONNX y 0,997 en el navegador.
     - En producción el heatmap queda sobre la cara y no sobre las franjas.
  2. **Grilla huérfana:** nuevo `DELETE /attention-prediction/research/:id/video-attention/:mediaId`, que `handleDelete` llama para los videos locales. Verificado en producción: el archivo desaparece de `media/`.
  3. **Progreso de descarga:** muestra "Downloading attention model X / 153 MB". Son MiB; los bytes reales son 160 MB. Además, borra de la caché del navegador las versiones viejas del modelo.
  4. **Respaldo WASM:** estaba roto (`worker not ready`) porque se activaba `ort.env.wasm.proxy` después del intento con WebGPU. Quité `proxy`. Verificado en producción forzando `navigator.gpu = undefined`: funciona con la CSP real. Con un solo hilo tarda unos 0,9 s por frame en el M4 y la interfaz se puede trabar un poco durante cada frame.
- **Render DINO del servidor corregido** (commit `5774abd`, backend desplegado). `make_dino_extractor` ahora usa la atención CLS de la última capa, y `app.py` y `render_cli.py` cargan el modelo con `attn_implementation="eager"`.
  - Test nuevo en `tests/test_renderer.py`: en un frame con franjas, el contenido debe pesar al menos 2× por celda. La atención CLS da 5,13× y la señal anterior daba 0,74×.
  - Python: antes 92 pasan / 3 fallan / 8 errores; ahora 93 / 3 / 8. Los fallos y errores ya existían: `TestMaxdimConfig` espera 960, un test de labels está desactualizado y `test_api` busca `app._load_model`, que ya no existe.
  - Verificado en cPanel con `render_cli.py` real sobre el video de prueba: 420 frames en 48 s, `maxrss` de 883 MB y la columna central suma alrededor del 93 %.
  - No pude medir la memoria de la versión anterior: el intento cortó la conexión SSH. Si aparecen renders cortados por LVE, revisar primero esto.
  - El uvicorn del puerto 8001 en cPanel (watchdog) sigue con el código viejo en memoria. No afecta, porque con `VIDEO_SALIENCY_BACKEND=dino` se usa `render_cli.py`; el puerto 8001 solo sirve para `tased`. `renderVideoClient` está importado pero no se usa.
- **Seguridad, secreto rotado el 2026-12-04:** un comando de diagnóstico había impreso `SALIENCY_API_SECRET` en la conversación.
  - Se generó uno nuevo con `openssl rand -hex 32` sin imprimirlo y se cargó en `~/emotiox-saliency/.env` en la VPS. El contenedor `emotiox-saliency` se recreó con los mismos parámetros: `--memory 2g --cpus 2 -p 127.0.0.1:6800:8080 --env-file`, `restart unless-stopped`.
  - También se cargó en `~/emotioxv3/backend/.env` en cPanel (mismas 102 líneas) y se reinició Passenger.
  - Verificado: el secreto viejo devuelve 403. El nuevo devuelve 400 (pasa la autenticación y falla solo por no traer imagen), tanto desde local como desde cPanel con su `.env`. Health de la VPS y de la API: 200.
  - Quedan backups con el secreto viejo, que ya no sirve: `~/emotiox-saliency/.env.bak-20261204` y `~/emotioxv3/backend/.env.bak-20261204`. El de cPanel contiene también los demás secretos del backend.
  - **`saliency-service` redesplegado en la VPS (2026-12-04).** La imagen anterior usaba un secreto por defecto si faltaba la variable; la nueva `emotiox-saliency:prod` aborta con `SALIENCY_SECRET must be set`. Probado: sin `--env-file`, el contenedor sale con exit 1. La imagen anterior quedó etiquetada `emotiox-saliency:prev-20261204` para volver atrás. Health local y público: 200. Sin secreto responde 403; con el nuevo, 400.
- **Observaciones abiertas:**
  - `dino-vitb16-fp16-v1.onnx` se borró de la VPS el 2026-12-04, con aprobación de Clemente. Solo queda `v2`.
  - Push hecho el 2026-12-04: `origin/main` = `5774abd`.

## Sesión 2026-12-03 (tarde) — Fase 0: DINO en el navegador (spike aprobado en M4)

Plan acordado: el video se procesa en el navegador del investigador y al servidor se envía solo la grilla de atención de DINO (14×14 por keyframe, formato `attention-grid-v1`, unos 700 KB por hora). El video nunca se sube.

Resultados del spike, medidos en un Apple M4 con Chrome:
- Exportación ONNX con un wrapper que entrega directamente los 196 valores de atención:
  - fp32: 343 MB, correlación 1,0000 contra PyTorch.
  - **fp16: 172 MB, correlación 1,0000.**
  - int8: 87 MB, correlación 0,996.
- En el navegador, sobre los mismos datos, con preprocesado en canvas 224 bilineal:
  - **WebGPU con fp16: 25,3 ms/frame**, correlación 0,993.
  - WebGPU con fp32: 36,4 ms/frame.
  - WASM con varios hilos: 198 ms (fp16) y 216 ms (int8). Exige COOP/COEP; con un solo hilo sube a 690 ms.
  - **int8 sobre WebGPU se cuelga.** Para WebGPU usar fp16; int8 queda como fallback en WASM.
- Seek + draw de un frame de video 1080p: 3,7 ms. Medido con un video sintético; con uno real puede ser mayor.
- Estimación para 60 min con keyframes cada 1 s: unos 2 min con WebGPU, o unos 12 min con WASM.

Pendiente de la fase 0:
- Medir en un notebook Windows de gama media.
- Medir con un video real.
- Decidir dónde se aloja el modelo: 172 MB en cPanel o en un CDN, con caché del navegador.

Preguntas abiertas antes de la fase 4:
1. ¿El video original se vuelve a elegir desde el disco local, o se sube un proxy de 360p? Esto último obliga a hacer upload por partes, porque hoy el tope es 50 MB.
2. ¿Hay que seguir mostrando los heatmaps DINO ya renderizados en el servidor?

Los scripts del spike están en el scratchpad de la sesión, no en el repo: `export_dino.py`, `index.html`, `seek.html`. En `backend/python-saliency/venv` instalé `transformers`, `onnx`, `onnxruntime`, `onnxscript` y `onnxconverter-common`.

## Sesión 2026-12-03 (tarde) — Benchmark DINO para procesar video en local

El cliente quiere procesar el video en local y enviar al servidor solo el dato ya procesado. Medí en un Apple M4 con `make_dino_extractor`, que es el código real. DINO redimensiona siempre a 224×224, así que la resolución del video no influye:
- CPU con 1 hilo, como en cPanel: 54,5 ms/frame. CPU con 10 hilos: 47 ms. GPU (MPS): 24 ms.
- Un video de 60 min con keyframes cada 1 s son 3.600 frames: unos 3 min en CPU y 1,4 min en GPU. Si se procesan todos los frames (108 mil), son entre 43 y 98 min.
- Decodificar un video 1080p sintético toma 1,7 min por cada 60 min de video.
- No lo medí: el render del WebM de salida, los tiempos reales en cPanel y la decodificación de video real.
- Para esto instalé `transformers` en `backend/python-saliency/venv`. Ya estaba en `requirements.txt` pero faltaba en el venv. El script del benchmark quedó en el scratchpad de la sesión, no en el repo.

## Sesión 2026-12-03 (tarde) — Cold map vacío en Attention Prediction

Problema: en la tab Heatmap, el modo Cold mostraba la imagen casi sin capa encima. Los filtros (Classic/Spotlight/Cold y los presets) no se habían perdido: aparecen solo en la tab Heatmap, no en Original.

Hecho, desplegado y verificado en vivo en `coca-cola03.webp`:
- **Commit `4a67369`:** `buildInvertedColdPoints` (`research-frontend/src/utils/coldMapRender.ts`) ahora emite todas las celdas de la grilla de 32 columnas. Antes solo emitía celdas que ya tenían puntos de saliencia, así que las zonas ignoradas nunca se pintaban. Además `heat.max(2)` es fijo.
- **Test nuevo** en `coldMapRender.test.ts`. Frontend: 802 tests pasan, 0 fallan.
- Video no tiene modo Cold: la barra de modos es solo para imágenes y video usa el WebM de DINO. `VideoAccumulatedHeatmapOverlay` llama a `renderColdMapComposite`, pero ningún componente lo renderiza (solo lo importa un test). Es código muerto y se puede borrar.
- `main` local va 8 commits por delante de `origin/main` (`069bf0e` → `4a67369`). Falta el push; no despliega nada, porque el deploy es manual.

## Sesión 2026-12-03 — Servicio de saliency: de Fly.io a la VPS

Problema: "Generate heatmap" fallaba con `getaddrinfo ENOTFOUND emotiox-saliency.fly.dev`. La app de Fly ya no existe (NXDOMAIN), y todas las predicciones de imagen pasan por ese servicio desde el commit `42c13c4`.

Hecho y verificado (incluye un Retry real desde la UI a las 19:28 UTC):
- **VPS Saturnus (`162.254.32.12`, `ssh admin@`):** contenedor `emotiox-saliency`, construido en `~/emotiox-saliency` a partir de `saliency-service/`. Escucha en `127.0.0.1:6800`, con `--memory 2g --cpus 2` y `--restart unless-stopped`. El secret está en `~/emotiox-saliency/.env`. Usa unos 635 MB de RAM y tarda 2,5-4 s por predicción.
- **nginx:** bloque `location ^~ /saliency/` en `/etc/nginx/sites-enabled/saturnus-server1`. Backup en `~/saturnus-server1.bak-20261203`. La URL pública es `https://server1.useremotion.com/saliency/{health,predict}`.
- **cPanel:** `~/emotioxv3/backend/.env` tiene `SALIENCY_API_URL` y `SALIENCY_API_SECRET`. Backup en `.env.bak-20261203`.
- **Commit `f1d1360`:** quita los defaults de Fly y el secret hardcodeado, y borra `fly.toml`. Tests: 784/0 antes y después.

Falta:
1. Hacer push y deploy del backend con `f1d1360`. No es urgente: producción ya funciona gracias al `.env`.
2. Si se cambia `saliency-service/`, redesplegar a mano: rsync a `~/emotiox-saliency`, luego `docker build` y `docker run` en la VPS. No hay script.
3. Aparte: el contenedor `jitsi-prosody-1` de la VPS está en loop de reinicio. Es de Saturnus/meet, no de emotiox.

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
