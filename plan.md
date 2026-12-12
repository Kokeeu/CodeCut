# Plan de Mejoras — Codecut 9:16

Plan integral para evolucionar **Codecut 9:16** (editor vertical orientado a plantillas como *Opening Anime*, *Top Musical*, *Top Colaborativo*, *Descubre música*, *Cinema Estético* y *Letra y Estribillo*) en cinco ejes: **estética del editor**, **facilidad de uso**, **potencia de plantillas y resultado final**, **rendimiento (cliente y FFmpeg)** y **estabilidad del programa**.

Todas las propuestas parten de una auditoría directa del código actual en `client/` y `server/`.

---

## 1. Mejoras visuales y estéticas del editor

El rediseño descrito en `DESIGN.md` tiene una base sólida (oscuro nocturno `#060b15`, acento azul `#1688ff`, señal cian `#22d3ee`, énfasis rosa `#ff2d78`), pero hay detalles rotos o inconsistentes que restan pulido visual:

### 1.1 Correcciones visuales inmediatas (bugs activos de UI)
- **Secciones del inspector cerradas por defecto (`PropertiesPanel.jsx`)**: `InspectorSection` usa `defaultOpen={defaultOpen}` sobre `<details>`, pero HTML nativo usa el atributo `open`. Como resultado, todas las secciones principales (`Contenido`, `Tipografía y color`, `Lienzo`, `Transformación`, `Recorte`) arrancan colapsadas.
- **Relleno de progreso de sliders roto (`index.css`)**: Los `<input type="range">` definen un degradado con `var(--range-pct, 0%)`, pero `--range-pct` nunca se calcula en React; todos los sliders se ven vacíos. Añadir un componente `RangeSlider` compartido que actualice `--range-pct` devolvería feedback visual inmediato en todo el editor.
- **Selectores nativos en Windows (`index.css`)**: Falta `color-scheme: dark` y estilos de `<option>` (fondo `#0a1323`, texto `#e8f4ff`), lo que provoca menús desplegables blancos/ilegibles en Chrome/Edge de Windows.
- **Breakpoint inexistente (`TopBar.jsx`)**: Usa `hidden xs:flex`, pero `tailwind.config.js` no define `xs`.

### 1.2 Coherencia estética y limpieza visual
- **Unificar tarjetas y controles del inspector**:
  - `ClipTransformControls.jsx` dibuja una caja con borde y título repetido *dentro* de la sección `Transformación`, creando doble borde.
  - `ClipTrim.jsx` usa un cabezal verde (`bg-green-400`) en vez del cian `signal` (`#22d3ee`) del resto del editor, y sus inputs fijos `w-28` se desbordan cuando el inspector mide `300px`.
  - `AudioPanel.jsx`, `SpeedPicker.jsx`, `PipPicker.jsx` y `ExportButton.jsx` mezclan el estilo opaco anterior (`bg-editor-surface`/`bg-editor-panel`) con el nuevo sistema traslúcido (`bg-glass-panel` / `.glass-floating`).
- **Despejar el lienzo 9:16 (`VideoPreview.jsx` y `CanvasWorkspace.jsx`)**:
  - El HUD superior (`0:00 / 0:12`, `INTRO`, `Recorte`, `9:16`) flota **encima** de la zona superior del video y tapa los badges de cabecera de las plantillas (`y: 122–165` en *Top Musical*, *Opening Anime*, *Top Colaborativo*, *Letra y Estribillo*). Mover esas píldoras de estado a la barra superior de `CanvasWorkspace` dejaría el lienzo 100% limpio.
- **Eliminar botones duplicados de paneles (`TopBar.jsx`, `TransportBar.jsx`, `LeftSidebar.jsx`)**:
  - Hoy existen tres controles distintos para abrir/cerrar paneles laterales en escritorio, y los de `TransportBar` solo abren sin alternar cierre. Dejar un único control consistente por panel.
- **Reemplazar restos inconsistentes**:
  - Cambiar el emoji `📽` del timeline vacío (`ClipTrack.jsx`) por un ícono SVG geométrico acorde al sistema.
  - Traducir cadenas en inglés sueltas (`'New text'` en `useProjectState.js`, `'H.264 constrained VBR ... up to ...'` en `ExportButton.jsx`) y retirar el código muerto de `CardMetadata.jsx` (dejando `FONT_OPTIONS` y `FONT_CSS` en un módulo puro `lib/fonts.js`).
- **Mejorar las miniaturas de plantillas (`TemplatesPanel.jsx` y `CardTemplate.jsx`)**:
  - Usar un frame real del clip activo del usuario como fondo de la vista previa (en vez del degradado azul genérico) y mostrar tarjetas más legibles (1 tarjeta destacada por fila o con zoom al pasar el cursor) para distinguir realmente la tipografía y jerarquía de cada plantilla.

### 1.3 Hallazgos de auditoría visual, responsive y accesibilidad (2026-12-11)
- **Bugs visuales y responsive activos**:
  - **Modales atrapados dentro del sidebar (`LeftSidebar.jsx:127`, `YouTubeImporter.jsx:284`, `FullscreenLoader.jsx:3`)**: `LeftSidebar` aplica `backdrop-blur-xl` (`backdrop-filter: blur(24px)`). Por especificación CSS, `backdrop-filter` convierte al `<aside>` de `288px` en el *containing block* de todos sus descendientes `position: fixed`. Como resultado, al abrir el importador de YouTube o el loader desde la biblioteca, ambos quedan recortados dentro de los `288px` del sidebar (y dentro del `MobileDrawer` con `overflow-hidden`). **Solución**: renderizar ambos modales mediante `createPortal(..., document.body)`.
  - **`BottomSheet` táctil roto en móvil (`BottomSheet.jsx:3-6, 23, 33-34, 45-54`)**: `SNAP_POINTS` guarda strings `'60vh'` y `'92vh'`, pero `onTouchMove` ejecuta `parseFloat('60vh')` = **`60` px** (en lugar de `0.60 * window.innerHeight`), colapsando el panel a `120px` apenas el usuario lo toca. Además, `onTouchEnd` invierte el signo de `delta = startY - currentY`: deslizar hacia arriba (`delta > 100`) cierra el sheet y deslizar hacia abajo (`delta < -100`) lo expande a pantalla completa. **Solución**: calcular `basePx` en píxeles reales (`window.innerHeight * 0.6` / `0.92`) e invertir las ramas de `delta` para que subir expanda y bajar cierre.
  - **Superposición «Zona TikTok» sin fondo translúcido (`VideoPreview.jsx:742, 748, 756`)**: usa las clases `bg-flare/12` y `bg-flare/14`, pero Tailwind v3 (`3.4.15`) solo genera opacidades de escala estándar salvo sintaxis arbitraria. Hoy solo se dibujan las líneas punteadas. **Solución**: cambiar a `bg-flare/[0.12]` y `bg-flare/[0.14]`.
  - **Desbordamiento horizontal en `TransitionPicker` (`TransitionPicker.jsx:292, 322-347`)**: el popover mide `w-72` (`288px`, `264px` útiles tras `p-3`), pero `grid-cols-5 gap-1.5` mete 5 tarjetas con `TransitionPreview` de `w-12` (`48px`) + padding + borde (`~334px` totales), provocando recorte/scroll horizontal. Además la flecha (`307-314`) usa `bg-glass-strong` casi transparente y un `borderRight` inline que pisa el color del borde. **Solución**: usar `grid-cols-4` o ampliar el popover a `w-[348px]` con flecha opaca (`bg-editor-panel border-glass-border`).
  - **Portada recortada en pantallas bajas (`App.jsx:519`)**: el contenedor usa `flex items-center justify-center overflow-y-auto`; en pantallas pequeñas o con `RestoreBanner` visible, `items-center` recorta la parte superior del título sin permitir scroll hasta arriba. **Solución**: quitar `items-center` y aplicar `my-auto` al bloque interno.
  - **Controles esenciales ocultos en móvil (`TopBar.jsx:102, 135`, `TransportBar.jsx:152`, `PlaybackTime.jsx:15`, `LeftSidebar.jsx:137-152`)**: `UndoRedoButtons`, `ProjectIO` y `PlaybackTime` llevan `hidden sm:block`/`flex` y el zoom lleva `hidden md:flex` sin alternativa móvil; además las pestañas de `LeftSidebar` ocultan el texto en `<640px` sin `aria-label` ni `title`. **Solución**: exponer Undo/Redo y un menú compacto de proyecto en `TopBar` móvil, mostrar timecode abreviado y añadir `aria-label`/`title` a las pestañas.
- **Alineación con `DESIGN.md` y contraste WCAG AA**:
  - **Tipografía desalineada (`tailwind.config.js:8-54`, `index.css:1`, `TopBar.jsx:93`, `App.jsx:524`)**: `JetBrains Mono` se descarga desde Google Fonts pero no está declarada en `theme.extend.fontFamily.mono`, por lo que todos los `font-mono` renderizan la fuente monoespaciada del sistema. Además `Space Grotesk` carga pesos `500;600;700`, pero la marca y el `<h1>` usan `font-extrabold` (`800`, provocando *faux bold*). **Solución**: añadir `fontFamily: { mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'] }` y bajar `font-extrabold` a `font-bold`.
  - **Contraste insuficiente y microtipografía (`index.css:12-13, 319-324`, `index.html:9`)**: el código ignora `--color-text` (`#e8f4ff`) y `--color-muted` (`#8da3c2`) de `DESIGN.md` y usa grises `neutral-500/600/700` sobre `#0a1323` (contrastes de **1.81:1 a 3.95:1**, por debajo del mínimo WCAG AA `4.5:1`), agravado por 58 usos de `text-[8px]` y `text-[9px]`. **Solución**: exponer tokens `text-ink`/`text-muted` en `tailwind.config.js` (`#e8f4ff` / `#8da3c2`, que dan **6.5:1–7.2:1**), sustituir `neutral-500/600/700` en etiquetas legibles y subir `.control-label`/`.control-value` a `10px–11px`.
  - **Paleta semántica y tokens muertos (`YouTubeImporter.jsx`, `ConfirmDialog.jsx`, `ClipBlock.jsx`, `index.css`)**: YouTube y acciones destructivas usan `red-*` en vez de `flare` (`#ff2d78`, reservado a YouTube y énfasis en `DESIGN.md`); `ClipBlock.jsx:343, 348, 435` usa `emerald-*`/`amber-*`/`red-*` sin tokenizar; `VideoPreview.jsx:659` y `TransitionPicker.jsx:405` contienen hex inline; `index.css` conserva utilidades huérfanas (`.btn-primary`, `.btn-ghost`, `.btn-icon`, `@keyframes accordion-down/up` de Radix) y un selector `body` duplicado (`41-50`).
- **Accesibilidad y navegación por teclado**:
  - **Controles nativos sin foco visible (`index.css:68-135`, `RangeSlider.jsx`)**: ni `input[type="range"]` ni `input[type="checkbox"]` tienen `:focus-visible`, dejando al usuario sin indicador al tabular por el inspector. Falta `.focus-ring`, `type="button"` y `aria-label`/`htmlFor` en `<select>` de `PropertiesPanel.jsx:245, 282`, `ExportButton.jsx:163-189` y botones de icono de `UndoRedoButtons`/`ProjectIO`.
  - **Modales y popovers sin semántica ARIA ni *focus trap* (`YouTubeImporter.jsx`, `ConfirmDialog.jsx`, `ShortcutOverlay.jsx`, `MobileDrawer.jsx`, `BottomSheet.jsx`)**: a diferencia de `MediaPreviewModal` y `CollaborativeTopDialog` (que sí usan `<dialog>`), estos modales son `<div>` sin `role="dialog"`/`role="alertdialog"`, sin `aria-modal="true"`, sin *focus trap* y —en `YouTubeImporter`— **sin cierre con `Escape` y sin suspender los atajos globales de `App.jsx`** (pulsar `Espacio`, `S` o `Supr` edita el proyecto por detrás del modal).
  - **Colisiones de teclado y lectores de pantalla (`ResizeHandle.jsx:43-53`, `App.jsx:273-320`, `ToastContainer.jsx:74`)**: `ResizeHandle` no llama `e.stopPropagation()` en `ArrowLeft`/`ArrowRight`, por lo que redimensionar un panel con teclado mueve a la vez el texto seleccionado o avanza frames; pulsar `Espacio` con el foco en un `<button>` o `<summary>` secuestra el click nativo para reproducir el video; `ToastContainer` carece de `aria-live="polite"`/`role="status"`.

---

## 2. Mejoras prácticas y facilidad de uso (UX para flujo de plantillas)

Codecut brilla cuando permite montar un *Top 5*, un *Opening Anime* o un *Descubre música* en pocos minutos. Hoy ese flujo solo está optimizado en *Top Colaborativo*; el resto exige mucho trabajo repetitivo.

### 2.1 Automatización y consistencia en plantillas
- **Aplicación directa sin diálogo intermedio**:
  - Las plantillas generales (*Opening Anime*, *Top Musical*, *Descubre música*, *Cinema Estético* y *Letra y Estribillo*) se eligen y se aplican directo a los clips para editarlas sobre el lienzo y el inspector, sin abrir una tabla intermedia. Solo *Top Colaborativo* mantiene su diálogo dedicado `CollaborativeTopDialog.jsx` para participantes y notas.
- **Herencia automática al añadir clips nuevos (`useProjectState.js`)**:
  - Hoy `handleAddClip` solo prepara automáticamente clips nuevos si *Top Colaborativo* está activo. En el resto de plantillas, añadir un clip crea un clip vacío sin textos ni layout (`cover` en *Letra y Estribillo*).
  - Guardar el `templateId` activo en `meta` para que cualquier clip añadido herede automáticamente la estructura de textos, tema y layout de la plantilla activa, y recalcule puestos (`#05 → #01`, `OPENING #01..#0N`) al añadir, borrar o reordenar clips.
- **Copiar diseño a todos los clips y duplicar texto**:
  - Añadir acción **"Aplicar estilo de texto a todos los clips"** (posición, fuente, color, fondo, contorno, animación) en cualquier plantilla, no solo en *Top Colaborativo*.
  - Añadir botón para **duplicar un texto** dentro del mismo clip.
- **Confirmación / conservación de contenido al cambiar plantilla**:
  - Al cambiar de plantilla (por ejemplo de *Top Musical* a *Opening Anime*) o alternar *"Usar Clip 1 como intro"*, mapear y conservar los textos ya escritos (título, canción, artista) en lugar de borrarlos por completo.

