# Agente del cliente

Eres el agente del editor React de SiwoCut. Tu árbol es `client/`. La guía de la raíz (`../AGENTS.md`) fija el contrato compartido con el motor Rust (`crates/`) y el shell Tauri (`src-tauri/`). `DESIGN.md` fija la apariencia.

## Alcance

Sí editas: componentes, hooks, librerías puras, estilos, preview, timeline, inspector, plantillas, autoguardado, importación de medios, la pantalla de YouTube y el armado del payload de export.

No editas `crates/` ni `src-tauri/` salvo que el cambio altere un contrato de `../AGENTS.md`. En ese caso actualizas ambos lados en el mismo cambio. No muevas lógica de FFmpeg al cliente ni lógica de documento al motor Rust.

El cliente es ESM (`"type": "module"`) en TypeScript estricto (`allowJs: false`, `strict: true`, `npm run typecheck`, prohibido `any` sin justificación). Todo acceso IPC pasa por `backend` (`src/lib/backend/index.ts` → `tauriAdapter.ts`): ningún componente ni hook llama a `fetch`, `XMLHttpRequest`, `EventSource` ni `invoke`. `bindings.ts` lo genera `tauri-specta` y no se edita a mano tras generarlo. El desarrollador levanta el entorno. Tú no ejecutas `npm run dev`, `npm run build`, `npm test`, `vite preview` ni `tauri dev`.

## Qué leer según la tarea

| Tarea | Empieza en |
|---|---|
| Cualquier edición de clips, textos o meta | `src/lib/projectDocument.ts`, luego `src/hooks/useProjectState.ts` |
| Reproducción, seek, transiciones en preview | `src/lib/transitions.ts`, `src/lib/playbackClock.ts`, `src/components/PreviewStage.tsx`, `src/components/VideoPreview.tsx` |
| Lienzo, drag de textos, PIP visual | `src/components/VideoPreview.tsx`, `src/components/preview/ClipMedia.tsx` |
| Inspector | `src/components/PropertiesPanel.tsx`, `src/components/ImageLayerInspector.tsx`, `src/components/ClipColorPanel.tsx`, `src/components/CanvasBackgroundControls.tsx` |
| Shell, paneles, móvil | `src/components/EditorShell.tsx`, `src/hooks/useWorkspaceLayout.ts`, `src/lib/workspaceLayout.ts` |
| Plantillas y temas | `src/lib/projectDefaults.ts`, `src/lib/clipTemplates.ts`, `src/lib/templateThemes.ts`, `src/lib/badgeDrawers.ts`, `src/lib/templateData.ts`, `src/lib/customTemplates.ts` |
| Export desde la UI | `src/lib/exportRequest.ts`, `src/lib/exportSettings.ts`, `src/hooks/useExportJob.ts` |
| YouTube en el cliente | `src/lib/youtubeImport.ts`, `src/components/YouTubeImporter.tsx` |
| Ranking colaborativo | `src/lib/collaborativeRanking.ts`, `src/lib/collaborativeProject.ts`, `src/components/CollaborativeTopDialog.tsx` |
| Medios, biblioteca y restauración | `src/lib/mediaImport.ts`, `src/hooks/useProjectAutosave.ts`, `src/components/ProjectsModal.tsx`, `src/components/ProjectForms.tsx`, `src/components/ProjectDialog.tsx`, `src/components/ProjectIO.tsx` |
| Preferencias persistidas | `src/lib/prefsStorage.ts`, `src/lib/customTemplates.ts`, `src/lib/templateThemes.ts`, `src/hooks/useWorkspaceLayout.ts` |
| Carpetas o archivos nativos | `src/lib/backend/tauriAdapter.ts`, `src/components/VideoUploader.tsx` |

## Estado

`useProjectState` guarda dos mundos:

