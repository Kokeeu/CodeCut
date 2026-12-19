# SiwoCut 9:16 — Guía de agentes

Editor vertical 9:16 (TikTok, Reels, Shorts) de escritorio y Android (FOSS) sobre Tauri v2, Rust y React + TypeScript estricto:

- `client/` — React 18 + Vite + Tailwind + TypeScript estricto (`allowJs: false`). Agente: `client/AGENTS.md`.
- `crates/` — workspace Rust (`codecut-core`, `codecut-engine-cli`, `codecut-engine-android`, `codecut-media-server`). Agente: `crates/AGENTS.md`.
- `src-tauri/` — shell Tauri v2 (comandos IPC finos, eventos `tauri-specta`, diálogos nativos, empaquetado de sidecars y fuentes TTF). Agente: `src-tauri/AGENTS.md`.

El producto visible está en español. Las claves de medios, proyecto, IPC y FFmpeg permanecen en inglés.

## Antes de editar

1. Lee el agente del árbol que vas a tocar. Si el cambio cruza el contrato compartido, lee los agentes implicados.
2. El código manda si esta guía y el código no coinciden. Corrige la guía en el mismo cambio.
3. Trabaja en el árbol dueño del comportamiento. No reescribas el otro lado para un cambio que cabe en uno.
4. La lógica de documento, layout, validación y grafo FFmpeg vive en funciones puras (`client/src/lib/` o `crates/codecut-core/`). Cámbiala ahí y después conéctala a React o a `src-tauri/src/commands/`.
5. No arranques procesos ni dejes archivos temporales o binarios fuera de los ignorados en `.gitignore`.

El desarrollador levanta el entorno (`tauri dev` junto con el servidor Vite en `:5173`). El agente no arranca `tauri dev`, `npm run dev`, `vite preview` ni `npm run build`.

## Quién hace qué

| Cambio | Agente |
|---|---|
| UI, estado del editor, preview, timeline, plantillas, autoguardado, layout | Cliente (`client/AGENTS.md`) |
| Export, grafo FFmpeg, validación, jobs, cola, motor CLI, media server | Rust (`crates/AGENTS.md`) |
| Comandos Tauri IPC, diálogos nativos, eventos, capabilities, sidecars | Tauri (`src-tauri/AGENTS.md`) |
| YouTube (URL, calidad, progreso, binario) | El lado que posee la regla; ambos si cambia el contrato |
| Forma de clips, transiciones, velocidad, animaciones, fuentes, blur, resolución o bitrate | Cliente y Rust en el mismo cambio |

## Contrato compartido

Estas parejas deben permanecer alineadas. Un valor nuevo en un solo lado rompe preview o export.

| Tema | Cliente (`client/src/`) | Motor Rust (`crates/`) |
|---|---|---|
| Velocidades y cadena `atempo` | `lib/speed.ts` | `codecut-core/src/model/speed.rs` |
| Expresiones FFmpeg de animación | `lib/textAnimations.ts` | `codecut-core/src/model/animation.rs`, `codecut-core/src/pipeline/text_graph.rs` |
| Tipos `xfade` | `lib/transitions.ts` | `codecut-core/src/model/transition.rs`, `codecut-core/src/pipeline/transitions.rs` |
| Resolución, fps, CRF, techos de bitrate, GPU | `lib/exportSettings.ts` | `codecut-core/src/model/export.rs`, `codecut-engine-cli/src/gpu.rs` |
| Color por clip y fondos | `lib/colorAdjustments.ts`, `ClipColorPanel.tsx`, `CanvasBackgroundControls.tsx`, `ClipMedia.tsx` | `codecut-core/src/model/clip.rs`, `codecut-core/src/model/export.rs`, `codecut-core/src/pipeline/clip_graph.rs`, `clip_cache.rs` |
| Brillo y saturación del fondo | `BG_BRIGHTNESS`, `BG_SATURATION` en `lib/projectDefaults.ts` | `codecut-core/src/constants.rs`, `codecut-core/src/pipeline/clip_graph.rs` |
| Fuentes | `FONT_OPTIONS` y `FONT_CSS` en `lib/fonts.ts`, `@font-face` en `index.css` | TTF en `assets/fonts/` (raíz) y `codecut-core/src/fonts.rs` |
| Cupo de medios y límites | 50 videos (+ hasta 20 clips en pista de audio), 120 clips, hasta 30 capas de imagen/360 overlays PNG (`15 MB` c/u), sin tope de 1 GB en escritorio; aviso SAF 2 GB en Android (`lib/mediaImport.ts`, `lib/audioTracks.ts`, `lib/imageLayers.ts`) | `codecut-core/src/constants.rs`, `codecut-core/src/validation.rs`, `src-tauri/src/commands/media.rs` |
| Pista de audio y `loudnorm` | `lib/audioTracks.ts`, `lib/audioTrackPlayer.ts`, `AudioPanel.tsx`, `AudioTrackLane.tsx` | `codecut-core/src/model/audio.rs`, `codecut-core/src/pipeline/audio_graph.rs`, `pipeline/loudness_cache.rs` |
| Capas de imagen y stickers | `lib/imageLayers.ts`, `lib/imageLayerOverlay.ts`, `ImageLayerInspector.tsx`, `VideoPreview.tsx` | `codecut-core/src/model/clip.rs`, `codecut-core/src/pipeline/image_graph.rs`, `OverlayKind::Image` |
| Alturas de YouTube | `720`, `1080`, `1440`, `2160` (`lib/youtubeImport.ts`) | `codecut-core/src/model/youtube.rs`, `codecut-engine-cli/src/youtube.rs` |
| Recorte de bordes (`crop`) | `lib/crop.ts` (`top`/`bottom`/`left`/`right` en %) | `codecut-core/src/model/clip.rs`, `codecut-core/src/pipeline/clip_graph.rs` |
| Posición base del video | `MAIN_Y` en `components/CardTemplate.tsx` y `MAIN_VIDEO_Y` en `components/preview/ClipMedia.tsx` (360 sobre 1080×1920; centrado en el hueco 16:9 cuando hay `crop`) | `MAIN_Y` en `codecut-core/src/constants.rs`, escalado desde `OUTPUT_W` / `OUTPUT_H` |

