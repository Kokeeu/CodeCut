# Plan Maestro de Evolución: Codecut 9:16 (v0.19 → v1.0)

> **Estado general:** `Planificación aprobada — pendiente inicio de Fase 0`  
> **Punto de partida:** `v0.18.1` (`PROJECT_VERSION 0.18`, migración Rust + Tauri v2 + TypeScript estricto + Android FOSS completada; plan histórico archivado en [`docs/PLAN_MIGRACION_RUST_TAURI.md`](docs/PLAN_MIGRACION_RUST_TAURI.md))  
> **Stack consolidado:** Cargo Workspace en Rust (`codecut-core`, `codecut-engine-cli`, `codecut-engine-android`, `codecut-media-server`) + Tauri v2 + React 18 / TypeScript estricto (`allowJs: false`, `tauri-specta`)  
> **Plataformas objetivo:** Windows, macOS, Linux y Android ARM64 (uso personal / FOSS GPLv3)  
> **Nota para agentes implementadores:** antes de editar cualquier archivo, lee la **Sección 4 (Invariantes)** y la **Sección 9 (Protocolo para el agente implementador)**.

---

## Decisiones abiertas antes de iniciar cada bloque

Confirmar y marcar antes de arrancar la fase correspondiente:

- [x] **Retiro de modo navegador (`httpAdapter.ts` + IndexedDB `mediaStore.ts`):** app 100 % nativa Tauri; si más adelante se implementa `codecut-server` LAN (ADR-005), se acopla como modo explícito sobre Tauri sin revivir uploads de navegador. *(Decidido 2026-12-16).*
- [x] **Modelo de guardado de proyectos (Opción C híbrida, sin `.codecut.zip`):** biblioteca local gestionada en `app_data_dir/projects/` + guardado/apertura `.codecut` ligero en cualquier ruta (`Ctrl+S` / `Ctrl+Shift+S`) + re-vinculación por carpeta, sin duplicar videos. *(Decidido 2026-12-16).*
- [x] **Nuevos límites de medios:** `50` archivos de video, `120` clips, sin tope artificial de `1 GB` en escritorio (con aviso suave en Android por presupuesto SAF) y lote de YouTube mantenido en `10` URLs. *(Decidido 2026-12-16).*
- [x] **Alcance del Bloque 3 (Edición visual):** capas de imagen/stickers/portadas/logos + ajustes de color por clip y fondos alternativos al blur (`solid`, `gradient`, `cover`). *(Decidido 2026-12-16).*
- [x] **Asociación de extensión `.codecut` en el SO (Fase 2):** asociar `.codecut` en instaladores desktop (`tauri.conf.json`) para abrir proyectos con doble clic (manteniendo lectura de `.json` legacy). *(Decidido 2026-12-16).*
- [x] **Extras de exportación opcionales (Fase 3 / Bloque 2):** Fase 3 enfocada al 100 % en **pista de audio independiente + normalización `loudnorm`**; sub-fase opcional 3.B diferida para después:
  - [ ] Extraer portada/miniatura PNG desde el playhead
  - [ ] Estimación de peso del MP4 antes de exportar
  - [ ] Exportar clips por separado en lote
  - [ ] Soporte de H.265 / HEVC
  - [ ] Exportar solo audio (M4A / MP3)

---

## 1. Objetivos y alcance de esta etapa

Con la migración nativa cerrada en `v0.18.1`, esta etapa elimina los restos de la arquitectura web anterior y aprovecha el motor Rust + disco local para subir el nivel del editor en tres bloques:

1. **Bloque 1 — Limpieza post-migración, límites ampliados y guardado nativo híbrido (Fases 0–2):**
   - Retirar `httpAdapter.ts`, IndexedDB (`mediaStore.ts`) y ramas de fallback de navegador.
   - Migrar preferencias/plantillas/temas personalizados de `localStorage` a `app_data_dir/prefs/`.
   - Ampliar cupos heredados (`10` → `50` archivos, `60` → `120` clips, sin tope artificial de `1 GB` en escritorio).
   - Separar la caché de `waveform` y `filmstrip` en `app_cache_dir/media-cache/` (fuera del JSON de autosave).
   - Implantar el modelo híbrido de proyectos: biblioteca local (`app_data_dir/projects/<id>/`) + archivos `.codecut` en disco con `Ctrl+S`/`Ctrl+Shift+S`, escritura atómica, enlace por `fileId`, proyectos recientes y **Re-vincular carpeta**.
2. **Bloque 2 — Audio independiente y normalización (Fase 3):**
   - Pista global de audio (música de fondo / SFX / voz en off) sincronizada en preview y mezclada en FFmpeg con volumen, recorte, *fade*, bucle y *ducking* automático.
   - Normalización de volumen por clip (`loudnorm` hacia `-14 LUFS`, ideal para Tops con fuentes dispares).
3. **Bloque 3 — Capas visuales, color y fondos (Fases 4–5):**
   - Capas de imagen / stickers / logos / portadas con transformaciones, opacidad, radio de borde, sombra y animaciones de entrada/salida.
   - Ajustes de color por clip (brillo, contraste, saturación, viñeta y presets rápidos) y fondos alternativos al blur (`solid`, `gradient`, `cover`).

