# Plan Maestro de Migración: Codecut 9:16 → Rust + Tauri v2 + TypeScript

> **Estado general:** `Fases 0–6 completadas (migración Rust + Tauri v2 + TypeScript estricto + Android offline + CI/CD + optimizaciones de pipeline cerradas; codecut-server LAN opcional post-Fase 5 según ADR-005)`  
> **Versión base del documento actual:** `PROJECT_VERSION 0.18` (Tauri v2 + Rust Workspace + React 18 / TypeScript estricto; `server/` Node.js retirado)  
> **Destino arquitectónico:** Cargo Workspace en Rust + Tauri v2 + React 18 / TypeScript estricto (`tauri-specta`)  
> **Plataformas objetivo:** Windows, macOS, Linux y Android (uso personal / código libre FOSS)  
> **Nota para agentes implementadores:** antes de editar cualquier archivo, lee la **Sección 4 (Invariantes)** y la **Sección 10 (Protocolo para el agente implementador)**.

---

## Decisiones abiertas antes de iniciar Fase 0

Marcar antes de comenzar la implementación para fijar los ADRs definitivos:

- [x] **Licencia objetivo:** `GPLv3` (compatible con `ffmpeg` + `libx264` en escritorio y Android FOSS) vs `MIT/Apache` (requiere builds LGPL de FFmpeg + encoders de hardware). *Decidido 2026-12-13: GPLv3 (ADR-005).*
- [x] **Prioridad de `codecut-server` (Axum LAN):** dejarlo como módulo opcional post-Fase 5 (para delegar renders 4K desde Android al PC) o incluirlo desde la Fase 2. *Decidido 2026-12-13: opcional post-Fase 5 (ADR-005).*

---

## 1. Objetivos y alcance

### Qué se conserva (alto valor, ya maduro)
- El editor React + Tailwind + Canvas 2D (~22.300 líneas en `client/src/`): shell editorial, timeline, inspector contextual, `useProjectState` + `reduceProjectDocument` (undo único), las 10 plantillas, temas 2.0, motor procedural de badges ([`client/src/lib/badgeDrawers.js`](client/src/lib/badgeDrawers.js) + [`client/src/lib/textBadgeOverlay.js`](client/src/lib/textBadgeOverlay.js)) y Top Colaborativo.
- La especificación visual en [`DESIGN.md`](DESIGN.md) y la convención de producto (interfaz en español, claves internas en inglés).

### Qué se migra y mejora
- **Backend (`server/`, ~3.200 líneas de Express/CommonJS) → Workspace Rust + Tauri v2:** binario nativo, concurrencia segura con Tokio, tipado estricto y cero dependencia de Node.js en producción.
- **Cliente (`client/src/`) → TypeScript gradual + contratos generados desde Rust (`tauri-specta`):** fin de las 10 parejas de archivos duplicados manualmente entre cliente y servidor.
- **Acceso a medios nativo:** reemplaza el límite de **200 MB de IndexedDB** ([`client/src/lib/mediaStore.js`](client/src/lib/mediaStore.js)) y la subida multipart de 1–2 GB por `localhost:4000` ([`client/src/lib/exportRequest.js`](client/src/lib/exportRequest.js)) por lectura directa desde disco y streaming local HTTP `Range`.
- **Waveforms y utilidades pesadas en Rust:** extracción en streaming con memoria O(1), habilitando waveforms en archivos de varios GB sin bloquear la UI.
- **Multiplataforma real:** Windows, macOS, Linux (instaladores nativos) y **Android personal/FOSS** (APK sideload / F-Droid con render local offline y opción de offload a PC en LAN).

### Matriz de plataformas objetivo

| Plataforma | Distribución | Motor de render | Encoders HW | YouTube (`yt-dlp`) | Fase |
|---|---|---|---|---|---|
| **Windows** (x64/ARM64) | Instalador NSIS / MSI | `codecut-engine-cli` (sidecar `ffmpeg`/`ffprobe`) | NVENC, QSV, AMF → fallback `libx264` | Sí (`#[cfg(desktop)]`) | Fase 3 |
| **macOS** (Apple Silicon / Intel) | `.dmg` / `.app` | `codecut-engine-cli` | VideoToolbox → fallback `libx264` | Sí (`#[cfg(desktop)]`) | Fase 3 |
| **Linux** (x64/ARM64) | AppImage / `.deb` | `codecut-engine-cli` | VAAPI, NVENC, QSV → fallback `libx264` | Sí (`#[cfg(desktop)]`) | Fase 3 |
| **Android** (ARM64, personal/FOSS) | APK firmado / FOSS | `codecut-engine-android` (binario nativo en `jniLibs` o `libav*` FFI) | `h264_mediacodec` → fallback `libx264` | Opcional / vía LAN | Fase 5 |
| **iOS** (futuro opcional) | Xcode / TestFlight | `codecut-server` LAN o `libav*` sin GPL | VideoToolbox | No (política SO) | Post-v1 |

---

## 2. Decisiones arquitectónicas (ADRs iniciales)

Se documentarán en `docs/adr/` al iniciar la Fase 0:

| ID | Decisión | Motivo principal | Alternativa descartada |
|---|---|---|---|
| **ADR-001** | **Tauri v2 + React/TS** | Preserva 22k líneas de UI pulida y motor Canvas 2D; soporta Desktop y Mobile con el mismo frontend. | Reescribir UI en `egui`/`iced`/`gpui` (meses de retraso, ecosistema editorial inmaduro). |
| **ADR-002** | **Cargo Workspace modular** (`codecut-core` separado de `src-tauri` y de los motores) | Permite compilar y depurar el core sin Tauri, intercambiar motores (Desktop CLI vs Android vs Server) y mantener fronteras limpias. | Concentrar toda la lógica dentro de `src-tauri/src/main.rs`. |
| **ADR-003** | **Fuente única de verdad con `serde` + `specta` / `tauri-specta`** | Genera `client/src/lib/backend/bindings.ts` automáticamente desde Rust; elimina divergencias entre cliente y backend. | Mantener contratos duplicados manualmente en JS y Rust. |
| **ADR-004** | **Micro-servidor local `127.0.0.1` con `Range` + CORS para preview `<video>`** | Garantiza scrubbing y frame-step suave en WebView2/WKWebView/WebKitGTK y evita errores CORS en [`client/src/lib/timelineThumbnails.js`](client/src/lib/timelineThumbnails.js) (`crossOrigin = 'anonymous'`). | Depender solo de `asset://` (inestable con seeks grandes en WebView2) o cargar blobs completos en RAM. |
| **ADR-005** | **Android personal/FOSS con render offline + offload LAN opcional** | Sin restricciones de Play Store: permite empaquetar `ffmpeg` ARM64 en `jniLibs` (`nativeLibraryDir`) con `h264_mediacodec`/`libx264` y opcionalmente delegar exports 4K a un PC mediante `codecut-server`. | Depender obligatoriamente de servidor remoto o renunciar al render offline. |
| **ADR-006** | **Runtime JS independiente para `yt-dlp`** | Actualmente [`server/lib/youtubeDownloader.js`](server/lib/youtubeDownloader.js) pasa `--js-runtimes node:${process.execPath}`. Sin Node.js, `yt-dlp` necesita un runtime ligero (`deno` sidecar/descargable o autodetección `deno` → `node` → `bun` → `qjs`) para resolver firmas de YouTube. | Asumir que `yt-dlp` funciona sin runtime JS o exigir Node instalado al usuario. |
| **ADR-007** | **Migración incremental a TypeScript (`allowJs: true`)** | Evita congelar el producto; tipa primero contrato, reducer y capa de backend, luego componentes por oleadas. | Reescritura big-bang de 100+ archivos `.jsx` en un solo cambio. |

---

## 3. Arquitectura objetivo

### Diagrama de capas y flujo de datos

```mermaid
flowchart TD
    subgraph UI["Cliente (client/ - React 18 + Tailwind + TypeScript)"]
        Editor["Editor UI, Timeline, Inspector, Canvas 2D Badges"]
        Doc["Estado y Reducer puro (projectDocument.ts)"]
        Adapter["BackendAdapter + bindings.ts (generado por tauri-specta)"]
        Editor --> Doc
        Editor --> Adapter
    end

    subgraph Shell["Shell Tauri v2 (src-tauri/)"]
        IPC["Comandos IPC y Eventos de progreso"]
        Dialogs["Diálogos nativos, Drag-and-Drop, Recursos TTF"]
        StreamSrv["codecut-media-server (127.0.0.1 Range + CORS + Token)"]
    end

    subgraph Core["Núcleo puro (crates/codecut-core)"]
        Contract["Tipos serde/specta y Constantes únicas"]
        Validate["Validación estricta de clips, crop, speed, xfade"]
        Pipeline["Constructor de grafo FFmpeg (100% puro)"]
        Jobs["Cola Semaphore(2), Jobs, Cancelación y Guardias Temp"]
        Traits["Traits: MediaEngine y DownloaderEngine"]
        Contract --> Validate --> Pipeline --> Traits
        Jobs --> Traits
    end

    subgraph Engines["Motores intercambiables por plataforma"]
        CliEng["codecut-engine-cli (Win / macOS / Linux: sidecar ffmpeg + yt-dlp)"]
        AndEng["codecut-engine-android (Android FOSS: ARM64 ffmpeg / MediaCodec)"]
        LanSrv["codecut-server (Opcional Axum HTTP para modo web / offload LAN)"]
    end

    Adapter <-->|"IPC tipado + Eventos"| IPC
    Editor <-->|"HTTP Range local (video y thumbnails)"| StreamSrv
    IPC --> Core
    IPC --> Dialogs
    IPC --> StreamSrv
    Traits --> CliEng
    Traits --> AndEng
    LanSrv --> Core
```