El editor guarda `fileId`. En Tauri la exportación resuelve cada video por `mediaId` (sin subir copias del archivo) y transfiere los overlays PNG por canal binario IPC; `fileIndex` y el objeto de transiciones con clave `` `${clipA}|${clipB}` `` siguen siendo el contrato del payload de export. Las transiciones del editor son un array (`transitions.length === clips.length - 1`).

Resoluciones de salida: `720`, `1080`, `1440`, `2160`, `2304`. FPS: `24`, `30`, `60`. Calidades: `medium`, `high`, `ultra`. El preset de TikTok es 1080×1920, 30 fps, calidad alta. `2304×4096` es el máximo 9:16 dentro del límite de 4096 px de la Content Posting API.

## Modelo que no se puede romper

El documento con undo vive en `useProjectState` y solo cambia por `reduceProjectDocument`:

`meta/replaced`, `meta/rank-order-updated`, `clip/first-added`, `clip/added`, `clip/deleted`, `clip/duplicated`, `clips/reordered`, `clip/updated`, `clip/trimmed`, `clips/crops-updated`, `clips/audio-normalize-updated`, `clip/color-updated`, `clips/color-applied-all`, `clip/rating-updated`, `ranking/updated`, `audio-clip/added`, `audio-clip/updated`, `audio-clip/trimmed`, `audio-clip/moved`, `audio-clip/deleted`, `image/added`, `image/updated`, `image/deleted`, `image/duplicated`, `images/reordered`, `image/copied-to-all`, `text/added`, `text/updated`, `texts/reordered`, `texts/style-applied`, `text/copied-to-all`, `texts/content-synced`, `texts/batch-updated`, `text/deleted`, `clip/split`, `transition/updated`, `transitions/all-updated`, `template/applied`, `theme/applied`, `document/replaced`.

Fuera del undo: archivos (registro nativo), reproducción, clip activo, texto, capa de imagen o clip de audio seleccionado, zoom del timeline, `exportConfig` y layout del workspace.

Invariantes:

- Siempre hay al menos un clip para poder borrar.
- Borrar, duplicar, reordenar o dividir mantiene una transición entre cada par de clips vecinos. Reordenar clips que no eran vecinos reinicia esa transición.
- El reducer no crea ids ni archivos. Quien despacha la acción prepara el clip.
- `PROJECT_VERSION` en `projectDefaults.ts` es la versión del documento (`0.23`, compatible con `0.17`–`0.22`). Los archivos y autoguardados pueden guardar `imageAssets` con imágenes repetidas referenciadas en `imageLayers[].src` mediante `inline:<índice>`. `lib/projectImages.ts` las expande antes de editar. La versión de producto del README es independiente.
- Un archivo de proyecto (`.siwocut`, o `.codecut`/`.json` legacy) no incluye los binarios de video. Revincula por `sourcePath` (o `sourceUri` en Android) sin copiar videos y ofrece *«Re-vincular archivo»* y *«Re-vincular carpeta…»* (`relink_media_folder`, desktop) si falta alguno.
- Guardado híbrido, autoguardado y caché: los proyectos gestionados se guardan en `app_data_dir/projects/<projectId>/` (`project.json`, `autosave.json`, `cover.jpg`, `assets/<assetId>` para avatares/PNGs de participantes) con índice atómico en `app_data_dir/projects-index.json` (`project_library.rs`), y además pueden guardarse/abrirse archivos ligeros `.siwocut` en cualquier ruta (`Ctrl+S` / `Ctrl+Shift+S`, asociados en el SO desktop vía `fileAssociations`, con asociación legada `.codecut` solo para apertura). Autoguardado ligero (sin `waveform` ni `filmstripBase64`) por proyecto (`projects/<projectId>/autosave.json`) y respaldo global `app_data_dir/autosave.json`. Las vistas cacheadas de medios (`waveform`, `thumbnail`, tiles del timeline) viven en `app_cache_dir/media-cache/` (`media_cache.rs`, tope LRU 256 MB). Preferencias de usuario (`custom-templates`, `custom-themes`, `workspace-layout`): nativas con escritura atómica en `app_data_dir/prefs/` (`commands/prefs.rs`) y migración única desde `localStorage`.
- **Invariante #1 de seguridad en disco:** `UserMediaPath` (videos originales del usuario) es solo lectura y nunca se borra. Solo `ManagedTempDir` (directorio único por job dentro de `temp_root`), `clip-cache/`, `media-cache/` y las carpetas de proyecto confinadas en `app_data_dir/projects/<projectId>/` (bajo borrado explícito `delete_library_project` con validación de ID ASCII) pueden eliminarse.

## Mapa

```
client/src/
  main.tsx                    arranque React
  App.tsx                     playback, atajos, ensamblaje
  hooks/useProjectState.ts    archivos + documento + undo
  hooks/useEditor.ts          duración, snap, tiempo global
  hooks/useWorkspaceLayout.ts layout persistido
  hooks/useExportJob.ts       job de export en la UI
  lib/backend/                BackendAdapter, tauriAdapter, bindings (tauri-specta)
  lib/prefsStorage.ts         puente e hidratación/migración de preferencias nativas
  lib/projectDocument.ts      reducer puro
  lib/projectDefaults.ts      defaults, plantillas, nextId
  lib/clipTemplates.ts        fases de plantilla por clip
  lib/templateData.ts         conservación de datos entre plantillas
  lib/badgeDrawers.ts         motor procedural Canvas 2D de badges (editorial, doodle, manga, cyber)
  lib/textBadgeOverlay.ts     caché LRU de preview y render PNG de textos/badges para export
  lib/audioTracks.ts          pista de audio independiente, intervalos audibles y envolvente de ducking
  lib/audioTrackPlayer.ts     reproductor Web Audio + AudioContext sincronizado con playbackClock
  lib/imageLayers.ts          normalización, ajuste proporcional y partición de capas de imagen
  lib/imageLayerOverlay.ts    render PNG 1:1 de capas de imagen (rotación, sombra y caché) para export
  lib/colorAdjustments.ts     presets y normalización de color por clip (ClipColor) y fondos (BackgroundSpec)
  lib/exportRequest.ts        payload de export (Tauri)
  components/                 shell, lienzo, timeline, inspector
crates/
  codecut-core/               núcleo puro: modelos serde/specta, validación, grafo FFmpeg, caché de clips base por hash, filtros HW, jobs, cola, servicio
  codecut-engine-cli/         motor desktop: spawn sin shell de ffmpeg/ffprobe/yt-dlp, GPU (incluyendo Linux VA-API), probe, waveform, thumbnails.rs, YouTube
  codecut-engine-android/     motor Android FOSS: libffmpeg.so/libffprobe.so en nativeLibraryDir, h264_mediacodec, perfil móvil y SAF/MediaStore (`content_uri.rs`)
  codecut-media-server/       micro-servidor 127.0.0.1:0 con token 256 bits, mediaId opaco, Range 206/416 y CORS WebView
src-tauri/
  src/commands/               comandos IPC finos (media, export, youtube, project, prefs)
  src/android_bridge.rs       puente móvil Tauri hacia `SiwoCutAndroidPlugin.kt` (solo `target_os = "android"`)
  src/events.rs               eventos tipados export-progress, youtube-progress y open-project-requested
  src/media_cache.rs          caché LRU confinada en app_cache_dir/media-cache/ (256 MB)
  src/project_library.rs      biblioteca local en app_data_dir/projects/ e índice projects-index.json
  src/state.rs                ensamblaje de AppState, colas, staging binario, rutas autorizadas, pending_open_project y MediaServer
  src/paths.rs                fuentes TTF empaquetadas, sidecars, temp_root, media-cache y write_file_atomic
  android/                    plantillas nativas Android (SiwoCutAndroidPlugin.kt, network_security_config.xml, proguard-rules.pro)
  tauri.android.conf.json     override Android (`minSdkVersion: 29`, `externalBin: []`)
scripts/
  fetch-binaries.mjs          descarga con SHA-256 fijado a src-tauri/binaries/ (el manifiesto incluido cubre escritorio)
  build-ffmpeg-android.sh     compilación cruzada ARM64 (API 29) de x264, FreeType, HarfBuzz y FFmpeg 7.1.1 hacia `libffmpeg.so`/`libffprobe.so`
  setup-android.mjs           sincroniza plugin Kotlin, red loopback, ProGuard, Gradle/Manifest, fuentes TTF y jniLibs en `src-tauri/gen/android/`
.github/workflows/
  ci.yml                      CI automático (typecheck/build Vite, cargo fmt, cargo clippy en Ubuntu/Windows y librerías Android)
  release.yml                 releases multiplataforma (`windows-latest`, `macos-latest`, `ubuntu-22.04`, `android-arm64`) con `SHA256SUMS.txt`
  android-apk.yml             workflow manual (`workflow_dispatch`) que compila y publica el APK ARM64 como Artifact
```