### Qué queda fuera de alcance por ahora (backlog futuro)
- `codecut-server` (offload LAN Axum, ADR-005), proxies ligeros automáticos para códecs pesados, fuentes `.ttf`/`.otf` externas del usuario, karaoke *tap-to-sync* / transcripción offline (`whisper.cpp`), keyframes/Ken Burns, auto-actualizador (`tauri-plugin-updater`) y paquetes `.codecut.zip` autocontenidos con video.

---

## 2. Decisiones arquitectónicas nuevas (ADRs a crear)

Continúan la serie iniciada en `docs/adr/ADR-001`..`ADR-007`:

| ID | Decisión | Motivo principal | Alternativa descartada |
|---|---|---|---|
| **ADR-008** | **Cliente 100 % nativo Tauri (retiro de `httpAdapter` e IndexedDB)** | `server/` Node.js ya no existe; mantener ramas de navegador duplica código, confunde errores y frena el guardado nativo. | Conservar `httpAdapter.ts` y `mediaStore.ts` como código muerto. |
| **ADR-009** | **Persistencia híbrida de proyectos (`PROJECT_VERSION 0.19`) + caché de medios en disco** | Une la comodidad de biblioteca gestionada (CapCut, vital en Android) con el control de archivos `.codecut` + `Ctrl+S` (Premiere) sin copiar videos; sacar `waveform`/`filmstrip` del autosave elimina serializaciones pesadas cada 2 s. | Guardar todo en un solo `autosave.json` monolítico o empaquetar videos en `.zip`. |
| **ADR-010** | **Pista de audio global + normalización `loudnorm` (`PROJECT_VERSION 0.20`)** | Permite música de fondo/SFX independiente de los cortes de video y nivela el volumen entre canciones de distintos orígenes en Tops. | Forzar al usuario a mezclar audio fuera de Codecut o normalizar solo con picos simples. |
| **ADR-011** | **Capas de imagen, color por clip y modos de fondo (`PROJECT_VERSION 0.21`)** | Amplía el lenguaje visual del editor manteniendo el mismo modelo espacial 1080×1920, paridad preview ↔ FFmpeg y caché de clips base por hash. | Acoplar imágenes dentro del PIP o depender de efectos solo visibles en preview. |

---

## 3. Arquitectura de almacenamiento y pipeline evolucionado

### Almacenamiento nativo en disco

```text
app_data_dir/
├── prefs/
│   ├── custom-templates.json          # Migrado desde localStorage (escritura atómica)
│   ├── custom-themes.json             # Migrado desde localStorage (escritura atómica)
│   └── workspace-layout.json          # Migrado desde localStorage (escritura atómica)
├── projects-index.json                # Índice atómico de proyectos de biblioteca y recientes
└── projects/
    └── <projectId>/
        ├── project.json               # Documento PROJECT_VERSION 0.19+ (ligero, solo referencias)
        ├── autosave.json              # Recuperación ante crash aislada por proyecto
        ├── cover.jpg                  # Miniatura de portada para la galería de proyectos
        └── assets/                    # Solo assets ligeros (avatares Top, stickers/logos/portadas)

app_cache_dir/
├── media-cache/                       # Caché LRU confinada (tope 256 MB) indexada por mediaFingerprint
│   └── <fingerprint-hash>.json        # Peaks de waveform + metadata de filmstrip / loudness LUFS
└── codecut-temp/
    ├── clip-cache/                    # Caché LRU de clips base pre-renderizados (tope 1 GB)
    └── job-<uuid>/                    # ManagedTempDir exclusivo por job (único borrable al cerrar)
```

### Flujo de composición en `codecut-core/src/pipeline/`

```mermaid
flowchart LR
    Src["Clip base (crop + color eq + fondo blur/solid/gradient/cover + transform + frameBorder)"]
    AudioNorm["Audio clip (atempo + loudnorm opcional + volumen + fade)"]
    Cache["clip_cache.rs (hash incluye color, fondo y loudnorm)"]
    Layers["PIP + scrim + progressBar + rating PNG + imageOverlays + textOverlays/drawtext"]
    Xfade["transitions.rs (concat + xfade / acrossfade)"]
    Bgm["audio_graph.rs (pista BGM/SFX + ducking opcional + amix + alimiter)"]
    Enc["args.rs (GPU / libx264 → MP4)"]

    Src --> Cache
    AudioNorm --> Cache
    Cache --> Layers --> Xfade --> Bgm --> Enc
```

### Regla de DAG (sin cambios, sigue siendo obligatoria)
- `codecut-core` **no depende** de `tauri`, `axum`, `codecut-engine-*` ni `codecut-media-server`.
- `codecut-engine-cli` y `codecut-engine-android` dependen **solo** de `codecut-core`.
- `src-tauri` ensambla `codecut-core` + motor de plataforma + `codecut-media-server` + almacenamiento de proyectos/preferencias en `app_data_dir`.
- Ningún comando en `src-tauri/src/commands/` construye filtros FFmpeg ni ejecuta `Command::new`.

---

## 4. Invariantes críticos, seguridad e higiene

Todos los invariantes de [`docs/PLAN_MIGRACION_RUST_TAURI.md`](docs/PLAN_MIGRACION_RUST_TAURI.md) §4 siguen vigentes y se amplían con los de esta etapa:

1. **Invariante #1 — Protección absoluta de archivos del usuario (`UserMediaPath`):** los videos, audios e imágenes originales del usuario son de solo lectura y jamás entran en rutinas de limpieza. Solo `ManagedTempDir` (`codecut-temp/job-<uuid>/`), `clip-cache/`, `media-cache/` y el subdirectorio propio de un proyecto explícitamente borrado (`app_data_dir/projects/<projectId>/`, previa verificación de confinamiento canónico e ID ASCII seguro) pueden eliminarse.
2. **Invariante #2 — Escritura atómica en toda persistencia de usuario:** `project.json`, archivos `.codecut`, `projects-index.json`, `autosave.json` y archivos de `prefs/` se escriben siempre en un temporal único en el mismo directorio (`*.tmp.<uuid>`) y se promueven con `rename` (con respaldo limpio ante fallos). Nunca `std::fs::write` directo sobre el archivo destino.
3. **Invariante #3 — Retrocompatibilidad estricta del documento:** toda subida de `PROJECT_VERSION` (`0.18` → `0.19` → `0.20` → `0.21`) debe abrir proyectos anteriores (`0.17` y `0.18`) sin pérdida de clips, textos, badges, transiciones ni Top Colaborativo.
4. **Invariante #4 — Integridad de `clip_cache.rs`:** cualquier cambio que afecte al video o audio base del clip (normalización `loudnorm`, ajustes de color, nuevos modos de fondo) **debe** incorporarse al cálculo de hash en `crates/codecut-core/src/pipeline/clip_cache.rs` y subir `CLIP_CACHE_SCHEMA_VERSION`.
5. **Invariante #5 — Contrato compartido único (`tauri-specta`):** `bindings.ts` se genera desde Rust en debug y no se edita a mano. Todo modelo compartido (límites, pista de audio, normalización, capas de imagen, color, fondos) se alinea en cliente TS y `codecut-core` en el mismo cambio.
6. **Invariante #6 — Higiene de procesos, errores y tipos:**
   - Cero ejecución por shell (`Command::new(bin).args(&args)`).
   - Rust: prohibido `.unwrap()`, `.expect()`, `panic!()` en producción; errores públicos en español sin exponer rutas personales ni payloads completos.
   - Cliente: `allowJs: false`, `strict: true`, prohibido `any` sin justificación; todo acceso IPC pasa por `client/src/lib/backend/`.
   - Todo el documento editable con undo sigue pasando exclusivamente por `reduceProjectDocument` (`client/src/lib/projectDocument.ts`).

---

## 5. Plan de ejecución por fases

Cada fase deja el proyecto compilando, limpio y utilizable en escritorio y Android, con entregas atómicas.

### Fase 0 — Limpieza post-migración, preferencias nativas y límites ampliados
*Quitar deuda heredada del navegador y levantar los cupos de Express/IndexedDB.*

- [ ] Crear `docs/adr/ADR-008-cliente-nativo-tauri.md` y actualizar `docs/ARCHITECTURE.md`, `AGENTS.md` y `client/AGENTS.md` para reflejar el retiro del modo navegador.
- [ ] Retirar modo navegador en `client/`:
  - [ ] Eliminar `client/src/lib/backend/httpAdapter.ts` y `client/src/lib/mediaStore.ts` (IndexedDB `codecut-media`).
  - [ ] Simplificar `client/src/lib/backend/index.ts` y `client/src/lib/backend/adapter.ts` para exponer solo el contrato nativo Tauri (`backend.project` obligatorio, no opcional).
  - [ ] Limpiar fallbacks de navegador en `exportRequest.ts` (retirar `createExportFormData`), `ProjectIO.tsx`, `VideoUploader.tsx`, `LeftSidebar.tsx`, `useProjectState.ts`, `useProjectAutosave.ts` y `waveform.ts`.
  - [ ] Revisar si algún test existente en `client/src/lib/*.test.mjs` referenciaba `httpAdapter`/`createExportFormData` y dejar nota explícita para el desarrollador *(recordar: el agente no edita ni ejecuta tests)*.
- [ ] Ampliar límites compartidos en `crates/codecut-core/src/constants.rs`, `validation.rs`, `src-tauri/src/state.rs` y `client/src/lib/mediaImport.ts`:
  - [ ] `MAX_VIDEO_FILES`: `10` → `50`, `MAX_CLIPS`: `60` → `120`, `MAX_RATING_OVERLAY_FILES`: `60` → `120`, `MAX_TEXT_OVERLAY_FILES`: `180` → `360`.
  - [ ] Retirar tope artificial de `1 GB` (`MAX_UPLOAD_FILE_MB`/`MAX_UPLOAD_TOTAL_MB` heredados de `multer`) para medios locales en escritorio; mantener validación de archivo legible/no vacío y aviso suave en UI Android cuando se acerque al presupuesto SAF (`2 GB`).
  - [ ] Revisar cuota de staging de overlays PNG (`MAX_PENDING_STAGING_TOTAL_BYTES` en `src-tauri/src/state.rs`) para que 120 clips con badges en 4K no golpeen falsos límites sin comprometer seguridad.
  - [ ] Mantener `MAX_YOUTUBE_URLS = 10`.
- [ ] Migrar preferencias de usuario a `app_data_dir/prefs/` (escritura atómica):
  - [ ] Comandos IPC en `src-tauri/src/commands/prefs.rs` (`read_app_pref`, `write_app_pref` con lista blanca cerrada de claves: `custom-templates`, `custom-themes`, `workspace-layout`, sin rutas arbitrarias) y regenerar `bindings.ts`.
  - [ ] Conectar `customTemplates.ts`, `templateThemes.ts` y `useWorkspaceLayout.ts` con migración automática única desde `localStorage` la primera vez que existan datos previos.

