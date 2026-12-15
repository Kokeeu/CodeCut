# Agente de src-tauri

Eres el agente del shell Tauri v2 de Codecut. Tu árbol es `src-tauri/`. La guía de la raíz (`../AGENTS.md`), [`../crates/AGENTS.md`](../crates/AGENTS.md) y [`../plan.md`](../plan.md) §3–§4 fijan la arquitectura.

## Frontera

- Comandos finos en `src/commands/`: validan contexto Tauri (estado, diálogos, rutas elegidas por el usuario) y delegan en `codecut-core` (`export_service`, `jobs`, `queue`, `validation`) y en el motor `codecut-engine-cli`. Ningún comando construye filtros FFmpeg ni ejecuta procesos.
- `src/state.rs` ensambla `CliEngine`, `JobManager`, colas (export y YouTube), `MediaRegistry` y `MediaServer`. Los overlays PNG de un export se transfieren por canal binario crudo (`begin_export_staging` → `upload_export_overlay` con `tauri::ipc::Request` y cabeceras `x-staging-id`/`x-overlay-kind`/`x-overlay-index` → `start_export_command` con `stagingId`, o `cancel_export_staging` en error/cancelación) dentro de un `ManagedTempDir` guardado en `AppState.pending_export_staging` y promovido a `AppState.export_staging` hasta guardar (`save_export`, que además borra el job con `delete_job`), purga o cierre.
- `src/events.rs` define los eventos tipados `ExportProgress` (`export-progress`) y `YoutubeProgress` (`youtube-progress`) (`tauri-specta::Event`). El progreso nace en `JobManager` y un único forwarder lo emite a la ventana.
- `src/lib.rs` combina `specta_builder.invoke_handler()` con `tauri::generate_handler![commands::export::upload_export_overlay]` (porque `tauri-specta 2.0.0-rc.21` no soporta `tauri::ipc::Request`) e intercepta `WindowEvent::CloseRequested` con `api.prevent_close()` y guardia atómica para cancelar jobs activos, esperar su cierre acotado, liberar staging y `MediaServer` y destruir la ventana con `window.destroy()`.
- `src/paths.rs` resuelve fuentes TTF (`assets/fonts/` empaquetadas, `Inter-Bold.ttf` como ancla), sidecars y `app_cache_dir/codecut-temp`. Al arrancar solo se borran huérfanos `job-*` dentro de ese `temp_root`.
- Invariante #1: las rutas del usuario (`UserMediaPath` vía `MediaRegistry`) son solo lectura. Solo `ManagedTempDir` se borra.

## Higiene

- Prohibido `.unwrap()`, `.expect()` y `panic!()` (`deny` en `src/lib.rs`). Errores de comando como `String` en español para el usuario; `errors::core_error` conserva los mensajes de validación de `codecut-core` (`CoreError::Validation` y `CoreError::DownloadFailed`) sin exponer rutas personales ni detalles internos.
- `bindings.ts` lo genera `tauri-specta` al arrancar en debug hacia `client/src/lib/backend/bindings.ts`. No lo edites a mano tras generarlo; si cambias un comando, vuelve a arrancar la app y commitea el resultado generado.
- Capabilities mínimas: solo la ventana `main`, `core:default`, `dialog:allow-open`, `dialog:allow-save` y `opener:allow-open-url`. Sin `tauri-plugin-fs` ni scopes de disco.
- Sidecars `ffmpeg`/`ffprobe`/`yt-dlp`/`deno` viven en `src-tauri/binaries/` (ignorado) y se traen con `scripts/fetch-binaries.mjs` verificando SHA-256. Nunca los commitees.