La especificación visual está en `DESIGN.md`. El shell separa regiones (`EditorShell`, `ToolRail`, `CanvasWorkspace`, `TimelineDock`, `PropertiesPanel`, `ResizeHandle`) de la edición. El inspector muestra texto si hay un texto seleccionado y clip en caso contrario.

Plantillas actuales en `TEMPLATES` (10): Opening Anime, Top Musical, Top Colaborativo, Descubre música, Cinema Estético, Letra y Estribillo, Versus 1 vs 1, Ficha y Veredicto, Hook y Dato y Reels Minimal (filtrables por categoría). Todas soportan secuencia `intro`/`main` + cierre `outro`/CTA opcional desde el panel de plantillas, aplicación *«Solo clip»*, cambio manual de fase, estilos de texto completos (`fontWeight`, `bgEnabled`, `bgPaddingX`/`bgPaddingY`, `bgBorderWidth`/`bgBorderColor`, `bgAccentBar`, `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition`, `gradientEnabled`/`gradientColor`, `strokeEnabled`, `shadowEnabled`/`shadowOffsetX`/`shadowOffsetY`, `uppercase`, `letterSpacing`, `lineHeight`, `maxWidth`, `autoFit`, `karaokeColor`, `karaokeBgEnabled`, `outAnimation`, 18 fuentes categorizadas con 17 TTF locales en `assets/fonts/` y respaldo CJK `Noto Sans JP`/`Noto Serif JP` en Canvas 2D), badges procedurales sincronizadas 1:1 entre preview y exportación (`badgeDrawers.ts` + `textBadgeOverlay.ts`, variantes `editorial`, `doodle`, `manga`, `cyber` y `classic`), animaciones con *ease-out* (`fade-in`, `slide-up`, `slide-left`, `slide-right`, `scale-in`, `pop`, `zoom-out`, `bounce`, `typewriter`, `karaoke` y salidas `fade-out`, `slide-down`, `scale-out`), 14 temas integrados + temas rápidos personalizados (`app_data_dir/prefs/custom-themes.json`) que sincronizan `style.badgeStyle`, fuentes de badge (`fonts.badge`/`fonts.badgeSubtitle`), sombras/glow, `progressBarColor` y `frameBorderColor`, y plantillas personalizadas guardables/renombrables/actualizables/importables (`customTemplates.ts`, `app_data_dir/prefs/custom-templates.json`) con herencia completa al añadir clips.

