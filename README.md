# SiwoCut 9:16

Editor de video vertical 9:16 de escritorio (TikTok, Reels, Shorts). Importa videos locales o enlaces de YouTube, recorta, reordena, diseña textos y badges 2.0, aplica plantillas y temas, ajusta velocidad, audio, recorte de bordes y PIP, y exporta desde 720×1280 hasta 2304×4096 con FFmpeg nativo (CPU o GPU).

Frontend: React 18 + Vite + Tailwind + TypeScript estricto (`allowJs: false`). Backend nativo: Tauri v2 + workspace Rust + FFmpeg/FFprobe + `yt-dlp` + `deno`.

## Estructura

```text
SiwoCut/
├── client/                  # React 18 + Vite + Tailwind + TypeScript estricto
├── crates/
│   ├── codecut-core/        # Núcleo puro: modelos serde/specta, validación, grafo FFmpeg, jobs y cola
│   ├── codecut-engine-cli/  # Motor desktop: spawn sin shell de ffmpeg/ffprobe/yt-dlp, GPU y waveform en streaming
│   └── codecut-media-server/# Micro-servidor local 127.0.0.1:0 con token, mediaId opaco y Range 206
├── src-tauri/               # Shell Tauri v2: comandos IPC finos, diálogos nativos, eventos y bundle
├── assets/fonts/            # 17 fuentes TTF compartidas entre preview y FFmpeg
└── scripts/                 # Descarga verificada por SHA-256 de sidecars (fetch-binaries.mjs)
```

El estado editable del cliente se modifica mediante un reducer puro (`client/src/lib/projectDocument.ts`) con un único historial de undo. Todo acceso del cliente al motor nativo pasa por `client/src/lib/backend/` con bindings tipados generados por `tauri-specta`.

## Requisitos

- Node.js 18+ y npm
- Toolchain Rust estable (`rustup`, `cargo`) + herramientas nativas de compilación del sistema operativo (en Windows: Visual Studio Build Tools C++ + WebView2)
- Tauri CLI v2 (`@tauri-apps/cli`)
- Sidecars nativos en `src-tauri/binaries/` (`ffmpeg`, `ffprobe`, `yt-dlp`, `deno`) descargables y verificados por SHA-256 con `node scripts/fetch-binaries.mjs` (o provistos manualmente según la convención de triple objetivo de Tauri)

## Desarrollo

Instala las dependencias del frontend:

```bash
cd client
npm install
```

En modo escritorio Tauri (en dos terminales o usando el servidor Vite en `:5173`):

```bash
npm --prefix client run dev
```

```bash
tauri dev
```

Verificación estática:

```bash
npm --prefix client run typecheck
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

## Uso

1. En **Mis proyectos**, pulsa **Nuevo proyecto** para elegir videos o **Abrir proyecto** para continuar con un archivo guardado. En escritorio también puedes arrastrar videos o carpetas e importar desde YouTube. El primer video entra en la línea de tiempo y los demás quedan en la biblioteca.
2. Desde la biblioteca de medios, añade más clips al timeline o previsualiza el archivo original.
3. Edita en el timeline: click para activar, arrastra para reordenar, `S` para dividir, recorta bordes y configura transiciones en las costuras.
4. Ajusta recorte de franjas negras (`crop`), transformación, textos (arrastrar, redimensionar, rotar), badges 2.0 (`editorial`, `doodle`, `manga`, `cyber`, `classic`), velocidad, audio (hasta 200%), PIP, plantillas y temas (incluidos temas y plantillas personalizadas).
5. En **Top Colaborativo**, usa **Datos del Top** para completar todas las canciones en una tabla, configurar participantes y registrar notas de 0 a 10; la puntuación total de cada clip se suma automáticamente.
6. **Guardar proyecto** permite revisar el nombre y el destino. Usa **Exportar** para elegir la calidad y generar un MP4 con FFmpeg local. Android guarda el video en `Movies/SiwoCut/` y en escritorio puedes elegir la ubicación del MP4.

El archivo `.siwocut` (formato 0.23) conserva las referencias a los videos y guarda una sola copia de cada imagen repetida. El límite por archivo de proyecto es de 32 MiB en escritorio y Android. La biblioteca guarda las imágenes por separado. Si mueves un video, puedes usar **Re-vincular archivo**. Se siguen abriendo proyectos anteriores `.siwocut`, `.codecut` y `.json`.

Al iniciar, SiwoCut ofrece recuperar el último autoguardado disponible. Al abrir un proyecto, busca una copia más reciente del mismo proyecto y te permite restaurarla o descartarla. En escritorio, al cerrar la ventana con cambios pendientes puedes guardar, descartarlos o cancelar el cierre.

### Datos del Top Colaborativo

Al aplicar la plantilla se abre **Datos del Top**. Puedes volver a abrirlo desde el inspector, incluso con un texto seleccionado.

- Configura una vez el título y los participantes (nombres, fotos y colores). El título se mantiene vinculado entre canciones, incluso si lo editas desde el lienzo.
- Los archivos `Artista - Canción.mp4` precargan canción y artista. Puedes elegir `Canción - Artista` o solo canción. **Completar desde archivos** respeta los datos escritos; marca **Reemplazar** para reinterpretarlos con otro formato. No se consultan servicios externos.
- Guarda un artista predeterminado para clips nuevos y completa los artistas pendientes con un botón.
- Usa puestos descendentes, ascendentes o manuales. La numeración automática sigue el orden del timeline al añadir, borrar, duplicar, dividir o reordenar clips; no ordena por puntuación.
- Edita canciones, artistas y notas en una sola tabla. También puedes pegar filas de Excel/Sheets: canción, artista y una columna de nota por participante, en el orden mostrado. Se admiten coma decimal y encabezados `Canción`/`Artista`; las celdas vacías conservan valores anteriores. Las notas nuevas empiezan vacías y los totales manuales existentes se identifican con **Manual · usar suma**.
- **Aplicar diseño del clip activo a todos** copia posición, fuente, tamaño, colores y estilo visual de los cuatro textos vinculados, conservando contenidos y tiempos. Los clips nuevos heredan el diseño del primer clip del Top. Los clips antiguos sin plantilla pueden prepararse desde el mismo diálogo.
- Las operaciones por lote admiten **Deshacer/Rehacer**. El JSON de proyecto y el autoguardado conservan los campos compartidos; la exportación usa los textos resueltos y las calificaciones visibles.

### YouTube (`yt-dlp` + `deno`)

La importación de YouTube ejecuta `yt-dlp` sin shell desde `codecut-engine-cli` usando `deno` como runtime JavaScript (con fallback a `node` / `bun` / `qjs` si están instalados) y el `ffmpeg` empaquetado. Los binarios sidecar conservan sus propias licencias; consulta [yt-dlp y sus avisos de terceros](https://github.com/yt-dlp/yt-dlp#licensing).

Se aceptan videos públicos individuales en 720p, 1080p, 1440p o 2160p. Un enlace que pertenezca a una playlist importa únicamente ese video. No se admiten playlists completas, directos, cuentas, cookies ni contenido protegido. Usa esta función solamente con contenido propio, de dominio público o para el que tengas autorización.

### Atajos

- `Espacio` — Play / Pause
- `S` — Dividir clip en el playhead
- `I` / `O` — Marcar inicio / fin del clip en el playhead
- `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) — Deshacer / Rehacer (clips, transiciones y meta juntos)
- `Ctrl+D` — Duplicar texto seleccionado o clip activo
- `Supr` / `Backspace` — Borrar texto seleccionado o pedir confirmación para el clip activo
- `←` `→` — Frame anterior / siguiente en pausa (`Shift` salta 10 frames); con texto seleccionado mueven 2 px (`Shift` 20 px)
- `[` `]` — Clip anterior / siguiente
- `J` `K` `L` — Shuttle
- `M` — Silenciar clip activo
- `Alt + rueda` (Windows) / `Option ⌥ + rueda` (Mac) — Zoom horizontal en el timeline conservando la posición bajo el cursor
- `?` — Lista de atajos

## Línea de tiempo

- En móvil, desliza el dedo directamente sobre las pistas para pausar y recorrer el video. Desliza hacia arriba para descubrir más filas. Pellizca para cambiar el zoom. La barra sobre la regla indica el progreso del proyecto.
- Arrastra el separador de **Pistas** para ampliar el espacio de edición. Dos toques recuperan el tamaño inicial. Mantén pulsado un clip o audio para moverlo.
- Toca un clip corto para acercarlo. Arrastra un borde para ver el fotograma y la duración antes de soltar. Si cuesta seleccionar el clip, abre **Pistas → Ir a un clip**. **Ajustar corte** permite mover el inicio o el fin de fotograma en fotograma según los fps de exportación.
- En **Pistas** (≡ en escritorio) puedes elegir **Ver todo**, **Ver clip** o **Precisión**, desactivar el ajuste magnético y plegar, ocultar o bloquear pistas. La vista y el bloqueo se aplican a la línea de tiempo. La exportación conserva el contenido de todas las pistas.
- Pulsa **+ Marca** (◆ en escritorio) para poner o quitar una marca en el cabezal. **Detectar ritmo** estima los golpes del audio elegido. Puedes saltar entre marcas, quitar una o borrar solo las automáticas. Se guardan en este dispositivo por proyecto y quedan en el mismo instante aunque muevas los clips.