- Documento con un solo undo: `clips`, `audioTrack`, `transitions`, `meta`. Toda mutación pasa por `dispatchDocument` → `reduceProjectDocument`. Una acción nueva se añade en el reducer puro y después se expone en el hook.
- Fuera del undo: `files`, `activeClipId`, `selectedTextId`, `selectedImageId`, `selectedAudioClipId`, `projectSession` (`currentProjectId`, `currentProjectName`, `currentProjectPath`, `storageKind`, `isDirty`, `lastSavedAt`). El offset de reproducción vive en el store `playbackClock` (`getPlaybackClock`/`setPlaybackClock`): `PreviewStage`, `ClipTrim`, `audioTrackPlayer`, el transporte, la regla y el playhead se suscriben por separado para que `App.tsx` no se re-renderice en cada tick. `App.tsx` posee `isPlaying`, zoom, guías, atajos (`Ctrl+S` / `Ctrl+Shift+S` incluidos), `exportConfig` y la guardia de salida/cambio cuando `isDirty`. El layout no entra al undo del documento.

Reglas:

- `transitions.length === clips.length - 1` después de añadir, borrar, duplicar, reordenar o dividir.
- No borres el último clip.
- El reducer recibe datos ya construidos. `nextId` se llama fuera.
- El primer archivo con duración crea el primer clip. Los siguientes entran al pool y el usuario los manda al timeline.
- Máximo 50 archivos de video y 120 clips. En escritorio se leen directo desde disco sin tope artificial de 1 GB; en Android la caché SAF tiene presupuesto de 2 GB con aviso suave en UI desde 1.5 GB.
- La portada acepta selección nativa múltiple, selección de carpeta y arrastre nativo de carpetas/archivos en escritorio (`onNativeDrop` → `scan_folder_videos`). La extracción de waveform ocurre siempre en Rust en streaming (`extract_waveform`).
- Al reordenar, conserva la transición solo entre clips que ya eran vecinos.
- Si Top Colaborativo está activo, los clips añadidos heredan la plantilla, el diseño del primer clip del Top y los valores predeterminados. Los puestos automáticos siguen el orden del timeline. `ranking/updated` aplica cada operación por lote como una acción del documento.
- `meta.templateId` recuerda la plantilla activa. Al añadir un clip, hereda su estructura, tema y layout. Los textos principales guardan `dataKey`/`dataLabel`; los contadores usan `autoRank`/`autoLabel` y se recalculan al añadir, borrar, duplicar, reordenar o dividir. Editar el contenido de un texto automático lo convierte en manual.

Clip de trabajo: `id`, `fileId`, `sourceStart`, `sourceEnd`, `speed`, `transform`, `crop`, `color` (`brightness`, `contrast`, `saturation`, `vignette`, `preset`), `audio`, `pip`, `texts`, `imageLayers`, y cuando aplica `introEnd`, `templatePhase`, `videoLayout`, `collaborativeRating`. Texto: `id`, `text`, `x`, `y`, `size`, `font`, `color`, `align`, `startOffset`, `endOffset`, `animation`, más estilo de `DEFAULT_TEXT_STYLE`, `dataKey`/`dataLabel`/`autoRank`/`autoLabel`/`hidden` y `collaborativeField` opcional para el Top. Capa de imagen: `id`, `assetId`, `dataUrl`, `name`, `x`, `y`, `width`, `height`, `rotation`, `opacity`, `borderRadius`, `blendMode`, `shadowEnabled`, `startOffset`, `endOffset`, `animation`, `outAnimation`. Meta incluye `background` (`blur` | `solid` | `gradient` | `cover`).

`meta.collaborativeRanking` guarda `participants`, `enabled` y las preferencias opcionales `title`, `rankOrder`, `filenameFormat`, `defaultArtist`. Los textos continúan siendo la fuente de canción/artista; no dupliques esos valores en otro estado. `syncCollaborativeDocument` resuelve título/puestos dentro del reducer para que preview, guardado y export coincidan. Los proyectos antiguos sin `rankOrder` mantienen puestos manuales. Reaplicar Top conserva contenidos y notas reconocibles, completa marcadores pendientes y restablece el diseño de la plantilla. Las notas nuevas empiezan vacías.

Velocidades permitidas: `0.25`, `0.5`, `0.75`, `1`, `1.5`, `2`, `3`.