### Estructura de carpetas y fronteras de responsabilidad

```text
Codecut/
├── Cargo.toml                         # Workspace Cargo raíz + lints compartidos
├── Cargo.lock
├── rustfmt.toml
├── AGENTS.md                          # Guía raíz actualizada al stack Rust/Tauri/TS
├── plan.md                            # Este plan maestro con estado de fases
├── docs/
│   ├── ARCHITECTURE.md                # Visión de capas, diagramas y flujo de datos
│   ├── BUILD_MULTIPLATFORM.md         # Requisitos y compilación Win / macOS / Linux / Android
│   └── adr/                           # Architecture Decision Records (ADR-001..007)
├── assets/
│   └── fonts/                         # Única copia de las 17 TTF (consumida por Tauri y Vite)
├── client/                            # Frontend React + Tailwind + TypeScript
│   ├── tsconfig.json                  # allowJs: true → strict progresivo
│   ├── AGENTS.md
│   └── src/
│       ├── lib/
│       │   ├── backend/
│       │   │   ├── bindings.ts        # AUTO-GENERADO por tauri-specta (no editar a mano)
│       │   │   ├── adapter.ts         # Interfaz unificada BackendAdapter
│       │   │   ├── tauriAdapter.ts    # Implementación Tauri v2 (Desktop + Android)
│       │   │   └── httpAdapter.ts     # Implementación legacy/LAN (retirable o modo server)
│       │   ├── contract/              # Re-exports tipados alineados con bindings.ts
│       │   └── ...                    # Reducer, plantillas, badges, etc.
│       ├── hooks/
│       └── components/
├── crates/
│   ├── AGENTS.md                      # Reglas específicas de los crates Rust
│   ├── codecut-core/                  # SIN dependencia de Tauri ni HTTP
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── constants.rs           # OUTPUT_W/H, MAIN_Y, BG_*, AUDIO_RATE, límites
│   │       ├── error.rs               # CoreError con thiserror (validación vs interno)
│   │       ├── model/
│   │       │   ├── mod.rs
│   │       │   ├── clip.rs            # ClipExport, Transform, Crop, Audio, Pip, TextOverlay
│   │       │   ├── export.rs          # ExportConfig, Resolution, Fps, Quality, EncodingSettings
│   │       │   ├── transition.rs      # TransitionType, TransitionSpec, resolve_all_xfades
│   │       │   ├── speed.rs           # Speed enum + cadena atempo
│   │       │   ├── animation.rs       # InAnimation, OutAnimation, typewriter/karaoke
│   │       │   └── youtube.rs         # Validación URL pública HTTPS, alturas, límites
│   │       ├── validation.rs          # Equivalente tipado de server/lib/exportRequest.js
│   │       ├── fonts.rs               # FONT_REGISTRY + resolución multiplataforma de fallback
│   │       ├── pipeline/
│   │       │   ├── mod.rs             # Orquestador del FilterGraph
│   │       │   ├── clip_graph.rs      # Blur, crop, main video, frameBorder, PIP, scrim, pbar
│   │       │   ├── text_graph.rs      # Overlays PNG y drawtext (typewriter/karaoke)
│   │       │   ├── transitions.rs     # Agrupación concat + xfade/acrossfade
│   │       │   ├── escape.rs          # Escapado seguro de paths/textos para filtros FFmpeg
│   │       │   └── args.rs            # Construcción final de argv + flags GPU/CPU
│   │       ├── progress.rs            # Parser de stderr FFmpeg y stdout yt-dlp
│   │       ├── temp.rs                # ManagedTempDir (RAII + confinamiento estricto)
│   │       ├── jobs.rs                # Registro de jobs, estados, cancelación y TTL
│   │       ├── queue.rs               # Cola async con tokio::sync::Semaphore(2)
│   │       ├── export_service.rs      # Orquestación de export + fallback GPU → libx264
│   │       └── traits.rs              # MediaEngine, DownloaderEngine, BinaryResolver
│   ├── codecut-media-server/          # Servidor loopback 127.0.0.1 para streaming de video
│   │   └── src/
│   │       ├── lib.rs                 # Registry de mediaId → UserMediaPath + token de sesión
│   │       └── range.rs               # HTTP 206 Partial Content + MIME + CORS controlado
│   ├── codecut-engine-cli/            # Motor Desktop (Windows / macOS / Linux)
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── process.rs             # Spawn sin shell + kill de árbol (Job Object / PGID)
│   │       ├── gpu.rs                 # Probe NVENC / VideoToolbox / QSV / AMF / VAAPI
│   │       ├── probe.rs               # ffprobe JSON → MediaProbeInfo
│   │       ├── runner.rs              # Ejecución FFmpeg + timeout de stall + fallback CPU
│   │       ├── waveform.rs            # Streaming PCM f32le → peaks en O(1) RAM
│   │       ├── thumbnails.rs          # Extracción rápida opcional de frames clave
│   │       └── youtube.rs             # yt-dlp + resolución de JS runtime (deno/node/qjs)
│   ├── codecut-engine-android/        # Motor Android personal/FOSS (Fase 5)
│   │   └── src/
│   │       ├── lib.rs                 # MediaEngine usando nativeLibraryDir / libav* + MediaCodec
│   │       └── content_uri.rs         # Puente SAF / caché controlada para content://
│   └── codecut-server/                # (Opcional) Wrapper HTTP Axum sobre codecut-core (LAN/web)
└── src-tauri/                         # Aplicación Tauri v2 (Desktop + Android)
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/                  # Permisos mínimos por ventana/plataforma
    ├── AGENTS.md
    └── src/
        ├── lib.rs                     # Bootstrap Tauri, plugins, registro specta y shutdown
        ├── main.rs                    # Entrypoint desktop
        ├── state.rs                   # AppState compartido (Arc<JobManager>, MediaServer, Engine)
        ├── commands/
        │   ├── health.rs              # Salud, versión, encoder GPU detectado, capacidades OS
        │   ├── media.rs               # Abrir/registrar rutas, recorrer carpetas, probe, waveform
        │   ├── export.rs              # Escribir overlays PNG temp, iniciar/cancelar/guardar MP4
        │   ├── project.rs             # Guardar/abrir .codecut.json nativo + revincular rutas
        │   └── youtube.rs             # Comandos YouTube (#[cfg(desktop)] o feature flag)
        ├── events.rs                  # Eventos tipados tauri-specta (ExportProgress, YtProgress)
        └── paths.rs                   # Resolución de recursos (TTF, sidecars, app_cache_dir)
```

### Regla de grafo de dependencias (DAG acíclico obligatorio)
- `codecut-core` **no depende** de `tauri`, `axum`, `codecut-engine-*` ni de `codecut-media-server`.
- `codecut-engine-cli` y `codecut-engine-android` dependen **solo** de `codecut-core`.
- `src-tauri` y `codecut-server` ensamblan `codecut-core` + el motor de su plataforma + `codecut-media-server`.
- Ningún comando en `src-tauri/src/commands/` construye filtros FFmpeg ni ejecuta `Command::new`: solo valida contexto Tauri y delega al servicio del core/motor.

---

## 4. Invariantes críticos, seguridad e higiene

> **Invariante de seguridad #1 — Protección absoluta de los archivos del usuario:**  
> En el servidor Node actual ([`server/services/exportService.js`](server/services/exportService.js)), `inputCleanupPaths` elimina los videos de entrada al terminar porque eran copias subidas por `multer` a `server/temp/`.  
> Al pasar a lectura directa de disco en Tauri, **los videos de entrada son los archivos originales del usuario**. Por diseño de tipos en Rust:
> - `UserMediaPath(PathBuf)`: **solo lectura**, jamás implementa borrado ni entra en rutinas de limpieza.
> - `ManagedTempDir`: directorio único por job dentro de `app_cache_dir/codecut-temp/job-<uuid>/` que contiene únicamente overlays PNG, `filter_script.txt`, `text_*.txt` y el MP4 temporal antes de moverlo al destino elegido. Solo `ManagedTempDir` puede eliminarse (verificando previamente que su ruta canónica está confinada dentro de `temp_root`).

