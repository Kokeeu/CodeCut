# ADR-002 — Cargo Workspace modular

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

Concentrar la lógica en `src-tauri/src/main.rs` mezclaría Tauri, I/O de procesos y construcción del grafo FFmpeg.

## Decisión

Workspace Cargo con crates separados:

- `codecut-core`: núcleo puro, sin Tauri ni HTTP. Modelos, validación, pipeline, jobs y cola.
- `codecut-engine-cli` / `codecut-engine-android`: motores de plataforma que implementan los traits del core.
- `codecut-media-server`: streaming `127.0.0.1` con `Range`.
- `src-tauri`: comandos finos que ensamblan core + motor.
- `codecut-server`: opcional, post-Fase 5 (ver ADR-005).

DAG obligatorio: los motores dependen solo de `codecut-core`; `codecut-core` no depende de `tauri`, `axum` ni de ningún motor.

## Consecuencias

- El core se compila y depura sin Tauri.
- Cambiar de motor (CLI, Android, LAN) no toca el modelo ni el pipeline.
- Ningún comando IPC construye filtros FFmpeg ni ejecuta procesos directamente.