## Exportación y códecs

`exportConfig` admite resoluciones `720`, `1080`, `1440`, `2160` y `2304`, `24`/`30`/`60` fps y calidades `medium`, `high` y `ultra`. El encoder usa H.264 con CRF y techo VBR adaptado a resolución/fps (o encoder GPU detectado en el equipo con fallback automático a `libx264`), AAC estéreo a 48 kHz y `faststart`. El preset de TikTok usa 1080×1920, 30 fps y calidad alta; 2304×4096 corresponde al máximo 9:16 dentro del límite de 4096 px por lado de la Content Posting API.

Transiciones: `none`, `fade`, `fadeblack`, `fadewhite`, `wipeleft`, `wiperight`, `slideleft`, `slideright`, `circleopen`, `circleclose`.

## Versión

### v0.20.4 · Vista previa y exportación en móvil

- Al ampliar la línea de tiempo, el video y sus capas cambian de tamaño juntos. Los textos conservan sus saltos de línea y los puestos del ranking muestran el degradado sobre el contorno.
- Los ajustes de exportación muestran las opciones completas y mantienen el botón de pantalla completa detrás del panel. Se corrigieron los mensajes de progreso y cancelación.
- El menú móvil usa tres barras y los encabezados de panel prescinden de los prefijos decorativos.
- La vista previa prepara los textos del siguiente clip y aprovecha el primer fotograma precargado en los cortes directos.
- Durante la exportación se reutilizan textos y avatares repetidos y se transfieren los PNG de uno en uno para reducir el consumo de memoria.

### v0.20.3 · Correcciones del editor

- En Android, la vista previa se amplía dentro de la aplicación e incluye controles de reproducción y salida.
- Durante la exportación se bloquea la edición en móvil y escritorio.
- En escritorio queda un único botón de guardado. `Ctrl+Shift+S` conserva la opción «Guardar como».
- La línea de tiempo de escritorio permite desplazarse manualmente durante la reproducción.

### v0.20.2 · Nueva identidad visual

- El icono de escritorio, el icono adaptable de Android y el favicon adoptan el símbolo azul `[▶]` del editor.

### v0.20.1-beta.1 · Prueba de la línea de tiempo

- En Android se puede recorrer el video desde las pistas, ampliar el espacio de edición y ver el fotograma antes de soltar un recorte.
- **Pistas y ritmo** reúne zoom, marcas, detección de golpes y controles de visibilidad y bloqueo por pista.
- Los audios superpuestos ocupan filas separadas. El recorte de su inicio conserva la sincronización con el video.
- El reproductor avisa si se interrumpe la carga y ofrece reintentar desde la posición actual.

### v0.20.0

- **Mis proyectos** reúne la creación, la apertura de archivos y los proyectos recientes con portadas grandes, búsqueda y vistas de lista o cuadrícula.
- **Guardar proyecto** permite revisar el nombre y el destino. En escritorio se avisa de cambios pendientes al cerrar y se protege el material original al guardar.
- En móvil, **Exportar** abre los ajustes antes de iniciar el renderizado.
- El formato de proyecto 0.23 evita duplicar imágenes repetidas y mantiene la lectura de formatos anteriores.

### Versiones anteriores

v0.19 — Pista de audio independiente con normalización `loudnorm`, capas de imagen y stickers, color por clip y fondos `blur`/`solid`/`gradient`/`cover`, guardado híbrido (biblioteca local y archivos `.codecut`), retirada del modo navegador y límites ampliados (50 videos, 120 clips), sobre la base nativa Tauri v2 + Rust de v0.18.

Tras v0.19 el editor pasa a llamarse **SiwoCut**: el guardado nuevo usa archivos `.siwocut`, los `.codecut` anteriores se siguen abriendo, y en escritorio la biblioteca y las preferencias guardadas como Codecut se migran solas al primer arranque.
