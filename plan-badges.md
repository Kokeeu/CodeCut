# Plan — Sistema de Badges Dinámicos en Canvas 2D (Badges 2.0)

Plan técnico autocontenido para rediseñar las badges de **Codecut 9:16** con un motor procedural en **Canvas 2D** sincronizado 1:1 entre preview (React) y exportación (PNG transparente → FFmpeg), adaptado dinámicamente a los 14 temas integrados y a los temas personalizados (`codecut-custom-themes-v1`), con estética japonesa/anime sutil sin personajes chibi.

Todas las decisiones parten de una auditoría directa de `client/` y `server/` y respetan las reglas de `AGENTS.md`, `client/AGENTS.md`, `server/AGENTS.md` y `DESIGN.md` (sin tests automatizados ni levantar servidores/navegadores: el desarrollador prueba manualmente).

---

## 0. Contexto de arranque para nueva sesión (`/new`)

### Estado actual del repositorio (2026-12-12, cambios sin commitear)
- `plan.md` ya tiene las **Fases 1 a 11** implementadas (sin commitear). **No sobrescribir `plan.md`** con este documento salvo que el usuario lo pida.
- En la sesión anterior se corrigió el salto de línea prematuro en preview (`width: 'max-content'`, `boxSizing: 'content-box'`, `letterSpacing: '0px'`, `fontFeatureSettings: 'normal'`, re-medición tras `document.fonts`) en `ClipMedia.jsx`, `CardTemplate.jsx` y `VideoPreview.jsx`, se añadió margen del 2% a `resolveAutoFitFontSize` + `estimateTextBoxHeight` en `textBadgeOverlay.js`, se mejoró `handleAutoStackTexts` (*Espaciar*) en `useProjectState.js` y se refinó la separación vertical de las 10 plantillas, `DEFAULT_OUTRO_TEXTS` y `TEXT_PRESETS`.
- En particular, la intro de **Descubre música** (`tpl-music-discovery` en `client/src/lib/projectDefaults.js:884-950`) quedó ajustada a petición exacta del usuario:
  - `tpl-discovery-1` (`RECOMENDACIÓN DEL DÍA`): `y: 584`, `size: 26`.
  - `tpl-discovery-2` (`Canciones que tal vez\nno conocías`): `y: 684`, `size: 76`, `lineHeight: 1.24`, `maxWidth: 960`.
  - `tpl-discovery-3` (`Hoy:`): `y: 892`, `size: 92`, `font: 'caveat'`.
  - **Conservar esas preferencias del usuario** (y vigilar que si se añade `badgeSubtitle` arriba/abajo en `tpl-discovery-1` o `tpl-discovery-5`, no se vuelva a apretar el espacio con el título siguiente).

### Referencias visuales analizadas (proporción y trazo — sin personajes chibi)
El usuario compartió dos imágenes de referencia locales (pueden leerse con `read_file` si se desea consultarlas de nuevo):
- `C:\Users\Factor K Software\Downloads\Gemini_Generated_Image_c96hw7c96hw7c96h.jpeg`:
  - **Cabecera superior**: cinta *hand-drawn* ligeramente ondulada con relleno claro/pastel, trazo oscuro sólido, colas plegadas tipo golondrina detrás con triángulo oscuro de doblez y rayitas diagonales de sombreado manual, tiras de *washi tape* inclinadas en esquina superior izquierda e inferior derecha, corchetes japoneses `【 DESCUBRE MÚSICA 】`, micro-destellos (`✦`, `☆`) + notas musicales (`♫`, `♪`) y subtítulo `音楽発見` debajo.
  - **Badge inferior secundaria**: cinta más compacta con `▸ AHORA SUENA ◂` (triángulos direccionales en lugar de corchetes), *washi tape* en esquinas superiores, destellos + corcheas y subtítulo `NOW PLAYING · 演奏中` debajo.
- `C:\Users\Factor K Software\Downloads\Gemini_Generated_Image_c96hw7c96hw7c96h (1).jpeg`:
  - **Intro**: cinta pastel/lavanda `【 RECOMENDACIÓN DEL DÍA 】` con colas plegadas y rayado manual, *washi tape* en esquinas opuestas, destellos (`✦`, `☆`, `+`), notas (`♫`, `♪`), subtítulo superior `本日のオススメ` y subtítulo inferior `RECOMMENDED` con contorno nítido legible sobre fondo de video oscuro.
- **Restricción explícita del usuario**: **NO incluir personajes chibi**; replicar únicamente la proporción, el trazo, el acabado ilustrado y el equilibrio tipográfico.

---

## 1. Objetivos y restricciones técnicas

- **Stack estricto**: JavaScript puro (ESM), React 18, Canvas 2D nativo; sin TypeScript ni librerías externas de iconos o gráficos.
- **Fuente única de verdad (Preview ↔ Export)**: tanto el preview (`ClipMedia.jsx` y `CardTemplate.jsx`) como el exportador (`ExportButton.jsx` → `renderClipTextBadgeOverlays`) consumen exactamente el mismo renderizador Canvas 2D (`badgeDrawers.js` + `textBadgeOverlay.js`).
- **Sin cambios en el servidor**: `server/lib/ffmpegPipeline.js` (`appendBadgeOverlayFilter`) y `server/lib/exportRequest.js` ya posicionan PNGs de dimensiones arbitrarias mediante `overlayAnchorX` / `overlayAnchorY` (`tx - overlay_w * anchorX`, `ty - overlay_h * anchorY`), incluyendo sangrado exterior para colas de cinta, marcas de corte y destellos.
- **Sin degradados brillantes ni glassmorphism**: acabados planos, tinta sólida, sombras duras desplazadas (sin `shadowBlur`), tramas halftone sutiles y trazos nítidos.
- **Rendimiento a 30/60 fps**: el preview memoiza el DataURL PNG con una caché LRU acotada; reproducir el video, arrastrar `x`/`y`, cambiar tiempos o rotar en el lienzo genera **0 redibujos de canvas**.
- **Retrocompatibilidad total**: proyectos guardados (`0.16`) y cajas multilínea extensas siguen funcionando sin romperse; las badges estilizadas se activan vía `badgeStyle` (`'auto' | 'editorial' | 'doodle' | 'manga' | 'cyber' | 'classic'`).