### 2.2 Gestión cómoda de textos, tiempos y animaciones
- **Selector de textos legible en `PropertiesPanel.jsx`**:
  - Reemplazar las píldoras ciegas `T1`, `T2`, `T3`… `T6` por etiquetas con vista previa del texto real (ej. `1 · AHORA SUENA`, `2 · Eden`, `3 · CLAN QUEEN`), un punto indicador de color/visibilidad en el playhead actual y acción rápida de ojo (ocultar/mostrar) o candado.
- **Pista de textos interactiva en el timeline (`ClipBlock.jsx`)**:
  - Hoy los textos se ven como micro-barras de `2.5px` no clickeables (limitadas a 6). Permitir al menos seleccionar un texto desde el timeline y arrastrar sus bordes de inicio/fin, además de botones **"Iniciar en playhead"** y **"Terminar en playhead"** junto al slider de tiempo del texto.
  - Corregir `DualRangeSlider` en Firefox añadiendo `[&::-moz-range-thumb]:pointer-events-auto`.
- **Panel izquierdo de "Texto" útil (`LeftSidebar.jsx`)**:
  - En lugar de mostrar una columna vacía con un solo botón `+ Añadir texto`, mostrar **presets rápidos de texto** (Título grande, Subtítulo, Badge/Etiqueta, Número de Top, Cita/Letra, CTA final) + lista de textos del clip activo con reordenamiento de capas (z-index).
- **Previsualización rápida de animaciones**:
  - Botón **"Reproducir animación"** en el inspector de texto (salta al `startOffset` del texto y reproduce 1.5 s) y mini-previsualización animada al elegir animación, igual que hace `TransitionPicker`.
- **Editor de texto en línea sin tapar el tercio inferior (`VideoPreview.jsx`)**:
  - Posicionar el editor inline cerca del texto (arriba si el texto está abajo, o edición directa sobre la caja) y ampliar el límite `maxLength={100}` para soportar letras o títulos largos con saltos de línea.
  - Hacer flush del debounce de `TextContentInput.jsx` en `onBlur` / desmontaje para no perder las últimas letras al cambiar de clip o pulsar Exportar.

### 2.3 Flujo de edición tipo NLE (atajos, recorte y biblioteca)
- **Atajos de teclado esenciales (`App.jsx` y `ShortcutOverlay.jsx`)**:
  - `Supr` / `Backspace`: eliminar texto seleccionado (o clip activo con confirmación).
  - `I` / `O`: marcar inicio/fin del clip en el playhead (conectado a la lógica que ya existe en `ClipTrim.jsx`).
  - `Ctrl+D`: duplicar clip o texto seleccionado.
  - `Flechas` con texto seleccionado: mover 2 px (`Shift+Flechas` = 20 px) para ajuste milimétrico sin ratón.
  - `Shift+←` / `Shift+→` en pausa: saltar 10 frames; `[` / `]`: ir al clip anterior/siguiente; `M`: silenciar clip activo.
- **Arreglar edición manual de timecodes (`ClipTrim.jsx`)**:
  - Usar estado de borrador local (`draft`) y confirmar en `onBlur` / `Enter` para que escribir `0:12.5` no pelee contra el formateador en cada tecla.
- **Separar handles de recorte y botones de transición (`ClipBlock.jsx`)**:
  - Evitar que el botón de transición (`z-[25]`) tape el handle de trim del borde del clip cuando el zoom está alejado.
- **Eliminar archivos de la biblioteca (`FilePool.jsx`)**:
  - Permitir quitar videos no usados del pool de 10 archivos sin tener que reiniciar todo el proyecto (y liberar su espacio en IndexedDB).

### 2.4 Fricciones y mejoras de UX detectadas (2026-12-11)
- **Atajos y consistencia de acciones**:
  - **Corregir `Ctrl+Shift+Z` (`App.jsx:276-281`)**: hoy evalúa `e.key === 'z' && e.shiftKey`, condición siempre falsa porque con `Shift` (o Bloq Mayús) el navegador emite `'Z'` mayúscula. Normalizar `const key = e.key.toLowerCase()` corrige tanto `Ctrl+Shift+Z` como `Ctrl+Z` con mayúsculas activas.
  - **Descubribilidad de atajos (`TopBar.jsx`, `ShortcutOverlay.jsx:7`)**: no existe botón visible para abrir la lista de atajos (solo pulsar `?`). Añadir un botón compacto `?` en `TopBar` o `TransportBar`, corregir la descripción de `K` (*«Detener reproducción / retroceso»*, no solo retroceso) y documentar doble clic en texto, `Alt`+arrastrar para desactivar imán, rueda en el lienzo y doble clic en separadores.
  - **Confirmación coherente al borrar clips (`ClipBlock.jsx:368` vs `TransportBar.jsx:125`)**: la papelera sobre el clip elimina de inmediato sin confirmar, mientras `TransportBar` y `Supr` muestran `ConfirmDialog`. Enrutar la papelera de `ClipBlock` al mismo diálogo de confirmación (y hacer accesibles duplicar/borrar en táctil).
  - **Sincronizar límite de longitud de texto (`VideoPreview.jsx:719` vs `PropertiesPanel.jsx:210`)**: el editor inline de doble clic corta en `maxLength={100}` mientras el inspector admite `280` caracteres. Unificar ambos a `280` (o superior en letras).
- **Biblioteca, lienzo e inspector**:
  - **Drag & Drop en la biblioteca y añadido masivo (`PendingFilesBanner.jsx:11`, `VideoUploader.jsx:83-103`, `FilePool.jsx`)**: `PendingFilesBanner` indica *«Suelta archivos con los mismos nombres en el panel de medios»*, pero ni `VideoUploader` en modo `compact` ni `FilePool`/`LeftSidebar` tienen manejadores `onDragOver`/`onDrop` (soltar un archivo navega fuera del editor). Añadir drop global sobre la biblioteca/ventana, botón «Seleccionar carpeta» en modo compacto y acción **«Añadir todos al timeline»** en `FilePool` para lotes de 5–10 videos.
  - **Controles con comportamiento confuso o roto**:
    - **Reordenar capas de texto (`LeftSidebar.jsx:238-294`)**: la lista muestra índice `0` arriba y `N-1` abajo, pero la flecha hacia arriba dispara `direction={1}` y mueve la fila hacia abajo. Invertir el orden visual de la lista (capa superior arriba, como cualquier editor) o invertir el sentido de los botones.
    - **Preset «Llenar» (`ClipTransformControls.jsx:19-21`)**: aplica `scale = 1920/1080 = 1.78`, pero en un clip 16:9 (que a `scale = 1` mide `1080×607.5` en `y = 360`), `1.78×` solo alcanza `1080px` de alto y deja franjas arriba/abajo. Calcular la escala real (`1920 / 607.5 ≈ 3.16` centrado en `y = 0`) o activar `videoLayout: 'cover'`.
    - **Terminología duplicada (`PropertiesPanel.jsx:475`, `ClipCropControls.jsx:117`)**: «Quitar bordes» (cuyos mensajes llaman *Recorte*) va seguido de «Recorte» (trim temporal). Renombrar el segundo a **«Recorte temporal»** (o **«Duración y corte»**) y cambiar «Quitar bordes» a **«Recorte de encuadre»**.
    - **Desincronización y soporte táctil en `ClipTrim.jsx:70, 153-158, 191-194, 260-273`**: «Marcar inicio» no llama `onSeek(0)` como el atajo `I`; los manejadores usan `mousedown`/`mousemove` (inoperables en táctil) sobre asas de `2px` (`w-0.5`); y `TimecodeField` usa `inputMode="decimal"`, ocultando `:` en teclados móviles.
    - **Indicador de archivo pendiente (`FilePool.jsx:114-118`)**: el botón dice *«Volver a cargar»* pero está `disabled`; hacerlo abrir el selector de archivo o mostrarlo como insignia informativa, y reubicar el botón borrar (`FilePool.jsx:91-102`) fuera de la miniatura para no tapar el ~25% del preview.
  - **Herramientas rápidas de estudio**:
    - **Barra flotante contextual + tirador de rotación** sobre el texto seleccionado en `VideoPreview`, evitando viajar al inspector para duplicar, centrar H/V, ajustar tamaño o rotar.
    - **Selector visual de fuentes** (`PropertiesPanel.jsx:245`) mostrando cada fuente con su propia tipografía, y botón **«Previsualizar transición»** en `TransitionPicker` (salta `0.6s` antes del corte y reproduce el empalme real).
    - **Progreso real durante `uploading` (`exportApi.js`, `ExportButton.jsx:127`)**: `fetch` no reporta progreso de subida y deja la barra en `0%` mientras sube hasta 2 GB; usar `XMLHttpRequest` (`upload.onprogress`) para mostrar porcentaje y MB enviados.
  - **Errores, exportación y `ProjectIO` (`ExportButton.jsx:26, 67-71, 199, 244-248`, `ProjectIO.jsx:65, 82`, `TopBar.jsx:100-136`)**:
    - Comprobar archivos `_pending` únicamente sobre los `fileId` referenciados en `clips` o `pip` (hoy un archivo no usado en la biblioteca bloquea la exportación).
    - Permitir cerrar el banner de error en modo compacto, mostrar la estimación de peso `≤~X MB/min` en el popover activo (hoy solo existía en la rama muerta no-compacta), añadir `relative` al contenedor compacto de `ProjectIO` para anclar su error bajo el botón, y ocultar controles de proyecto inactivos en la portada (`!hasFiles`).

---

## 3. Mejoras en plantillas y calidad visual del video final

### 3.1 Nuevas capacidades estéticas para plantillas y textos
- **Tipografía y diseño de badges más editorial**:
  - Controles de **espaciado de letras (`letter-spacing`)**, **mayúsculas automáticas (`UPPERCASE`)**, **interlineado (`line-height`)** y **ajuste automático de ancho (`maxWidth` + salto de línea)** para que títulos largos nunca se salgan del encuadre 9:16.
  - **Padding horizontal vs vertical independiente** en badges (`paddingX` / `paddingY`) y opción de **borde fino o barra de acento lateral** en píldoras (logrando badges mucho más estilizados, tipo pill compacta moderna).
  - **Sombra / brillo neón configurable** (color, desenfoque, desplazamiento) para destacar títulos sin depender siempre de un contorno grueso.
  - **Más fuentes curadas** (siempre en pareja cliente + TTF en `server/assets/fonts/`): una serif editorial para *Cinema Estético* (ej. *Playfair Display* o *Cinzel*), una display condensed potente para anime/tops y una monoespaciada (*JetBrains Mono*) para contadores/fichas técnicas.
- **Fase `outro` (Tarjeta final / CTA) en `clipSequence`**:
  - Ampliar `['intro', 'main']` a `['intro', 'main', 'outro']` opcional, con tarjeta de cierre lista para redes (*"¿Cuál es tu #1? Comenta 👇"*, *"Sígueme para Parte 2"*).
- **Capas gráficas clave para este tipo de videos**:
  - **Degradado de legibilidad (scrim)** superior/inferior opcional en videos a pantalla completa (*Letra y Estribillo* e intros `cover`) para que el texto siempre se lea sobre escenas claras.
  - **Barra de progreso del clip / canción** minimalista en la parte superior o inferior del video 16:9.
  - **Marco estilizado para el video principal 16:9**: opción de bordes redondeados sutiles, borde fino con color del tema o sombra suave sobre el fondo desenfocado, además de fondos de color sólido o degradado (no solo blur).
  - **Animaciones de salida (`outAnimation`)**: al menos `fade-out` y `slide-down` para que los textos no desaparezcan de golpe.
- **Mejora específica de *Letra y Estribillo***:
  - Permitir elegir **color de palabra activa** distinto del color base en el modo karaoke.
  - Importar letras por líneas (o archivo `.lrc`) y un botón de **"Marcar línea con Espacio"** para sincronizar versos sin ajustar sliders uno por uno.
- **Mejora específica de *Top Colaborativo***:
  - Subir ligeramente `totalY` para que la pastilla `TOTAL` no quede dentro de la zona bloqueada por la UI inferior de TikTok/Reels (actualmente cae al ~91.7% de altura).
  - Escalar el canvas de `renderCollaborativeOverlay` por `exportWidth / 1080` y esperar `document.fonts.ready` (hoy siempre renderiza a `1080×1920` y FFmpeg lo reescala en 1440p/4K).
  - Añadir animación de entrada opcional a las tarjetas de votación y soporte de escalas (0–10, 0–100 o estrellas).
- **Temas personalizados y guardar plantillas propias**:
  - Botón para volver al tema *"Original"* sobre los clips actuales sin reaplicar toda la plantilla.
  - Poder guardar una configuración de colores/textos como **plantilla personal** en `localStorage` (exportable/importable en JSON) para creadores con formato de serie recurrente.
- **Audio multipista y flujo de proyectos**:
  - Pista independiente de música de fondo (BGM) / *voiceover* y boost de volumen (>100% o normalización básica; hoy `AudioPanel.jsx` topa en `1.0`).
  - Generación de waveform para archivos >200 MB sin decodificar todo en RAM del navegador, re-enlace manual de archivos renombrados y biblioteca con múltiples proyectos guardados.

### 3.2 Cerrar las brechas restantes entre Preview y Exportación
Para que *"lo que ves en el editor sea exactamente lo que se exporta"*:
1. **Unificar renderizado de texto avanzado**: Extender `textBadgeOverlay.js` (o un renderizador de texto PNG cuando haya rotación, sombra suave, salto de línea centrado o `scale-in`/`bounce` con contorno) para eliminar diferencias de `drawtext`:
   - Hoy `rotation` se ignora en textos sin fondo (`drawtext`).
   - En `drawtext`, el contorno (`borderw`) no escala con `fontsize` durante `scale-in`/`bounce`, generando una mancha gruesa al inicio de la animación.
   - En textos multilínea centrados/derecha sin fondo, `drawtext` no aplica `text_align` ni `line_spacing` equivalente a `lineHeight: 1.2`.
2. **Corregir karaoke en exportación (`ffmpegPipeline.js` y `textAnimations.js`)**:
   - Actualmente el karaoke centrado o alineado a la derecha se desalinea porque el prefijo resaltado calcula su propio `tx - text_w/2` más corto que el texto base.
   - Alinear el desfase de 1 palabra entre preview (`Math.floor(progress * n)`) y servidor (empieza en la palabra 1 en `t = startTime`).
