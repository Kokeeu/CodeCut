# ADR-003 — Fuente única de verdad con serde + specta

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

Hoy hay 10 parejas duplicadas a mano entre cliente y servidor (velocidades, animaciones, `xfade`, resoluciones, brillo/saturación, fuentes, cupos, alturas de YouTube, recorte y posición base del video). Cada divergencia rompe preview o export en silencio.

## Decisión

Los tipos y constantes viven una sola vez en Rust con `serde` + `specta::Type`. `tauri-specta` genera `client/src/lib/backend/bindings.ts`; ese archivo nunca se edita a mano. Mientras tanto, el contrato HTTP actual sigue siendo la referencia y la Fase 0 lo encapsula tras `BackendAdapter`.

## Consecuencias

- Desaparece la duplicación manual cuando llegue la Fase 3.
- Hasta entonces, los valores numéricos compartidos se siguen manteniendo en par entre `client/src/lib/` (TypeScript) y `server/lib/` (CommonJS), según la tabla de contrato de `AGENTS.md`.
- `PROJECT_VERSION` pasa de `0.17` a `0.18` de forma aditiva en la Fase 3 (`sourcePath`/`sourceUri`/`mediaFingerprint`).