---

## 2. Arquitectura y flujo de datos

```
Tema activo (meta.themeId) + propiedades del texto (text)
        │
        ▼
resolveBadgeConfig(text, theme)           [badgeDrawers.js]
  ├─ Resuelve badgeStyle efectivo ('editorial' | 'doodle' | 'manga' | 'cyber' | 'classic')
  ├─ Resuelve tipografía acorde al tema (fonts.badge / fonts.badgeSubtitle + override de text.font + respaldo CJK)
  ├─ Resuelve tokens de color { bg, primary, secondary, text, stroke } con contraste seguro
  └─ Calcula auto-fit (resolveAutoFitFontSize) y líneas envueltas (wrapTextLines)
        │
        ▼
drawStyledBadgeToCanvas(text, options)    [badgeDrawers.js]
  ├─ Dibuja la variante Canvas 2D + texto principal + subtítulo opcional
  └─ Devuelve { canvas, boxWidth, boxHeight, pivotX, pivotY, canvasWidth, canvasHeight, anchorX, anchorY }
        │
        ├──► Preview (React): renderStyledBadgePreview() [textBadgeOverlay.js]
        │      • Caché LRU (máx. ~120 entradas) por clave visual + themeId + fontsTick + scale
        │      • Devuelve { dataUrl, boxWidth, boxHeight, canvasWidth, canvasHeight, offsetX, offsetY, anchorX, anchorY }
        │      • ClipMedia.jsx / CardTemplate.jsx renderizan <img> dentro de la caja del texto
        │
        └──► Export (FFmpeg): renderTextBadgeOverlay()   [textBadgeOverlay.js]
               • Renderiza a resolución nativa (scaleFactor = exportWidth / 1080)
               • Aplica rotación sobre (pivotX, pivotY) igual que el preview
               • Devuelve { blob, anchorX, anchorY } → FormData textOverlays
```

### Alineación geométrica exacta entre Preview y Export
Sean en coordenadas base `1080×1920` (antes de multiplicar por `scale`):
- `boxWidth`, `boxHeight`: dimensiones del **cuerpo principal** de la badge (sin contar colas, marcas de corte, *washi tape*, destellos ni subtítulo exterior).
- `bleedLeft`, `bleedRight`, `bleedTop`, `bleedBottom`: sangrado exterior calculado por variante (más espacio extra para subtítulo si va arriba o abajo y para sombra dura).
- `canvasLogicalW = boxWidth + bleedLeft + bleedRight`, `canvasLogicalH = boxHeight + bleedTop + bleedBottom`.
- `originX = boxWidth * computeBadgeAnchorFraction(align)` (`0` izquierda, `boxWidth / 2` centro, `boxWidth` derecha).
- `pivotX = bleedLeft + originX`, `pivotY = bleedTop`.
- `anchorX = pivotX / canvasLogicalW`, `anchorY = pivotY / canvasLogicalH` (idéntico al contrato que ya lee `server/lib/ffmpegPipeline.js:354-362`: `tx - overlay_w * anchorX`, `ty - overlay_h * anchorY`).
- **En React (`ClipMedia.jsx` y `CardTemplate.jsx`)**:
  - El `<div>` interactivo mide `width: boxWidth * displayScale`, `height: boxHeight * displayScale`, situado en `left: text.x * displayScale`, `top: text.y * displayScale`, con `transformOrigin: align === 'center' ? 'center top' : align === 'right' ? 'right top' : 'left top'` y los mismos transforms (`getTextAlignTransform`, animación CSS, `rotate(text.rotation)`). Así, el borde punteado de selección, los 4 handles de esquina, el tirador de rotación y la barra flotante de `VideoPreview.jsx` abrazan el cuerpo de la badge sin flotar sobre el margen vacío de adornos.
  - Dentro del `<div>`, el `<img>` se posiciona en `position: 'absolute'`, `left: -bleedLeft * displayScale`, `top: -bleedTop * displayScale`, `width: canvasLogicalW * displayScale`, `height: canvasLogicalH * displayScale`, `maxWidth: 'none'`, `pointerEvents: 'none'`.
  - Verificación de paridad: para cualquier `align`, el borde izquierdo del `<img>` queda en `x - originX - bleedLeft = x - pivotX = x - canvasLogicalW * anchorX`, y el borde superior en `y - bleedTop = y - pivotY = y - canvasLogicalH * anchorY` — **matemáticamente idéntico a FFmpeg**.
- **Rotación en Export (`renderTextBadgeOverlay`)**: el preview siempre solicita el PNG sin rotar (`includeRotation: false`) y deja que CSS aplique `rotate(text.rotation)` a 60 fps sin redibujar el canvas; en exportación (`includeRotation: true`), `renderTextBadgeOverlay` aplica `computeRotatedBounds` alrededor del mismo `(pivotX, pivotY)` y entrega `{ blob, anchorX, anchorY }`.
- **Relación con textos normales**:
  - Textos con `bgEnabled: false`, o `karaoke`/`typewriter`, o `badgeStyle: 'classic'`/`null` mantienen su renderizado actual sin cambios.
  - Textos con `bgEnabled: true` y `badgeStyle` resuelto en `'editorial' | 'doodle' | 'manga' | 'cyber'` usan el renderizador unificado en **preview y export**.