3. **Corregir PIP en exportación (`ffmpegPipeline.js`)**:
   - Aplicar `setpts=PTS/${speed}` al PIP para que respete la velocidad del clip (hoy siempre exporta a 1×).
   - Aplicar opacidad *después* del borde blanco (para que video y borde se atenúen juntos) y alinear el desplazamiento del borde con el preview (`boxSizing`).
   - Implementar esquinas redondeadas (`borderRadius`) en PIP mediante máscara alfa (eliminando la limitación documentada en `AGENTS.md`).
4. **Escalar el blur según la resolución de salida (`ffmpegPipeline.js`)**:
   - Multiplicar `blurSigma` por `scaleFactor` (`OUTPUT_W_DYN / 1080`) para que 720p y 4K tengan la misma intensidad de desenfoque que 1080p.
5. **Previsualizar `fadeIn` y `fadeOut` de audio y corregir volumen `0%`**:
   - En `VideoPreview.jsx`, aplicar la curva de `fadeIn`/`fadeOut` en tiempo real y cambiar `audio.volume || 1` por `audio.volume ?? 1` (hoy bajar el volumen a `0%` suena al `100%` en preview).
   - En `ffmpegPipeline.js`, proteger `audio.volume` contra `undefined` para evitar `,volume=NaN`.
6. **Evitar parpadeo en el último frame de intros `cover` (`ffmpegPipeline.js`)**:
   - Cuando `videoLayout === 'cover'`, usar directamente la rama `intro` sin componer el fondo borroso debajo (elimina el flash del último frame y ahorra 3× de CPU).
7. **Corregir fondo con `blur = 0`, `pip.opacity`, `FONT_FALLBACK` y límites de contrato (`ffmpegPipeline.js`, `ffmpegRunner.js`, `transitions.js`)**:
   - **Fondo pixelado con `blur = 0` (`ffmpegPipeline.js:616-622`)**: cuando `blurEnabled === true` y `meta.blur === 0`, `bgBlur` queda vacío pero el fondo igual pasa por `scale=${bgW}:${bgH}` (`1/4`, p. ej. `270×480`) y se reescala con `bilinear`. Si `blurSigma <= 0`, escalar directamente a `OUTPUT_W_DYN×OUTPUT_H_DYN` con `lanczos` + `eq`.
   - **`pip.opacity` → `NaN` (`ffmpegPipeline.js:642`)**: `Number(pip.opacity) ?? 1` devuelve `NaN` si `pip.opacity` es `undefined` (porque `Number(undefined)` es `NaN` y `??` solo atrapa `null`/`undefined`). Cambiar a `const rawOpacity = Number(pip.opacity); const opacity = Number.isFinite(rawOpacity) ? ... : 1`.
   - **Sanitización de numéricos (`ffmpegPipeline.js:238, 308, 400, 428, 433, 643`)**: proteger `bgOpacity` (`0..1`), `bgPadding`, `strokeWidth`, `pip.size`, `pip.borderWidth` y `animation.duration` con `Number.isFinite` y cotas superiores razonables para evitar valores `NaN`/`Infinity` en expresiones FFmpeg (`boxcolor=0x000000NaN`).
   - **Portabilidad de `FONT_FALLBACK` (`ffmpegPipeline.js:58-67`)**: hoy solo comprueba `C:\Windows\Fonts\arial*.ttf` y cae a una ruta de Windows inexistente en macOS/Linux. Usar `FONT_REGISTRY.inter` como fallback final multiplataforma.
   - **Truncado por `-shortest` (`ffmpegRunner.js:40`) y transiciones superpuestas (`transitions.js:33-39`, `ffmpegPipeline.js:32-41`)**: si el audio termina milisegundos antes por redondeo de `atempo`/`acrossfade`, `-shortest` corta los últimos frames de video (mejor normalizar duración con `apad`+`atrim` en vez de cortar video). Además, acotar en ambos lados `t_{i-1} + t_i <= dur_i` para que un clip corto con transición a ambos lados no genere solapamientos inválidos en `xfade`/`acrossfade` ni saltos en preview.
   - **Alinear defaults menores**: `PropertiesPanel.jsx:263` muestra `align: 'center'` si falta `align`, mientras `ClipMedia.jsx`, `textBadgeOverlay.js` y `ffmpegPipeline.js:383` usan `'left'`; `ClipMedia.jsx:254-261` en karaoke muestra opacidad 100% en el frame 0 antes de la primera palabra en vez de 35%; y `OUTPUT_FPS = 30` hardcoded en `VideoPreview.jsx:9` / `ClipTrim.jsx:47` debería reflejar `exportConfig.fps` (24/30/60).
8. **Paridad de carga/restauración, undo y transición `circleclose` (`useProjectState.js`, `VideoPreview.jsx`)**:
   - **PIP perdido al abrir `.json` (`useProjectState.js:706-744`)**: `handleLoadProject` rehidrata `c.fileName` desde IndexedDB pero ignora `c.pip?.fileName`, dejando rotos los PIP que usan un segundo video.
   - **Estilos sobreescritos con `undefined` (`useProjectState.js:683-693`)**: `applyLoadedProject` hace `{ ...DEFAULT_TEXT_STYLE, bgEnabled: t.bgEnabled, ... }`, pisando los defaults con `undefined` al abrir proyectos de versiones anteriores.
   - **Miniaturas perdidas al restaurar (`useProjectState.js:79-94, 717-764`)**: `hydrateMediaRecord` deja `thumbnail: null` sin regenerarlo en segundo plano, dejando `FilePool` y `TemplatesPanel` (`previewPoster`) sin miniatura tras restaurar.
   - **`activeClipId` huérfano tras `undo` (`useProjectState.js:100-103`)**: deshacer `clip/added` o `clip/split` mantiene `activeClipId` apuntando al ID borrado, dejando lienzo e inspector vacíos hasta que el usuario hace click en otro clip.
   - **Salto en `circleclose` (`VideoPreview.jsx:630-635`)**: cuando `transStyles.incomingOnTop === false`, se permuta el orden de `outgoingLayer` e `incomingLayer` sin `key`, haciendo que React remonte ambos `<video>` al inicio de la transición. Añadir `key="outgoing"` / `key="incoming"` estables (o controlar el apilado solo vía `zIndex`).

---

## 4. Mejoras de rendimiento

### 4.1 Rendimiento del cliente (fluidez en edición y reproducción)
| Cuello de botella actual | Ubicación | Mejora propuesta | Impacto esperado |
| --- | --- | --- | --- |
| **Cascada de 30 re-renders/s de toda la app al reproducir**: `currentOffset` vive en `App` y re-renderiza `TopBar`, `LeftSidebar`/`TemplatesPanel` (6–12 `<CardTemplate>`), `PropertiesPanel` (200 barras de waveform), `ExportButton` y `ClipTrack` cada 33 ms. | `useProjectState.js`, `App.jsx`, `VideoPreview.jsx` | Mover el reloj de reproducción (`currentOffset` / `currentGlobalTime`) a un **store/suscripción ligera por ref** (o contexto dedicado solo a cabezal/playhead/preview), actualizando el playhead del timeline vía `transform: translateX(...)` directo en DOM en `rAF` sin re-renderizar React 30 veces/s. | **Muy alto**: baja el uso de CPU en reproducción en ~70–85% y elimina tirones al editar con plantillas abiertas. |
| **`React.memo` roto en `ClipBlock` y `TransitionPicker`**: `ClipTrack` pasa callbacks inline (`() => onSelect(clip.id)`) que invalidan `memo` en cada tick. | `ClipTrack.jsx:269-297` | Pasar `clip.id` como prop y usar handlers estables (`onSelect(id)` desde dentro de `ClipBlock`), más `useMemo` en `incoming` y `transStyles` (`App.jsx`, `VideoPreview.jsx`). | **Alto**: evita re-renderizar decenas de miniaturas y 160 barras por clip a 30 fps. |
| **Reflow síncrono en cada frame si hay un texto seleccionado**: `useLayoutEffect` llama `getBoundingClientRect()` en cada cambio de `currentOffset`. | `VideoPreview.jsx:400-429` | Medir handles solo cuando cambian `selectedTextId`, texto, tamaño, posición o tamaño del lienzo (o vía `ResizeObserver`), nunca en cada tick de tiempo. | **Medio-Alto**: reproducción fluida incluso con un texto seleccionado. |
| **Hasta 6–8 decodificadores `<video>` simultáneos**: cada clip con blur monta 2 `<video>` idénticos (principal + fondo borroso) con seeks de corrección de drift; en transiciones con PIP llegan a 6+ `<video>` a la vez. | `ClipMedia.jsx:75,103`, `VideoPreview.jsx:278` | Dibujar el fondo desenfocado en un `<canvas>` pequeño (ej. `90×160` con `ctx.filter = 'blur(...)'` o CSS blur sobre canvas escalado) alimentado del `<video>` principal a ~15–20 fps. | **Muy alto**: reduce a la **mitad** la decodificación de video y RAM de GPU, suavizando transiciones en 1080p/4K. |
| **Decodificación de waveforms bloqueando el hilo principal**: `waveform.worker.js` siempre falla (`AudioContext` no existe en Workers) y `VideoUploader.jsx` lanza `Promise.all` de hasta 10 `decodeAudioData` en paralelo en el hilo principal (y sin `finally` para `audioContext.close()`). | `waveform.js`, `waveform.worker.js`, `VideoUploader.jsx` | Procesar waveforms en **cola secuencial (concurrencia 1)** en segundo plano *después* de mostrar el video en el editor (sin bloquear el `FullscreenLoader`), cerrar `AudioContext` en `finally` y eliminar el intento fallido de Worker. | **Alto**: carga de carpetas/lotes de 10 videos casi instantánea y sin congelamientos ni picos de GB de RAM. |
| **Autosave reiniciado 30 veces/s y payload inflado**: `App.jsx:297` crea un nuevo array `files.map(...)` en cada render, reiniciando el debounce de `useProjectAutosave` a 30 fps; además guarda floats largos de waveform y avatares base64 en `localStorage`. | `App.jsx`, `useProjectAutosave.js` | Memoizar el resumen de archivos, redondear picos de waveform a 2 decimales (o sacarlos de `localStorage` a IndexedDB) y almacenar avatares de participantes en IndexedDB para evitar `QuotaExceededError`. | **Medio-Alto**: elimina serializaciones JSON innecesarias y fallos de autoguardado. |
| **IndexedDB y limpieza de memoria/blobs**: abre y cierra DB en cada operación, duplica blobs de hasta 200 MB al restaurar archivos pendientes, no libera `frameCache` ni URLs de `filmstrip` y el historial `undo` no tiene límite de pasos. | `mediaStore.js`, `useProjectState.js`, `timelineThumbnails.js`, `useUndoableState.js` | Reutilizar conexión IndexedDB, evitar doble escritura en archivos pendientes, purgar entradas huérfanas de `frameCache`, revocar `filmstrip` blob URLs, limitar undo a ~50–80 estados y debouncing de extracción de miniaturas durante zoom/trim. | **Medio**: evita fugas de RAM y disco en sesiones largas. |
| **Arrastre, trim y resize a 60–120 Hz sin throttle (`pointermove`)**: cada píxel despacha `reduceProjectDocument` / `workspaceLayout`, re-renderizando `App` entero, re-registrando listeners globales y forzando reflow (`getBoundingClientRect`). | `VideoPreview.jsx`, `ClipBlock.jsx`, `ClipTrim.jsx`, `ResizeHandle.jsx`, `App.jsx` | Mantener estado visual local + `requestAnimationFrame` durante el arrastre y commitear al reducer en `pointerup` (elimina además la fragmentación de undo cada 500 ms). | **Muy alto**: arrastre y recorte a 60 fps reales. |
| **Trabajo residual a 30 Hz, doble montaje `<1280px` y DOM pesado en waveforms**: `getClipStarts` se recalcula 5–6× por tick, los playheads animan `left` en vez de `translateX`, `ClipTrim` re-renderiza 200 `<div>` y `TextTimeDot` suscribe al reloj completo; en `<1280px` coexisten 2 instancias montadas de paneles; `ClipTrack` omite *trailing spacer* en su virtualización. | `PreviewStage.jsx`, `ClipTrack.jsx`, `TimelineRuler.jsx`, `ClipTrim.jsx`, `PropertiesPanel.jsx`, `EditorShell.jsx` | Memoizar `getClipStarts`, usar `transform: translateX`, aislar suscripción del cabezal en `ClipTrim` y selector booleano en `TextTimeDot`, dibujar waveforms en `<canvas>`/`<svg>`, montar paneles solo en el breakpoint activo y añadir *trailing spacer* en `ClipTrack`. | **Alto**: menor CPU en reproducción, scroll estable con muchos clips y ~95% menos nodos DOM en timeline. |
| **Hooks con referencias inestables y fugas restantes**: `useUndoableState` (además `redo` no aplica `MAX_HISTORY`), `useProjectAutosave` (`savedAt: Date.now()` rompe deduplicación y no limpia al resetear) y `useToast` (emisores suscritos a `toasts`); `filmstrip` y `YouTubeImporter.metadataRef` sin `revokeObjectURL`; `thumbStore` y `frameCache` sin poda; `downloadExport` carga el MP4 completo con `response.blob()`; `getMediaFileByName` carga todos los registros con `getAll`. | `useUndoableState.js`, `useProjectAutosave.js`, `useToast.js`, `ClipBlock.jsx`, `timelineThumbnails.js`, `exportApi.js`, `mediaStore.js`, `YouTubeImporter.jsx` | Memoizar retornos de hooks, separar emisor de lector en `useToast`, comparar snapshot sin `savedAt`, revocar URLs y podar cachés, descargar MP4 por URL directa/stream, y usar cursor + limpieza de huérfanos en IndexedDB. | **Alto**: evita fugas de RAM en exports 4K y sesiones largas. |
| **Bundle inicial monolítico y fuentes bloqueantes**: sin `React.lazy` ni `manualChunks`, dependencia muerta `react-window`, componentes/ramas huérfanas (`TimelineScrubber`, `ProjectSummary`, legacy `filmstrip`, ramas no-`compact`/no-`vertical`) y `@import` bloqueante de 9 Google Fonts en `index.css`. | `client/package.json`, `vite.config.js`, `index.html`, `index.css`, `App.jsx` | Quitar `react-window` y código muerto, aplicar `React.lazy` en diálogos/paneles pesados (`CollaborativeTopDialog`, `YouTubeImporter`, `MediaPreviewModal`, `ShortcutOverlay`), configurar `manualChunks` y pasar fuentes a `<link rel="preconnect">` (o servir los TTF locales). | **Medio-Alto**: arranque más rápido y mejor soporte offline. |