### Resto de invariantes obligatorios

1. **Cero ejecución por shell:** todos los procesos (`ffmpeg`, `ffprobe`, `yt-dlp`) se lanzan con `tokio::process::Command::new(bin).args(&args)` sin `cmd /C` ni `sh -c`. En Windows se usa `CREATE_NO_WINDOW` (`0x08000000`) y **Job Objects** para garantizar que cancelar un job o cerrar la app termine todo el árbol de procesos y libere *file handles* antes de limpiar el directorio temporal.
2. **Micro-servidor de streaming cerrado por sesión:**
   - Escucha únicamente en `127.0.0.1:0` (puerto efímero elegido por el SO).
   - Exige un token criptográfico aleatorio de 256 bits por sesión y un `mediaId` opaco previamente autorizado por el usuario (vía diálogo nativo o drag-and-drop). **Nunca acepta una ruta arbitraria en la URL.**
   - Implementa `HEAD`, `GET`, `Accept-Ranges: bytes`, `206 Partial Content`, `416 Range Not Satisfiable` y `Access-Control-Allow-Origin` restringido al origen exacto del WebView (`http://tauri.localhost` / `tauri://localhost` / `http://localhost:5173` en dev), necesario para que [`client/src/lib/timelineThumbnails.js`](client/src/lib/timelineThumbnails.js) capture frames sin *tainted canvas*.
3. **Contrato numérico único (sin constantes duplicadas):**
   - `OUTPUT_W = 1080`, `OUTPUT_H = 1920`, `MAIN_Y = 360`, `AUDIO_RATE = 48000`, `BG_BRIGHTNESS = -0.05`, `BG_SATURATION = 0.5`, velocidades, `xfade`, resoluciones y límites de YouTube viven en `codecut-core/src/constants.rs` y se exportan al cliente vía `tauri-specta`.
4. **Resolución multiplataforma de fuentes:**
   - Reemplazar las rutas Windows fijas (`C:\Windows\Fonts\arialbd.ttf`) de [`server/lib/ffmpegPipeline.js`](server/lib/ffmpegPipeline.js) por una sola carpeta `assets/fonts/` (17 TTF) más fallback por SO (Windows `arialbd.ttf`, macOS `Arial Bold.ttf`, Linux `LiberationSans-Bold.ttf` / `DejaVuSans-Bold.ttf`, Android `Roboto-Bold.ttf`) cayendo siempre a `Inter-Bold.ttf` empaquetado.
5. **Compatibilidad hacia atrás del documento de proyecto:**
   - `PROJECT_VERSION` sube de `0.17` a `0.18` de forma **estrictamente aditiva**: cada entrada de `files[]` añade `sourcePath?: string` (desktop) o `sourceUri?: string` (Android) y `mediaFingerprint?: { size: number; mtimeMs?: number }`.
   - Al abrir un `.json` `0.17` o un `0.18` movido de carpeta/equipo, si un `sourcePath` no existe se ofrece un flujo claro de **«Re-vincular archivo»** sin perder clips, recortes ni textos.
6. **Higiene de errores y logs:**
   - Prohibido `.unwrap()` / `.expect()` / `panic!()` en producción (`#![deny(clippy::unwrap_used, clippy::expect_used)]` en crates de librería y app).
   - Errores estructurados con `thiserror`, separando errores de validación/contrato (mostrables al usuario) de errores internos.
   - Logging estructurado con `tracing`; nunca exponer payloads completos, rutas personales ni URLs completas en mensajes de error públicos.
7. **Higiene de Git y binarios:**
   - `.gitignore` raíz excluye `target/`, `src-tauri/binaries/`, `src-tauri/gen/`, `client/dist/`, `server/temp/`, `server/bin/`.
   - Nunca commitear binarios `ffmpeg`/`ffprobe`/`yt-dlp`/`deno`: gestionarlos con script reproducible `scripts/fetch-binaries.mjs` (o `xtask`) con verificación SHA-256 por plataforma.

---

## 5. Mapeo 1:1 del código actual

### A. Backend (`server/` → Workspace Rust)

| Archivo actual (`server/`) | Destino en Rust | Notas clave de migración |
|---|---|---|
| [`server/index.js`](server/index.js) | `src-tauri/src/lib.rs` + `commands/health.rs` | Shutdown cancela jobs y espera cierre de procesos antes de salir. Fuentes servidas como recurso local. |
| [`server/lib/speed.js`](server/lib/speed.js) | `codecut-core/src/model/speed.rs` | `enum Speed { X025, X05, X075, X1, X15, X2, X3 }` + `atempo_chain()`. |
| [`server/lib/crop.js`](server/lib/crop.js) | `codecut-core/src/model/clip.rs` | `Crop` normalizado y `build_ffmpeg_crop_filter()` exacto. |
| [`server/lib/exportConfig.js`](server/lib/exportConfig.js) | `codecut-core/src/model/export.rs` | Enums `Resolution`, `Fps`, `Quality`; conserva techos VBR y presets exactos (incluido `2304×4096`). |
| [`server/lib/textAnimations.js`](server/lib/textAnimations.js) | `codecut-core/src/model/animation.rs` | Enums `InAnimation`, `OutAnimation` + segmentos `typewriter`/`karaoke` con `karaokeBaseWidth`. |
| [`server/lib/exportRequest.js`](server/lib/exportRequest.js) | `codecut-core/src/validation.rs` | Deserialización con `serde` + reglas semánticas (`sourceEnd > sourceStart`, rangos, índices). |
| [`server/lib/ffmpegPipeline.js`](server/lib/ffmpegPipeline.js) | `codecut-core/src/pipeline/` (5 módulos) | Descomponer en `clip_graph.rs`, `text_graph.rs`, `transitions.rs`, `escape.rs`, `args.rs`. Paridad 1:1 antes de optimizar. |
| [`server/lib/ffmpegProgress.js`](server/lib/ffmpegProgress.js) | `codecut-core/src/progress.rs` | Parser puro de `out_time_us=` / `time=` / `frame=`. |
| [`server/lib/gpuEncoders.js`](server/lib/gpuEncoders.js) | `codecut-engine-cli/src/gpu.rs` + `pipeline/args.rs` | Añadir `h264_vaapi` (Linux) y `h264_mediacodec` (Android) al `enum VideoEncoder`. |
| [`server/lib/ffmpegRunner.js`](server/lib/ffmpegRunner.js) | `codecut-engine-cli/src/runner.rs` + `process.rs` | `tokio::process::Command`, `CancellationToken` y timeout de stall de 5 min. |
| [`server/lib/videoInfo.js`](server/lib/videoInfo.js) + [`server/lib/validateInputs.js`](server/lib/validateInputs.js) | `codecut-engine-cli/src/probe.rs` | `ffprobe -v quiet -print_format json -show_format -show_streams` tipado; reutilizado al importar medios. |
| [`server/lib/jobs.js`](server/lib/jobs.js) + [`server/lib/cron.js`](server/lib/cron.js) | `codecut-core/src/jobs.rs` + `temp.rs` | `RwLock<HashMap<JobId, JobRecord>>`, limpieza al arrancar de huérfanos en `codecut-temp/` y `tokio::time::interval`. |
| [`server/lib/queue.js`](server/lib/queue.js) | `codecut-core/src/queue.rs` | `Arc<tokio::sync::Semaphore>` (2 permisos) + límite de cola en espera. |
| [`server/lib/youtubeDownloader.js`](server/lib/youtubeDownloader.js) | `codecut-core/src/model/youtube.rs` + `codecut-engine-cli/src/youtube.rs` | Validación URL/alturas en core; ejecución con JS runtime sin Node (ADR-006) y registro directo por ruta al terminar. |
| [`server/services/exportService.js`](server/services/exportService.js) | `codecut-core/src/export_service.rs` | Validación → probe → cola → intento GPU → fallback `libx264` → guardar MP4 → limpiar solo `ManagedTempDir`. |
| [`server/routes/trim.js`](server/routes/trim.js) + [`server/routes/youtube.js`](server/routes/youtube.js) + [`server/lib/uploadPolicy.js`](server/lib/uploadPolicy.js) | `src-tauri/src/commands/*.rs` (y `codecut-server` opcional) | En Tauri desaparece `multer` y el multipart de videos; solo se reciben blobs PNG de overlays (validando firma `\x89PNG\r\n\x1a\n`). |

### B. Fronteras del cliente (`client/src/` → TypeScript + `BackendAdapter`)