---

## 3. Mapeo completo de temas → `badgeStyle` y tipografía

### 3.1 Los 14 temas integrados (`client/src/lib/templateThemes.js`)

Cada tema define tanto su `style.badgeStyle` como sus fuentes propias `fonts.badge` (título de la badge) y `fonts.badgeSubtitle` (subtítulo opcional), usando exclusivamente el catálogo ya registrado en `client/src/lib/fonts.js` y `server/assets/fonts/` (sin fuentes hardcodeadas en `badgeDrawers.js`). Si el usuario cambia la fuente manualmente desde el inspector (`VisualFontSelect`), `text.font` siempre tiene prioridad.

| Tema (`id`) | Nombre visible | `style.badgeStyle` | `fonts.badge` | `fonts.badgeSubtitle` | Respaldo CJK | Notas visuales |
| --- | --- | --- | --- | --- | --- | --- |
| `default` | Original | `'doodle'` | Fuente de plantilla (`text.font`) | `jetbrainsmono` | Sans JP | Conserva colores y fuente propios de cada plantilla |
| `anime-pop` | Anime Pop | `'doodle'` | `rubik` | `poppins` | Sans JP | Cinta fucsia + amarillo eléctrico, letra redondeada anime |
| `pastel-soft` | Cielo Pastel | `'doodle'` | `poppins` | `rubik` | Sans JP | Cinta clara crema/rosa, tipografía suave redondeada |
| `synth-lofi` | Violeta Synth | `'doodle'` | `spacegrotesk` | `poppins` | Sans JP | Cinta lavanda/púrpura y rosa neón, estética lo-fi/AMV |
| `emerald-indie` | Menta Indie | `'doodle'` | `syne` | `spacegrotesk` | Sans JP | Cinta editorial menta/crema con personalidad indie |
| `mono-editorial` | Editorial B/N | `'editorial'` | `montserrat` | `jetbrainsmono` | Sans JP | Revista japonesa monocromática, bordes nítidos y marcas `┌ ┘` |
| `paper-light` | Editorial Claro | `'editorial'` | `playfair` | `jetbrainsmono` | Serif JP | Papel marfil `#faf7f2`, tinta `#111827`, serif editorial + acento `#dc2626` |
| `crimson-cinema` | Cinema Coral | `'editorial'` | `playfair` | `jetbrainsmono` | Serif JP | Créditos de anime/cine moderno, serif + acento coral `#fb7185` |
| `arctic-ice` | Hielo Ártico | `'editorial'` | `spacegrotesk` | `jetbrainsmono` | Sans JP | Precisión técnica glaciar, doble marco fino y acento `#38bdf8` |
| `manga-ink` | Manga / Tinta | `'manga'` | `bangers` | `oswald` | Sans JP | Viñeta shonen alto contraste, borde negro grueso + halftone + `#ff1e42` |
| `epic-fire` | Fuego Épico | `'manga'` | `anton` | `oswald` | Sans JP | Viñeta condensada de alto impacto ámbar/rojo `#f97316` / `#fde047` |
| `gold-podium` | Dorado Podio | `'manga'` | `cinzel` | `oswald` | Serif JP | Placa épica de podio con corte diagonal, borde oscuro y oro `#fbbf24` |
| `neon-cyber` | Neón Cyber | `'cyber'` | `orbitron` | `jetbrainsmono` | Sans JP | HUD futurista oscuro `#050a1c` con biseles 45° cian `#22d3ee` |
| `sunset-vapor` | Atardecer | `'cyber'` | `syne` | `jetbrainsmono` | Sans JP | HUD retro-futurista `#1a0b24` con biseles 45° coral `#ff6b35` y oro |

### 3.2 Temas personalizados (`codecut-custom-themes-v1`)
- `createCustomTheme({ name, accent, mode, displayFont, badgeStyle })` acepta `badgeStyle` (`'editorial' | 'doodle' | 'manga' | 'cyber'`) y deriva automáticamente `fonts.badge` y `fonts.badgeSubtitle` acordes al `displayFont` y `badgeStyle` elegidos:
  - Si `displayFont` ya encaja en badges (`spacegrotesk`, `rubik`, `syne`, `orbitron`, `playfair`, `cinzel`, `bangers`, `anton`), se usa en `fonts.badge` (o su par legible según `badgeStyle`: `cyber → orbitron/spacegrotesk`, `manga → oswald/displayFont`, `editorial → playfair/montserrat`, `doodle → rubik/spacegrotesk`), y `fonts.badgeSubtitle` adopta `jetbrainsmono` (`editorial`/`cyber`), `oswald` (`manga`) o `poppins` (`doodle`).
- Valor por defecto al leer temas antiguos ya guardados en `localStorage` sin `style.badgeStyle` o sin `fonts.badge`:
  - `badgeStyle`: si `style.lightSurface` es `true` → `'editorial'`; si `style.heroStyle === 'hard-shadow'` → `'manga'`; si `style.heroStyle === 'glow'` → `'cyber'`; fallback → `'doodle'`.
  - `fonts.badge`: fallback a `fonts.heading` (o `fonts.display`).
  - `fonts.badgeSubtitle`: fallback a `fonts.mono || fonts.body`.
- El formulario `+ Propio` en `TemplatesPanel.jsx` añade un selector compacto de 4 botones (`Editorial · Doodle · Manga · Cyber`) junto al selector de fuente principal ya existente.

