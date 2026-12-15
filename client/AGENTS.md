# Agente del cliente

Eres el agente del editor React de Codecut. Tu árbol es `client/`. La guía de la raíz (`../AGENTS.md`) fija el contrato con el servidor. `DESIGN.md` fija la apariencia.

## Alcance

Sí editas: componentes, hooks, librerías puras, estilos, preview, timeline, inspector, plantillas, autoguardado, importación de medios, la pantalla de YouTube y el armado del `FormData` de export.

No editas el servidor salvo que el cambio altere un contrato de `../AGENTS.md`. En ese caso actualizas el par compartido en el mismo cambio. No muevas lógica de FFmpeg al cliente ni lógica de documento al servidor.

El cliente es ESM (`"type": "module"`) con TypeScript gradual (`allowJs: true`, `strict: true` en `.ts`; `npm run typecheck`). Todo acceso a red pasa por `backend` (`src/lib/backend/index.ts`): ningún componente ni hook llama a `fetch('/api/...')`, `XMLHttpRequest` ni `EventSource`. `index.ts` elige `tauriAdapter.ts` en Tauri y `httpAdapter.ts` en navegador; `bindings.ts` lo genera `tauri-specta` y no se edita a mano tras generarlo. El desarrollador lo arranca en `:5173`. Tú no ejecutas `npm run dev`, `npm run build`, `npm test` ni `vite preview`.

## Qué leer según la tarea

| Tarea | Empieza en |
|---|---|
| Cualquier edición de clips, textos o meta | `src/lib/projectDocument.ts`, luego `src/hooks/useProjectState.js` |
| Reproducción, seek, transiciones en preview | `src/lib/transitions.ts`, `src/lib/playbackClock.js`, `src/components/PreviewStage.jsx`, `src/components/VideoPreview.jsx` |
| Lienzo, drag de textos, PIP visual | `src/components/VideoPreview.jsx`, `src/components/preview/ClipMedia.jsx` |
| Inspector | `src/components/PropertiesPanel.jsx` |
| Shell, paneles, móvil | `src/components/EditorShell.jsx`, `src/hooks/useWorkspaceLayout.js`, `src/lib/workspaceLayout.ts` |
| Plantillas y temas | `src/lib/projectDefaults.js`, `src/lib/clipTemplates.js`, `src/lib/templateThemes.js`, `src/lib/badgeDrawers.js`, `src/lib/templateData.js`, `src/lib/customTemplates.js` |
| Export desde la UI | `src/lib/exportRequest.js`, `src/lib/exportSettings.ts`, `src/hooks/useExportJob.js` |
| YouTube en el cliente | `src/lib/youtubeImport.js`, `src/components/YouTubeImporter.jsx` |
| Ranking colaborativo | `src/lib/collaborativeRanking.js`, `src/lib/collaborativeProject.js`, `src/components/CollaborativeTopDialog.jsx` |
| Medios y restauración | `src/lib/mediaImport.js`, `src/lib/mediaStore.js`, `src/hooks/useProjectAutosave.js` |
| Carpetas arrastradas o seleccionadas | `src/lib/mediaDrop.js`, `src/components/VideoUploader.jsx` |

## Estado

`useProjectState` guarda dos mundos:

- Documento con un solo undo: `clips`, `transitions`, `meta`. Toda mutación pasa por `dispatchDocument` → `reduceProjectDocument`. Una acción nueva se añade en el reducer puro y después se expone en el hook.
- Fuera del undo: `files`, `activeClipId`, `selectedTextId`. El offset de reproducción vive en el store `playbackClock` (`getPlaybackClock`/`setPlaybackClock`): `PreviewStage`, `ClipTrim`, el transporte, la regla y el playhead se suscriben por separado para que `App.jsx` no se re-renderice en cada tick. `App.jsx` posee `isPlaying`, zoom, guías, atajos y `exportConfig`. El layout no entra al undo del documento.

Reglas:

- `transitions.length === clips.length - 1` después de añadir, borrar, duplicar, reordenar o dividir.
- No borres el último clip.
- El reducer recibe datos ya construidos. `nextId` se llama fuera.
- El primer archivo con duración crea el primer clip. Los siguientes entran al pool y el usuario los manda al timeline.
- Máximo 10 archivos, 1 GB cada uno. IndexedDB persiste hasta 200 MB por archivo. Por encima no hay waveform.
- La portada acepta carpetas y subcarpetas: filtra videos, ordena por ruta y nombre y rechaza el lote si supera el cupo. La lectura del drag-and-drop vive en `mediaDrop.js`.
- Al reordenar, conserva la transición solo entre clips que ya eran vecinos.
- Si Top Colaborativo está activo, los clips añadidos heredan la plantilla, el diseño del primer clip del Top y los valores predeterminados. Los puestos automáticos siguen el orden del timeline. `ranking/updated` aplica cada operación por lote como una acción del documento.
- `meta.templateId` recuerda la plantilla activa. Al añadir un clip, hereda su estructura, tema y layout. Los textos principales guardan `dataKey`/`dataLabel`; los contadores usan `autoRank`/`autoLabel` y se recalculan al añadir, borrar, duplicar, reordenar o dividir. Editar el contenido de un texto automático lo convierte en manual.

Clip de trabajo: `id`, `fileId`, `sourceStart`, `sourceEnd`, `speed`, `transform`, `crop`, `audio`, `pip`, `texts`, y cuando aplica `introEnd`, `templatePhase`, `videoLayout`, `collaborativeRating`. Texto: `id`, `text`, `x`, `y`, `size`, `font`, `color`, `align`, `startOffset`, `endOffset`, `animation`, más estilo de `DEFAULT_TEXT_STYLE`, `dataKey`/`dataLabel`/`autoRank`/`autoLabel`/`hidden` y `collaborativeField` opcional para el Top.

`meta.collaborativeRanking` guarda `participants`, `enabled` y las preferencias opcionales `title`, `rankOrder`, `filenameFormat`, `defaultArtist`. Los textos continúan siendo la fuente de canción/artista; no dupliques esos valores en otro estado. `syncCollaborativeDocument` resuelve título/puestos dentro del reducer para que preview, guardado y export coincidan. Los proyectos antiguos sin `rankOrder` mantienen puestos manuales. Reaplicar Top conserva contenidos y notas reconocibles, completa marcadores pendientes y restablece el diseño de la plantilla. Las notas nuevas empiezan vacías.

Velocidades permitidas: `0.25`, `0.5`, `0.75`, `1`, `1.5`, `2`, `3`.

## Interfaz

- Copy en español. Claves de datos en inglés.
- Tokens semánticos. Acción `accent`, señal `signal`, énfasis `flare`. Sin morado como color principal.
- Inter para UI, Space Grotesk solo en marca, JetBrains Mono para tiempos y cifras.
- Escritorio (`xl`+): rail fijo, paneles laterales y timeline redimensionables. Tablet (`md`–`xl`): rail fijo y overlays. Móvil: drawer y bottom sheet. Un solo overlay abierto.
- El inspector no tiene pestañas de navegación. Responde a la selección.
- Separadores con rol, límites y teclado. Iconos con `title` o `aria-label`. Foco con `.focus-ring`.
- Animación de UI con opacidad y transform, y con `prefers-reduced-motion`.
- Las dimensiones del workspace se validan en `workspaceLayout.ts` antes de persistirse.

`VideoPreview` controla la reproducción del editor y expone `seekTo` por ref. `MediaPreviewModal` reproduce un archivo original desde la biblioteca con controles nativos; abrirlo pausa el editor y suspende sus atajos. Esta selección vive fuera del undo en `App.jsx`. Los clips del timeline usan `@dnd-kit/sortable`. Los textos se arrastran con eventos de puntero, no con dnd-kit.

El inspector selecciona textos por su contenido y color (con flechas de desplazamiento cuando desborda), ofrece selector visual de fuentes en portal, `ColorField` unificado con paleta del tema activo, controles editoriales con steppers/resets rápidos (mayúsculas, espaciado, interlineado, ancho máximo, márgenes H/V, sombra/brillo, color de karaoke, animaciones de salida), botones *«Iniciar / Terminar en playhead»*, degradados de legibilidad (`scrimTop`/`scrimBottom`), barra de progreso, marco 16:9 y refuerzo de volumen hasta 200%. El lienzo incluye barra flotante de acciones y tirador de rotación desacoplados del recorte del video sobre el texto seleccionado; el timeline muestra carriles escalonados interactivos de textos y previsualización de transiciones. El rail izquierdo incluye `Medios` (con importación fija arriba y tarjetas compactas), `Texto` (presets, importador `.lrc`/`.srt` y capas reordenables), `Plantillas` (cierre `outro`/CTA, vuelta al tema Original y plantillas personalizadas) y `Lienzo` (ajustes globales del proyecto). `App.jsx` aplica los atajos NLE: `Supr`/`Backspace`, `I`/`O`, `Ctrl+D`, `M`, `[`/`]`, flechas para mover el texto seleccionado y `Shift+flechas` para saltos mayores.