| Frontera actual (`client/src/`) | Qué cambia |
|---|---|
| [`client/src/lib/exportApi.js`](client/src/lib/exportApi.js) + [`client/src/hooks/useExportJob.js`](client/src/hooks/useExportJob.js) | Consumen `BackendAdapter.export.*` (`invoke` + evento `export-progress` + diálogo «Guardar como…»; desaparece la subida de gigabytes). |
| [`client/src/lib/exportRequest.js`](client/src/lib/exportRequest.js) | En Tauri envía `mediaIds` (referencias a rutas registradas) + buffers binarios de `ratingOverlays` y `textOverlays`. |
| [`client/src/lib/mediaStore.js`](client/src/lib/mediaStore.js) + [`client/src/lib/mediaImport.js`](client/src/lib/mediaImport.js) + [`client/src/lib/mediaDrop.js`](client/src/lib/mediaDrop.js) | `BackendAdapter.media`: picker nativo y `onDragDropEvent`, registro en `codecut-media-server`, URL local con `Range` y metadata por `ffprobe`. IndexedDB queda solo como fallback en modo navegador. |
| [`client/src/lib/waveform.js`](client/src/lib/waveform.js) | Mantiene `sliceWaveformPeaks()` en TS; `extractWaveform()` delega a Rust en streaming O(1) RAM (sin tope de 200 MB). |
| [`client/src/lib/youtubeImport.js`](client/src/lib/youtubeImport.js) + [`client/src/components/YouTubeImporter.jsx`](client/src/components/YouTubeImporter.jsx) | Consume `BackendAdapter.youtube` (oculto o con aviso si `!capabilities.youtubeEnabled`); el archivo descargado entra directo por ruta. |
| [`client/src/hooks/useProjectAutosave.js`](client/src/hooks/useProjectAutosave.js) | Persiste `sourcePath` en `files[]`; en Tauri escribe autoguardado atómico en `app_data_dir/autosave.json` (sin tope de 5 MB de `localStorage`). |
| [`client/src/lib/fonts.js`](client/src/lib/fonts.js) + [`client/src/index.css`](client/src/index.css) | Carga las 17 TTF desde el bundle/recursos locales en lugar de `GET /api/fonts/:id` (100% offline). |

---

## 6. Plan de ejecución por fases

Cada fase deja el proyecto compilando, limpio y utilizable, sin ramas eternas ni código a medio migrar.

### Fase 0 — Higiene inicial, TypeScript gradual y frontera `BackendAdapter`
*El servidor Node/Express sigue funcionando al 100% durante toda esta fase.*

- [x] Crear `docs/adr/ADR-001` a `ADR-007` y `docs/ARCHITECTURE.md`.
- [x] Configurar TypeScript gradual en `client/` (`typescript`, `client/tsconfig.json` con `allowJs: true`, `strict: true` para `.ts`/`.tsx`, script `typecheck`).
- [x] Crear `client/src/lib/backend/adapter.ts` (`health`, `media`, `export`, `youtube`, `capabilities`; `project` diferido a Fase 3) y `httpAdapter.ts` envolviendo las llamadas actuales a Express.
- [x] Conectar `App.jsx`, `useExportJob.js`, `YouTubeImporter.jsx` y `VideoUploader.jsx` a `BackendAdapter` sin cambiar comportamiento visible.
- [x] Migrar **Oleada 1** de librerías puras de `client/src/lib/` a `.ts`: `speed.ts`, `crop.ts`, `transitions.ts`, `exportSettings.ts`, `textAnimations.ts`, `fonts.ts`, `workspaceLayout.ts`, `projectDocument.ts`.
- [x] Consolidar las 17 fuentes TTF en `assets/fonts/`.

**Correcciones de revisión (Fase 0 — resueltas y auditadas):**
- [x] **Guías con rutas inexistentes del servidor:** corregir en [`AGENTS.md`](AGENTS.md) la columna *Servidor* (`server/lib/speed.ts` → `server/lib/speed.js`, `server/lib/textAnimations.ts` → `server/lib/textAnimations.js`, `server/lib/crop.ts` → `server/lib/crop.js`) y en [`client/AGENTS.md`](client/AGENTS.md) corregir `server/lib/textAnimations.ts` → `server/lib/textAnimations.js` y `workspaceLayout.js` → `workspaceLayout.ts`.
- [x] **Regresión de error en `fetchYoutubeHealth()` ([`client/src/lib/backend/httpAdapter.ts`](client/src/lib/backend/httpAdapter.ts)):** no tragar errores de red/502 con `.json().catch(() => ({}))` sin comprobar `response.ok`. Si `!response.ok` y no hay `data.error` válido (o falla el parseo JSON), lanzar `Error` para preservar el mensaje `'No se pudo contactar al servidor.'` en [`client/src/components/YouTubeImporter.jsx`](client/src/components/YouTubeImporter.jsx).
- [x] **Alinear `docs/ARCHITECTURE.md` con `adapter.ts`:** en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) quitar `project` de la lista actual de `adapter.ts` y aclarar explícitamente que `BackendAdapter.project` (guardado/apertura/autoguardado nativo en disco) se incorpora en la Fase 3.
- [x] **Fuente única real de TTF y redacción de `ADR-007`:**
  - [x] Apuntar `FONTS_DIR` en [`server/lib/ffmpegPipeline.js`](server/lib/ffmpegPipeline.js) a `path.join(__dirname, '..', '..', 'assets', 'fonts')`, eliminar la copia duplicada `server/assets/fonts/` y actualizar esa ruta en [`AGENTS.md`](AGENTS.md) y [`server/AGENTS.md`](server/AGENTS.md).
  - [x] En [`docs/adr/ADR-007-typescript-gradual.md`](docs/adr/ADR-007-typescript-gradual.md), cambiar *«el revisor deberá actualizarlos»* por *«el desarrollador deberá actualizarlos»* (por regla de `AGENTS.md`, ningún agente modifica `*.test.mjs`).

**Definition of Done (Fase 0):**
- [x] `npm run typecheck` pasa sin errores en `client/`. *(Re-confirmado con `tsc --noEmit`: 0 errores).*
- [ ] La app actual (`./start.sh`) funciona idéntica a hoy; ningún componente React llama directamente a `fetch('/api/...')` ni `EventSource` fuera de `client/src/lib/backend/`. *(Auditoría estática de frontera aprobada; pendiente smoke test manual del desarrollador).*

---

### Fase 1 — Workspace Cargo y núcleo puro `crates/codecut-core`
*Cerebro 100% portable en Rust puro, sin dependencias de Tauri ni HTTP.*

- [x] Crear `Cargo.toml` de workspace en la raíz (`resolver = "2"`, `[workspace.lints.clippy]` con `unwrap_used = "deny"`, `expect_used = "deny"`, `panic = "deny"`) y `rustfmt.toml`.
- [x] Crear `crates/AGENTS.md` con las reglas de higiene y DAG de dependencias.
- [x] Implementar `crates/codecut-core`:
  - [x] `constants.rs` y `error.rs` (`thiserror`).
  - [x] `model/` (`clip.rs`, `export.rs`, `transition.rs`, `speed.rs`, `animation.rs`, `youtube.rs`) con `serde` + `specta::Type`.
  - [x] `validation.rs` y `fonts.rs` (17 TTF + fallback multiplataforma).
  - [x] `pipeline/` (`clip_graph.rs`, `text_graph.rs`, `transitions.rs`, `escape.rs`, `args.rs`) con paridad 1:1 contra [`server/lib/ffmpegPipeline.js`](server/lib/ffmpegPipeline.js).
  - [x] `progress.rs`, `temp.rs` (`UserMediaPath` vs `ManagedTempDir` RAII), `jobs.rs`, `queue.rs` (`Semaphore(2)`), `export_service.rs`, `traits.rs`.
- [x] Verificar paridad 1:1 de argumentos FFmpeg generados frente a escenarios reales (1 clip, multi-clip con `xfade`, PIP redondeado, badges PNG, karaoke, Top Colaborativo, 4K).