### 3.3 Resolución dinámica de tokens de color (`resolveBadgePalette`)
Cada variante recibe un objeto normalizado `{ bg, primary, secondary, text, stroke, subtitleColor, subtitleStroke }`:
- **Con tema activo (`themeId !== 'default'`)**: toma `colors.accent` (`primary`), `colors.secondary` (`secondary`), `colors.surface` / tintado claro según `themeRole` (`bg`), `colors.stroke` (`stroke`) y calcula el color de tinta (`text`) con comprobación de luminancia (`isLightHex`) para garantizar contraste legible incluso en temas personalizados con colores extremos.
- **Con tema *Original* (`default`)**: extrae los colores desde el propio texto (`text.bgColor`, `text.bgAccentColor`, `text.bgBorderColor`, `text.color`) para que *Descubre música* conserve su menta `#34d399`, *Opening Anime* su fucsia `#ff2d78` y *Top Musical* su dorado `#fbbf24`.
- **Overrides manuales del usuario**: si el usuario cambia `bgColor`, `color`, `bgBorderColor` o `bgAccentColor` desde el inspector, `resolveBadgePalette` respeta esos colores sobre la estructura de la variante elegida.

---

## 4. Especificación visual de las 4 variantes en Canvas 2D (`client/src/lib/badgeDrawers.js`)

Todas las medidas están expresadas en coordenadas base de diseño (`1080×1920`, `scale = 1`) y escalan limpiamente por `scale` (`2` en preview Retina, `exportWidth / 1080` en exportación 720p–4K). Se evita `shadowBlur` y cualquier gradiente brillante/glass.

### 4.1 `editorial` — Revista japonesa / créditos de anime moderno
- **Forma**: rectángulo nítido sin esquinas redondeadas (`radius = 0`), relleno sólido `palette.bg` respetando `bgOpacity`.
- **Detalles**:
  - Marco interior fino (*hairline*, `1 px` con `alpha: 0.24`, inset `5 px`).
  - Barra de acento vertical izquierda (`4–5 px` en `palette.primary`).
  - 4 marcas de corte de imprenta en las esquinas exteriores (`┌ ┐ └ ┘`, brazo de `10 px`, separación de `5 px`, `lineWidth: 1.8`, color `palette.text` o `palette.primary`).
  - Corchetes japoneses `【 ` y ` 】` flanqueando el texto principal (omitidos automáticamente si el texto ya incluye `【` o `[`, o si es multilínea).
- **Tipografía**: tracking amplio (mínimo `2.5 px` efectivos), peso `700`.
- **Subtítulo opcional**: centrado encima o debajo con trazo fino/tracking amplio (`size ≈ 0.44 * fontSize`), fuera de la caja o separado por margen limpio (`10 px`).
- **Sangrado exterior**: `14 px` por lado para las marcas de corte.

### 4.2 `doodle` — Cinta ilustrada *hand-drawn* (basada en las referencias, sin chibi)
- **Forma y capas** (en orden de pintado):
  1. **Colas laterales de cinta** detrás del cuerpo principal: forma de golondrina (*swallowtail*) con ligero trazo orgánico en `palette.primary`, contorno `2.5 px` en `palette.stroke`, **triángulo oscuro de doblez** en la unión inferior (`alpha: 0.35`) y 3–4 micro-trazos diagonales de sombreado *hand-drawn* en cada cola.
  2. **Sombra dura desplazada**: `(+4 px, +4 px)` con la misma silueta orgánica en `palette.stroke` sólido (sin blur).
  3. **Cuerpo principal orgánico**: rectángulo con leve curvatura manual (`quadraticCurveTo` sutil de `±2 px`), relleno sólido `palette.bg` (crema/pastel claro o superficie elegida) y trazo `2.6 px` en `palette.stroke`.
  4. **Tiras de washi tape** en dos esquinas opuestas (arriba-izquierda y abajo-derecha, rotadas `±0.35 rad`, relleno `palette.secondary`, trazo `1.8 px`, micro-muescas en los extremos).
  5. **2–3 micro-adornos calculados según el ancho real de la caja** (`w`): destellos de 4 puntas (`✦`), estrella hueca (`☆`) y notas musicales vectoriales (`♪` / `♫` trazadas con curvas Bézier y elipses en Canvas 2D — sin depender de glifos emoji del SO).
- **Tipografía**: corchetes `【 ... 】` (o triángulos `▸ ... ◂` si el texto es kicker compacto como `AHORA SUENA`), peso `800`, tinta sólida de alto contraste (si el relleno es oscuro, texto claro con trazo nítido).
- **Subtítulo opcional**: centrado encima o debajo de la cinta (`size ≈ 0.48 * fontSize`, peso `700`) con contorno fino de contraste (`strokeText` de `2.5 px` en `palette.subtitleStroke`) para leerse sobre cualquier fondo de video sin sombra difuminada.
- **Sangrado exterior**: `38 px` horizontales (colas + destellos) y `26 px` verticales (washi tape + destellos + subtítulo).

### 4.3 `manga` — Viñeta de manga / cómic shonen
- **Forma y capas**:
  1. **Sombra dura desplazada**: `(+6 px, +6 px)` sólida en `palette.stroke` (o `palette.primary` si el fondo es negro puro) con el mismo polígono sesgado.
  2. **Polígono de viñeta**: rectángulo con ligero sesgo horizontal (`skew ≈ 8–10 px`) y esquinas nítidas (o corte diagonal marcado en esquina superior derecha e inferior izquierda), relleno sólido `palette.bg`.
  3. **Trama de puntos (*halftone*) interna**: `CanvasPattern` pequeño pregenerado y cacheado (`10×10 px`, patrón de puntos en rejilla alternada con `alpha: 0.14–0.18` en `palette.primary` o `palette.stroke`), clipeado al polígono interior (con ligero margen o banda lateral para no restar legibilidad al texto).
  4. **Borde grueso de tinta**: `lineWidth: 3.5` sólido en `palette.stroke` + doble línea fina interior opcional en `palette.primary`.
  5. **Marcas cinéticas**: 2 pequeños cortes diagonales (`//`) en esquina superior izquierda e inferior derecha fuera del borde.