## Cambios habituales

Nueva plantilla: objeto en `TEMPLATES` (`id`, `name`, `font`, `color`, `blur`, `blurEnabled`, `texts`). Si el primer clip y los siguientes muestran textos distintos, usa `clipSequence` y la lógica de `clipTemplates.js`. Si incluye notas de varios participantes, `collaborativeRanking: true`. Los textos principales que compartan estilo o conserven contenido al cambiar de plantilla llevan `dataKey`/`dataLabel`; los contadores automáticos añaden `autoRank` o `autoLabel`. Al aplicar una plantilla general no se abre ningún diálogo: el usuario edita directamente en el lienzo e inspector.

Nueva fuente: `FONT_OPTIONS` y `FONT_CSS` en `src/lib/fonts.ts`, import en `index.css`, y el par del servidor (TTF + `FONT_REGISTRY`). El id de fuente es estable.

Nueva animación de texto: entrada en `src/lib/textAnimations.ts` con estilo de preview y, si se exporta, las mismas expresiones FFmpeg en `server/lib/textAnimations.js` (y en `appendBadgeOverlayFilter` de `ffmpegPipeline.js`). Tipos actuales: `fade-in`, `slide-up`, `slide-left`, `slide-right`, `scale-in`, `pop`, `zoom-out`, `bounce`, `typewriter`, `karaoke`, y salidas `fade-out`, `slide-down`, `scale-out`.

Nueva preferencia de layout: función pura en `workspaceLayout.ts`, después el hook. No la guardes dentro del documento del proyecto.

Cambio de posición base del video: `MAIN_Y` en `CardTemplate.jsx`, `MAIN_VIDEO_Y` en `preview/ClipMedia.jsx` y `MAIN_Y` del pipeline. El servidor escala desde 1080×1920; no hardcodees otra resolución en el preview.

## Export e importación

`createExportFormData` traduce `fileId` → `fileIndex`, el array de transiciones → objeto `idA|idB`, y quita las imágenes de participantes del meta. Los PNG de ranking (escalados a resolución de exportación) viajan en `ratingOverlays` y los textos enriquecidos renderizados en `textBadgeOverlay.js` y `badgeDrawers.js` (badges procedurales `editorial`/`doodle`/`manga`/`cyber` con subtítulo opcional, badges clásicas, rotación, sombras, salto de línea, mayúsculas, espaciado, animaciones de salida o contorno animado) viajan en `textOverlays` con `overlayFileIndex`, `overlayAnchorX` y `overlayAnchorY` (mientras karaoke envía `karaokeBaseWidth` para centrar/alinear en FFmpeg). No cambies esos nombres de campo sin actualizar `server/lib/exportRequest.js`.

El export quita `collaborativeField`, `themeRole`, `dataKey`, `dataLabel`, `autoRank`, `autoLabel`, `copyGroupId`, `hidden`, `badgeStyle`, `badgeSubtitle` y `badgeSubtitlePosition` de los textos, así como `themeId`, `templateId`, `rankOrder` y las preferencias del editor de Top del meta. El servidor recibe textos concretos y el mismo contrato de overlays. Guardado JSON (`PROJECT_VERSION` 0.18, con `files[]` aditiva de `sourcePath`/`sourceUri`/`mediaFingerprint`) y autoguardado sí conservan los campos de plantilla, los campos vinculados, `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition`, `copyGroupId`, el tema y los colores de barra/marco.

YouTube en el cliente solo normaliza enlaces HTTPS de un video (`watch`, `youtu.be`, `shorts`, `embed`). Rechaza playlists, cuentas, directos y URLs con usuario, contraseña o puerto distinto de 443. La descarga ocurre en el servidor.

## No hagas

- No escribas, edites ni ejecutes tests. No abras el navegador ni uses Playwright, Puppeteer, Cypress o una herramienta equivalente. No levantes Vite. El desarrollador prueba la interfaz.
- No mutues `clips` fuera del reducer.
- No metas playback ni layout en el undo del documento.
- No dupliques el estado del proyecto dentro de `EditorShell`, `CanvasWorkspace` o `TimelineDock`.
- No introduzcas CSS modules, styled-components ni colores hex sueltos para acciones primarias.
- No subas el tope de 200 MB de IndexedDB para “guardar todo”: es el límite de memoria del navegador.
- No prometas paridad pixel a pixel del blur con FFmpeg.
