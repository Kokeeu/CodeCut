# Agente de los crates Rust

Eres el agente del workspace Rust de SiwoCut. Tu árbol es `crates/`. La [guía de la raíz](../AGENTS.md) y la [arquitectura](../docs/ARCHITECTURE.md) fijan los invariantes. El workspace Rust es el motor único de producción.

## DAG de dependencias (obligatorio)

- `codecut-core` no depende de `tauri`, `axum`, `codecut-engine-*` ni de `codecut-media-server`. Solo `serde`/`serde_json`, `specta` (tipos), `thiserror`, `tokio` (sync/time), `uuid`, `url` y `tracing`.
- `codecut-engine-*` depende solo de `codecut-core`. `src-tauri` y `codecut-server` (opcional, post-Fase 5) ensamblan core + motor.
- Ningún comando de `src-tauri/src/commands/` construye filtros FFmpeg ni ejecuta procesos: delega en `codecut-core` y en el motor.

## Higiene

- Prohibido `.unwrap()`, `.expect()` y `panic!()` en producción (`deny` en el workspace y en `lib.rs`). Usa `?` con `CoreError` y valores por defecto explícitos, como hace el JS con sus clamps.
- Errores estructurados con `thiserror`. Los de validación llevan mensajes estables en inglés y `status_code()` 400/429 para la capa HTTP/IPC. Nunca pongas rutas personales ni payloads completos en errores públicos; el servicio traduce a mensajes en español con `format_public_export_error`.
- Identificadores y tipos en inglés. Mensajes visibles para el usuario en español. Sin comentarios de narración: solo invariantes que el código no muestra.
- Consistencia numérica y de contrato con `client/src/lib/` (mismos formatos `{:.3}`, `{:.6}`, mismos clamps y mismos textos de filtro). Los cambios que crucen la frontera se hacen en ambos lados en el mismo cambio.
- El desarrollador compila y prueba (`cargo check`, `cargo clippy`, `cargo test` los ejecuta él). El agente no escribe, edita ni ejecuta tests.

## Invariante #1: rutas del usuario intocables

- `UserMediaPath`: vídeos originales del usuario, solo lectura. Nunca entra en rutinas de limpieza ni implementa borrado.
- `ManagedTempDir`: único directorio borrable (por job, dentro de `temp_root`): overlays PNG, `filter_script.txt`, `text_*.txt` y el MP4 temporal. Toda escritura/borrado verifica confinamiento canónico dentro de `temp_root`. Nada de equivalentes a `safeUnlinkAll` genérico del JS heredado.

## Fronteras por crate/módulo

- `codecut-core/src/model/`: tipos serde/specta del contrato (clips con `ClipImageLayer`, pista de audio `AudioTrackClipExport`, export, transiciones, velocidad, animaciones, YouTube). Los campos crudos son opcionales como en JS; la normalización vive en funciones puras junto a cada tipo.
- `validation.rs`: reglas semánticas de request y validación pura de entradas sobre probes ya obtenidos (incluyendo fuentes de solo audio para `audioTrack` y cuotas de overlays `rating`/`image`/`text`).
- `pipeline/`: construcción pura del grafo FFmpeg, `clip_graph.rs` (grados de color `eq`/`vignette` y fondos `blur`/`solid`/`gradient`/`cover`), `image_graph.rs` (capas de imagen con anclaje centrado y animaciones compartidas vía `text_graph::append_animated_overlay_filter`), `audio_graph.rs` (mezcla global de pista BGM/SFX con `amix`/`alimiter`, *loop* y *ducking* sobre intervalos audibles), `loudness_cache.rs` (medición `-14 LUFS` `loudnorm` cacheada en `temp_root/loudness-cache/`), `clip_cache.rs` (`clip-base-v3` con `normalize`, ganancia medida, `ClipColor` y `BackgroundSpec` en la clave SHA-256, tope 1 GB y evicción LRU), `hw_filters.rs` (planificación `-hwaccel auto` y `VAAPI` `init_hw_device`/`hwupload`) y `argv`. Sin procesos; la escritura de archivos temporales y el ciclo de caché viven en `export_service.rs`.
- `traits.rs`: `MediaEngine` (incluyendo `extract_thumbnail()`, `analyze_loudness()` y `prefers_mobile_profile()`), `DownloaderEngine` y `BinaryResolver`. La ejecución desktop vive en `codecut-engine-cli` (`loudness.rs` incluido) y la ejecución Android FOSS en `codecut-engine-android` (`loudness.rs` incluido).
- `codecut-engine-cli/src/`: `process.rs` (spawn sin shell, `CREATE_NO_WINDOW` + Job Object en Windows, grupo de procesos en Unix, captura con timeout), `gpu.rs` (NVENC/VideoToolbox/QSV/AMF + Linux VA-API con smoke-test), `probe.rs`, `runner.rs` (stall de 5 min y cancelación que espera el cierre), `waveform.rs` (PCM `f32le` en streaming, memoria O(1)), `thumbnails.rs` (extracción opcional JPEG por fast input seek `-ss` con caché LRU en memoria) y `youtube.rs` (progreso monótono y runtime JS `deno` → `node` → `bun` → `qjs`). Solo depende de `codecut-core`.
- `codecut-engine-android/src/`: motor Android ARM64 API 29+ (`libffmpeg.so`/`libffprobe.so` en `nativeLibraryDir`, `LD_LIBRARY_PATH`, detección/smoke-test `h264_mediacodec` en `mediacodec.rs`, fallback `libx264` con preset móvil `veryfast`/`faster` y máximo 4 hilos, `probe.rs`/`runner.rs`/`waveform.rs` sin shell y `content_uri.rs` con `ContentUri`, `ContentUriCache` confinado y trait `AndroidSafBridge`). Solo depende de `codecut-core`.
- Con perfil móvil y ancho de 2160 o 2304 px, `pipeline/mobile.rs` planifica tramos de hasta dos clips. Resuelve las transiciones en el proyecto completo y recorta cada solapamiento una sola vez. `export_service.rs` procesa los tramos en serie dentro de `ManagedTempDir`, copia el video H.264 y mezcla el audio global una vez. Cada entrada usa un hilo de decodificación y los filtros y x264 usan dos hilos cada uno. La detección y la salida de MediaCodec usan NV12.
- `codecut-media-server/src/`: `MediaRegistry` con `mediaId` opaco → `UserMediaPath`, token de sesión de 256 bits, servidor `127.0.0.1:0` con `HEAD`/`GET`/`OPTIONS`, `Range` `206`/`416` y CORS exacto del WebView (`http://tauri.localhost`, `https://tauri.localhost`, `tauri://localhost`, `http://localhost:5173`). Solo depende de `codecut-core`. La ruta servida nunca sale de la URL ni se borra.