- **Subtítulo opcional**: pastilla/etiqueta angular compacta pegada al borde superior o inferior en color invertido (`palette.primary` con tinta contrastada).
- **Sangrado exterior**: `20 px` horizontales y `18 px` verticales.

### 4.4 `cyber` — HUD futurista de anime / mecha
- **Forma y capas**:
  1. **Silueta biselada a 45° (*chamfered*)**: polígono con esquinas recortadas (`chamfer = Math.min(14, h * 0.28)`), relleno oscuro sólido `palette.bg` (sin transparencia borrosa ni degradados).
  2. **Borde principal fino**: `lineWidth: 1.8` en `palette.primary`.
  3. **Detalles técnicos HUD**:
     - Pequeña barra de acento diagonal o segmento sólido en el bisel superior izquierdo (`palette.primary`) y marca secundaria en el bisel inferior derecho (`palette.secondary`).
     - Guiones / barras cortas técnicas en los extremos exteriores izquierdo y derecho (`— ▮` / ticks de `6–10 px` en `palette.primary` y `palette.secondary`).
     - Línea interior superior/inferior discontinua sutil (`alpha: 0.3`).
- **Tipografía**: tracking técnico (`2–3 px`), preferiblemente en mayúsculas.
- **Subtítulo opcional**: micro-etiqueta técnica encima o debajo separada por un guion/corchete mínimo (`size ≈ 0.42 * fontSize`, `alpha: 0.85`, con leve respaldo sólido oscuro si va fuera de la caja).
- **Sangrado exterior**: `26 px` horizontales (guiones laterales) y `16 px` verticales.

### 4.5 Tipografía dinámica por tema y soporte CJK (subtítulos en japonés)
- **Resolución tipográfica (`resolveBadgeFonts`)**:
  - Título de la badge: usa `FONT_CSS[text.font]` (cuando se aplica un tema, `applyThemeToText` asigna `theme.fonts.badge` a los roles `pill-accent`, `pill-dark`, `pill-surface-accent` y `kicker`; si el usuario elige otra fuente manualmente en el inspector, `text.font` prevalece siempre).
  - Subtítulo de la badge: usa `FONT_CSS[theme.fonts.badgeSubtitle]` (con fallback por variante: `jetbrainsmono` en `editorial`/`cyber`, `oswald` en `manga`, `poppins` en `doodle`).
  - Ajuste de peso automático por fuente: fuentes de peso único (`anton`, `bangers`, `bebasneue`, `pacifico`, `permanentmarker`) usan su peso nativo (`400`) en Canvas 2D para evitar *faux bold* distorsionado; el resto respeta `text.fontWeight` (`600–800`).
- **Respaldo CJK acorde al estilo**:
  - Temas serif editoriales (*Editorial Claro*, *Cinema Coral*, *Dorado Podio*): anexan `"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", serif`.
  - Resto de temas (`doodle`, `manga`, `cyber`, editoriales sans): anexan `"Noto Sans JP", "Yu Gothic UI", "Hiragino Sans", sans-serif`.
  - En `client/index.html`, añadir `Noto+Sans+JP:wght@600;700` y `Noto+Serif+JP:wght@600;700` en la hoja de Google Fonts (carga diferida por `unicode-range`: 0 KB de red salvo cuando aparecen glifos japoneses; al exportarse las badges como PNG desde Canvas 2D tras `document.fonts.ready`, no requiere añadir TTF CJK pesados al servidor).

---

## 5. Cambios en el modelo de datos y contratos

### 5.1 Esquema del texto (`client/src/lib/projectDefaults.js`)
Añadir en `DEFAULT_TEXT_STYLE`:
```js
badgeStyle: null,             // null (clásico) | 'auto' | 'editorial' | 'doodle' | 'manga' | 'cyber' | 'classic'
badgeSubtitle: '',            // subtítulo opcional (japonés o inglés)
badgeSubtitlePosition: 'bottom', // 'bottom' | 'top'
```
- Subir `PROJECT_VERSION` de `'0.16'` a `'0.17'` (retrocompatible: los proyectos `0.16` heredan `badgeStyle: null` y se siguen viendo igual hasta que el usuario cambie tema/estilo o reaplique plantilla).

### 5.2 Propagación, copia de estilo y persistencia
- `client/src/lib/clipTemplates.js` y `client/src/lib/customTemplates.js`: ya derivan `STYLE_KEYS = Object.keys(DEFAULT_TEXT_STYLE)`, por lo que heredan y serializan los 3 campos automáticamente.
- `client/src/hooks/useProjectState.js`:
  - Añadir `'badgeStyle'` y `'badgeSubtitlePosition'` a `TEXT_STYLE_KEYS` (para que *«Aplicar estilo a todos los clips»* copie la variante sin pisar subtítulos distintos por clip).
  - `handleSaveProject` / `applyLoadedProject` ya utilizan `DEFAULT_TEXT_STYLE_KEYS`, así que JSON y autosave persisten los 3 campos automáticamente.
- `client/src/lib/exportRequest.js`:
  - Limpiar `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition` del JSON enviado al servidor (el backend solo necesita el PNG ya renderizado y sus `overlayFileIndex`, `overlayAnchorX`, `overlayAnchorY`).