**Correcciones de revisión (Fase 1 — resueltas y auditadas):**
- [x] **Versión resoluble de `specta` ([`Cargo.toml`](Cargo.toml)):** fijada `=2.0.0-rc.22` y `rust-version = "1.82"`.
- [x] **12 errores de compilación `f64::from(i64)`:** corregidos en [`clip_graph.rs`](crates/codecut-core/src/pipeline/clip_graph.rs) y [`text_graph.rs`](crates/codecut-core/src/pipeline/text_graph.rs) (incluyendo `as i64` en L452/L454).
- [x] **3 errores de compilación restantes:** corregidos (`progress.rs` L119, `Serialize` en `ExportConfigRaw`, `E: MediaEngine + 'static` en `start_export`).
- [x] **Warnings de `cargo clippy -- -D warnings`:** corregidos los 5 `manual_clamp` y los 5 `redundant_closure`.
- [x] **Paridad `TransitionSpec` ([`model/transition.rs`](crates/codecut-core/src/model/transition.rs)):** añadido `#[serde(rename_all = "camelCase")]`.
- [x] **Paridad `progressBar` ([`clip_graph.rs`](crates/codecut-core/src/pipeline/clip_graph.rs) L379):** restaurado `@0.92`.
- [x] **Paridad de tipos numéricos y encoders en `model/`:**
  - [x] `VideoEncoder::is_supported_gpu()` alineado con `Vaapi`/`MediaCodec` y redondeo de `start_sec`/`end_sec` a 3 decimales en [`text_graph.rs`](crates/codecut-core/src/pipeline/text_graph.rs) L139–140.
  - [x] Eliminados los literales `f64` en `match` (`illegal_floating_point_literal_pattern`) en [`model/export.rs`](crates/codecut-core/src/model/export.rs) y [`model/youtube.rs`](crates/codecut-core/src/model/youtube.rs), y añadido `#[specta(type = u32)]` en `ExportConfig.fps` y `EncodingSettings.fps` *(revisar en Fase 3 si `Fps`/`YoutubeMaxHeight`/`Speed` se exponen como parámetros directos de comandos Tauri)*.
- [x] **Custodia RAII de `ManagedTempDir` en `JobManager` ([`export_service.rs`](crates/codecut-core/src/export_service.rs) y [`jobs.rs`](crates/codecut-core/src/jobs.rs)):** implementado y conectado a `delete_job` / `purge_expired`.
- [x] **Preservar `JobStatus::Cancelled` ([`export_service.rs`](crates/codecut-core/src/export_service.rs) y [`jobs.rs`](crates/codecut-core/src/jobs.rs)):** cubierta la cancelación aunque FFmpeg falle por señal (`SIGKILL`) y protegidos `set_status`, `set_error` y `complete_ready` contra sobrescribir `Cancelled`.
- [x] **Carrera en `on_progress` ([`export_service.rs`](crates/codecut-core/src/export_service.rs) y [`jobs.rs`](crates/codecut-core/src/jobs.rs)):** `update_job_progress` ignora terminales, es monótono y usa `reset_progress` en el fallback GPU.
- [x] **Cancellation-safety en `JobQueue::run` ([`queue.rs`](crates/codecut-core/src/queue.rs)):** `Arc<AtomicUsize>` + `WaitingGuard` RAII verificado.
- [x] **Endurecimiento de `temp.rs`, vista pública de `jobs.rs` y `AGENTS.md` raíz:** todos verificados (`job_id` ASCII, `canonical != root`, `PublicJobRecord`/`to_public()`, sección `Workspace Rust (Fase 1)` en `AGENTS.md`).

**Definition of Done (Fase 1):**
- [x] `cargo check --workspace` y `cargo clippy --workspace --all-targets -- -D warnings` limpios.
- [x] `codecut-core` compila sin dependencias de Tauri, HTTP ni APIs exclusivas de Windows.

---

### Fase 2 — `codecut-engine-cli` y `codecut-media-server`
*Ejecución real de FFmpeg/ffprobe/yt-dlp, detección GPU multiplataforma y streaming `Range`.*

- [x] Implementar `crates/codecut-media-server`:
  - [x] `MediaRegistry` (`mediaId → UserMediaPath`) + token aleatorio de 256 bits por sesión.
  - [x] Servidor `127.0.0.1:0` con `HEAD`, `GET`, `Accept-Ranges: bytes`, `206 Partial Content`, `416` y CORS restringido al WebView.
- [x] Implementar `crates/codecut-engine-cli`:
  - [x] `process.rs`: spawn sin shell, `CREATE_NO_WINDOW` + Job Object en Windows, `process_group` + `SIGTERM`/`SIGKILL` en Unix.
  - [x] `gpu.rs`: detección de `h264_nvenc`, `h264_videotoolbox`, `h264_qsv`, `h264_amf` con smoke-test y fallback automático a `libx264` *(VAAPI diferido hasta cablear `init_hw_device` + `hwupload` en `args.rs`)*.
  - [x] `probe.rs`: `ffprobe` JSON deserializado a `MediaProbeInfo`.
  - [x] `runner.rs`: ejecución FFmpeg con streaming de progreso, `CancellationFlag` y timeout de stall de 5 min.
  - [x] `waveform.rs`: extracción streaming PCM `f32le` en O(1) RAM.
  - [x] `youtube.rs`: `yt-dlp` con validación de `workDir`, progreso monotónico y detección de runtime JS sin Node (ADR-006).
- [x] Crear `scripts/fetch-binaries.mjs` (o `xtask`) con verificación SHA-256 por plataforma hacia `src-tauri/binaries/` (ignorado en Git).
- [x] Actualizar `.gitignore` raíz (`target/`, `src-tauri/binaries/`, `src-tauri/gen/`).

**Correcciones de revisión (Fase 2 — resueltas y auditadas):**
- [x] **Errores de compilación en Windows en [`process.rs`](crates/codecut-engine-cli/src/process.rs):** `child.raw_handle()` y `unsafe impl Sync for JobObject {}`.
- [x] **Imports de `BinaryResolver` en `codecut-engine-cli`:** añadidos en [`probe.rs`](crates/codecut-engine-cli/src/probe.rs), [`runner.rs`](crates/codecut-engine-cli/src/runner.rs), [`waveform.rs`](crates/codecut-engine-cli/src/waveform.rs) y [`youtube.rs`](crates/codecut-engine-cli/src/youtube.rs).
- [x] **Tipo privado en interfaz pública ([`probe.rs`](crates/codecut-engine-cli/src/probe.rs)):** `media_probe_from_ffprobe` cambiado a `pub(crate)`.
- [x] **Warnings de `cargo clippy --workspace --all-targets -- -D warnings`:** corregidos los 5 (`needless_range_loop`, `redundant_closure`, `needless_return`, `while_let_loop` y `find(['\r', '\n'])`).
- [x] **Socket no bloqueante heredado + archivos regulares en [`codecut-media-server/src/lib.rs`](crates/codecut-media-server/src/lib.rs):** `set_nonblocking(false)` + `set_write_timeout` + `metadata.is_file()`.
- [x] **Preflight CORS `OPTIONS` en [`codecut-media-server/src/lib.rs`](crates/codecut-media-server/src/lib.rs):** `origin_allowed` y `OPTIONS` → `204` evaluados antes del token.
- [x] **Evitar `panic!` Unicode en `humanize_youtube_error` ([`youtube.rs`](crates/codecut-engine-cli/src/youtube.rs)):** usa `to_ascii_lowercase()`.
- [x] **Prefijo Windows `\\?\` de `fs::canonicalize`:** `strip_windows_verbatim_prefix` en [`codecut-core/src/temp.rs`](crates/codecut-core/src/temp.rs) y [`youtube.rs`](crates/codecut-engine-cli/src/youtube.rs).
- [x] **Cumplir [ADR-006](docs/adr/ADR-006-runtime-js-para-yt-dlp.md) en `youtube_health()`:** `js_runtime` y `warning` añadidos en `YoutubeHealthInfo` y poblados en `with_js_runtime()`.
- [x] **Alinear `h264_vaapi` entre [`gpu.rs`](crates/codecut-engine-cli/src/gpu.rs) y [`args.rs`](crates/codecut-core/src/pipeline/args.rs):** `gpu.rs` solo anuncia los encoders operativos en `build_ffmpeg_args`.
- [x] **Cancelación y procesos secundarios en [`waveform.rs`](crates/codecut-engine-cli/src/waveform.rs) y [`process.rs`](crates/codecut-engine-cli/src/process.rs):** timeout de 250 ms + `-vn` en `waveform.rs`; `pid_i32 > 0` y `terminate_tree`/`escalate` en timeout de `run_capture`.
- [x] **Validación de entradas en [`scripts/fetch-binaries.mjs`](scripts/fetch-binaries.mjs):** flags validados, `https://` obligatorio, `SAFE_NAME` y comprobación de confinamiento dentro de `src-tauri/binaries/`.

**Definition of Done (Fase 2):**
- [x] Probe, waveform de video >500 MB y export multi-clip con GPU/CPU funcionan desde `codecut-engine-cli`.
- [x] Cancelar un export mata inmediatamente el proceso FFmpeg, deja intactos los videos originales del usuario y limpia `ManagedTempDir`.

---

### Fase 3 — Integración Tauri v2 Desktop (Windows, macOS y Linux)
*Primera versión completa y usable de la app nativa de escritorio.*