**Definition of Done (Fase 0):**
- [ ] `npm --prefix client run typecheck`, `cargo check --workspace` y `cargo clippy --workspace --all-targets -- -D warnings` limpios.
- [ ] Cero referencias a `httpAdapter`, `IndexedDB` ni `codecut-media` en `client/src/`.
- [ ] Un proyecto puede importar más de 10 videos (>1 GB en escritorio) y conserva sus plantillas/temas/layout personalizados al reiniciar la app.

---

### Fase 1 — Caché de medios en disco y formato `PROJECT_VERSION 0.19`
*Preparar el modelo de proyecto limpio y separar la caché pesada del autoguardado.*

- [ ] Crear `docs/adr/ADR-009-persistencia-hibrida-proyectos.md`.
- [ ] Implementar caché persistente de medios en `app_cache_dir/media-cache/`:
  - [ ] Módulo dedicado en `src-tauri/src/media_cache.rs` (confinado en `app_cache_dir/media-cache/`, índice por hash de `mediaFingerprint`, tope LRU de `256 MB`, escritura atómica) con comandos IPC `get_media_cache` / `put_media_cache` (waveform peaks + filmstrip JPEG/base64).
  - [ ] Conectar `useProjectState.ts` y `timelineThumbnails.ts` para consultar y poblar la caché al importar/reabrir medios.
  - [ ] Eliminar `waveform` y `filmstripBase64` del payload de `useProjectAutosave.ts` (el autoguardado queda en pocos KB).
- [ ] Evolucionar el esquema guardado a `PROJECT_VERSION 0.19` (retrocompatible con `0.17` y `0.18`):
  - [ ] Enlazar `clip.fileId` y `clip.pip.fileId` por `fileId` estable (conservando `fileName` como respaldo al abrir proyectos `0.17`/`0.18`).
  - [ ] Conservar **todos** los archivos del pool (`files[]`) al guardar/cargar, incluso los aún no colocados en el timeline.
  - [ ] Persistir `exportConfig` dentro del proyecto y restaurarlo al abrir.
  - [ ] Añadir metadatos ligeros del documento (`projectId`, `name`, `createdAt`, `updatedAt`) fuera del undo o en `meta` según corresponda (sin ensuciar historial de undo al cambiar nombre/guardado).
- [ ] Endurecer `src-tauri/src/commands/project.rs`:
  - [ ] Extraer helper `write_file_atomic(path, bytes)` y aplicarlo a `save_project_file`, `save_autosave` y futuros comandos de biblioteca/índice.
  - [ ] Añadir comando `write_project_path(path, contents)` para guardar directamente en una ruta autorizada previamente (solo rutas que el usuario abrió o guardó en la sesión actual, registradas en `AppState`, nunca rutas arbitrarias enviadas por el cliente).

**Definition of Done (Fase 1):**
- [ ] Reabrir un video ya importado recupera waveform y filmstrip instantáneamente desde `media-cache/`.
- [ ] Dos archivos con el mismo nombre en carpetas distintas no colisionan al guardar y reabrir; los archivos del pool sin clips y `exportConfig` se preservan.
- [ ] Proyectos `.json` `0.17` y `0.18` existentes siguen abriendo sin pérdida de datos.

---

### Fase 2 — Guardado híbrido (Opción C): Biblioteca local + `.codecut` + Re-vincular carpeta
*Experiencia nativa de proyectos en escritorio y Android.*

- [ ] Implementar gestor de biblioteca en `src-tauri/src/project_library.rs` y comandos en `src-tauri/src/commands/project.rs`:
  - [ ] Estructura `app_data_dir/projects/<projectId>/` (`project.json`, `autosave.json`, `cover.jpg`, `assets/`) con validación estricta de `projectId` ASCII/UUID y confinamiento canónico.
  - [ ] Índice atómico `app_data_dir/projects-index.json` con entradas de biblioteca y proyectos `.codecut` recientes (`id`, `name`, `kind`: `'library' | 'external'`, `filePath?`, `updatedAt`, `clipCount`, `durationSec`, `hasCover`).
  - [ ] Comandos IPC: `list_projects`, `load_library_project`, `save_library_project`, `delete_library_project`, `duplicate_library_project`, `rename_library_project`, `save_project_cover`, `save_project_asset` / `load_project_asset` (para sacar avatares del Top Colaborativo del JSON inline en biblioteca), `open_project_at_path`, y autosave aislado por `projectId` (`save_project_autosave` / `load_project_autosave` / `clear_project_autosave`).
  - [ ] Comando desktop `relink_media_folder(missing_entries)`: abre selector nativo de carpeta, recorre archivos de video en esa carpeta (y subcarpetas acotadas), empareja primero por `mediaFingerprint` (`size`) y luego por nombre exacto de archivo, registra los encontrados en `MediaRegistry` y devuelve el mapa resuelto.