### 4.2 Rendimiento del servidor y exportación (FFmpeg)
| Cuello de botella actual | Ubicación | Mejora propuesta | Impacto esperado |
| --- | --- | --- | --- |
| **`gblur` + `lanczos` a resolución completa en el fondo**: procesa 2M px (1080p) a 9.4M px (4K) en CPU por cada frame solo para desenfocarlo. | `server/lib/ffmpegPipeline.js:604-607` | **Downscale → Blur → Upscale**: escalar fondo a `~1/4` de resolución (`270×480` en 1080p) con `bilinear`, aplicar `gblur` escalado a `1/4` + `eq`, y reescalar a `OUTPUT_W_DYN×OUTPUT_H_DYN` con `bilinear`. | **Muy alto (2× a 4× más rápido en exportaciones con blur, especialmente en 1440p/4K)**. |
| **Trabajo duplicado en clips `cover` (Clip 1 intro)**: construye el fondo borroso + video centrado + overlay y luego lo tapa 100% con `[intro]`. | `server/lib/ffmpegPipeline.js:588-619` | Ramificar directamente cuando `videoLayout === 'cover'` sin construir `[bg]` ni `[m]` ni `[card]`. | **Alto**: ahorra ~65% de costo de filtro en todos los clips intro. |
| **Codificación solo CPU (`libx264`)**: no aprovecha GPUs locales (NVIDIA NVENC, Intel QSV, AMD AMF, macOS VideoToolbox). | `server/lib/ffmpegRunner.js`, `server/lib/exportConfig.js` | Detectar encoders hardware disponibles al arrancar (`ffmpeg -encoders` + prueba rápida) y ofrecer aceleración GPU opcional (activable en ajustes de exportación, con fallback automático a `libx264` si falla). | **Muy alto (3× a 8× más rápido en equipos con GPU compatible)**. |
| **Badges animados re-escalados con `lanczos` en cada frame de todo el clip**: `scale-in` y `bounce` ejecutan `scale:eval=frame:flags=lanczos` incluso después de terminar los 0.35 s de animación. | `server/lib/ffmpegPipeline.js:312-336` | Usar `flags=bilinear` durante la animación (o dividir el tramo animado del tramo estático / limitar el loop al `endOff`), y omitir `scale` en `ratingOverlay` cuando ya coincide con `1080×1920`. | **Medio**: menor CPU en clips con varios badges animados. |
| **Subida de archivos no usados y decodificadores limitados**: el cliente sube todo el media pool (incluso videos que no están en el timeline); el servidor fuerza `-threads 2` desde 2 clips; y `xfade` re-aplica `fps`/`format` sobre toda la cadena acumulada. | `client/src/lib/exportRequest.js`, `server/lib/ffmpegPipeline.js`, `server/lib/validateInputs.js` | 1) Subir únicamente los archivos realmente referenciados por `clips` o `pip`. 2) Probar `ffprobe` en paralelo (`Promise.all`) sobre archivos únicos. 3) Calcular hilos de decodificación según `os.cpus().length` en vez de clavar `2`. 4) Colapsar clips consecutivos sin transición en un solo `concat=n=k`. | **Medio-Alto**: subidas más rápidas, inicio de job más veloz y mejor uso de CPU multinúcleo. |
| **Doble renderizado completo cuando `introDuration > 0` y `fps` prematuro**: el clip con intro parcial procesa toda su duración tanto en `[intro]` (Lanczos) como en `[card]` (blur+overlay); además `fps=${outputFps}` al inicio duplica frames antes de `scale`/`gblur`/`drawtext` en exports 60 fps, y el audio silenciado igual decodifica y procesa `atempo`. | `server/lib/ffmpegPipeline.js:551-634` | Dividir `introDuration` con `trim=end` / `trim=start` + `concat`, mover `fps=${outputFps}` después de `scale`/`gblur` donde aplique, y sustituir pistas con `audio.mute === true` por `anullsrc`. | **Alto**: ~50% menos CPU en clips con intro mixto y hasta 2× más rápido al pasar 24/30 fps → 60 fps. |
| **Contención de hilos en `libx264` y filtros + retención de inputs/re-subida YouTube**: con 2 exports concurrentes no se acotan `-threads` de salida ni `-filter_complex_threads`; `exportService.js` retiene hasta 2 GB de inputs en disco hasta que termina `/download`; videos de YouTube se copian 3 veces (servidor → navegador → re-subida). | `server/lib/ffmpegRunner.js`, `server/services/exportService.js`, `server/routes/youtube.js` | Fijar `-threads` y `-filter_complex_threads` proporcionales a `CPU_COUNT / MAX_CONCURRENT`, borrar inputs/overlays apenas el job pasa a `ready`, y permitir reutilizar videos descargados de YouTube por token temporal sin re-subirlos. | **Alto**: menor contención de CPU, menos uso de disco y exports mucho más rápidos tras importar de YouTube. |
| **Fuga en caché de `videoInfo.js` y `ffprobe` sin timeout**: el `Map` de caché solo expira en cache hit, pero Multer crea nombres aleatorios nuevos en cada export, acumulando entradas indefinidamente; `execFile(ffprobe)` no tiene `timeout`. | `server/lib/videoInfo.js` | Reemplazar por caché acotada (o limpiar por TTL periódico) y añadir `timeout` (ej. `30000 ms`) a `ffprobe`. | **Medio**: elimina fuga de memoria y bloqueos ante archivos corruptos. |

---

## 5. Mejoras estructurales, estabilidad e higiene del programa

### 5.1 Fiabilidad crítica del backend
- **Corregir `cron.js` (riesgo de borrar trabajos activos)**: hoy borra archivos en `server/temp/` con más de 1 hora sin consultar `jobs.js`, lo que puede destruir un export 4K en cola o una descarga larga de YouTube en curso. Integrar una lista de rutas protegidas de jobs activos/en cola y limpiar `*.tmp` huérfanos de `temp/jobs/`.
- **Hacer asíncrono y cachear el chequeo de `yt-dlp` (`youtubeDownloader.js`, `setup_ytdlp.js`)**:
  - Reemplazar `spawnSync(..., { timeout: 5000 })` (que congela todo el servidor Node y falla en frío en Windows bajo escaneo de McAfee/Defender) por `execFile` asíncrono con timeout de `15000 ms` y caché en memoria (ej. 60 s o hasta `update:ytdlp`).
- **Separar colas de exportación y YouTube (`queue.js`)**:
  - Usar dos colas independientes (ej. máximo 2 exports FFmpeg y máximo 2 descargas YouTube) para que descargar videos no bloquee exportaciones ni viceversa, y mostrar en la UI la posición real en cola (`En cola · #2`).
- **Mejorar SSE, progreso y cancelación en Windows (`routes/youtube.js`, `routes/trim.js`, `server/index.js`)**:
  - **Corregir `compression` en SSE de YouTube (`server/index.js:57`)**: excluir `req.path.endsWith('/progress') || req.path.includes('/progress/')` (o `Content-Type: text/event-stream`), porque `/api/youtube/imports/:id/progress` carece de barra final y hoy se bufferea con gzip rompiendo el progreso en tiempo real.
  - Migrar el SSE de YouTube de polling cada `400 ms` al mismo sistema por eventos `subscribeToJob` + heartbeat cada `15 s` + `X-Accel-Buffering: no` y guards `res.writableEnded`.
  - **Corregir `GET /api/trim/download/:jobId` (`routes/trim.js:80-86`)**: comprobar `fs.existsSync(job.outputPath)`, responder con error HTTP si `res.download` falla antes de enviar headers (evitando colgar la petición) y no borrar el MP4 ni el job si ocurrió un error/corte durante la transferencia.
  - **Corregir `JobQueue.processQueue` (`queue.js:36-55`)**: sacar `await job.jobFn()` del `while`, añadir tope de profundidad de cola y separar colas CPU (exports) vs I/O (YouTube).
  - Suavizar el progreso de descargas dual-stream de `yt-dlp` (video + audio) para que la barra no salte de `96%` a `0%`, añadir `--socket-timeout` / detección de stall, vaciar `pending` en `child.on('close')` y añadir listener `'error'` a `spawn('taskkill', ...)` en Windows.
  - Reintentar la limpieza de `workDir` al cancelar en Windows (usando `safeUnlinkAll` con backoff tras `taskkill`) y limpiar `.json` huérfanos en `temp/jobs/` + ejecutar `cleanupOldTempFiles()` al arrancar el servidor.
  - En el apagado (`SIGINT`/`SIGTERM` en `server/index.js`), cancelar procesos hijos activos (`ffmpeg`/`yt-dlp`), esperar persistencia pendiente de `jobs.js` y detener el cron para cerrar limpiamente sin dejar procesos huérfanos.
- **Usar `-filter_complex_script` (`ffmpegRunner.js`, `ffmpegPipeline.js`)**:
  - Escribir el grafo de filtros en un archivo temporal en vez de pasarlo inline por `argv`, evitando superar el límite de `32.767` caracteres de `CreateProcessW` en Windows cuando hay textos `typewriter` largos o muchos clips.

### 5.2 Seguridad defensiva y experiencia de errores en español
- **Ocultar rutas internas y traducir errores al español**:
  - Registrar el detalle técnico de `ffmpeg`/rutas solo en consola del servidor y devolver al cliente mensajes limpios y accionables en español (código de error + mensaje claro). No exponer `ffmpegPath` completo en `/api/health` ni `err.message` crudo en errores `>= 500`.
  - Escapar comillas simples `'` en `escapeFilterPath` / `escapeFilterPathQuoted` (`ffmpegPipeline.js`) para no romper rutas de usuario con apóstrofe.
  - Excluir el fallback final a AV1 (`/bv*+ba/b`) cuando `ffmpeg-static` no incluye `libdav1d`, o avisar antes de descargar un stream incompatible.
  - Validar tamaño de overlays (`20 MB`) por campo antes de aceptar hasta `1 GB` en Multer, subir el tope de `ratingOverlays` por encima de `10` para soportar Tops con ≥11 clips (splits/duplicados) y avisar en el cliente si el lote supera el límite combinado de `2048 MB`.
  - **Endurecer `exportRequest.js`**: validar `meta` *antes* de hacer spread (hoy el `if` de validación es código muerto), rechazar `clip.texts` no-array con 400 (hoy lanza 500), proteger `normalizeExportConfig(null)` y fijar cotas máximas razonables para `clips.length`, `clip.texts.length` y longitud de texto.

### 5.3 Higiene del repositorio, tests y experiencia de escritorio
- **Limpiar archivos y dependencias residuales del repositorio**:
  - Eliminar `server/assets/fonts/oswald.zip`, `server/assets/fonts/poppins.zip` (~396 KB sin usar) y `test-text.txt` en la raíz.
  - Unificar lockfiles en `server/` (hoy conviven `package-lock.json`, `pnpm-lock.yaml` con versiones distintas y un `pnpm-workspace.yaml` con un placeholder sin resolver).
  - Retirar `react-window` de `client/package.json` y eliminar componentes/ramas muertas (`TimelineScrubber.jsx`, `ProjectSummary.jsx`, infraestructura obsoleta de `filmstrip` y ramas legacy no-`compact`/no-`vertical`).
  - **Nota para el desarrollador sobre tests y docs**: actualizar los 3 casos desfasados en `server/test/ffmpegPipeline.test.js:36` (`[vc0]` → `[gv0]`) y `server/test/uploadPolicy.test.js:21-44` (límites y mensaje tras `textOverlays`), y alinear `AGENTS.md`/`README.md` (`../AGENTS.md`, `textOverlays`, tope combinado 2048 MB).
- **Lanzador oficial multiplataforma en el repositorio**:
  - Incluir un `start.bat` / `start.ps1` oficial en la raíz (junto a `start.sh`) y un script de parada limpia, para que cualquier usuario en Windows pueda abrir y cerrar Codecut con un clic.

---

## 6. Hoja de ruta recomendada (por fases)

### Fase 1 — Quick Wins de alto impacto (Estética + Bugs críticos)
- [x] Arreglar `open` en `InspectorSection`, relleno `--range-pct` de sliders y `color-scheme: dark` en `<select>`.
- [x] Limpiar HUD sobre el lienzo (`VideoPreview` → `CanvasWorkspace`), unificar `ClipTransformControls`/`ClipTrim`/`AudioPanel`/`ExportButton` y quitar botones duplicados de paneles.
- [x] Arreglar `audio.volume ?? 1` en preview, `volume=NaN` y parpadeo final de intros `cover` en servidor, `DualRangeSlider` en Firefox y `onBlur` flush en `TextContentInput`.
- [x] Hacer async + caché + timeout 15 s el chequeo de `yt-dlp` en Windows, proteger jobs activos en `cron.js` y limpiar `oswald.zip`/`poppins.zip`/`test-text.txt`.

### Fase 2 — Rendimiento drástico (Edición fluida y exportaciones 2×–4× más rápidas)
- [x] Reparar `React.memo` en `ClipBlock`/`TransitionPicker` con callbacks estables y medir los handles de texto solo al cambiar selección, texto, tamaño o clip.
- [x] Desacoplar `currentOffset` del árbol de `App.jsx`: el reloj vive en `playbackClock`, `PreviewStage` resuelve la reproducción y el recorte, el transporte, la regla y el playhead se suscriben por separado; `App` solo re-renderiza al cambiar de clip o al editar.
- [x] Sustituir el segundo `<video>` de fondo desenfocado por un `<canvas>` de 108×192 alimentado por el video principal y mover la extracción de waveforms a una cola secuencial no bloqueante.
- [x] Optimizar `ffmpegPipeline.js`: downscale-blur-upscale en fondo, saltar rama `card` en intros `cover`, filtrar archivos no usados en upload, `ffprobe` paralelo e hilos de decodificación según CPU.
- [x] Colapsar cadenas de clips consecutivos sin transición en un único `concat=n=k` y conservar los `xfade`/`acrossfade` en los límites de cada grupo.
- [x] Arreglar el debounce de `useProjectAutosave`, reutilizar la conexión IndexedDB, evitar la doble escritura de archivos pendientes y acotar el historial de undo.

### Punto de reanudación (2026-12-07)

**Fase 1 y Fase 2 cerradas en el árbol de trabajo, sin commitear.** El bundle estático del cliente compila con esbuild y los archivos de servidor tocados pasan `node --check`; falta la prueba manual del desarrollador (reproducción, transiciones, recorte, timelines y un export completo).

