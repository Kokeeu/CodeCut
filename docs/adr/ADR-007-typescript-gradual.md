# ADR-007 — Migración incremental a TypeScript

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

Reescribir 100+ archivos `.jsx` a TypeScript en un solo cambio congela el producto y mezcla refactor con riesgo visual.

## Decisión

TypeScript gradual con `allowJs: true` y `strict: true` para `.ts`/`.tsx`. Oleadas:

1. Contrato, `BackendAdapter` y librerías puras (Fase 0: `speed`, `crop`, `transitions`, `exportSettings`, `textAnimations`, `fonts`, `workspaceLayout`, `projectDocument`).
2. Resto de `lib/` (Fase 4).
3. `hooks/` (Fase 4).
4. `components/` y `App.tsx` (Fase 4), momento en que `allowJs` pasa a `false`.

`any` queda prohibido salvo justificación explícita junto al uso.

## Consecuencias

- Durante la transición conviven `.js` y `.ts`; Vite resuelve ambos y los imports pueden omitir extensión o usar `.ts`.
- Los tests existentes (`*.test.mjs`) no se modifican en esta fase (regla del repo: el desarrollador prueba). Si importan rutas `.js` renombradas, el desarrollador deberá actualizarlos.
- `npm run typecheck` debe pasar tras cada oleada.