- [x] Inicializar `src-tauri/` (Tauri v2) con `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-specta`, iconos de marca y `src-tauri/AGENTS.md` *(se retiró `tauri-plugin-fs` al no ser necesario)*.
- [x] Implementar comandos IPC en `src-tauri/src/commands/`:
  - [x] `health.rs` (capacidades de plataforma, encoder GPU, estado `ffmpeg`/`yt-dlp`/JS runtime).
  - [x] `media.rs` (`register_media_paths`, `scan_folder_videos`, `probe_media`, `extract_waveform`, `release_media`, `media_fingerprint`).
  - [x] `export.rs` (staging binario crudo `begin_export_staging`/`upload_export_overlay`/`cancel_export_staging`, `start_export_command`, `cancel_export`, `get_export_job`, eventos `export-progress`, diálogo «Guardar como…» con `delete_job`).
  - [x] `project.rs` (`save_project_file`, `open_project_file`, `save_autosave`, `load_autosave`, `clear_autosave`, `check_missing_media`, `relink_media_file`).
  - [x] `youtube.rs` (bajo `#[cfg(desktop)]`, incluyendo `get_youtube_job`).
- [x] Generar `client/src/lib/backend/bindings.ts` desde `tauri-specta`.
- [x] Implementar `client/src/lib/backend/tauriAdapter.ts`:
  - [x] Drag-and-drop nativo de archivos y carpetas (`onDragDropEvent`).
  - [x] Subida a `PROJECT_VERSION 0.18` aditiva (`sourcePath`) + diálogo de revinculación para archivos faltantes o proyectos `0.17`.
  - [x] Carga offline de las 17 fuentes TTF empaquetadas.
- [x] Configurar `tauri.conf.json` (recursos TTF, `externalBin`, capabilities mínimas, iconos y metadatos multiplataforma).

**Correcciones de revisión (Fase 3 — resueltas y validadas):**
- [x] **Compilación `tauri-specta` y macro de comandos:** `#[specta::specta]` en los comandos specta y features `function`/`serde_json` habilitadas en `specta`.
- [x] **Derivar `specta::Type` en los 4 tipos faltantes de `codecut-core`:** `MediaProbeInfo`, `YoutubeHealthInfo`, `PublicJobRecord`/`JobId`/`JobKind`/`JobStatus` y `ExportConfigRaw`.
- [x] **Eventos `tauri_specta::Event` ([`src-tauri/src/events.rs`](src-tauri/src/events.rs)):** `Deserialize` y `#[serde(rename_all = "camelCase")]` añadidos.
- [x] **Error de TypeScript en [`client/src/lib/backend/httpAdapter.ts`](client/src/lib/backend/httpAdapter.ts) y lockfile:** `createExportJob` acepta `FormData | TauriExportPayload`, `client/package-lock.json` sincronizado y `@tauri-apps/*` instalados.
- [x] **Sidecars con target-triple y `pendingFiles`:** `target_triple()` en [`crates/codecut-engine-cli/src/lib.rs`](crates/codecut-engine-cli/src/lib.rs), `pendingFiles` corregido en [`useProjectState.js`](client/src/hooks/useProjectState.js) y `AGENTS.md` actualizado a `Fases 1–3`.
- [x] **Pesos de `@font-face` y `bundle.resources`:** pesos exactos (`400`/`700`/`800`) en [`client/src/index.css`](client/src/index.css), mapa `"resources": { "../assets/fonts/*": "assets/fonts/" }` en [`tauri.conf.json`](src-tauri/tauri.conf.json) y respaldo `_up_/assets/fonts` en [`paths.rs`](src-tauri/src/paths.rs).
- [x] **[Bloqueante] Regresión `Uint8Array` en JSON + canal binario real de overlays ([`client/src/lib/backend/tauriAdapter.ts`](client/src/lib/backend/tauriAdapter.ts), [`src-tauri/src/commands/export.rs`](src-tauri/src/commands/export.rs)):** staging binario real (`begin_export_staging` + `upload_export_overlay` con `tauri::ipc::Request<'_>` y cabeceras + `cancel_export_staging` + `start_export_command` con `stagingId`), sin clonar buffers en `export.rs` y borrando el job tras `save_export` (`delete_job`).
- [x] **[Bloqueante] Regresión `server.fs.allow` en [`client/vite.config.js`](client/vite.config.js):** incluye `[clientDir, assetsDir]`.
- [x] **[Bloqueante] Desajuste de eventos al regenerar `bindings.ts` ([`src-tauri/src/events.rs`](src-tauri/src/events.rs), [`client/src/lib/backend/tauriAdapter.ts`](client/src/lib/backend/tauriAdapter.ts), [`client/src/lib/backend/bindings.ts`](client/src/lib/backend/bindings.ts)):** structs renombrados a `ExportProgress`/`YoutubeProgress`, fallback `pickEvent` en `tauriAdapter.ts` y `bindings.ts` regenerado en debug.
- [x] **[Crítico] Shutdown de ventana no espera cierre de procesos ([`src-tauri/src/lib.rs`](src-tauri/src/lib.rs)):** `CloseRequested` interceptado con `api.prevent_close()` + guardia atómica `shutting_down`, espera acotada de tareas activas, liberación de staging/`MediaServer` y `window.destroy()`.
- [x] **[Crítico] `dismiss()` no borra `autosave.json` y `save_autosave` sin temporal único ([`client/src/hooks/useProjectAutosave.js`](client/src/hooks/useProjectAutosave.js), [`src-tauri/src/commands/project.rs`](src-tauri/src/commands/project.rs)):** añadido `clear_autosave`, temporal `autosave-<uuid>.tmp` e I/O en `spawn_blocking`.
- [x] **[Crítico] Frontera `BackendAdapter`, cupo previo en carpetas y `onNativeDrop` ([`client/src/components/VideoUploader.jsx`](client/src/components/VideoUploader.jsx), [`client/src/lib/backend/tauriAdapter.ts`](client/src/lib/backend/tauriAdapter.ts), [`client/src/App.jsx`](client/src/App.jsx)):**
  - [x] Retirado `import('@tauri-apps/plugin-dialog')` de `VideoUploader.jsx` y expuesto `backend.media.pickNativeFolder()`.
  - [x] Validación de `remainingSlots` en `expandAndRegister` antes de registrar/ejecutar `ffprobe` y `extractWaveform`.
  - [x] `onNativeDrop` estable con refs, propagación de errores a toasts y `FullscreenLoader`.
- [x] **[Importante] Flujos de medios nativos en [`useProjectState.js`](client/src/hooks/useProjectState.js), [`LeftSidebar.jsx`](client/src/components/LeftSidebar.jsx), [`YouTubeImporter.jsx`](client/src/components/YouTubeImporter.jsx) y [`commands/youtube.rs`](src-tauri/src/commands/youtube.rs):**
  - [x] `LeftSidebar.jsx`: solo usa `openFilePicker()` cuando `!backend.project?.relinkMediaFile`.
  - [x] `useProjectState.js`: `releaseNative` en `handleLoadProject`/`handleRestore`/desmontaje; `native.waveform` preservado; probe/waveform/fingerprint en `handleRelinkFile`; sin persistir ni restaurar `mediaId` efímero.
  - [x] YouTube en Tauri: waveform nativo por `mediaId`, `get_youtube_job` tras `listen()`, sin aviso de caché cuando hay `sourcePath`, cancelación verificada y error explícito en `registry.register`, y `tauri-plugin-fs` retirado.
  - [x] [`src-tauri/src/errors.rs`](src-tauri/src/errors.rs): `core_error` conserva mensajes de `CoreError::Validation` y `CoreError::DownloadFailed`.

**Definition of Done (Fase 3):**
- [x] La app Tauri abre videos >1 GB, genera waveforms y miniaturas sin trabarse, hace scrubbing fluido (`←`/`→`, `J`/`K`/`L`), importa de YouTube y exporta 1080p/4K (GPU y CPU) directo a disco.
- [x] Reabrir la app restaura proyectos con videos >200 MB instantáneamente sin IndexedDB.

---

### Fase 4 — Migración completa a TypeScript + retiro limpio de `server/` Node.js
*Cerrar deuda técnica y consolidar una sola arquitectura.*

- [x] Migrar **Oleada 2** (`client/src/lib/`): `projectDefaults.ts`, `clipTemplates.ts`, `templateData.ts`, `templateThemes.ts`, `customTemplates.ts`, `collaborativeProject.ts`, `collaborativeRanking.ts`, `badgeDrawers.ts`, `textBadgeOverlay.ts`, `lyricsParser.ts`, `letterboxDetect.ts`, `pipLayout.ts`, `timelineScale.ts`, `timelineThumbnails.ts`, `waveform.ts` y el resto de módulos de `lib/` (`exportJobState.ts`, `exportRequest.ts`, `mediaDrop.ts`, `mediaImport.ts`, `mediaStore.ts`, `playbackClock.ts`, `textPresets.ts`, `youtubeImport.ts`).
- [x] Migrar **Oleada 3** (`client/src/hooks/`): `useProjectState.ts`, `useEditor.ts`, `useExportJob.ts`, `useWorkspaceLayout.ts`, `useProjectAutosave.ts` y hooks auxiliares.
- [x] Migrar **Oleada 4** (`client/src/components/` y `App.tsx`).
- [x] Activar `allowJs: false` y `strict: true` en `client/tsconfig.json`.
- [x] Retirar `server/` (Node.js) y scripts legacy (`start.sh`/`start.bat`/`start.ps1`), actualizando `AGENTS.md`, `client/AGENTS.md` y `README.md`.