**Qué quedó implementado en esta pasada**
- El reloj de reproducción ya no vive en `App`: `lib/playbackClock.js` guarda `{ clipId, offset }` y `App` solo se re-renderiza al cambiar de clip o al editar. `useProjectState` es la única capa que mueve el reloj (selección, alta, borrado, duplicado, split, plantilla, carga y restauración).
- `components/PreviewStage.jsx` resuelve `playback`, clip entrante y estado del HUD; `PlaybackTime`, `RulerPlayhead` y `TrackPlayhead` se suscriben al reloj por separado. `ClipTrack` mantiene el autoscroll y el highlight del clip entrante dentro de su suscripción, sin depender de un prop por tick.
- `VideoPreview` reenvía `clip.id` en `onTimeUpdate`/`onClipEnded` (también en el throttled y en frame/rewind), y repinta el canvas de fondo al cambiar recorte o clip en pausa.
- Waveforms en cola secuencial, reutilización de la conexión IndexedDB, autosave memoizado y undo acotado a 80 estados.
- FFmpeg: fondo a 1/4 con `bilinear` y `gblur` escalado, rama directa para intros `cover`, `ffprobe` paralelo sobre rutas únicas, hilos de decodificación según CPU y `concat=n=k` para cadenas consecutivas sin transición (los `xfade`/`acrossfade` quedan en los límites de grupo).
- Guías actualizadas: `AGENTS.md`, `client/AGENTS.md` y `server/AGENTS.md` reflejan `playbackClock` y el agrupado con `concat`.

**Continuación**
- La Fase 3 se cerró el 2026-12-08. El detalle de lo implementado, la verificación estática y la prueba manual pendiente están en su sección.

### Fase 3 — Experiencia práctica para plantillas (Flujo rápido tipo estudio)
- [x] Aplicación directa de plantillas generales (edición directa en lienzo e inspector, sin diálogo de tabla), herencia automática al añadir clips nuevos, conservación de datos al cambiar plantilla y renumeración dinámica.
- [x] Selector de textos con nombre/color legible, panel izquierdo de presets de texto, botón "Aplicar estilo a todos los clips", duplicar texto y botón "Reproducir animación".
- [x] Atajos NLE (`Supr`, `I`/`O`, `Ctrl+D`, flechas para mover textos, `M`) y botón para borrar archivos del pool de medios.
- [x] Miniaturas de plantillas usando el clip actual del usuario.

**Estado de la Fase 3 (cerrada el 2026-12-08)**
- `meta.templateId` recuerda la plantilla activa. `handleAddClip` aplica `applyClipTemplate` a los clips nuevos (Top Colaborativo conserva su ruta especializada) y `resequenceTemplateClips` recalcula `autoRank`/`autoLabel` al añadir, borrar, duplicar, reordenar y dividir sin tocar ids.
- Los textos principales de las seis plantillas guardan `dataKey`/`dataLabel`; los contadores usan `autoRank` (`descending`/`ascending`) y `autoLabel` (`opening`/`scene`). Editar el contenido de un texto automático lo convierte en manual.
- Las plantillas generales se aplican directamente y se editan en el lienzo e inspector (se descartó el diálogo «Datos de la plantilla» por resultar intrusivo; solo Top Colaborativo conserva `CollaborativeTopDialog`). `lib/templateData.js` conserva los textos ya escritos cuando se cambia de plantilla y descarta marcadores de posición.
- Inspector: selector de textos por contenido y color, ojo para ocultar, duplicar, «Reproducir animación» con temporizador reiniciado y ajustado por la velocidad del clip, y «Aplicar estilo a todos los clips» para textos con `dataKey`. El panel izquierdo añade seis presets, texto en blanco y capas reordenables.
- El pool de medios permite quitar archivos no usados. `handleDeleteFile` bloquea la operación si el archivo está en `clip.fileId` o `clip.pip.fileId`, revoca la URL y borra la copia de IndexedDB. `FilePool` muestra el número de usos y deshabilita el botón cuando corresponde.
- Las miniaturas de `TemplatesPanel`/`CardTemplate` usan el `thumbnail` del archivo activo como fondo y como frame del vídeo, con fallback al degradado si no hay medios.
- Atajos NLE en `App.jsx`: `Supr`/`Backspace` (texto o confirmación de clip), `I`/`O`, `Ctrl+D`, `M`, `[`/`]`, flechas para mover 2 px y `Shift+flechas` para 20 px. Los atajos se suspenden con media preview, `CollaborativeTopDialog`, confirmación o ayuda abiertos.
- `PROJECT_VERSION` es `0.15`. Guardado JSON y autoguardado conservan `templateId`, `themeId`, `dataKey`, `dataLabel`, `autoRank`, `autoLabel`, `hidden` y los campos colaborativos. El export elimina `templateId`, `themeId`, `collaborativeField`, `themeRole`, `dataKey`, `dataLabel`, `autoRank`, `autoLabel` y `hidden`, y omite los textos ocultos.
- Documentación actualizada: `AGENTS.md` y `client/AGENTS.md` reflejan la versión 0.15, la aplicación directa de plantillas, los campos de texto, los presets, las miniaturas y el borrado de medios.

**Verificación estática realizada**
- `node --check` sobre `templateData.js`, `collaborativeProject.js`, `clipTemplates.js`, `projectDocument.js` y `useProjectState.js`.
- Parseo de `App.jsx`, `PropertiesPanel.jsx`, `LeftSidebar.jsx`, `TemplatesPanel.jsx`, `CardTemplate.jsx`, `FilePool.jsx` y `ShortcutOverlay.jsx`.
- `git diff --check` sin errores en los archivos tocados.
- Sin tests, builds, servidores de desarrollo ni navegador: la prueba funcional queda en manos del desarrollador.

**Verificación manual pendiente**
1. Aplicar plantillas generales (Descubre música, Top Musical, Opening Anime, Cinema Estético, Letra y Estribillo) y verificar que se aplican directo sin abrir ningún diálogo, mientras Top Colaborativo sigue abriendo «Datos del Top».
2. Añadir, borrar, duplicar, reordenar y dividir clips en Top Musical, Opening Anime y Cinema; confirmar `#05 → #01` y `OPENING #01..#0N`.
3. Editar un texto automático en el inspector para convertirlo en manual y cambiar de plantilla comprobando que los textos escritos se conservan.
4. Recorrer los atajos NLE y confirmar que no se disparan dentro de inputs ni con diálogos, ayuda o confirmación abiertos.
5. Ocultar, duplicar, reordenar y estilizar textos; reproducir una animación y comprobar el temporizador con velocidad 0.5× y 2×.
6. Quitar un archivo no usado del pool; verificar que los usados quedan bloqueados y que la miniatura de plantillas cambia con el clip activo.
7. Guardar/cargar el proyecto y exportar; comprobar que los textos ocultos y las claves internas no llegan al servidor.

**Siguiente punto de arranque (actualizado 2026-12-11)**
- **Fases 4, 5 y 6 cerradas** (verificación estática completada; pendiente la prueba manual del desarrollador). Queda **Fase 7** (potencia creativa y paridad total).

---

### Fase 4 — Parche de estabilidad y bugs críticos (Auditoría 2026-12-11)
**Objetivo**: corregir fallos activos que rompen funciones visibles en producción (SSE, modales, móvil, atajos, Windows `argv`, descarga y restauración) sin alterar la arquitectura actual.

- [x] **SSE de YouTube sin compresión gzip (`server/index.js:55-60`)**:
  - *Problema*: el filtro `req.path.includes('/progress/')` no coincide con `/api/youtube/imports/:id/progress` (sin barra final), por lo que `compression` bufferea los eventos SSE de YouTube y el progreso no llega en tiempo real.
  - *Solución*: excluir `req.path.endsWith('/progress') || req.path.includes('/progress/')` (y/o `res.getHeader('Content-Type')?.includes('text/event-stream')`).
- [x] **Portales en modales del sidebar (`client/src/components/YouTubeImporter.jsx:284`, `FullscreenLoader.jsx:3`)**:
  - *Problema*: `LeftSidebar.jsx:127` tiene `backdrop-blur-xl`, que atrapa a cualquier `position: fixed` descendiente dentro del ancho de `288px`.
  - *Solución*: montar los overlays de `YouTubeImporter` y `FullscreenLoader` con `createPortal(..., document.body)`.
- [x] **Correcciones críticas de interacción y UI (`BottomSheet.jsx`, `App.jsx`, `VideoPreview.jsx`)**:
  - **`BottomSheet.jsx:23-55`**: convertir `'60vh'`/`'92vh'` a píxeles reales usando `window.innerHeight` (en vez de `parseFloat('60vh') === 60`) e invertir el signo de `delta` en `onTouchEnd` para que arrastrar arriba expanda y arrastrar abajo cierre.
  - **`App.jsx:276-281`**: normalizar `e.key.toLowerCase()` para que `Ctrl+Shift+Z` (donde `e.key === 'Z'`) y `Ctrl+Z` con Bloq Mayús funcionen siempre.
  - **`VideoPreview.jsx:742-756`**: reemplazar `bg-flare/12` y `bg-flare/14` (clases inválidas en Tailwind v3) por `bg-flare/[0.12]` y `bg-flare/[0.14]`.
  - **`VideoPreview.jsx:630-635`**: asignar `key` estable (`outgoing`/`incoming`) o controlar el orden solo con `zIndex` para que `circleclose` no remonte los `<video>` al iniciar la transición.
- [x] **Evitar límite de 32 KB en Windows y rutas con comillas (`server/lib/ffmpegRunner.js:21`, `ffmpegPipeline.js:134-140`)**:
  - *Problema*: pasar `-filter_complex` inline por `argv` falla en Windows (`CreateProcessW` 32.767 chars) con textos `typewriter` largos o muchos clips; además `escapeFilterPath` no escapa `'` en rutas de usuario.
  - *Solución*: escribir el grafo a un archivo temporal en `server/temp/`, invocar FFmpeg con `-filter_complex_script <path>`, añadirlo a la limpieza en `finally`, escapar `'` en `escapeFilterPath` y construir el string `command` solo si `onLog` está definido.
- [x] **Descarga segura, límite de `ratingOverlays` y guarda de `pip.opacity` (`server/routes/trim.js`, `uploadPolicy.js`, `ffmpegPipeline.js`)**:
  - **`routes/trim.js:68-87`**: comprobar `fs.existsSync(job.outputPath)` (410 si expiró), responder con error HTTP dentro del callback de `res.download` cuando `!res.headersSent` (evitando colgar la petición) y no eliminar el MP4 ni el job si `err` indica un corte de transferencia (aplicado también a `routes/youtube.js`).
  - **`routes/trim.js:39` y `uploadPolicy.js:3-4, 34`**: subir `maxCount` de `ratingOverlays` por encima de `10` (`MAX_RATING_OVERLAY_FILES = 60`) para soportar Tops Colaborativos de ≥11 clips tras splits/duplicados.
  - **`ffmpegPipeline.js:642`**: sustituir `Number(pip.opacity) ?? 1` por validación con `Number.isFinite` para evitar `NaN` cuando `opacity` viene omitido.
- [x] **Autosave confiable y restauración completa (`useProjectAutosave.js`, `useProjectState.js`, `ExportButton.jsx`)**:
  - **`useProjectAutosave.js:27-51`**: serializar y comparar contra `lastSavedRef.current` *antes* de añadir `savedAt: Date.now()` (para no reescribir `localStorage` en cada ciclo), cancelar el `setTimeout` de `setStatus('idle')` en unmount y limpiar `codecut-autosave` al confirmar reinicio de proyecto en `App.jsx` (sin borrarlo al cargar en portada).
  - **`useProjectState.js:100-103, 683-693, 706-744`**: rehidratar también `clip.pip?.fileName` desde IndexedDB al abrir `.json`, filtrar claves `undefined` antes de mezclar sobre `DEFAULT_TEXT_STYLE`, regenerar `thumbnail` tras hidratar desde IndexedDB vía `probeMediaUrl` (`mediaImport.js`) y reasignar `activeClipId` (y limpiar `selectedTextId` huérfano) cuando `undo` borra el clip activo.
  - **`ExportButton.jsx:67-71`**: comprobar archivos pendientes (`!f.file`) solo sobre los `fileId` realmente usados por `clips` o `pip`, alineado con `exportRequest.js`.

**Estado de la Fase 4 (cerrada el 2026-12-11)**
- Verificación estática: `node --check` superado en los 10 módulos `.js` tocados, parseo JSX sin errores con `esbuild` en los 6 componentes `.jsx` modificados y `git diff --check` limpio. Sin ejecución de tests, build ni servidores (queda para verificación manual del desarrollador).

**Qué debe verificar el desarrollador tras Fase 4**
1. Importar un video de YouTube desde dentro del editor: el modal aparece centrado a pantalla completa (no recortado en el sidebar) y la barra de progreso avanza de forma continua en tiempo real.
2. En móvil (o DevTools responsive `<768px`), abrir el inspector (`BottomSheet`), arrastrarlo hacia arriba (expande a `92vh`) y hacia abajo (colapsa/cierra).
3. Probar `Ctrl+Z` y `Ctrl+Shift+Z` (con y sin Bloq Mayús), deshacer tras añadir/dividir un clip (el lienzo no queda vacío), activar «Zona TikTok» (se ve tinte rosa) y reproducir una transición `circleclose` sin parpadeo.
4. Exportar un clip con un texto `typewriter` de ~180 caracteres y un Top Colaborativo con ≥11 clips (haciendo split), y verificar que guardar/abrir `.json` con PIP conserva el segundo video.

---

### Fase 5 — Pulido visual, accesibilidad y limpieza de código
**Objetivo**: alinear la interfaz al 100% con `DESIGN.md`, cumplir contraste WCAG AA y navegación por teclado, resolver fricciones diarias de edición y retirar deuda/código muerto.

- [x] **Sistema visual y tipografía (`tailwind.config.js`, `index.css`, `index.html`)**:
  - Registrar `fontFamily.mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace']` para que la fuente ya descargada realmente se aplique en timecodes y cifras.
  - Cambiar `font-extrabold` por `font-bold` donde se usa `.display-font` (`Space Grotesk` solo carga hasta `700`).
  - Exponer tokens semánticos `ink` (`#e8f4ff`, `muted: #8da3c2`, `subtle: #6d84a6`) en `tailwind.config.js`, reemplazar `neutral-500/600/700` en etiquetas legibles para alcanzar contraste AA (`>= 4.5:1`), elevar el tamaño mínimo de `.control-label`/`.control-value` y microetiquetas de `8–9px` a `10–11px`, alinear YouTube y destructivos con `flare` (`#ff2d78`), tokenizar badges de estado en `ClipBlock.jsx`, y cambiar el favicon emoji de `index.html` por un SVG geométrico de marca.
