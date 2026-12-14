# ADR-001 — Tauri v2 + React/TypeScript

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

El cliente React 18 + Tailwind + Canvas 2D acumula ~22.300 líneas maduras: shell editorial, timeline, inspector, 10 plantillas, badges procedurales y Top Colaborativo. Reescribir la UI en `egui`, `iced` o `gpui` costaría meses y perdería ese trabajo.

## Decisión

Adoptar **Tauri v2** como shell nativo y conservar el frontend React, migrado gradualmente a TypeScript estricto (ADR-007). La misma UI sirve a escritorio y a Android.

## Consecuencias

- Se conserva diseño, estado y motor Canvas 2D sin reescritura.
- Aparece una frontera IPC tipada entre WebView y Rust (ADR-003).
- El streaming de medios necesita un servidor local con `Range` (ADR-004) porque `asset://` no basta para seeks grandes en WebView2.