`meta.templateId` recuerda la plantilla activa. Al elegir una plantilla general se aplica directamente sobre los clips para editarla en el lienzo y el inspector (sin abrir un diálogo de tabla). Los clips añadidos heredan su estructura, tema y layout; los textos principales llevan `dataKey`/`dataLabel` y los contadores automáticos `autoRank`/`autoLabel`, que se recalculan al añadir, borrar, duplicar, reordenar o dividir. Editar el contenido de un texto automático lo convierte en manual. `lib/templateData.ts` conserva los datos reconocibles (canción, artista, título…) al cambiar de plantilla y descarta los marcadores de posición.

Top Colaborativo tiene un editor «Datos del Top»: título y participantes compartidos, formato de archivos, artista predeterminado, tabla por canción y pegado TSV. `collaborativeProject.ts` concentra autocompletado, campos vinculados y puestos dinámicos. Los textos guardan `collaborativeField` (`heading`, `position`, `song`, `artist`); el export elimina esa clave y las preferencias editoriales, enviando textos ya resueltos. Los proyectos anteriores se vinculan por las posiciones reconocibles de la plantilla, conservando contenido y puestos manuales.

Capas de cada clip (compuestas antes del `xfade` para que las transiciones afecten también a textos y overlays): recorte `crop` opcional de bordes negros, fondo según `BackgroundSpec` (`blur` con `gblur` + brillo/saturación, `solid` con `color=`, `gradient` estático `36x64` con `geq` + escalado `bilinear` o `cover` 9:16 con `transform` sin `frameBorder`), video principal con `ClipColor` (`eq` + `vignette`), `transform` y `frameBorder` opcional, PIP (con velocidad sincronizada, `borderRadius` por máscara alfa `alphamerge` y opacidad aplicada sobre borde+video), degradados de legibilidad (`scrimTop`/`scrimBottom`), barra de progreso del clip (`progressBar`), overlay PNG del ranking colaborativo a resolución nativa (si aplica), capas de imagen (`imageOverlays` PNG con opacidad, rotación, recorte ovalado/redondeado, sombra y entrada/salida animada), textos enriquecidos (badges, rotación, sombras, mayúsculas, espaciado, salto de línea, animaciones de salida o `scale-in`/`bounce` con contorno) renderizados como overlays PNG (`textOverlays`) y textos progresivos `drawtext` (`typewriter`/`karaoke` con `karaokeBaseWidth` y `karaokeColor`) vía `textfile=` con `enable=`. El audio soporta refuerzo hasta `200%` (`volume` `0..2`). La exportación ofrece aceleración por hardware opt-in (`hardwareAcceleration`) con detección en `health` y fallback automático a `libx264`.

## IPC Tauri

Export (cola de hasta 2 jobs concurrentes, staging binario por job en `ManagedTempDir`):

1. `begin_export_staging` → `{ stagingId }`.
2. `upload_export_overlay` — payload binario crudo (`tauri::ipc::Request`, `InvokeBody::Raw`) con cabeceras `x-staging-id`, `x-overlay-kind`, `x-overlay-index` en escritorio, o `InvokeBody::Json` (`{ stagingId, kind, index, dataBase64 }`) en Android WebView, con validación previa de firma PNG y cuota total por sesión (512 MB).
3. `start_export_command` — `{ stagingId, mediaIds, clips, transitions, meta, exportConfig }` → `{ jobId }`.
4. Evento tipado `export-progress` + consulta `get_export_job`.
5. En escritorio, `save_export` abre «Guardar como…» al recibir `ready`. En Android, `android_export.rs` guarda el MP4 en `Movies/SiwoCut/` vía `MediaStore` aunque la WebView esté suspendida. El cliente llama a `save_export` al obtener el ID y espera el resultado. `SiwoCutExportService` mantiene la CPU activa con la pantalla apagada y muestra el progreso. La cancelación usa `cancel_export` o `cancel_export_staging`.

YouTube (solo videos públicos individuales en escritorio; sin playlists, directos, cookies ni contenido protegido; runtime JS `deno` → `node` → `bun` → `qjs`):

1. `youtube_health`
2. `start_youtube_import` — `{ urls, maxHeight }` → `YoutubeJobDto[]`.
3. Evento tipado `youtube-progress` + consulta `get_youtube_job`.
4. `get_youtube_output` (registra el video descargado en `MediaRegistry` devolviendo `mediaId`, `sourcePath` y URL de rango local).
5. `cancel_youtube_import`.

## Reglas de trabajo