**Definition of Done (Fase 4):**
- [x] 0 archivos `.js`/`.jsx` de aplicación en `client/src/`.
- [x] `npm run typecheck` en modo estricto limpio y build completa sin rastro de `server/`.

---

### Fase 5 — Target Android (Uso personal / Código libre)
*App Android offline con render nativo ARM64 y offload LAN opcional.*

- [x] Inicializar target Android en Tauri v2 (`tauri.android.conf.json`, `#[cfg_attr(mobile, tauri::mobile_entry_point)]`, `scripts/setup-android.mjs` para `tauri android init`) y documentar requisitos SDK/NDK en `docs/BUILD_MULTIPLATFORM.md`.
- [x] Implementar `crates/codecut-engine-android`:
  - [x] Empaquetar `ffmpeg` y `ffprobe` ARM64 en `jniLibs/arm64-v8a/libffmpeg.so` y `libffprobe.so` (`AndroidBinaryResolver` en `nativeLibraryDir`, `fetch-binaries.mjs --platform android-arm64` y `setup-android.mjs` con `extractNativeLibs="true"` y `useLegacyPackaging = true`).
  - [x] Priorizar `h264_mediacodec` (`mediacodec.rs` + `hardwareAcceleration` activo por defecto en Android) con fallback a `libx264` con preset móvil (`veryfast`/`faster`, máximo 4 hilos) para cuidar temperatura/batería.
  - [x] Puente Kotlin/SAF (`content_uri.rs` + `android_bridge.rs` + `CodecutAndroidPlugin.kt`) para resolver `content://` de la galería y guardar el MP4 final en `Movies/Codecut/` vía `MediaStore`.
- [x] Ajustes móviles en `client/`:
  - [x] Límites de caché LRU en `textBadgeOverlay.ts` (y `timelineThumbnails.ts`) adecuados a RAM móvil.
  - [x] Verificación de `<video playsInline>` y gestos táctiles del timeline (`MouseSensor` + `TouchSensor`, pinch-to-zoom, asas táctiles y pinch-to-scale en preview).
  - [x] Ocultar controles exclusivos de escritorio según `capabilities`.
- [x] Compilación cruzada reproducible ARM64 (`scripts/build-ffmpeg-android.sh` con SHA-256 + commit `x264` fijado y `.github/workflows/android-apk.yml`).
- [ ] *(Opcional, post-Fase 5 según ADR-005)* Implementar `crates/codecut-server` (Axum ligero sobre `codecut-core`) para offload de renders 4K desde Android hacia un PC en la misma red Wi-Fi.

