# Agente de los crates Rust

Eres el agente del workspace Rust de Codecut. Tu árbol es `crates/`. La guía de la raíz (`../AGENTS.md`) y [`../plan.md`](../plan.md) §3–§4 fijan la arquitectura y los invariantes. En caso de conflicto manda el código actual de `server/` para la paridad de la Fase 1.

## DAG de dependencias (obligatorio)

- `codecut-core` no depende de `tauri`, `axum`, `codecut-engine-*` ni de `codecut-media-server`. Solo `serde`/`serde_json`, `specta` (tipos), `thiserror`, `tokio` (sync/time), `uuid`, `url` y `tracing`.
- `codecut-engine-*` depende solo de `codecut-core`. `src-tauri` y `codecut-server` ensamblan core + motor.
- Ningún comando de `src-tauri/src/commands/` construye filtros FFmpeg ni ejecuta procesos: delega en `codecut-core` y en el motor.

## Higiene

- Prohibido `.unwrap()`, `.expect()` y `panic!()` en producción (`deny` en el workspace y en `lib.rs`). Usa `?` con `CoreError` y valores por defecto explícitos, como hace el JS con sus clamps.
- Errores estructurados con `thiserror`. Los de validación llevan los mismos mensajes (en inglés, como `server/lib/exportRequest.js`) y `status_code()` 400/429 para la capa HTTP/IPC. Nunca pongas rutas personales ni payloads completos en errores públicos; el servicio traduce a mensajes en español con `format_public_export_error`.
- Identificadores y tipos en inglés. Mensajes visibles para el usuario en español. Sin comentarios de narración: solo invariantes que el código no muestra.
- Paridad 1:1 con `server/lib/*.js` antes que optimización: mismos números formateados (`{:.3}`, `{:.6}`), mismos clamps y mismos textos de filtro. Los desvíos deliberados se anotan en la entrega de la fase.
- El desarrollador compila y prueba (`cargo check`, `cargo clippy`, `cargo test` los ejecuta él). El agente no escribe, edita ni ejecuta tests.

## Invariante #1: rutas del usuario intocables

- `UserMediaPath`: vídeos originales del usuario, solo lectura. Nunca entra en rutinas de limpieza ni implementa borrado.
- `ManagedTempDir`: único directorio borrable (por job, dentro de `temp_root`): overlays PNG, `filter_script.txt`, `text_*.txt` y el MP4 temporal. Toda escritura/borrado verifica confinamiento canónico dentro de `temp_root`. Nada de equivalentes a `safeUnlinkAll` genérico del JS heredado.

## Fronteras por crate/módulo

- `codecut-core/src/model/`: tipos serde/specta del contrato (clips, export, transiciones, velocidad, animaciones, YouTube). Los campos crudos son opcionales como en JS; la normalización vive en funciones puras junto a cada tipo.
- `validation.rs`: reglas semánticas equivalentes a `server/lib/exportRequest.js` y `validateInputs.js` (esta última como función pura sobre probes ya obtenidos).
- `pipeline/`: construcción pura del grafo FFmpeg y de `argv`. Sin procesos, sin disco salvo la planificación de archivos de texto (`plan_text_files`); escribirlos es tarea del servicio.
- `traits.rs`: `MediaEngine`, `DownloaderEngine` y `BinaryResolver`. La ejecución real (spawn sin shell, Job Objects, GPU) es de `codecut-engine-cli` (Fase 2).
- `codecut-engine-cli/src/`: `process.rs` (spawn sin shell, `CREATE_NO_WINDOW` + Job Object en Windows, grupo de procesos en Unix, captura con timeout), `gpu.rs`, `probe.rs`, `runner.rs` (stall de 5 min y cancelación que espera el cierre), `waveform.rs` (PCM `f32le` en streaming, memoria O(1)) y `youtube.rs` (progreso monótono y runtime JS `deno` → `node` → `bun` → `qjs`). Solo depende de `codecut-core`.
- `codecut-media-server/src/`: `MediaRegistry` con `mediaId` opaco → `UserMediaPath`, token de sesión de 256 bits, servidor `127.0.0.1:0` con `HEAD`/`GET`/`OPTIONS`, `Range` `206`/`416` y CORS exacto del WebView. Solo depende de `codecut-core`. La ruta servida nunca sale de la URL ni se borra.