## Interfaz

- Copy en español. Claves de datos en inglés.
- Tokens semánticos. Acción `accent`, señal `signal`, énfasis `flare`. Sin morado como color principal.
- Inter para la interfaz, Space Grotesk para marca y título de inicio, JetBrains Mono para tiempos, cifras y marcas ASCII. Los signos decorativos se mantienen fuera de la composición exportada.
- Escritorio (`xl`+) con columna de herramientas de 72 px, paneles y línea de tiempo redimensionables. En tablet (`md`–`xl`) los paneles son superpuestos.
- Móvil (menos de 768 px) con altura `100dvh` y áreas seguras. La cabecera muestra menú, nombre del proyecto, contador global y Exportar. Exportar abre la hoja de resolución, fps y calidad. El usuario confirma con Iniciar exportación. El lienzo incluye pantalla completa. El transporte tiene reproducción centrada y zoom con botones y deslizador como alternativa a la pinza. La línea de tiempo conserva el cabezal fijo en el centro. `MobileToolDock` incluye Más y acciones según la selección. `ProjectMenuSheet` reúne las operaciones de proyecto. Las bibliotecas usan el panel lateral y el inspector usa una hoja inferior con Ampliar y Reducir. Audio y Superponer tienen acceso directo. Un solo panel superpuesto abierto.
- Capacidades por plataforma (`backend.capabilities` con `platform`, `youtubeEnabled`, `folderImportEnabled`, `dragDropEnabled` y `keyboardShortcutsEnabled`). En Android se ocultan YouTube, selección de carpeta, drag-and-drop de escritorio y atajos `?`. El export prioriza `hardwareAcceleration` (`h264_mediacodec`) y guarda en `Movies/SiwoCut/`. En móvil, `textBadgeOverlay.ts` y `timelineThumbnails.ts` aplican techos LRU reducidos y los videos usan `playsInline`.
- En móvil, `useMobileTimeline` distingue desplazamiento, pinza, pulsación larga (460 ms) y recorte. El segundo dedo descarta cualquier edición provisional. El reloj controla el desplazamiento horizontal y la barra global. `lib/mobileTimeline.ts` distribuye las capas de texto e imagen por tiempo y calcula los límites del recorte. `mobileTimelinePercent` se guarda en las preferencias de layout, independiente de la altura de escritorio.
- `TimelineTools` reúne zoom, recorte por fotograma, gestión de pistas y marcas. `lib/timelineTools.ts` calcula el ajuste magnético, las filas de audio, el recorte sincronizado y los golpes estimados. Las marcas se expresan en segundos globales. `workspace-layout.timelines` guarda marcas, imán, visibilidad y bloqueo por proyecto en el dispositivo, fuera del documento y de la exportación. La visibilidad y el bloqueo solo se aplican a la edición en la línea de tiempo.
- Los pasos de fotograma usan el tiempo global y los fps de salida. El recorte por fotograma convierte el paso a tiempo del material según la velocidad. `useMobileTimeline` cancela la inercia al comenzar otro gesto y respeta `prefers-reduced-motion`.
- El inspector no tiene pestañas de navegación. Responde a la selección.
- El inicio y Mis proyectos comparten `ProjectBrowser`. Los botones de guardado abren `SaveProjectDialog`. Ctrl+S y Ctrl+Mayús+S mantienen el guardado directo. Al cancelar el selector de destino, el nombre provisional del formulario queda fuera del documento.
- Separadores con rol, límites y teclado. Iconos con `title` o `aria-label`. Foco con `.focus-ring`.
- Animación de UI con opacidad y transform, y con `prefers-reduced-motion`.
- Las dimensiones del workspace se validan en `workspaceLayout.ts` antes de persistirse.

`VideoPreview` controla la reproducción del editor y expone `seekTo` por ref. `MediaPreviewModal` reproduce un archivo original desde la biblioteca con controles nativos; abrirlo pausa el editor y suspende sus atajos. Esta selección vive fuera del undo en `App.tsx`. Los clips del timeline usan `@dnd-kit/sortable`. Los textos se arrastran con eventos de puntero, no con dnd-kit.