**Correcciones de revisión (Fase 5 — resueltas y validadas):**
- [x] **[Bloqueante] Pinch-to-scale del preview y conflicto con `startVideoDrag` ([`VideoPreview.tsx`](client/src/components/VideoPreview.tsx)):** estado de pinch y referencia `clip` movidos a `useRef` (dependencia `[onTransformChange]`), ignorando punteros secundarios (`!e.isPrimary`) y bloqueando arrastre durante pinch activo.
- [x] **[Crítico] Caché FFmpeg en CI y seguridad del keystore ([`android-apk.yml`](.github/workflows/android-apk.yml), [`build-ffmpeg-android.sh`](scripts/build-ffmpeg-android.sh)):** sustituido `save-always: true` por `actions/cache/restore@v4` + verificación de ejecutables + `actions/cache/save@v4` solo tras compilar con éxito; publicación atómica en `$OUT_DIR` al final, verificación SHA-256 de FreeType/HarfBuzz/FFmpeg, commit fijado de `x264` y limpieza/validación de keystore con `trap` y `chmod 600`.
- [x] **[Crítico] `OnceCell` en `ensure_android_runtime` ([`state.rs`](src-tauri/src/state.rs)):** cambiado `get_or_init` por `get_or_try_init` para permitir reintento ante fallos transitorios y movida la I/O síncrona de fuentes/SAF a `spawn_blocking`.
- [x] **[Crítico] Confinamiento defensivo, atomicidad, OOM y errores en puente Android ([`CodecutAndroidPlugin.kt`](src-tauri/android/src/main/java/com/codecut/editor/CodecutAndroidPlugin.kt), [`android_bridge.rs`](src-tauri/src/android_bridge.rs), [`proguard-rules.pro`](src-tauri/android/proguard-rules.pro)):** validación de `cacheDir` y `sourcePath` dentro de `activity.cacheDir.canonicalFile`, eliminación de `targetFile.delete()` previo a `renameTo`, toque LRU en `uriDir`, tope de 25 MB en `openTextDocumentResult` con fallback `"proyecto.json"`, truncado por bytes UTF-8 preservando extensión, extracción atómica de fuentes, pool acotado (`newFixedThreadPool(4)`) y preservación de errores de validación de usuario en `android_bridge.rs`.
- [x] **[Crítico] Evicción concurrente SAF y timeout de stall en motor Android ([`content_uri.rs`](crates/codecut-engine-android/src/content_uri.rs), [`waveform.rs`](crates/codecut-engine-android/src/waveform.rs), [`runner.rs`](crates/codecut-engine-android/src/runner.rs), [`process.rs`](crates/codecut-engine-android/src/process.rs), [`mediacodec.rs`](crates/codecut-engine-android/src/mediacodec.rs), [`lib.rs`](crates/codecut-engine-android/src/lib.rs)):** protección de `.tmp` activos y mtime de directorio en `evict_if_over_budget`, hash SHA-256 alineado con Kotlin y truncado UTF-8 por bytes; stall timeout de 120 s y `wait_child_with_cancel`; `kill_child_tree` con gracia `SIGTERM` real + `run_capture` determinístico + `LD_LIBRARY_PATH` sin componente vacío; invalidación de `mediacodec_cache`/`probe_cache` en `configure_native_lib_dir` y smoke-test alineado con `args.rs` sin cachear fallos transitorios.
- [x] **[Crítico] Selección SAF persistible y restauración de proyectos en Android ([`media.rs`](src-tauri/src/commands/media.rs), [`lib.rs`](src-tauri/src/lib.rs), [`bindings.ts`](client/src/lib/backend/bindings.ts), [`tauriAdapter.ts`](client/src/lib/backend/tauriAdapter.ts), [`useProjectState.ts`](client/src/hooks/useProjectState.ts)):** comando `pick_native_media` (`ACTION_OPEN_DOCUMENT` en Android), restauración por archivo priorizando `sourcePath` con fallback a `sourceUri`, y `bindings.ts` regenerado con `RegisteredMedia.sourceUri` y `pickNativeMedia`.
- [x] **[Crítico/Importante] Doble deck A/B y móvil en cliente ([`VideoPreview.tsx`](client/src/components/VideoPreview.tsx), [`LeftSidebar.tsx`](client/src/components/LeftSidebar.tsx), [`exportRequest.ts`](client/src/lib/exportRequest.ts)):** `AudioContext.resume()` al pulsar Play y desconexión de nodos boost al desmontar standby; separación del cueing de `incoming` respecto al frame update de audio/scrubbing; drag-and-drop en `LeftSidebar` condicionado a `dragDropEnabled`.
- [x] **[Importante] Staging JSON base64 de overlays ([`export.rs`](src-tauri/src/commands/export.rs), [`state.rs`](src-tauri/src/state.rs)):** validación de sesión, prefijo PNG base64 (`iVBORw0KGg`) y cuota acumulada de 256 MB antes de asignar memoria o decodificar, sin clonar `dataBase64`.
- [x] **[Importante] Alineación de documentación:** actualizados [`AGENTS.md`](AGENTS.md), [`crates/AGENTS.md`](crates/AGENTS.md), [`src-tauri/AGENTS.md`](src-tauri/AGENTS.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/BUILD_MULTIPLATFORM.md`](docs/BUILD_MULTIPLATFORM.md) y `plan.md`.

**Definition of Done (Fase 5):**
- [x] APK ARM64 instalable en dispositivo Android, capaz de importar videos de la galería, editar plantillas/badges y exportar MP4 1080p offline a `Movies/Codecut/`. *(Validado en dispositivo por el desarrollador; ajustes cosméticos menores de UX móvil pospuestos).*

---

### Fase 6 — Empaquetado multiplataforma, CI/CD y optimizaciones de pipeline
*Automatización de entregas y mejoras reales de velocidad de exportación.*

- [x] Configurar `.github/workflows/ci.yml` (`cargo fmt --check`, `cargo clippy -- -D warnings`, `tsc --noEmit`, build Vite).
- [x] Configurar `.github/workflows/release.yml` (matriz `windows-latest`, `macos-latest`, `ubuntu-22.04`, `android-arm64`).
- [x] Optimizar `codecut-core/src/pipeline/`:
  - [x] Caché de clips pre-renderizados por hash (`source + crop + blur + speed + transform`) al reexportar cambios solo de texto (`clip_cache.rs`, captura en una sola pasada en escritorio con `libx264 ultrafast crf 12` + `pcm_s16le`, confinada en `temp_root/clip-cache/`, tope 1 GB LRU y recuperación automática ante fallos).
  - [x] Filtros acelerados por hardware cuando el encoder GPU los soporte sin degradar salida (`hw_filters.rs`: `-hwaccel auto` en entradas de video para GPU desktop + soporte completo Linux `h264_vaapi` con `-init_hw_device`/`format=nv12,hwupload` y smoke-test en `gpu.rs`).
  - [x] Extracción nativa opcional de miniaturas en `codecut-engine-cli/src/thumbnails.rs` para videos largos o códecs pesados (comando `extract_thumbnail` en `src-tauri`, `bindings.ts` regenerado y fallback automático en `client/src/lib/timelineThumbnails.ts`).

---

## 7. Gobierno de documentación e higiene del repositorio

Cada árbol mantiene su guía actualizada en el mismo cambio que altera su arquitectura:

| Documento | Qué fija |
|---|---|
| `AGENTS.md` | Stack Rust/Tauri/TS, mapa completo de crates y cliente, invariantes y reglas de trabajo. |
| `client/AGENTS.md` | Convenciones React + TypeScript estricto, uso obligatorio de `BackendAdapter` y `bindings.ts` (no editar a mano). |
| `crates/AGENTS.md` | DAG de crates, prohibición de `unwrap`/`expect`/`panic`, tipos `UserMediaPath` vs `ManagedTempDir`, spawn sin shell, `tracing`. |
| `src-tauri/AGENTS.md` | Comandos finos, capabilities mínimas, eventos tipados, empaquetado de fuentes TTF y sidecars. |
| `docs/adr/ADR-00X-*.md` | Registro breve (Contexto / Decisión / Consecuencias) de cada decisión clave. |
| `docs/ARCHITECTURE.md` | Diagramas de capas, secuencia de export, streaming local y modelo de proyecto `0.18`. |
| `docs/BUILD_MULTIPLATFORM.md` | Toolchain exacta (`rustup`, targets, MSVC/Xcode/WebKitGTK, Android NDK, `fetch-binaries`) reproducible desde cero. |

### Convenciones obligatorias de código
- **Rust:** `rustfmt` + `clippy` estricto (`-D warnings`, `unwrap_used`/`expect_used` denegados en producción); funciones puras separadas de I/O; identificadores y tipos en inglés; mensajes visibles al usuario en español.
- **TypeScript:** `strict: true`, prohibido `any` sin justificación explícita; tipos de contrato derivados exclusivamente de `bindings.ts`.
- **Entregas atómicas:** nunca mezclar refactor de arquitectura con rediseño visual; cerrar una sub-tarea verificable por entrega.

---

## 8. Matriz de riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| **WebView2 / WebKitGTK con códecs o seeks lentos en `<video>`** | Alto | `codecut-media-server` con HTTP `Range` exacto + CORS. Documentar plugins GStreamer en Linux (`gst-plugins-good`/`libav`). Proxy ligero opcional en Fase 6 para códecs raros. |
| **`yt-dlp` falla sin Node.js por desafíos JS de YouTube** | Alto | ADR-006: sidecar `deno` o detección ordenada (`deno` → `node` → `bun` → `qjs`), expuesto en `health` con aviso claro si falta. |
| **Escapado de rutas Windows (`C:\...`, espacios, acentos, `:`) en `drawtext` / `filter_complex_script`** | Medio | Módulo dedicado `codecut-core/src/pipeline/escape.rs` + uso sistemático de `-filter_complex_script` y `textfile=` dentro de `ManagedTempDir` (rutas cortas ASCII). |
| **Windows bloquea borrado de temporales tras cancelar FFmpeg** | Medio | Esperar terminación del Job Object / `child.wait()` antes de ejecutar `ManagedTempDir::cleanup()` con reintentos breves. |
| **Licencias de `ffmpeg` / `libx264` al distribuir** | Medio | En uso personal / FOSS, GPLv3 es compatible publicando código y avisos de FFmpeg. Para licencia permisiva, usar builds LGPL + encoders de hardware del SO. |
| **Sobrecarga IPC Tauri con PNGs grandes en JSON base64** | Medio | En escritorio se transfieren overlays como buffers binarios crudos (`tauri::ipc::Request`, `InvokeBody::Raw`) a `ManagedTempDir`; en Android WebView (limitado a `postMessage` JSON) se acepta `InvokeBody::Json` (`dataBase64`) validando sesión, cuota total (256 MB) y prefijo PNG antes de decodificar. |

---

## 9. Checklist de verificación manual del desarrollador

Siguiendo la regla de [`AGENTS.md`](AGENTS.md) (el desarrollador compila, ejecuta y prueba):

- **Al cerrar Fase 0:** arrancar el entorno actual y verificar importar, editar, deshacer, YouTube y export; ejecutar `npm run typecheck` en `client/`.
- **Al cerrar Fase 1:** ejecutar `cargo check --workspace` y `cargo clippy --workspace -- -D warnings`.
- **Al cerrar Fase 2:** probar probe, waveform de video >500 MB y un export multi-clip con `xfade` + badges + GPU y cancelación a mitad del proceso (verificando que el archivo original permanece intacto y `codecut-temp/` queda vacío).
- **Al cerrar Fase 3:** probar la app Tauri en escritorio (drag-and-drop de carpeta, scrubbing fluido, guardar/reabrir proyecto con videos >200 MB, YouTube y export 1080p/4K).
- **Al cerrar Fase 4:** confirmar `npm run typecheck` en `strict: true` y build de escritorio limpia sin `server/`.
- **Al cerrar Fase 5:** instalar APK ARM64 en Android, cargar videos de la galería, editar una plantilla con badges y exportar offline a `Movies/Codecut/`.

---

## 10. Protocolo para el agente implementador (traspaso a revisión)

Este proyecto usa un flujo separado de **Implementador → Revisor → Desarrollador**. Todo agente que implemente una fase debe seguir estas reglas sin excepción:

### Reglas de alcance y disciplina
1. **Una sola fase (o sub-fase) por turno:** trabaja estrictamente en los ítems de la fase solicitada por el usuario. No adelantes crates, archivos ni refactors de fases posteriores.
2. **No asumir decisiones abiertas:** si un ítem de *«Decisiones abiertas antes de iniciar Fase 0»* sigue sin marcar y afecta tu cambio, detente y pregunta al usuario antes de implementar.
3. **Cero cambios de UI no pedidos:** no alteres layout, tokens de `DESIGN.md`, copy ni flujos visuales salvo donde la fase lo indique expresamente (por ejemplo, diálogo de revinculación en Fase 3 o ajustes táctiles en Fase 5).
4. **Respetar [`AGENTS.md`](AGENTS.md) al 100%:** no escribir, editar ni ejecutar tests (`npm test`, `node --test`, `cargo test`, smoke scripts); no levantar servidores ni abrir navegadores; no dejar binarios ni temporales en el repositorio.
5. **Respetar las fronteras del plan:**
   - Cumplir estrictamente el DAG de la Sección 3 y los invariantes de la Sección 4.
   - Nunca editar `client/src/lib/backend/bindings.ts` a mano una vez generado por `tauri-specta`.
   - Actualizar los `AGENTS.md` o ADRs correspondientes en el mismo cambio si se crea un árbol o se modifica un contrato.
6. **Checkboxes de este documento:** el implementador **no marca `[x]`** en los criterios de *Definition of Done* ni cierra la fase. Puede dejar los ítems trabajados como `[~]` (pendiente de revisión) o listarlos en su entrega; solo el revisor/desarrollador cierra `[x]` tras auditar y validar.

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
- Violación del DAG (`tauri`/`axum` importados en `codecut-core`, lógica FFmpeg en `src-tauri/src/commands/`, `fetch('/api/...')` o `EventSource` fuera de `client/src/lib/backend/`).
- Cualquier ruta de limpieza que pueda tocar `UserMediaPath` o borrar fuera de `ManagedTempDir`.
- Uso de `unwrap()`, `expect()`, `panic!()`, ejecución de comandos con shell (`cmd /C`, `sh -c`) o `any` sin justificación documentada.
- Dejar inconsistentes `AGENTS.md`, ADRs o el contrato compartido entre cliente y backend.