- [ ] Extensión `.codecut` y ciclo de guardado en el cliente (`client/`):
  - [ ] Nuevo estado de sesión del proyecto (`currentProjectId`, `currentProjectName`, `currentProjectPath`, `storageKind`: `'library' | 'external'`, `isDirty`, `lastSavedAt`).
  - [ ] Atajos `Ctrl+S` (guardar directo en la ruta `.codecut` abierta o en biblioteca; si es proyecto nuevo sin guardar, guarda en biblioteca o pide ubicación) y `Ctrl+Shift+S` (*«Guardar como `.codecut`…»*).
  - [ ] Actualizar `TopBar.tsx` y `ProjectIO.tsx`: título editable inline del proyecto, indicador visual de cambios sin guardar (`•`), acciones claras (*Guardar*, *Guardar como `.codecut`*, *Abrir*, *Proyectos*).
  - [ ] Pantalla de inicio (`VideoUploader.tsx`) y modal *«Proyectos»*: galería de proyectos de biblioteca y recientes con portada, duración, número de clips, fecha y acciones (abrir, renombrar, duplicar, borrar con `ConfirmDialog`).
  - [ ] Banner de archivos faltantes (`PendingFilesBanner.tsx`): añadir botón **«Re-vincular carpeta…»** junto a la revinculación individual.
  - [ ] Conectar `useExitConfirmation.ts` y cambio de proyecto al estado `isDirty` (ofreciendo guardar antes de cerrar/cambiar).
  - [ ] En Android: la biblioteca gestionada en `app_data_dir/projects/` es el flujo principal sin fricción SAF, manteniendo *«Exportar `.codecut`»* / *«Importar `.codecut`»* por SAF.
  - [ ] *(Si se confirma en Decisiones Abiertas)* Configurar asociación de archivo `.codecut` en `src-tauri/tauri.conf.json` y manejo de apertura desde argumentos/evento de SO en `src-tauri/src/lib.rs`.

**Definition of Done (Fase 2):**
- [ ] En escritorio: `Ctrl+S` guarda instantáneamente en el mismo `.codecut` o en biblioteca; `Ctrl+Shift+S` guarda una copia; mover una carpeta de 10 videos se resuelve en un clic con *«Re-vincular carpeta»*.
- [ ] Trabajar en dos proyectos distintos mantiene portadas, metadatos y autoguardados independientes sin pisarse.
- [ ] En Android: abrir, editar y volver a proyectos desde la galería de biblioteca funciona 100 % offline sin pasar por diálogos de guardado manual.

---

### Fase 3 — Pista de audio independiente (BGM / SFX / voz) y normalización `loudnorm` (`PROJECT_VERSION 0.20`)
*Salto de producción de audio para Tops, intros y edits.*