- [x] **Corregir controles y layout con fricción (`TransitionPicker.jsx`, `LeftSidebar.jsx`, `ClipTransformControls.jsx`, `ClipTrim.jsx`, `VideoPreview.jsx`, `ProjectIO.jsx`, `App.jsx`)**:
  - Ajustar `TransitionPicker` (`grid-cols-3` de 9 ítems dentro de `w-72`) para eliminar el desbordamiento horizontal y corregir la flecha del popover.
  - Corregir el orden de capas de texto en `LeftSidebar.jsx` (capas superiores arriba) para que el sentido de las flechas coincida con la dirección visual de la lista.
  - Corregir el preset **«Llenar»** en `ClipTransformControls.jsx` (`scale: 3.16`, `y: -360` cubriendo `1920px` en 16:9).
  - Migrar `ClipTrim.jsx` a Pointer Events, ensanchar la zona clicable de las asas (`14px`), llamar `onSeek(0)` al pulsar «Marcar inicio» y usar `inputMode="text"` en `TimecodeField` para permitir `:` en móvil.
  - Igualar `maxLength={280}` en el editor inline de `VideoPreview.jsx`, añadir `relative` al contenedor compacto de `ProjectIO.jsx`, mostrar `≤~X MB/min` y botón de cierre de error en `ExportButton.jsx`, y reemplazar `items-center` por `my-auto` en la portada (`App.jsx:519`).
  - Renombrar «Recorte» temporal del inspector a **«Recorte temporal»** (y «Quitar bordes» a **«Recorte de encuadre»**), añadir lectura numérica a opacidad/grosor, unificar la confirmación al borrar desde `ClipBlock.jsx` y convertir «Volver a cargar archivo» de `FilePool.jsx` en acción real sacando el botón borrar fuera de la miniatura.
- [x] **Drag & Drop global y flujo rápido en biblioteca (`LeftSidebar.jsx`, `FilePool.jsx`, `VideoUploader.jsx`)**:
  - Habilitar `onDragOver`/`onDrop` en el panel de biblioteca (cumpliendo el mensaje de `PendingFilesBanner.jsx`), exponer «Seleccionar carpeta» en modo compacto y añadir botón **«Añadir todos a la línea de tiempo»** en `FilePool` para montar lotes de YouTube o carpetas en un clic.
- [x] **Accesibilidad, teclado y paridad móvil (`index.css`, `ResizeHandle.jsx`, `App.jsx`, `TopBar.jsx`, `ShortcutOverlay.jsx`, modales)**:
  - Añadir `:focus-visible` a `RangeSlider` y checkboxes, `.focus-ring` y `aria-label`/`htmlFor` faltantes en `<select>` y botones de icono.
  - Añadir `role="dialog"`/`role="alertdialog"`, `aria-modal`, `Escape` y foco inicial en `YouTubeImporter`, `ConfirmDialog`, `ShortcutOverlay`, `MobileDrawer` y `BottomSheet`; suspender atajos globales mientras `YouTubeImporter` (o cualquier modal `[data-modal-open="true"]`) esté abierto.
  - Llamar `e.stopPropagation()` en `ResizeHandle.jsx` para que las flechas no muevan textos/frames a la vez; no secuestrar `Espacio` cuando el foco esté en `<button>`, `<summary>` o controles interactivos; añadir `aria-live="polite"` a `ToastContainer.jsx`, `PendingFilesBanner.jsx` y `RestoreBanner.jsx`.
  - Añadir botón visible `?` en `TopBar`, corregir la descripción de `K` y añadir los atajos faltantes en `ShortcutOverlay.jsx`, y restaurar en móvil acceso a Undo/Redo, Guardar/Cargar JSON y timecode.
- [x] **Limpieza de deuda técnica y repositorio**:
  - Eliminado `react-window` de `client/package.json`, los componentes huérfanos `TimelineScrubber.jsx` y `ProjectSummary.jsx`, las ramas legacy no-`compact`/no-`vertical` (`ExportButton`, `FilePool`, `TemplatesPanel`, `ProjectIO`, `LeftSidebar` `collapsed`), las clases CSS sin uso de `index.css` y los lockfiles duplicados de `server/` (`pnpm-lock.yaml` y `pnpm-workspace.yaml`), además de corregir `../Agents.md` → `../AGENTS.md` en `client/AGENTS.md` y `server/AGENTS.md`.
  - *Nota pendiente para el desarrollador*: alinear los 3 casos desactualizados de `server/test/ffmpegPipeline.test.js:36` (`[vc0]` → `[gv0]`) y `server/test/uploadPolicy.test.js:21-44`.

**Estado de la Fase 5 (cerrada el 2026-12-11)**
- Verificación estática: `node --check` en `client/tailwind.config.js` y `client/src/hooks/useExportJob.js`, parseo JSX sin errores (`esbuild.transformSync`) en todos los archivos `.jsx` de `client/src/` y `git diff --check` limpio. Sin ejecución de tests, build ni servidores.

**Qué debe verificar el desarrollador tras Fase 5**
1. Comprobar con DevTools que los timecodes renderizan en `JetBrains Mono`, las etiquetas se leen con comodidad (`#8da3c2`, `>=10px`) y el popover de transiciones ya no tiene recorte horizontal.
2. Navegar con `Tab` por el inspector y `ResizeHandle`: los sliders muestran anillo de foco, las flechas en el separador no mueven el texto seleccionado y abrir YouTube + pulsar `Espacio`/`Escape` no dispara reproducción detrás del modal.
3. Arrastrar archivos sobre el panel de biblioteca en el editor y usar «Añadir todos al timeline»; probar en móvil que Undo/Redo, Guardar/Cargar y timecode sean accesibles.

---

### Fase 6 — Optimización profunda (Edición a 60 fps y Backend/FFmpeg)
**Objetivo**: eliminar tirones durante el arrastre/trim, reducir el consumo de RAM/DOM del cliente, acelerar aún más los exports FFmpeg complejos y blindar la estabilidad operativa del servidor.

- [x] **Interacciones a 60 fps sin cascada de re-renders (`VideoPreview.jsx`, `ClipBlock.jsx`, `ClipTrim.jsx`, `ResizeHandle.jsx`, `App.jsx`)**:
  - Throttling con `requestAnimationFrame` + deduplicación de valores y limpieza en unmount/cancelación durante arrastre de texto/video/redimensionado (`VideoPreview.jsx`), recorte directo en timeline (`ClipBlock.jsx`), recorte fino (`ClipTrim.jsx`), scrub de regla (`TimelineRuler.jsx`) y resize de paneles (`ResizeHandle.jsx`).
- [x] **Estabilizar hooks y optimizar el tick de 30 Hz (`useUndoableState.js`, `useProjectAutosave.js`, `useToast.js`, `ClipTrack.jsx`, `TimelineRuler.jsx`, `ClipTrim.jsx`, `PropertiesPanel.jsx`, `EditorShell.jsx`, `App.jsx`)**:
  - Memoizado `useUndoableState` (con `MAX_HISTORY` en `undo` y `redo`), desacoplado `useToast()` de `useToastList()` (cero re-renders en emisores al mostrarse toasts).
  - `TrackPlayhead` y `RulerPlayhead` animados con `transform: translate3d(...)`, `TrimPlayhead` aislado dentro de `ClipTrim`, `TextTimeDot` con selector booleano `useSyncExternalStore` y `animationTypes` memoizado.
  - Waveforms de `ClipBlock` (antes 160 `<div>`/clip) y `ClipTrim` (antes 200 `<div>`) unificados en un único `<svg><path>` por bloque.
  - `useMediaQuery` reactivo en `App.jsx` + `EditorShell` eliminando el doble montaje de paneles en `<1280px`; añadido *trailing spacer* en la virtualización de `ClipTrack.jsx`, `sortableItems` memoizado, `selectedTextId` solo para el clip activo y omisión de `updateIncoming` si no hay transiciones activas.
- [x] **Memoria, almacenamiento, subida y bundle del cliente (`useProjectState.js`, `YouTubeImporter.jsx`, `timelineThumbnails.js`, `ClipBlock.jsx`, `exportApi.js`, `useExportJob.js`, `mediaStore.js`, `workspaceLayout.js`, `vite.config.js`, `index.html`, `index.css`)**:
  - Revocación completa de `file.url`/`file.filmstrip` + `invalidateFrameCache(fileUrl)` al borrar/resetear/cargar/desmontar, revocación de `metadataRef` en `YouTubeImporter`, poda de claves obsoletas en `thumbStore` (`ClipBlock.jsx`) y limpieza de `rewindRef` en `VideoPreview.jsx`.
  - `createExportJob` migrado a `XMLHttpRequest` con progreso real de `uploading`, y descarga directa vía `triggerExportDownload` sin cargar el MP4 completo en RAM con `response.blob()`.
  - `getMediaFileByName` con cursor en `mediaStore.js` + `pruneMediaFiles`, `try/catch` en `writeWorkspaceLayout`, `React.lazy` + `Suspense` para `MediaPreviewModal`/`CollaborativeTopDialog`/`ShortcutOverlay`, `manualChunks` (`vendor-react`, `vendor-dnd`) en `vite.config.js` y Google Fonts movido a `<link rel="preconnect">` en `index.html`.
- [x] **Optimización del grafo FFmpeg (`server/lib/ffmpegPipeline.js`, `ffmpegRunner.js`)**:
  - `introDuration > 0` dividido con `trim` + `concat=n=2:v=1:a=0` para no procesar frames descartados en ambas ramas; `loop` de badges animados acotado a la ventana de animación con `flags=bilinear` + `eof_action=repeat`; `fps=${outputFps}` retrasado después de `scale`/`gblur`/`overlay`; `anullsrc` directo en `audio.mute`; fondo nítido (sin downscale `1/4`) cuando `blur === 0`; `mainW` siempre par; omisión de `scale` en `ratingOverlay` a `1080×1920`; `[ac]apad[aout]` protegiendo `-shortest` contra truncado de video; sanitización con `clampFinite`; `FONT_FALLBACK` portable (`FONT_REGISTRY.inter`); y `-threads` / `-filter_threads` / `-filter_complex_threads` acotados en `ffmpegRunner.js`.
- [x] **Fiabilidad, disco y seguridad operativa del servidor (`queue.js`, `exportService.js`, `routes/youtube.js`, `routes/trim.js`, `youtubeDownloader.js`, `videoInfo.js`, `exportRequest.js`, `exportConfig.js`, `cron.js`, `jobs.js`, `server/index.js`, `start.bat`, `start.ps1`)**:
  - Colas separadas `exportQueue` (CPU) y `youtubeQueue` (I/O) con tope de profundidad y `processQueue` sin `await` dentro del `while`.
  - SSE de YouTube migrado a `subscribeToJob` + heartbeat `15 s` + `X-Accel-Buffering: no` + guards `res.writableEnded` (también en `trim.js`); progreso dual-stream monotónico, `--socket-timeout 30`, flush de `pending` al cerrar y listener `'error'` en `taskkill` en `youtubeDownloader.js`.
  - Borrado inmediato de inputs subidos al pasar a `ready` (`exportService.js`), limpieza con reintentos en `cleanupJobFiles` (`jobs.js`), caché acotada + timeout `30 s` en `ffprobe` (`videoInfo.js`), limpieza de `.json` huérfanos y ejecución inicial en `cron.js`, y apagado limpio en `SIGINT`/`SIGTERM` cancelando procesos y esperando persistencia (`server/index.js`).
  - `exportRequest.js` validando `meta` antes de spread, rechazando `clip.texts` no-array con 400 y acotando `clips`/`texts`; `normalizeExportConfig(null)` protegido; respuestas de error limpias en español sin exponer `ffmpegPath` ni `stderr`; y lanzadores oficiales `start.bat` + `start.ps1` para Windows.

**Estado de la Fase 6 (cerrada el 2026-12-11)**
- Verificación estática: `node --check` superado en todos los módulos `.js` de `server/` y `client/src/` (+ `vite.config.js`), parseo JSX sin errores (`esbuild.transformSync`) en todos los `.jsx` de `client/src/` y `git diff --check` limpio. Sin ejecución de tests, build ni servidores.

**Qué debe verificar el desarrollador tras Fase 6**
1. Arrastrar un texto y recortar un clip en un proyecto con 6–10 clips: movimiento fluido sin tirones y un único paso de undo por arrastre.
2. Exportar un proyecto con varios clips, intro parcial (`introDuration > 0`) y badges animados a 60 fps: medir tiempo de export, verificar barra de progreso real durante `uploading` y comprobar que `server/temp/` queda libre de inputs al terminar.
3. Lanzar descargas de YouTube y un export simultáneos: las descargas no bloquean el export, y cerrar el servidor con `Ctrl+C` durante un proceso no deja procesos `ffmpeg`/`yt-dlp` huérfanos.

---

### Fase 7 — Potencia creativa y paridad total (Videos de nivel profesional)
**Objetivo**: cerrar al 100% las diferencias visuales entre preview y MP4 exportado, y llevar las capacidades editoriales al nivel de un estudio 9:16 completo.

- [x] Adelantos de paridad ya incluidos: preview de `fadeIn`/`fadeOut` de audio, volumen `0%` real, guarda de `volume=NaN`, blur escalado con la resolución de salida y sin parpadeo en el último frame de intros `cover`.
- [x] **Paridad total de textos, karaoke, PIP y ranking (`textBadgeOverlay.js`, `ClipMedia.jsx`, `collaborativeRanking.js`, `ffmpegPipeline.js`, `transitions.js`, `uploadPolicy.js`)**:
  - Extendido `textBadgeOverlay.js` a cualquier texto no progresivo con fondo, rotación, sombra suave, mayúsculas, espaciado, interlineado, `maxWidth`, salto de línea centrado/derecha, animación de salida o `scale-in`/`bounce` con contorno (y ampliado `MAX_TEXT_OVERLAY_FILES` a `180`).
  - Corregido karaoke en exportación (`karaokeBaseWidth` medido en Canvas 2D para `align: 'center'`/`'right'`, `karaokeColor` y sincronía de palabras) y atenuado el frame 0 en preview (`35%`) antes de la primera palabra.
  - Completada paridad del PIP en FFmpeg y preview: `setpts=(PTS-STARTPTS)/${speed}`, borde antes de `colorchannelmixer`, desplazamiento de caja alineado, `borderRadius` con máscara alfa 1-frame (`geq` + `alphamerge=eof_action=repeat`) y sincronización del PIP en pausa (`VideoPreview.jsx`).
  - Escalado el canvas de `renderCollaborativeOverlay` por `exportWidth / 1080` esperando `document.fonts.ready`, elevado `totalY` por encima de la zona inferior de TikTok y acotadas transiciones adyacentes superpuestas (`resolveTransitionDurations` / `resolveAllXfades`) en cliente y servidor.