El inspector selecciona textos por su contenido y color (con flechas de desplazamiento cuando desborda), ofrece selector visual de fuentes en portal, `ColorField` unificado con paleta del tema activo, controles editoriales con steppers/resets rápidos (mayúsculas, espaciado, interlineado, ancho máximo, márgenes H/V, sombra/brillo, color de karaoke, animaciones de salida), botones *«Iniciar / Terminar en playhead»*, degradados de legibilidad (`scrimTop`/`scrimBottom`), barra de progreso, marco 16:9 y refuerzo de volumen hasta 200%. El lienzo incluye barra flotante de acciones y tirador de rotación desacoplados del recorte del video sobre el texto seleccionado; el timeline muestra carriles escalonados interactivos de textos y previsualización de transiciones. El rail izquierdo incluye `Medios` (con importación fija arriba y tarjetas compactas), `Texto` (presets, importador `.lrc`/`.srt` y capas reordenables), `Imágenes` (stickers/portadas/logos PNG/JPEG/WebP con galería de proyecto y pilas de capas), `Plantillas` (cierre `outro`/CTA, vuelta al tema Original y plantillas personalizadas) y `Lienzo` (ajustes globales del proyecto). La pista de audio admite música, efectos y voz con ducking y fundidos. Se importa desde Medios, la pista de audio o el botón Audio de móvil. `App.tsx` aplica los atajos NLE: `Supr`/`Backspace`, `I`/`O`, `Ctrl+D`, `M`, `[`/`]`, flechas para mover el texto o capa de imagen seleccionado y `Shift+flechas` para saltos mayores.

## Cambios habituales

Nueva plantilla: objeto en `TEMPLATES` (`id`, `name`, `font`, `color`, `blur`, `blurEnabled`, `texts`). Si el primer clip y los siguientes muestran textos distintos, usa `clipSequence` y la lógica de `clipTemplates.ts`. Si incluye notas de varios participantes, `collaborativeRanking: true`. Los textos principales que compartan estilo o conserven contenido al cambiar de plantilla llevan `dataKey`/`dataLabel`; los contadores automáticos añaden `autoRank` o `autoLabel`. Al aplicar una plantilla general no se abre ningún diálogo: el usuario edita directamente en el lienzo e inspector.

Nueva fuente: `FONT_OPTIONS` y `FONT_CSS` en `src/lib/fonts.ts`, `@font-face` en `index.css`, TTF en `assets/fonts/` (raíz) y registro en `crates/codecut-core/src/fonts.rs`. El id de fuente es estable.

Nueva animación de texto: entrada en `src/lib/textAnimations.ts` con estilo de preview y, si se exporta, las mismas expresiones FFmpeg en `crates/codecut-core/src/model/animation.rs` y `crates/codecut-core/src/pipeline/text_graph.rs`. Tipos actuales: `fade-in`, `slide-up`, `slide-left`, `slide-right`, `scale-in`, `pop`, `zoom-out`, `bounce`, `typewriter`, `karaoke`, y salidas `fade-out`, `slide-down`, `scale-out`.

Nueva preferencia de layout: función pura en `workspaceLayout.ts`, después el hook. No la guardes dentro del documento del proyecto.

Cambio de posición base del video: `MAIN_Y` en `CardTemplate.tsx`, `MAIN_VIDEO_Y` en `preview/ClipMedia.tsx` y `MAIN_Y` en `crates/codecut-core/src/constants.rs`. El pipeline escala desde 1080×1920; no hardcodees otra resolución en el preview.

## Export e importación

En Android, `useExportJob` llama a `saveExport` al recibir el ID. La promesa espera el resultado del guardado nativo incluso si se suspende la WebView. El evento `ready` solo actualiza el diálogo a «Guardando video…». En escritorio `ready` inicia el diálogo nativo de guardado.

En Android, al exportar con ancho de 2160 o 2304 px, `App` desmonta la vista previa y pausa la generación de miniaturas mientras el diálogo está activo. `ExportButton` prepara en serie los PNG de ranking, capas y texto para reducir el pico de memoria.