### 5.3 Firma pública de `client/src/lib/textBadgeOverlay.js` (compatible hacia atrás)
Se mantienen todas las firmas actuales con un parámetro opcional adicional:
- `isBadgeOverlayCandidate(text)`: sin cambios de firma (sigue devolviendo `true` para cualquier texto con `bgEnabled: true`).
- `isStyledBadgeText(text, themeId)`: nuevo helper puro — devuelve `true` cuando `text.bgEnabled` es verdadero y el `badgeStyle` resuelto es `'editorial' | 'doodle' | 'manga' | 'cyber'`.
- `renderTextBadgeOverlay(text, scaleFactor = 1, options = {})`: mantiene la firma `(text, scaleFactor)` y acepta `options = { themeId, theme }` opcional; si `isStyledBadgeText` es `true`, delega en `drawStyledBadgeToCanvas` (aplicando rotación sobre `(pivotX, pivotY)`) y devuelve el mismo `{ blob, anchorX, anchorY }`.
- `renderClipTextBadgeOverlays(clips, exportConfig, meta = null)`: acepta `meta` como tercer argumento opcional para resolver `meta?.themeId` y pasarlo a cada badge durante el export (`ExportButton.jsx` pasará `meta`).
- `renderStyledBadgePreview(text, options = {})`: nueva función síncrona con caché LRU para `ClipMedia.jsx` y `CardTemplate.jsx`. Devuelve `{ dataUrl, boxWidth, boxHeight, canvasWidth, canvasHeight, offsetX, offsetY, anchorX, anchorY }` (o `null` si el texto no usa badge estilizada).
- `estimateTextBoxHeight(text, themeId = null)`: actualizado para incluir el alto real de `badgeStyle` + `badgeSubtitle` en la acción *Espaciar* (`handleAutoStackTexts`).

### 5.4 Inventario exacto de badges en plantillas (`projectDefaults.js` y `clipTemplates.js`)
- **Activar `badgeStyle: 'auto'`** en las 25 badges cortas de las 10 plantillas + las 2 de `DEFAULT_OUTRO_TEXTS`:
  - *Opening Anime*: `tpl-anime-intro-1`, `tpl-anime-intro-5`, `tpl-anime-main-1`, `tpl-anime-main-6`.
  - *Top Musical*: `tpl-top-intro-1`, `tpl-top-intro-4`, `tpl-top-main-1`, `tpl-top-main-5`.
  - *Top Colaborativo*: `tpl-collab-intro-1`, `tpl-collab-intro-3`, `tpl-collab-text-1`, `tpl-collab-text-4` (vigilar que `tpl-collab-text-4` mantenga holgura sobre las tarjetas en `y = 1172/1180`).
  - *Descubre música*:
    - `tpl-discovery-1` (`RECOMENDACIÓN DEL DÍA`): `badgeStyle: 'auto'`, `badgeSubtitle: '本日のオススメ'`, `badgeSubtitlePosition: 'top'` (al ir arriba no altera el hueco hacia el titular en `y: 684`).
    - `tpl-discovery-4` (`DESCUBRE MÚSICA`): `badgeStyle: 'auto'`, `badgeSubtitle: '音楽発見'`, `badgeSubtitlePosition: 'bottom'`.
    - `tpl-discovery-5` (`AHORA SUENA`): `badgeStyle: 'auto'`, `badgeSubtitle: 'NOW PLAYING · 演奏中'`, `badgeSubtitlePosition: 'bottom'` (ajustar `y` de `tpl-discovery-5` de `1020` → `1004` y `tpl-discovery-6` de `1116` → `1124` para dar aire al subtítulo inferior).
  - *Cinema Estético*: `tpl-cinema-intro-1`, `tpl-cinema-main-1`.
  - *Letra y Estribillo*: `tpl-lyrics-intro-1`, `tpl-lyrics-intro-4`, `tpl-lyrics-main-1`.
  - *Versus 1 vs 1*: `tpl-vs-intro-1`, `tpl-vs-main-1`, `tpl-vs-main-3`.
  - *Ficha y Veredicto*: `tpl-review-intro-1`, `tpl-review-main-1`, `tpl-review-main-4`.
  - *Hook y Dato*: `tpl-fact-main-1`.
  - *Reels Minimal*: `tpl-reels-main-1`.
  - *Cierre (`DEFAULT_OUTRO_TEXTS` en `clipTemplates.js`)*: `tpl-outro-1`, `tpl-outro-3`.
- **Mantener `badgeStyle: 'classic'`** en `tpl-fact-main-3` (*Hook y Dato*, caja explicativa multilínea de 2 líneas alineada a la izquierda con barra de acento, `x: 72, maxWidth: 876`) para que no se deforme con colas de cinta ni marcas externas.