- [ ] Crear `docs/adr/ADR-010-pista-audio-y-loudnorm.md`.
- [ ] Ampliar soporte de medios de audio en backend y cliente:
  - [ ] Permitir registrar archivos de audio (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`) en `MediaRegistry` / `media.rs` / `probe.rs` (extensión + `has_audio = true`, `has_video = false`) y extraer su waveform en streaming igual que los videos.
  - [ ] Soportar también usar el audio de un video ya importado en la pista de audio.
- [ ] Modelo compartido (`PROJECT_VERSION 0.20`, aditivo):
  - [ ] En `crates/codecut-core/src/model/audio.rs` y `client/src/lib/audioTracks.ts` / `projectDocument.ts`:
    - `AudioTrackClip`: `id`, `fileId`, `timelineStart`, `sourceStart`, `sourceEnd`, `volume` (`0..2`), `mute`, `fadeIn`, `fadeOut`, `loopEnabled`, `duckingEnabled`, `duckingAmount` (p. ej. `-12 dB` o factor `0.25` cuando el audio del clip activo está presente y no silenciado).
    - Nuevas acciones del reducer puro con undo: `audio-clip/added`, `audio-clip/updated`, `audio-clip/trimmed`, `audio-clip/moved`, `audio-clip/deleted`.
  - [ ] Normalización por clip en `ClipAudio`: `normalize: boolean` (objetivo `-14 LUFS`, `TP = -1.5 dB`, `LRA = 11`).
- [ ] Medición y pipeline FFmpeg en Rust (`crates/`):
  - [ ] Medición `loudnorm` en `codecut-engine-cli` y `codecut-engine-android` (`analyze_loudness` en trait `MediaEngine`, cacheado en `media-cache/` por `mediaFingerprint + sourceStart + sourceEnd + speed`) para aplicar ganancia precisa en `clip_graph.rs` sin doble pase lento en cada re-export.
  - [ ] Subir `CLIP_CACHE_SCHEMA_VERSION` e incluir `normalize` / ganancia medida en la clave SHA-256 de `clip_cache.rs` (Invariante #4).
  - [ ] Nuevo módulo puro `crates/codecut-core/src/pipeline/audio_graph.rs`: construye la rama de la pista de audio global (`atrim`, `aloop` si `loopEnabled`, `afade`, `volume`, `adelay`, envolvente de *ducking* basada en intervalos activos con audio de clips o `sidechaincompress`), mezcla sobre el audio final tras `transitions.rs` con `amix=inputs=...:duration=first:dropout_transition=0:normalize=0` y aplica `alimiter` suave para prevenir clipping.
  - [ ] Validar entradas y rangos en `validation.rs` (máximo de clips de audio en pista, p. ej. 20, sin solapamientos inválidos o mezcla determinista).
- [ ] Preview y UI en cliente (`client/`):
  - [ ] Motor de audio sincronizado en `VideoPreview.tsx` / `client/src/lib/audioTrackPlayer.ts` (Web Audio `AudioContext` + `<audio>` sincronizado con `playbackClock` para play/pause, seek, shuttle, volumen, fades y ducking aproximado).
  - [ ] Nuevo carril de audio compacto en `TimelineDock.tsx`: importar música/SFX, visualizar waveform, arrastrar en tiempo global (`timelineStart`), recortar bordes y seleccionar.
  - [ ] Inspector contextual (`PropertiesPanel.tsx` / `AudioPanel.tsx`): al seleccionar un clip de audio muestra volumen, mute, fades, loop y ducking; en el inspector de clip de video añade el toggle **«Normalizar volumen (-14 LUFS)»** (y botón *«Aplicar a todos los clips»*).
- [ ] *(Opcional, sub-fase 3.B según Decisiones Abiertas)* Incorporar los extras de exportación seleccionados.

**Definition of Done (Fase 3):**
- [ ] Importar un `.mp3`/`.wav` al carril de audio reproduce sincronizado con el video al hacer play, seek y shuttle, y se exporta mezclado en el MP4 final con fades y ducking sin distorsión.
- [ ] Activar normalización nivela clips con volúmenes dispares sin invalidar innecesariamente la caché de clips no modificados.

---

### Fase 4 — Capas de imagen / stickers / portadas / logos (`PROJECT_VERSION 0.21`)
*Elementos gráficos libres sobre el lienzo 9:16 con paridad 1:1 en preview y export.*

- [ ] Crear `docs/adr/ADR-011-capas-imagen-color-fondos.md`.
- [ ] Modelo compartido (`PROJECT_VERSION 0.21`, aditivo):
  - [ ] `ClipImageLayer` en `client/src/lib/projectDefaults.ts` / `projectDocument.ts` y `crates/codecut-core/src/model/clip.rs`: `id`, `assetId` (imagen guardada en `assets/` del proyecto o referenciada), `x`, `y`, `width`, `height`, `rotation`, `opacity`, `borderRadius`, `borderWidth`, `borderColor`, `shadowEnabled`, `shadowBlur`, `shadowColor`, `startOffset`, `endOffset`, `animation`, `outAnimation`, `hidden`.
  - [ ] Acciones del reducer puro con undo: `image/added`, `image/updated`, `image/deleted`, `image/duplicated`, `images/reordered`, `image/copied-to-all`.
- [ ] Importación y staging binario:
  - [ ] Selector nativo de imágenes (`.png`, `.jpg`, `.jpeg`, `.webp`, tope `15 MB` por imagen, validación por cabecera mágica en Rust) y almacenamiento ligero en `assets/` del proyecto (o carga directa por `media-server` con `MediaRegistry`).
  - [ ] Renderizado 1:1 en `client/src/lib/imageLayerOverlay.ts` (Canvas 2D aplicando `borderRadius`, borde, sombra y rotación a resolución de exportación, igual que `textBadgeOverlay.ts`) + soporte `OverlayKind::Image` en `src-tauri/src/state.rs` y `commands/export.rs` (mismo canal binario `InvokeBody::Raw` en escritorio y `InvokeBody::Json` en Android).
- [ ] Pipeline FFmpeg (`crates/codecut-core/src/pipeline/image_graph.rs` + `mod.rs`):
  - [ ] Componer `imageOverlays` antes o intercalados limpiamente con `textOverlays` (respetando orden de capas y antes de `xfade` para que las transiciones afecten también a los stickers/portadas).
  - [ ] Reutilizar las expresiones de animación de entrada/salida (`fade-in`, `slide-*`, `scale-in`, `pop`, `zoom-out`, `bounce`, `fade-out`, `slide-down`, `scale-out`) y `enable='between(t,...)'` de `text_graph.rs`.
- [ ] UI en cliente (`client/`):
  - [ ] Sección **Imágenes / Stickers** en `LeftSidebar.tsx` (junto a `Medios` o `Texto`) para añadir, listar, reordenar, ocultar y copiar a todos los clips.
  - [ ] Interacción directa en `VideoPreview.tsx`: arrastrar con `snapGuides`, redimensionar conservando proporción (`Shift` libre), rotar con tirador y barra flotante (duplicar, traer al frente/fondo, borrar).
  - [ ] Carriles en `TimelineDock.tsx` (recorte de `startOffset`/`endOffset`) e inspector contextual en `PropertiesPanel.tsx` al seleccionar una imagen.

**Definition of Done (Fase 4):**
- [ ] Colocar un logo PNG transparente o una portada cuadrada con bordes redondeados, sombra y animación `pop` coincide 1:1 entre preview y MP4 exportado en 1080p y 4K (escritorio y Android).
- [ ] Deshacer/rehacer, duplicar clip, dividir clip y guardar/reabrir proyecto conservan las capas de imagen intactas.

---

### Fase 5 — Ajustes de color por clip y fondos alternativos al blur
*Acabado visual sin depender de una sola estética de tarjeta con blur.*

- [ ] Modelo compartido (extensión aditiva de `PROJECT_VERSION 0.21` o `0.22` si se entrega separado):
  - [ ] `ClipColor` en `client/src/lib/colorAdjustments.ts`, `projectDocument.ts` y `crates/codecut-core/src/model/clip.rs`:
    - `brightness` (`-0.5..0.5`, default `0`), `contrast` (`0.5..1.5`, default `1`), `saturation` (`0..2`, default `1`), `vignette` (`0..1`, default `0`), `preset` opcional (`original`, `vivid`, `cinema`, `cool`, `warm`, `bw`).
    - Acciones puras: `clip/color-updated`, `clips/color-applied-all`.
  - [ ] `BackgroundSpec` en `ProjectMeta` (compatible con `blur` y `blurEnabled` existentes):
    - `mode`: `'blur' | 'solid' | 'gradient' | 'cover'`.
    - `color`: color sólido (`#000000` por defecto).
    - `gradientFrom`, `gradientTo`, `gradientAngle`: para modo `'gradient'`.
    - En modo `'cover'`, el video principal llena el lienzo `9:16` completo (`scale+crop` con `transform.x`/`transform.y`/`transform.scale` respetados).
- [ ] Pipeline FFmpeg (`crates/codecut-core/src/pipeline/clip_graph.rs` y `clip_cache.rs`):
  - [ ] Aplicar `eq=brightness=...:contrast=...:saturation=...` (y `vignette` cuando `vignette > 0`) sobre el video principal (y sobre el fondo en `cover`).
  - [ ] Implementar ramas de fondo en `append_card_branch`:
    - `blur`: comportamiento exacto actual.
    - `solid`: `color=c=<hex>:s={W}x{H}:r={fps}:d={dur}` (sin coste de `gblur`, mucho más rápido).
    - `gradient`: degradado lineal de 2 colores en FFmpeg (frame estático `geq` sobre lienzo reducido + escalado `bilinear` o overlay ligero, idéntico a `scrim` sin penalizar FPS).
    - `cover`: escalar el video principal con `force_original_aspect_ratio=increase` + `crop={W}:{H}` aplicando `transform` (omite `frameBorder` de tarjeta 16:9).
  - [ ] Subir `CLIP_CACHE_SCHEMA_VERSION` e incluir `ClipColor` y `BackgroundSpec` en el hash SHA-256 de `clip_cache.rs` (Invariante #4).
- [ ] Preview y UI en cliente (`client/`):
  - [ ] Actualizar `ClipMedia.tsx` y `CardTemplate.tsx` para reflejar `ClipColor` (CSS `filter: brightness(...) contrast(...) saturate(...)` + viñeta radial) y los 4 modos de fondo (`blur`, `solid`, `gradient`, `cover`) manteniendo la misma geometría 1080×1920.
  - [ ] Controles en `PropertiesPanel.tsx` (presets de color + sliders con reset rápido + *«Aplicar a todos»*) y en la pestaña `Lienzo` de `LeftSidebar.tsx` (selector de modo de fondo con `ColorField` integrado con la paleta del tema activo).

**Definition of Done (Fase 5):**
- [ ] Los 4 modos de fondo y los ajustes de color/presets se ven consistentes entre preview y export (CPU y GPU) y respetan `clip_cache.rs` sin devolver renders obsoletos.
- [ ] Proyectos existentes sin `color`/`background` abren exactamente igual que en `v0.18` (modo `blur` + color neutro).

---

## 6. Gobierno de documentación e higiene del repositorio

Cada fase actualiza la documentación afectada en el mismo cambio:

| Documento | Cuándo se actualiza |
|---|---|
| `AGENTS.md` | Al cambiar contratos compartidos, límites, `PROJECT_VERSION`, estructura de `src-tauri/` o `crates/`. |
| `client/AGENTS.md` | Al retirar `httpAdapter`/`IndexedDB`, añadir acciones al reducer o nuevas capas/controles. |
| `crates/AGENTS.md` | Al añadir módulos (`model/audio.rs`, `pipeline/audio_graph.rs`, `pipeline/image_graph.rs`) o cambiar `clip_cache.rs`. |
| `src-tauri/AGENTS.md` | Al añadir comandos (`prefs.rs`, `project_library.rs`, `media_cache.rs`, `relink_media_folder`) o asociación `.codecut`. |
| `docs/ARCHITECTURE.md` | En Fase 0 (retiro de modo navegador), Fase 2 (biblioteca + caché) y Fase 3–5 (audio/imágenes/fondos). |
| `docs/adr/ADR-008..011` | Al inicio de cada bloque correspondiente. |

---

## 7. Matriz de riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| **Corrupción de proyecto o pérdida de `localStorage` al migrar** | Alto | Escritura atómica `.tmp` + `rename` en todo disco; la migración desde `localStorage` solo marca completada tras escribir y verificar el JSON en `app_data_dir/prefs/`. |
| **Desincronización entre `<video>` y pista `<audio>` en preview** | Medio | Un solo reloj maestro (`playbackClock.ts`); corregir deriva (>80 ms) en el reproductor de pista de audio y re-sincronizar en `seek`, `play`, `pause`, cambio de clip y shuttle. |
| **Clipping / saturación al mezclar clips + música BGM** | Medio | `amix=...:normalize=0` con control explícito de volumen + *ducking* + `alimiter` al final de la cadena en `audio_graph.rs`. |
| **Sobrecarga de RAM en Android con 50 archivos / imágenes grandes** | Alto | En Android mantener aviso suave de presupuesto SAF (2 GB), límites estrictos en imágenes (15 MB, downscale al tamaño máximo de lienzo) y caché LRU de thumbnails/badges acotada. |
| **Caché de clips obsoleta tras cambios de audio/color/fondo** | Alto | Subir `CLIP_CACHE_SCHEMA_VERSION` en cada fase que toque el clip base e incluir todos los campos nuevos en la clave SHA-256 de `clip_cache.rs`. |
| **Desviación visual de color/degradado entre CSS y FFmpeg** | Medio | Fijar fórmulas explícitas y acotadas (misma tabla de presets y equivalencia `brightness`/`contrast`/`saturation` verificada con muestras reales; documentar cualquier aproximación conocida en `AGENTS.md`). |

---

## 8. Checklist de verificación manual del desarrollador

Siguiendo la regla de [`AGENTS.md`](AGENTS.md) (el desarrollador compila, ejecuta y prueba):

- **Al cerrar Fase 0:** correr `npm --prefix client run typecheck`, `cargo check --workspace` y `cargo clippy --workspace --all-targets -- -D warnings`; comprobar que plantillas/temas/layout previos migraron sin perderse y que se pueden importar >10 videos (>1 GB en escritorio).
- **Al cerrar Fase 1:** reabrir un proyecto con videos grandes y confirmar que waveform/filmstrip cargan desde caché; probar dos videos con el mismo nombre en carpetas distintas y abrir un `.json` `0.18` previo.
- **Al cerrar Fase 2:** crear dos proyectos en biblioteca, guardar uno en disco como `.codecut` con `Ctrl+S` / `Ctrl+Shift+S`, mover su carpeta de videos y resolver todo con *«Re-vincular carpeta»*; probar galería de biblioteca en Android.
- **Al cerrar Fase 3:** añadir música BGM con *fade* y *ducking* sobre un Top de varios clips con volúmenes dispares + normalización `loudnorm`, verificar preview y MP4 exportado.
- **Al cerrar Fase 4:** añadir un logo PNG y una portada con bordes redondeados, sombra y animación `pop`; verificar paridad 1:1 en export 1080p y 4K.
- **Al cerrar Fase 5:** probar los 4 modos de fondo (`blur`, `solid`, `gradient`, `cover`) y presets de color en preview y export (GPU y CPU), comprobando que re-exportar con otro color no reutiliza un clip cacheado viejo.

---

## 9. Protocolo para el agente implementador (traspaso a revisión)

Este proyecto mantiene el flujo separado de **Implementador → Revisor → Desarrollador**. Todo agente que implemente una fase debe cumplir sin excepción:

### Reglas de alcance y disciplina
1. **Una sola fase (o sub-fase) por turno:** trabaja estrictamente en los ítems de la fase solicitada por el usuario. No adelantes módulos, comandos ni refactors de fases posteriores.
2. **No asumir decisiones abiertas:** si un ítem de *«Decisiones abiertas antes de iniciar cada bloque»* afecta a la fase actual y sigue sin marcar, detente y pregunta al usuario antes de implementar.
3. **Respetar [`DESIGN.md`](DESIGN.md) y [`AGENTS.md`](AGENTS.md) al 100 %:** copy en español, tokens semánticos (`accent`, `signal`, `flare`), sin tests ni ejecución de tests (`npm test`, `node --test`, `cargo test`), sin levantar servidores ni abrir navegadores, sin dejar binarios ni temporales.
4. **Respetar las fronteras y los invariantes de la Sección 4:**
   - Cumplir estrictamente el DAG de crates, `UserMediaPath` solo lectura, escritura atómica y `clip_cache.rs`.
   - Nunca editar `client/src/lib/backend/bindings.ts` a mano tras generarlo con `tauri-specta`.
   - Actualizar los `AGENTS.md`, `docs/ARCHITECTURE.md` y ADRs correspondientes en el mismo cambio.
5. **Checkboxes de este documento:** el implementador **no marca `[x]`** en los criterios de *Definition of Done* ni cierra la fase. Puede marcar `[~]` o listar lo trabajado en su entrega; solo el revisor/desarrollador cierra `[x]` tras auditar y validar.

### Formato obligatorio de entrega para revisión
Al terminar la fase o sub-fase, responder siempre con estos 4 bloques breves:

```markdown
### Entrega — Fase X (sub-fase / alcance)
- **Archivos tocados:** lista con rutas exactas (creados / modificados / eliminados).
- **Decisiones o desviaciones:** cualquier ajuste respecto a `plan.md` y su justificación (o "Ninguna").
- **Puntos sensibles para revisar:** invariantes tocados, edge cases o dudas técnicas.
- **Verificación para el desarrollador:** comandos y pruebas manuales concretas que debe correr.
```

### Motivos de rechazo inmediato en revisión
- Código fuera del alcance de la fase asignada o *scaffolding* muerto de fases futuras.
- Violación del DAG (`tauri`/`axum` en `codecut-core`, lógica FFmpeg en `src-tauri/src/commands/`, IPC fuera de `client/src/lib/backend/`).
- Cualquier ruta de limpieza que pueda tocar `UserMediaPath` o borrar fuera de los directorios confinados autorizados.
- Escritura no atómica en archivos de proyecto, índice o preferencias.
- Olvidar actualizar `CLIP_CACHE_SCHEMA_VERSION` / hash de `clip_cache.rs` al cambiar el clip base.
- Uso de `unwrap()`, `expect()`, `panic!()`, ejecución de comandos con shell (`cmd /C`, `sh -c`) o `any` sin justificación documentada.
- Dejar inconsistentes `AGENTS.md`, ADRs o el contrato compartido entre cliente y backend.
