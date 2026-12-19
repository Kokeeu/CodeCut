# ADR-011: Capas de imagen / stickers, color por clip y fondos alternativos

- **Estado:** Aceptado (Fases 4 y 5 completadas)
- **Fecha:** 2026-12-16
- Fases 4 y 5 del [plan de evolución](https://github.com/Kokeeu/SiwoCut/blob/cedeed3efaa34744d15e2054e1886f6302b041e1/plan.md) · [ADR-009](ADR-009-persistencia-hibrida-proyectos.md) · [ADR-010](ADR-010-pista-audio-y-loudnorm.md)

## Contexto

Para evolucionar el editor más allá de tarjetas con texto y blur único se requieren:

1. **Fase 4 (`PROJECT_VERSION 0.21`):** Capas gráficas libres (stickers PNG con alfa, logos, portadas y miniaturas) sobre cada clip, con edición directa en lienzo, borde redondeado, contorno, sombra, rotación, opacidad, recorte temporal (`startOffset`/`endOffset`) y paridad 1:1 entre previsualización y exportación.
2. **Fase 5:** Ajustes de color por clip (`ClipColor`) y modos de fondo alternativos al blur (`solid`, `gradient`, `cover`).

## Decisión (Fase 4 — Capas de imagen)

1. **Esquema aditivo `PROJECT_VERSION = '0.21'`:**
   - `ProjectClip` añade `imageLayers?: ClipImageLayer[]` (`id`, `assetId`, `name`, `src`, `naturalWidth`, `naturalHeight`, `x`, `y`, `width`, `height`, `rotation`, `opacity`, `borderRadius`, `borderWidth`, `borderColor`, `shadowEnabled`, `shadowBlur`, `shadowColor`, `startOffset`, `endOffset`, `animation`, `outAnimation`, `hidden`).
   - Acciones puras reversibles en `reduceProjectDocument`: `image/added`, `image/updated`, `image/deleted`, `image/duplicated`, `images/reordered`, `image/copied-to-all`.
   - Retrocompatibilidad completa para proyectos `0.17`–`0.20` (`imageLayers` opcional, por defecto `[]`).
2. **Importación segura y ciclo en biblioteca / `.codecut`:**
   - `pick_native_images` (escritorio + SAF `image/*` en Android) valida límite de `15 MB` y firma mágica (PNG, JPEG o WebP) en Rust antes de entregar un `dataUrl` seguro al cliente.
   - Al guardar en biblioteca local (`app_data_dir/projects/<projectId>/`), los datos binarios de cada `assetId` se externalizan a `assets/<assetId>` mediante `save_project_asset` (límite ampliado a `15 MB`), manteniendo `project.json` ligero; al exportar un `.codecut` portable viajan embebidos.
3. **Paridad 1:1 y canal binario de exportación:**
   - `client/src/lib/imageLayerOverlay.ts` rasteriza en Canvas 2D la imagen recortada/estilizada (`borderRadius`, borde, sombra y rotación) a resolución de exportación y sube el PNG mediante el mismo canal `upload_export_overlay` usando `OverlayKind::Image` (`MAX_IMAGE_OVERLAY_FILES = 360`).
   - `crates/codecut-core/src/pipeline/image_graph.rs` reutiliza el generador compartido de animaciones de `text_graph.rs` y compone las capas de imagen **después del clip base/PIP/barra** y **antes de los textos** y de `xfade`.
   - La clave de caché de clip base (`clip_cache.rs`) no depende de las capas de imagen, evitando re-renderizar clips cuando solo cambian stickers o logos.

## Decisión (Fase 5 — Color por clip y fondos alternativos)

1. **Esquema aditivo `PROJECT_VERSION = '0.22'`:**
   - `ProjectClip` añade `color?: ClipColor` (`brightness` `-0.5..0.5`, `contrast` `0.5..1.5`, `saturation` `0..2`, `vignette` `0..1`, `preset?: 'original' | 'vivid' | 'cinema' | 'cool' | 'warm' | 'bw'`) con acciones puras `clip/color-updated` y `clips/color-applied-all`.
   - `ProjectMeta` añade `background?: BackgroundSpec` (`mode: 'blur' | 'solid' | 'gradient' | 'cover'`, `color`, `gradientFrom`, `gradientTo`, `gradientAngle`), manteniendo compatibilidad hacia atrás con `blur` y `blurEnabled === false` → sólido negro `#000000`.
2. **Grafo FFmpeg y caché `clip-base-v3`:**
   - `clip_graph.rs` aplica `eq=brightness=...:contrast=...:saturation=...` y `vignette=angle=...:eval=init` sobre el video principal (y sobre el frame completo en modo `'cover'`/`intro`), evitando alterar el fondo blur ni el borde del marco editorial.
   - Los modos `solid` (`color=`), `gradient` (frame estático `36x64` con `geq` + escalado `bilinear` + `tpad`) y `cover` (`scale` con `transform` y `overlay`, omitiendo `frameBorder`) conviven bajo `ResolvedBackground`.
   - `clip_cache.rs` sube `CLIP_CACHE_SCHEMA_VERSION` a `clip-base-v3` e incluye `ClipColor` y `ResolvedBackground` en el hash SHA-256 (Invariante #4).

## Consecuencias

- Las capas de imagen heredan las mismas transiciones `xfade` y expresiones de animación que los textos enriquecidos sin duplicar código FFmpeg.
- Cambiar el color de un clip o el modo de fondo invalida de forma selectiva únicamente las claves de `clip-cache/` afectadas.