### 5.5 Mapa exacto de archivos a crear / editar
| Archivo | Acción | Puntos clave |
| --- | --- | --- |
| `client/src/lib/badgeDrawers.js` | **Crear** | 4 variantes Canvas 2D (`editorial`, `doodle`, `manga`, `cyber`), `resolveEffectiveBadgeStyle`, `resolveBadgePalette`, `resolveBadgeFonts`, caché de `CanvasPattern` halftone, helpers vectoriales (`✦`, `☆`, `♪`, `♫`, washi tape, biseles). |
| `client/src/lib/textBadgeOverlay.js` | Editar | `isStyledBadgeText`, `renderStyledBadgePreview` (caché LRU), `renderTextBadgeOverlay(..., options)`, `renderClipTextBadgeOverlays(clips, exportConfig, meta)`, `estimateTextBoxHeight(text, themeId)`. |
| `client/src/lib/templateThemes.js` | Editar | Añadir `style.badgeStyle`, `fonts.badge`, `fonts.badgeSubtitle`, `fonts.cjk` a los 14 temas, actualizar `createCustomTheme`, `applyThemeToText`, `applyThemeToDocument` y `ORIGINAL_ROLE_KEYS`. |
| `client/src/lib/projectDefaults.js` | Editar | Añadir `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition` a `DEFAULT_TEXT_STYLE`, subir `PROJECT_VERSION` a `'0.17'`, activar `badgeStyle: 'auto'` en las badges de las 10 plantillas y subtítulos curados en *Descubre música*. |
| `client/src/lib/clipTemplates.js` | Editar | Añadir `badgeStyle: 'auto'` en `tpl-outro-1` y `tpl-outro-3`. |
| `client/src/lib/textPresets.js` | Editar | Actualizar preset `badge` (*Pill / Etiqueta*) y chips `pill-accent`/`pill-card`. |
| `client/src/lib/exportRequest.js` | Editar | Eliminar `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition` del JSON enviado al servidor (líneas 42–53). |
| `client/src/hooks/useProjectState.js` | Editar | Añadir `badgeStyle` y `badgeSubtitlePosition` a `TEXT_STYLE_KEYS` (línea 39) y pasar `meta?.themeId` a `estimateTextBoxHeight` en `handleAutoStackTexts` (línea 561). |
| `client/src/components/preview/ClipMedia.jsx` | Editar | Rama `isStyledBadgeText(text, meta?.themeId)` con `<img>` memoizado de `renderStyledBadgePreview` posicionado por `bleedLeft`/`bleedTop`. |
| `client/src/components/CardTemplate.jsx` | Editar | Misma rama `renderStyledBadgePreview` en miniaturas (usando `themeId` y `scale: 1.5`). |
| `client/src/components/ExportButton.jsx` | Editar | Línea 147: `renderClipTextBadgeOverlays(clips, config, meta)`. |
| `client/src/components/PropertiesPanel.jsx` | Editar | Sección *Fondo, contorno y sombra* (línea ~859): selector `Estilo de badge`, campo `Subtítulo de badge` y posición `Abajo`/`Arriba`. |
| `client/src/components/TemplatesPanel.jsx` | Editar | Formulario `+ Propio` (línea ~324): selector de `badgeStyle` para temas personalizados. |
| `client/index.html` | Editar | Añadir `Noto+Sans+JP:wght@600;700` y `Noto+Serif+JP:wght@600;700` al `<link>` de Google Fonts. |
| `AGENTS.md`, `client/AGENTS.md` | Editar | Actualizar documentación del esquema `0.17` y `badgeDrawers.js`. |

---

## 6. Hoja de ruta de implementación (por fases)

### Fase A — Motor procedural Canvas 2D y caché compartida
- [ ] Crear `client/src/lib/badgeDrawers.js`:
  - Constantes `BADGE_STYLE_OPTIONS` (`auto`, `classic`, `editorial`, `doodle`, `manga`, `cyber`), `resolveEffectiveBadgeStyle(text, theme)` y `resolveBadgePalette(text, theme)`.
  - Helpers vectoriales puros: `drawOrganicRect`, `drawWashiTape`, `drawSparkle`, `drawHollowStar`, `drawMusicNote`, `drawChamferedRect`, `drawSkewedPanel`, `getHalftonePattern` (con caché de `CanvasPattern`) y dibujo de texto con `letterSpacing` + `wrapTextLines` + `autoFit`.
  - Los 4 drawers completos: `drawEditorialBadge`, `drawDoodleBadge`, `drawMangaBadge`, `drawCyberBadge` con soporte para subtítulo opcional arriba/abajo y respaldo tipográfico CJK.
  - Función principal `drawStyledBadgeToCanvas(text, { scale, theme, includeRotation })`.
- [ ] Integrar en `client/src/lib/textBadgeOverlay.js`:
  - Conectar `renderTextBadgeOverlay` y `renderClipTextBadgeOverlays(clips, exportConfig, meta)` al nuevo motor cuando `isStyledBadgeText(text, themeId)` sea `true`.
  - Exponer `renderStyledBadgePreview(text, { themeId, scale, fontsTick })` con caché LRU acotada (`Map`, máx. 120 entradas) y revocación/reemplazo limpio.
  - Actualizar `estimateTextBoxHeight(text, themeId)` para contemplar subtítulo y márgenes de la variante activa.

### Fase B — Mapeo de temas, plantillas y persistencia
- [ ] Actualizar `client/src/lib/templateThemes.js` y `client/index.html`:
  - Añadir `style.badgeStyle`, `fonts.badge`, `fonts.badgeSubtitle` y `fonts.cjk` (`'sans' | 'serif'`) a los 14 temas integrados según la tabla de la sección 3.1 (incluyendo `default` → `'doodle'`).
  - Actualizar `createCustomTheme` para aceptar y persistir `badgeStyle` y derivar `fonts.badge`/`fonts.badgeSubtitle` acordes a `displayFont` + `badgeStyle` (con inferencia automática para temas personalizados antiguos de `codecut-custom-themes-v1`).
  - En `applyThemeToText` / `applyThemeToDocument`: asignar `fonts.badge` (y respetar `badgeStyle`) en roles de badge (`pill-accent`, `pill-dark`, `pill-surface-accent`, `kicker`) sin alterar textos con `badgeStyle === 'classic'`, y al volver a *Original* restaurar también fuente y estilo base de la plantilla.
  - Añadir `Noto+Sans+JP:wght@600;700` y `Noto+Serif+JP:wght@600;700` (carga por `unicode-range`) en `client/index.html` para subtítulos en japonés nítidos en preview y PNG exportado.