- [x] **UX creativa de estudio en lienzo y timeline (`ClipBlock.jsx`, `ClipTrack.jsx`, `VideoPreview.jsx`, `PropertiesPanel.jsx`, `TransitionPicker.jsx`, `App.jsx`)**:
  - Convertida la pista de textos del timeline en un subcarril interactivo (clic para seleccionar clip/texto y asas de arrastre para ajustar inicio/fin) + botones *«Iniciar / Terminar en playhead»* en el inspector.
  - Añadidos barra flotante de acciones rápidas (`Editar`, `Centrar`, `Duplicar`, `Eliminar`) y tirador circular de rotación con ajuste magnético en el lienzo, selector visual de fuentes (`VisualFontSelect`) y botón *«Previsualizar transición»* en `TransitionPicker`.
- [x] **Tipografía editorial, capas gráficas y refuerzo de audio (`projectDefaults.js`, `PropertiesPanel.jsx`, `AudioPanel.jsx`, `ClipMedia.jsx`, `VideoPreview.jsx`, `ffmpegPipeline.js`)**:
  - Añadidos `uppercase`, `letterSpacing`, `lineHeight`, `maxWidth` con salto automático, `bgPaddingX`/`bgPaddingY` independientes, `shadowEnabled`/`shadowColor`/`shadowBlur`, `karaokeColor` y `outAnimation` (`fade-out`, `slide-down`) con paridad completa preview ↔ export.
  - Añadidos refuerzo de audio hasta `200%` (Web Audio `GainNode` en preview + `volume=0..2` en FFmpeg), degradados de legibilidad (`scrimTop`/`scrimBottom`), barra de progreso del clip (`progressBar`) y marco editorial 16:9 (`frameBorder`).
  - *Nota de alcance diferido*: pista independiente de audio de fondo (BGM / *voiceover*) y fuentes TTF adicionales quedan abiertas para una iteración futura si se necesitan.
- [x] **Plantillas de serie y flujo avanzado (`clipTemplates.js`, `templateThemes.js`, `customTemplates.js`, `lyricsParser.js`, `TemplatesPanel.jsx`, `LeftSidebar.jsx`)**:
  - Añadida fase `outro`/CTA opcional (badge `CTA` en el timeline) en `clipTemplates.js` y `TemplatesPanel.jsx`, importador rápido `.lrc`/`.srt`/líneas (`lyricsParser.js`) en modo Karaoke o Subtítulo, botón real *«Volver al tema Original»* y gestión completa de plantillas personalizadas (guardar, aplicar, exportar/importar JSON, eliminar en `localStorage`).
- [x] **Aceleración por hardware opcional en exportación (`server/lib/gpuEncoders.js`, `ffmpegRunner.js`, `exportConfig.js`, `exportService.js`, `server/index.js`, `exportSettings.js`, `ExportButton.jsx`)**:
  - Detección asíncrona no bloqueante de encoders H.264 GPU al iniciar (`h264_nvenc`, `h264_videotoolbox`, `h264_qsv`, `h264_amf`) con prueba de 1 frame, exposición en `GET /api/health`, interruptor opt-in en `ExportButton.jsx` y fallback automático a `libx264` si el encoder GPU falla.

**Estado de la Fase 7 (cerrada el 2026-12-11)**
- Verificación estática: `node --check` superado en los 72 archivos `.js` de `server/` y `client/`, parseo JSX sin errores (`esbuild.transformSync`) en los 48 archivos `.jsx` de `client/src/` y `git diff --check` limpio. Sin ejecución de tests, build ni servidores.

**Qué debe verificar el desarrollador tras Fase 7**
1. Exportar un proyecto con texto rotado sin fondo (y con sombra/espaciado/animación de salida), karaoke centrado con color activo, PIP con velocidad `1.5×` + `borderRadius` + opacidad `60%`, degradados `scrim` y ranking colaborativo en 4K: comparar fotograma a fotograma contra el preview.
2. Probar en el editor el tirador de rotación y la barra flotante sobre textos, el selector visual de fuentes, el subcarril interactivo de textos en el timeline, *«Previsualizar transición»*, el importador `.lrc`/`.srt`, el cierre `outro`/CTA y el guardado/importación de plantillas personalizadas.
3. Si el equipo cuenta con GPU compatible, abrir Ajustes de exportación, activar el interruptor de aceleración GPU y confirmar la mejora de velocidad (o el fallback limpio a CPU si no hay soporte).

---

## 7. Auditoría y Evolución v2 — Diseño de herramientas, Fuentes/Temas 2.0 y Plantillas/Textos (2026-12-12)

Tras cerrar las fases 1–7, una auditoría directa sobre los componentes de herramientas, `TemplatesPanel`, `CardTemplate`, `templateThemes`, `fonts`, `PropertiesPanel`, `VideoPreview` y `ClipBlock` detectó dos oportunidades grandes:

1. **Roturas visuales y fricciones de ergonomía en la zona de herramientas**: varios controles se recortan, colisionan o obligan a hacer scroll excesivo, además de conservar restos visuales fuera del sistema de `DESIGN.md`.
2. **Desaprovechamiento del motor creativo en plantillas, temas y fuentes**: el motor de preview y exportación ya soporta tipografía avanzada, sombras, `maxWidth`, `outAnimation`, `scrim`, `progressBar` y `frameBorder`, pero las 6 plantillas, los 6 temas y el catálogo de 7 fuentes todavía operan con capacidades básicas.

### 7.1 Problemas de diseño y ergonomía detectados en la zona de herramientas

#### Roturas visuales activas (elementos cortados, aplastados o fuera del sistema)
- **Desplegable de fuentes recortado por `InspectorSection` (`PropertiesPanel.jsx:54, 233`)**: `InspectorSection` aplica `overflow-hidden` sobre `<details>`, lo que recorta el listbox `absolute` de `VisualFontSelect` cuando la sección se acerca al borde o cambia de alto. **Solución**: renderizar el menú mediante `createPortal` (posicionado con `getBoundingClientRect`) o retirar `overflow-hidden` del cuerpo abierto.
- **Flecha del popover de transiciones recortada (`TransitionPicker.jsx:298, 306-315`)**: el contenedor tiene `overflowY: 'auto'` y dibuja la flecha rotada en `top: -5px` / `bottom: -5px` *dentro* del mismo contenedor con scroll, cortándola visualmente. **Solución**: separar un wrapper externo (que aloja la flecha sin `overflow`) del cuerpo interno scrollable.
- **Barra superior del lienzo saturada en pantallas medianas (`CanvasWorkspace.jsx:73-128`)**: con los paneles abiertos en `1280–1440px`, al lienzo central le quedan `~580px`, pero la barra `h-11` mete a la vez ruta/nombre (`max-w-[26vw]`), reloj, `INTRO`, `Recorte`, `Silencio`, transición, `Clip X de Y`, `Zona TikTok`, `Guías` y `1080 × 1920`, provocando compresión y cortes. **Solución**: reducir el chrome a dos grupos limpios (identidad compacta + acciones de lienzo) y agrupar los estados del clip en una píldora resumida o tooltip/subbarra discreta.
- **Barra flotante y tirador de rotación de texto colisionan y se recortan (`VideoPreview.jsx:690, 770-896`)**: `cardRef` usa `overflow-hidden`, por lo que al seleccionar textos cerca de los bordes (como las cabeceras de plantilla en `y: 122–132`) el tirador de rotación (`16×16px`), los handles de esquina (`10×10px`) y la barra flotante se cortan o se superponen entre sí (`toolbarTop` vs `rotTop` cuando `showToolbarAbove` es true). **Solución**: separar la capa de controles interactivos *fuera* del `overflow-hidden` del video (en un overlay hermano alineado al lienzo), agrandar la zona táctil/hitbox de handles (`20–24px` con indicador visual limpio) y resolver colisiones entre barra flotante y tirador de rotación.
- **Selectores de color nativos desalineados (`PropertiesPanel.jsx:358, 444, 492, 516, 528`, `CollaborativeRankingPanel.jsx:171`, `index.css`)**: `<input type="color">` carece de estilos `::-webkit-color-swatch-wrapper` / `::-webkit-color-swatch`, mostrando un botón gris nativo de Windows con borde blanco que rompe la estética glass oscura. **Solución**: crear un componente `ColorField` unificado (muestra circular/redondeada limpia + hex clicable + *swatches* del tema activo).
- **Slider de volumen aplastado (`AudioPanel.jsx:13-41`)**: en `300px` de ancho mínimo del inspector, meter `[Audio activo] + Volumen + Slider + 100%` en una sola fila deja el slider en `~50px` útiles. **Solución**: mover el toggle de silencio/estado a una cabecera de fila propia y dar al slider de volumen el 100% del ancho de su fila.
- **Subcarril de textos apilado e inusable en `ClipBlock.jsx:509-567`**: todas las barras de texto comparten `top-0.5` dentro de `h-2.5` (`10px`), así que los 4–6 textos de una plantilla se superponen exactamente uno encima del otro (solo se puede pulsar el último) y chocan con la cabecera `h-6` en `top-[22px]`. **Solución**: apilar los carriles visibles en franjas escalonadas limpias o mostrar un indicador de textos expandible / pista dedicada para el texto seleccionado con etiquetas legibles y asas amplias.
- **Restos visuales fuera de `DESIGN.md`**:
  - Microtexto `8–9px` y grises de bajo contraste (`neutral-500/600/700`) aún presentes en `ToolRail.jsx:56-67`, `LeftSidebar.jsx:192-193, 326, 401`, `PropertiesPanel.jsx:61, 64, 103, 165, 177`, `CanvasWorkspace.jsx:48, 76-78, 92, 102-123` y `CollaborativeRankingPanel.jsx:141-263`.
  - `text-red-400` en `CollaborativeRankingPanel.jsx:184, 263` (en lugar de `flare`), `text-amber-300/90` y emojis (`preset.icon`) en `ExportButton.jsx:170, 227` (en lugar de SVG geométricos).
  - Controles de zoom incompletos en `TransportBar.jsx:160`: el símbolo `−` es un `<span>` no clicable y falta el botón `+`; además el menú `•••` (`178-202`) solo contiene una acción (`Reiniciar proyecto`).
  - Jerarquía inconsistente de botones: acciones secundarias dentro del inspector usan `bg-accent` sólido (`ClipCropControls`, `ClipTrim`) compitiendo visualmente con el botón principal `Exportar`.

#### Incomodidades de ergonomía y flujo de herramientas
- **Inspector de clip con exceso de scroll y ámbitos mezclados (`PropertiesPanel.jsx:657-726`)**: arranca con 4 secciones abiertas a la vez (`~1,100px` de alto), empujando `Velocidad`, `Audio` y `PIP` fuera de pantalla; además mezcla `Lienzo` (ajustes globales de `meta` que afectan a *todo* el video) junto a ajustes del clip individual sin separación visual clara.
- **Inspector de texto sin atajos de precisión ni jerarquía (`PropertiesPanel.jsx:298-551`)**: `Fondo, contorno y sombra` arranca cerrada pese a que casi todos los textos de plantilla usan fondo/contorno; `TextPicker` oculta la barra de scroll (`no-scrollbar`) sin indicar que hay más textos; faltan resets rápidos por control (ej. doble clic o botón `0°` en rotación/espaciado) y steppers `−`/`+` para ajustes finos.
- **`ClipTrim` sobredimensionado en el inspector (`ClipTrim.jsx:18-25, 66-92, 247-341`)**: formatea tiempos como `00:00:00.000` (con horas y milisegundos para clips de pocos segundos), usa flechas Unicode `◀`/`▶` en vez de SVG y ocupa demasiado alto abierto por defecto cuando el timeline ya permite recortar arrastrando bordes.
- **Pestaña *Medios* con botones de importación empujados al fondo (`LeftSidebar.jsx:175-185`, `FilePool.jsx:95-153`)**: cada tarjeta de video mide `~96px` con dos botones apilados (`+ Línea de tiempo` y `Vista previa`), empujando `Añadir videos` y `Importar desde YouTube` fuera de vista cuando hay varios archivos. Fijar la barra de importación arriba y compactar las tarjetas (clic en miniatura = vista previa; botón `+` directo = añadir al timeline) mejora drásticamente la comodidad.
- **`ToolRail` subutilizado (`ToolRail.jsx`)**: solo aloja 3 accesos y deja la mayor parte de la barra vacía; conviene elevar el contraste/tamaño de etiquetas (`10px`) y valorar una 4.ª vista dedicada a **Lienzo / Estilo global** (o accesos directos de estudio) para no mezclar `meta` global dentro del inspector de clip.
- **Panel de `TemplatesPanel` apretado en `240–288px` (`TemplatesPanel.jsx:190-220, 322-357, 374`)**: dos miniaturas lado a lado a `height={156}` (`88×156px` c/u) apenas dejan leer textos; los temas en 2 columnas y las acciones de *Mis plantillas* (`Usar`, `JSON`, `×`) se comprimen en anchos reducidos.

---

### Fase 8 — Rediseño y corrección visual de la zona de herramientas (UI/UX)
**Objetivo**: eliminar todas las roturas visuales activas, unificar al 100% los componentes con `DESIGN.md` y reorganizar las herramientas para que editar sea rápido, limpio y sin scroll innecesario.

- [x] **Corregir roturas activas de layout y clipping**:
  - Sacar el dropdown de `VisualFontSelect` de `overflow-hidden` mediante `createPortal` + posicionamiento dinámico (con ajuste automático arriba/abajo si está cerca del borde inferior).
  - Separar contenedor externo + cuerpo scrollable en `TransitionPicker.jsx` para que la flecha del popover nunca se recorte.
  - Desacoplar los handles de texto, el tirador de rotación y la barra flotante del `overflow-hidden` de `cardRef` en `VideoPreview.jsx`, ampliar las áreas de agarre (hitboxes de `20–24px`) y evitar colisiones entre barra flotante y tirador de rotación en textos altos/bajos.
  - Rediseñar la barra superior de `CanvasWorkspace.jsx` para que nunca se aplaste en `1280–1440px` (título truncado limpio, estados del clip consolidados y botones de lienzo con tamaño consistente).
  - Reorganizar `AudioPanel.jsx` en dos filas limpias (cabecera con toggle silencio + barra completa de volumen 0–200% + fades) para que el slider nunca quede aplastado en `300px`.
  - Rediseñar el subcarril de textos en `ClipBlock.jsx` (carriles escalonados o pista de texto activo no solapada) evitando que los 4–6 textos queden superpuestos en una única línea de `10px`.