- TypeScript estricto en todo el cliente (`allowJs: false`, `strict: true`, prohibido `any` sin justificación). Sin PropTypes. Todo acceso de red/IPC del cliente pasa por `client/src/lib/backend/` (`BackendAdapter`); ningún componente ni hook usa `fetch`, `XMLHttpRequest`, `EventSource` ni `invoke` fuera de ahí.
- En Rust, prohibido `.unwrap()`, `.expect()` y `panic!()` en producción (`deny` en workspace).
- Tailwind con tokens de `tailwind.config.js` y variables de `index.css`. Interfaz en Inter, marca en Space Grotesk, valores técnicos en JetBrains Mono.
- Color de acción: `accent`. Estado y foco: `signal`. Énfasis editorial o destructivo: `flare`. El morado no es color primario.
- Movimiento con opacidad y transform, respetando `prefers-reduced-motion`.
- Componentes funcionales. `useCallback` en handlers que cruzan componentes. `useMemo` para estado derivado. `VideoPreview` sigue siendo `forwardRef` por `seekTo`.
- Sin comentarios de narración. Un comentario solo fija un invariante que el código no muestra.
- FFmpeg, ffprobe y yt-dlp se ejecutan sin shell con lista explícita de argumentos.
- No subas `node_modules/`, `dist/`, `target/`, `src-tauri/binaries/`, `src-tauri/gen/` ni videos de prueba.
- Copy nueva de la interfaz en español, con `aria-label` o `title` en controles de icono.

## Pruebas

El desarrollador prueba. El agente no escribe tests, no los modifica y no los ejecuta: ni `npm test`, ni `npm run test:unit`, ni `node --test`, ni `cargo test`, ni archivos `*.test.js` o `*.test.mjs`.

Tampoco abre un navegador ni lanza automatización para comprobar el cambio. Eso incluye Playwright, Puppeteer, Cypress, Selenium y cualquier herramienta equivalente, además de `npm run dev`, `npm start`, `vite preview` y `tauri dev`. Esas instancias ocupan puertos y se quedan abiertas. Entrega el cambio y describe qué debe mirar el desarrollador.

## Atajos del editor

`Espacio` play/pausa. `Ctrl+S` guarda el proyecto actual en la biblioteca o en el archivo autorizado. `Ctrl+Shift+S` permite guardar como `.siwocut`. `S` divide el clip activo. `Ctrl+Z` deshace y `Ctrl+Y` o `Ctrl+Shift+Z` rehace el documento completo. `←` `→` avanzan un frame en pausa; con `Shift` saltan 10 frames. `[` `]` van al clip anterior/siguiente. `J` `K` `L` hacen shuttle. `Supr`/`Backspace` borra el texto, la capa de imagen o el clip de audio seleccionado, o pide confirmación para el clip activo. `Ctrl+D` duplica el texto, la capa de imagen o el clip. `I`/`O` marcan inicio/fin del clip en el cabezal. `M` silencia el clip activo. Con un texto o capa de imagen seleccionados, las flechas lo mueven 2 px y `Shift+flechas` 20 px. `?` abre la ayuda.

`Alt + rueda` (Windows) / `Option ⌥ + rueda` (Mac) cambia el zoom horizontal sobre el panel del timeline: arriba amplía, abajo reduce. Usa el mismo estado y límites que el slider y conserva la posición bajo el cursor hasta donde permite el scroll.

## Problemas conocidos

- El blur del preview (CSS) no es idéntico al `gblur` del export, y `brightness` combina aditivo FFmpeg (`eq=brightness`) frente a multiplicativo CSS (`brightness(1 + b)`). Contraste y saturación sí coinciden directamente.
- El karaoke es por palabra, sin tiempos por sílaba.
- En Android la caché SAF mantiene un presupuesto de 2 GB (`DEFAULT_SAF_CACHE_MAX_BYTES`) con evicción LRU de copias temporales si se supera en la sesión.

## Historial breve

De v0.1 (un clip) a v0.13 (shell editorial, inspector contextual, layout persistido, UI en español), v0.14 (importación YouTube por lote hasta 4K) y v0.18 (migración completa a Tauri v2 + workspace Rust + TypeScript estricto en el cliente) y v0.19 (pista de audio + `loudnorm`, capas de imagen, color por clip y fondos, guardado híbrido `.codecut` y retirada del modo navegador). Tras v0.19 el producto pasa a llamarse SiwoCut (identificador `com.siwocut.editor` con migración de datos de escritorio, guardado `.siwocut` y apertura legada `.codecut`); los crates Rust conservan sus nombres internos `codecut-*`. El [README](README.md) reúne las descargas. Consulta la [guía de uso](docs/USO.md), el [historial](CHANGELOG.md) y la [especificación visual](DESIGN.md).