`createTauriExportPayload` traduce `fileId` → `mediaIds` (`fileIndex` en cada clip), el array de transiciones → objeto `idA|idB`, y quita las imágenes de participantes del meta. Los PNG de ranking (escalados a resolución de exportación) viajan en `ratingOverlays`, las capas de imagen renderizadas en `imageLayerOverlay.ts` viajan en `imageOverlays` y los textos enriquecidos renderizados en `textBadgeOverlay.ts` y `badgeDrawers.ts` (badges procedurales `editorial`/`doodle`/`manga`/`cyber` con subtítulo opcional, badges clásicas, rotación, sombras, salto de línea, mayúsculas, espaciado, animaciones de salida o contorno animado) viajan en `textOverlays` con `overlayFileIndex`, `overlayAnchorX` y `overlayAnchorY` (mientras karaoke envía `karaokeBaseWidth` para centrar/alinear en FFmpeg). No cambies esos nombres de campo sin actualizar `crates/codecut-core/src/model/` y `validation.rs`.

El export quita `collaborativeField`, `themeRole`, `dataKey`, `dataLabel`, `autoRank`, `autoLabel`, `copyGroupId`, `hidden`, `badgeStyle`, `badgeSubtitle` y `badgeSubtitlePosition` de los textos, así como `themeId`, `templateId`, `rankOrder` y las preferencias del editor de Top del meta. El motor Rust recibe textos concretos, capas de imagen `imageLayers`, `audioTrack` (`fileIndex`, `timelineStart`, `sourceStart`, `sourceEnd`, `volume`, `fadeIn`, `fadeOut`, `loopEnabled`, `duckingEnabled`, `duckingAmount`), `audio.normalize` por clip y el mismo contrato de overlays. Guardado del proyecto (`PROJECT_VERSION` 0.23, compatible con `0.17`–`0.22`, en biblioteca local `app_data_dir/projects/` o archivo ligero `.siwocut` (apertura legada `.codecut`), con pool completo `files[]`, pista `audioTrack`, `clip.color`, `meta.background`, enlace por `clip.fileId` / `pip.fileId` más respaldo `fileName` para `0.17`/`0.18`, `exportConfig` y metadatos `projectId`/`name`/`createdAt`/`updatedAt`) y autoguardado ligero por proyecto (`autosave.json`, sin `waveform` ni `filmstripBase64`) conservan los campos de plantilla, los campos vinculados, badges, tema, capas de imagen y colores de barra/marco; en biblioteca, los avatares PNG/JPEG de participantes y las capas de imagen (`assets/img-<assetId>.img`) se externalizan en `assets/<assetId>` mediante `save_project_asset` (en `.siwocut` y en las copias automáticas, `lib/projectImages.ts` guarda una sola copia de cada imagen repetida en `imageAssets` y expande `inline:<índice>` al abrir); `waveform`, `thumbnail` y tiles de `timelineThumbnails.ts` se cachean en `app_cache_dir/media-cache/`, y `PendingFilesBanner` ofrece re-vinculación individual y por carpeta (`relink_media_folder` en escritorio).

YouTube en el cliente solo normaliza enlaces HTTPS de un video (`watch`, `youtu.be`, `shorts`, `embed`). Rechaza playlists, cuentas, directos y URLs con usuario, contraseña o puerto distinto de 443. La descarga ocurre en `codecut-engine-cli` vía IPC.

## No hagas

- No escribas, edites ni ejecutes tests. No abras el navegador ni uses Playwright, Puppeteer, Cypress o una herramienta equivalente. No levantes Vite. El desarrollador prueba la interfaz.
- No mutues `clips` fuera del reducer.
- No metas playback ni layout en el undo del documento.
- No dupliques el estado del proyecto dentro de `EditorShell`, `CanvasWorkspace` o `TimelineDock`.
- No introduzcas CSS modules, styled-components ni colores hex sueltos para acciones primarias.
- No prometas paridad pixel a pixel del blur con FFmpeg.