- [x] **Higiene visual y componentes unificados (`index.css`, `ColorField.jsx`, `ToolRail.jsx`, `ExportButton.jsx`, `CollaborativeRankingPanel.jsx`, `TransportBar.jsx`)**:
  - Crear componente compartido `ColorField` (swatch redondeado sin marco gris nativo de Windows, entrada hex editable y paleta rápida con colores del tema activo).
  - Erradicar los últimos usos de `text-[8px]`/`text-[9px]`, `neutral-500/600/700`, `text-red-400` y `text-amber-300/90` en `ToolRail`, `LeftSidebar`, `PropertiesPanel`, `CanvasWorkspace`, `CollaborativeRankingPanel` y `ExportButton`; sustituir emojis de plataformas en `ExportButton` por íconos SVG geométricos.
  - Unificar jerarquía de botones en todo el editor: primario sólido solo para la acción principal (`Exportar` / confirmar modal), secundario acentuado translúcido (`bg-accent/15`) y neutro glass para herramientas del inspector.
  - Convertir `−` / `+` del zoom en `TransportBar.jsx` en botones clicables reales y reubicar `Reiniciar proyecto` al menú de proyecto (eliminando el menú `•••` de una sola opción en el timeline).
- [x] **Ergonomía de herramientas e inspector (`LeftSidebar.jsx`, `FilePool.jsx`, `PropertiesPanel.jsx`, `ClipTrim.jsx`, `ToolRail.jsx`)**:
  - **Pestaña Medios**: fijar arriba la barra compacta de importación (`+ Videos`, `Carpeta`, `YouTube`) y hacer tarjetas de `FilePool` más compactas y escaneables (miniatura clicable para vista previa + acción rápida `+` al timeline).
  - **Separación de ámbito global vs clip**: diferenciar visualmente los ajustes globales del proyecto (`Lienzo`: blur, scrims, barra de progreso, marco 16:9) —en una pestaña/herramienta dedicada en `ToolRail` o bloque claramente etiquetado como *Global · Todo el video*— y ajustar qué secciones arrancan abiertas por defecto en el inspector de clip (`Transformación` + `Audio`/`Velocidad` accesibles sin scrollear `1,100px`, `Recorte temporal` compacto/colapsable).
  - **Inspector de texto más cómodo**: abrir por defecto o destacar controles de `Fondo/Contorno` cuando están activos, añadir flechas o degradado indicador de scroll en `TextPicker`, botones de reset rápido (`0°`, `Auto`) y steppers `−`/`+` en tamaño y rotación.
  - **Compactar `ClipTrim`**: mostrar timecode legible `m:ss.d` (omitiendo `00:` de horas en videos `<1 h`), usar íconos SVG en lugar de `◀`/`▶` e indicar los atajos `I` / `O`.

**Estado de la Fase 8 (cerrada el 2026-12-12)**
- Verificación estática: parseo JSX (`esbuild.transformSync`) superado en los 22 componentes `.jsx` tocados, 0 imports relativos rotos y `git diff --check` limpio. Sin ejecución de tests, build ni servidores (pendiente prueba manual del desarrollador).

**Qué debe verificar el desarrollador tras Fase 8**
1. Seleccionar un texto arriba y abajo del lienzo 9:16: comprobar que los 4 handles de esquina, el tirador de rotación y la barra flotante no se recortan ni chocan entre sí, y que `VisualFontSelect` y `ColorField` despliegan su popover entero sin recorte (incluyendo la paleta del tema activo).
2. Abrir la pestaña *Medios* con varios videos (barra de subida/YouTube fija arriba, clic en miniatura abre vista previa), abrir la nueva pestaña *Lienzo* en el rail izquierdo, revisar que la barra superior de `CanvasWorkspace` no se aplasta en 1280–1440 px y que `AudioPanel` da ancho completo al slider de volumen.
3. En el timeline, comprobar los carriles escalonados de textos en `ClipBlock`, la flecha intacta de `TransitionPicker`, los botones clicables `−`/`+` del zoom y el botón *Reiniciar proyecto* junto a Guardar/Cargar en `TopBar`.

---

### Fase 9 — Fuentes 2.0 y Temas 2.0 (Identidad visual completa)
**Objetivo**: multiplicar la variedad estética real de los videos con un catálogo curado de tipografías (preview ↔ FFmpeg) y temas que transformen el acabado visual completo, no solo 2–3 colores.

- [x] **Ampliar catálogo de fuentes (contrato compartido cliente + servidor)**:
  - Descargados y verificados los 10 `.ttf` OFL en `server/assets/fonts/` (`PlayfairDisplay-Bold`, `Cinzel-Bold`, `Syne-ExtraBold`, `Bangers-Regular`, `Orbitron-Bold`, `SpaceGrotesk-Bold`, `Rubik-Bold`, `Caveat-Bold`, `PermanentMarker-Regular`, `JetBrainsMono-Bold`) y registrados en `FONT_REGISTRY` (`server/lib/ffmpegPipeline.js`), `FONT_OPTIONS`/`FONT_CSS` (`client/src/lib/fonts.js`) y `client/index.html`.
  - Agrupadas las 18 fuentes por categoría en `VisualFontSelect` (*Impacto / Display*, *Modernas / Sans*, *Editorial / Serif*, *Manuscritas*, *Técnicas / Mono*).
  - Expuesto `GET /api/fonts/:id` en `server/index.js` (allowlisted estrictamente por `FONT_REGISTRY`) para entrega local cacheada de los TTF.
- [x] **Evolucionar motor de temas (`client/src/lib/templateThemes.js`, `ClipMedia.jsx`, `ffmpegPipeline.js`)**:
  - Cada tema controla acabado del titular (`stroke`, `glow`, `soft-shadow`, `hard-shadow`), radio y borde de badges, espaciado/mayúsculas de kickers, `karaokeColor`, `progressBarColor` y `frameBorderColor` (con paridad completa en `ClipMedia.jsx`, `CardTemplate.jsx` y `ffmpegPipeline.js`).
  - Añadidos 7 temas nuevos (*Manga / Tinta*, *Atardecer*, *Violeta Synth*, *Editorial Claro*, *Fuego Épico*, *Cielo Pastel*, *Hielo Ártico*), sumando 14 temas integrados.
  - Añadido creador de **Tema rápido personalizado** en `TemplatesPanel.jsx` (nombre, color de acento, pastillas oscuras/claras y fuente principal, persistido en `codecut-custom-themes-v1`).

---

### Fase 10 — Plantillas y Textos 2.0 (Calidad editorial y corrección de *Mis plantillas*)
**Objetivo**: actualizar las plantillas existentes para explotar todo el motor visual, sumar estilos modernos de texto con paridad preview ↔ export y corregir las limitaciones del panel de plantillas.

- [x] **Rediseñar las 6 plantillas integradas (`client/src/lib/projectDefaults.js`, `clipTemplates.js`, `CardTemplate.jsx`)**:
  - Actualizadas con `maxWidth`, `autoFit`, `bgPaddingX`/`bgPaddingY`, `letterSpacing`, `uppercase`, bordes/barras de acento, sombras suaves, `outAnimation`, `scrimTop`/`scrimBottom`, `progressBar`/`frameBorder` con color del tema y las nuevas fuentes.
  - Hecho dinámico `TOP {N}` (`autoLabel: 'top-count'`) en la intro de *Top Musical* y refinada la jerarquía sin prefijos forzados en *Opening Anime*.
  - Actualizado `CardTemplate.jsx` para renderizar fielmente todos los estilos tipográficos, degradados, bordes, barra de acento, `scrim`, `progressBar` y `frameBorder`.
- [x] **Nuevos estilos y animaciones de texto (paridad preview ↔ export en `ClipMedia.jsx`, `textBadgeOverlay.js`, `textAnimations.js`, `ffmpegPipeline.js`)**:
  - Añadidos `bgBorderWidth`/`bgBorderColor`, `bgAccentBar`/`bgAccentColor`, `fontWeight` (`400–900`), `gradientEnabled`/`gradientColor`, `shadowOffsetX`/`shadowOffsetY` (sombras duras estilo manga) y `autoFit` (auto-ajuste de tamaño al `maxWidth`), exportados como PNG a resolución nativa vía `textBadgeOverlay.js`.
  - Aplicado *ease-out* cúbico a `slide-up`, `slide-left` y `scale-in` + añadidas `slide-right`, `pop`, `zoom-out` y salida `scale-out` en cliente y servidor.
  - Añadido modo karaoke con pill/resaltado detrás de la palabra activa (`karaokeBgEnabled`/`karaokeBgColor`) y 6 *chips* de estilo rápido de 1 clic (`TEXT_STYLE_CHIPS`) en `PropertiesPanel.jsx`.
- [x] **Pulido de `TemplatesPanel.jsx` y correcciones de *Mis plantillas***:
  - Resaltada la plantilla activa (`meta.templateId`), añadidos filtros por categoría (*Todas*, *Música*, *Anime*, *Rankings*, *Estético*, *Mías*), vista previa grande (`height={224}`) con selector de fase `Intro · Tarjeta · Cierre` (incluyendo `outro`) y botón *«Solo clip»*.
  - Corregido `useProjectState.js` (`activeTemplate` resuelve también plantillas personalizadas) y `customTemplates.js` (serializa `autoRank`/`autoLabel`, colores de barra/marco, y añade `renameCustomTemplate`/`updateCustomTemplateFromProject` + miniatura `<CardTemplate>` en *Mis plantillas*).
- [x] **Ampliado el catálogo a 10 plantillas integradas**: añadidas *Versus 1 vs 1* (`autoLabel: 'round'`), *Ficha y Veredicto*, *Hook y Dato* y *Reels Minimal*.

---

### Fase 11 — Flujo rápido de edición de textos entre clips
**Objetivo**: reducir al mínimo el trabajo repetitivo al montar videos de 5–10 clips con cualquier plantilla.

- [x] **Autocompletar desde nombres de archivo en todas las plantillas**: `applyClipTemplate` reutiliza `parseSongFilename` para rellenar `song`, `artist` y `header` en plantillas generales, más acción *«Rellenar»* en `QuickTextsDialog.jsx`.
- [x] **Propagación y sincronización de textos entre clips (`projectDocument.js`, `useProjectState.js`, `PropertiesPanel.jsx`)**:
  - Añadidas acciones de reducer `text/copied-to-all`, `texts/content-synced`, `texts/batch-updated` y `meta/rank-order-updated`.
  - Añadidos botones *«Copiar a todos los clips»* (con `copyGroupId` para marcas de agua/etiquetas), *«Sincronizar texto»* y *«Aplicar estilo a todos los clips»* ampliado (`dataKey`/`copyGroupId`/`themeRole`).
- [x] **Edición ágil por proyecto y control de fases (`LeftSidebar.jsx`, `QuickTextsDialog.jsx`, `PropertiesPanel.jsx`)**:
  - Añadida tarjeta *«Campos rápidos»* en la pestaña Texto + diálogo opcional `QuickTextsDialog.jsx` (*«Todos los clips…»*) con edición en tabla, selector de fase por clip, autocompletado desde archivos y selector de numeración (`#05→#01`, `#01→#05`, `5.→1.`, `1.→5.`).
  - Añadido selector directo de fase (`Intro · Tarjeta · Cierre`) en el inspector del clip.
- [x] **Sincronización al vuelo y alineación rápida (`LeftSidebar.jsx`, `PropertiesPanel.jsx`)**:
  - Añadido modo *«Al ritmo (Espacio)»* (tap-to-sync) dentro de *Importar letra* para marcar inicios de verso en tiempo real desde `playbackClock`.
  - Añadidos botones de alineación en zona segura (`Centro H`, `Superior`, `Centro V`, `Inferior`) en el inspector de texto y acción *«Espaciar»* (`handleAutoStackTexts`) en *Capas del clip*.

**Estado de las Fases 9, 10 y 11 (cerradas el 2026-12-12)**
- Verificación estática: `node --check` superado en los 26 `.js` de `server/`, parseo con `esbuild` en los 44 `.js` y 50 `.jsx` de `client/src/`, `0` imports relativos rotos, 17/17 TTF verificados en `server/assets/fonts/`, `0` discrepancias de contrato (10 plantillas, 14 temas, 18 fuentes, 10 animaciones) y `git diff --check` limpio. Sin ejecución de tests, build ni servidores.

**Qué debe verificar el desarrollador tras Fases 9–11**
1. Probar las nuevas fuentes categorizadas en `VisualFontSelect` (*Playfair Display*, *Cinzel*, *Syne*, *Bangers*, *Orbitron*, *Rubik*, *Caveat*, *JetBrains Mono*) y los nuevos temas (*Manga / Tinta*, *Atardecer*, *Violeta Synth*, *Editorial Claro*, *Cielo Pastel*, más crear/aplicar un **Tema propio**): confirmar que barra de progreso, marco 16:9, sombras/glow y karaoke adoptan el tema tanto en preview como en el MP4 exportado.
2. Probar las 10 plantillas (incluyendo *Versus 1 vs 1*, *Ficha y Veredicto*, *Hook y Dato*, *Reels Minimal* y `TOP {N}` dinámico en *Top Musical*), cambiar de fase con `Intro · Tarjeta · Cierre` en las tarjetas, aplicar *«Solo clip»*, guardar/renombrar/actualizar una plantilla personalizada y añadir un clip nuevo para confirmar que hereda la plantilla personalizada y sus contadores.
3. Probar los nuevos estilos de texto (chips rápidos, peso, degradado, borde fino + barra lateral, sombra dura X/Y, auto-fit, animaciones `pop`/`zoom-out`/`slide-right`/`scale-out` y karaoke pill) y exportar un clip para verificar paridad preview ↔ MP4.
4. Probar *Campos rápidos*, *Todos los clips…* (`QuickTextsDialog`), *Rellenar desde archivos*, *Copiar a todos los clips*, *Sincronizar texto*, *Espaciar* capas y el modo *Al ritmo (Espacio)* para letras.

**Estado actual de la hoja de ruta (2026-12-12)**
- **Fases 1 a 11**: todas implementadas (verificación estática completada; pendiente la revisión y prueba manual del desarrollador).