- [ ] Actualizar `client/src/lib/projectDefaults.js`, `clipTemplates.js`, `textPresets.js`, `useProjectState.js` y `exportRequest.js`:
  - Añadir `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition` a `DEFAULT_TEXT_STYLE` y subir `PROJECT_VERSION` a `'0.17'`.
  - Activar `badgeStyle: 'auto'` en las badges de las 10 plantillas y `DEFAULT_OUTRO_TEXTS` (dejando `'classic'`/`'editorial'` en la tarjeta explicativa multilínea `tpl-fact-main-3`), con subtítulos opcionales curados en *Descubre música* (`音楽発見` en `DESCUBRE MÚSICA`, `NOW PLAYING · 演奏中` en `AHORA SUENA`, `本日のオススメ` en `RECOMENDACIÓN DEL DÍA`).
  - Actualizar `TEXT_PRESETS` (*Pill / Etiqueta*) y `TEXT_STYLE_CHIPS` (*Pill acento*, *Tarjeta*).
  - Incluir `badgeStyle` y `badgeSubtitlePosition` en `TEXT_STYLE_KEYS` de `useProjectState.js`, pasar `meta?.themeId` a `estimateTextBoxHeight` en `handleAutoStackTexts`, y limpiar claves de UI en `exportRequest.js`.

### Fase C — Sincronización total en Preview y Export
- [ ] Actualizar `client/src/components/preview/ClipMedia.jsx`:
  - Para textos donde `isStyledBadgeText(text, meta?.themeId)` es `true`, renderizar el `<img>` memoizado de `renderStyledBadgePreview` posicionado con `bleedLeft`/`bleedTop` dentro del contenedor del texto (manteniendo arrastre, doble clic inline, handles, rotación y todas las animaciones CSS intactas).
  - Asegurar que al cargar `document.fonts`, `fontsTick` invalide la caché del preview y repinte el PNG con las fuentes reales.
- [ ] Actualizar `client/src/components/CardTemplate.jsx`:
  - Usar el mismo `renderStyledBadgePreview(..., { themeId, scale: 1.5, fontsTick })` en las miniaturas de plantillas para que cambiar de tema en `TemplatesPanel` muestre al instante la forma real (`editorial`, `doodle`, `manga`, `cyber`).
- [ ] Actualizar `client/src/components/ExportButton.jsx`:
  - Pasar `meta` como tercer parámetro a `renderClipTextBadgeOverlays(clips, config, meta)`.

### Fase D — Controles en Inspector y creador de Tema Personalizado
- [ ] Actualizar `client/src/components/PropertiesPanel.jsx`:
  - Dentro de *Fondo, contorno y sombra* (cuando `bgEnabled` está activo):
    - Selector de **Estilo de badge**: `Según tema` (`auto`), `Clásico` (`classic`), `Editorial`, `Doodle`, `Manga`, `Cyber`.
    - Campo de **Subtítulo de badge** (opcional, `maxLength={48}`, placeholder `Ej. 音楽発見 · NOW PLAYING`) + selector compacto `Abajo` / `Arriba`.
    - Mantener los controles de color, opacidad y márgenes H/V sincronizados (ocultando el slider de `Radio` cuando una variante procedural define la geometría).
- [ ] Actualizar `client/src/components/TemplatesPanel.jsx`:
  - Añadir selector de **Estilo de badge** (`Editorial`, `Doodle`, `Manga`, `Cyber`) en el formulario `+ Propio` de temas personalizados.
- [ ] Actualizar documentación (`AGENTS.md` y `client/AGENTS.md`):
  - Documentar `badgeDrawers.js`, `badgeStyle`, `badgeSubtitle`, `badgeSubtitlePosition` y `PROJECT_VERSION` `0.17`.

---

## 7. Checklist de verificación manual (desarrollador)

1. **Paridad Preview ↔ Export**: exportar un clip de *Descubre música* (tema *Violeta Synth* / *doodle*), *Editorial B/N* (*editorial*), *Manga / Tinta* (*manga*) y *Neón Cyber* (*cyber*), con subtítulo en japonés y con rotación de `±10°`, comprobando coincidencia píxel a píxel entre el lienzo y el MP4.
2. **Cambio dinámico de temas y tipografía**: alternar entre los 14 temas en `TemplatesPanel` y confirmar que tanto las miniaturas como el lienzo cambian a la vez forma (`editorial`/`doodle`/`manga`/`cyber`), fuente principal de la badge (`fonts.badge`), fuente del subtítulo (`fonts.badgeSubtitle`) y respaldo CJK (serif vs sans) sin parpadeos ni degradación de FPS al reproducir, y que cambiar la fuente manualmente en el inspector prevalece sobre el tema.
3. **Temas personalizados**: crear un tema propio en `+ Propio` eligiendo `badgeStyle` (p. ej. `cyber` o `manga`), recargar la página y verificar que persiste desde `codecut-custom-themes-v1` y mantiene buen contraste.
4. **Auto-fit y textos largos**: escribir títulos muy largos en una badge con `maxWidth` y `autoFit: true` para comprobar que las colas, marcas de corte, destellos y biseles se adaptan al ancho real sin cortarse ni tapar el texto.
5. **Retrocompatibilidad y herramientas**: abrir un proyecto `.json` antiguo (`0.16`), probar *«Aplicar estilo a todos los clips»*, *«Espaciar»* capas, guardado en *Mis plantillas* y el modo `Clásico` para cajas planas.
