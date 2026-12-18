# Plan: Rediseño de la interfaz móvil (estilo TikTok / CapCut)

> **Estado:** Fases 1 a 7 implementadas (typecheck limpio; comprobación en teléfono y escritorio pendiente del desarrollador).
> **Alcance:** Solo la interfaz móvil, por debajo de 768 px. Escritorio (≥1280 px) y tablet (768–1279 px) no cambian.
> **Referencia visual:** editor de TikTok / CapCut aportado por el usuario (cabecera mínima, lienzo grande, transporte compacto, timeline con carriles etiquetados y dock inferior plano).
> **Regla de seguimiento:** se trabaja una fase por turno, en orden. No se marca una casilla como hecha hasta terminar esa fase y pasar su verificación. No se adelantan fases.

---

## Decisiones cerradas

Estas decisiones ya están tomadas. No se reabren durante la implementación salvo que el usuario diga lo contrario.

- [x] **Exportar queda fuera del menú**, siempre visible arriba a la derecha, como en la referencia. Su progreso y su botón de cancelar deben verse sin abrir nada.
- [x] **El botón de la izquierda abre el menú del proyecto** (hoja desde abajo). Ahí vive todo lo que no es edición: guardar, guardar como, proyectos, abrir, renombrar y nuevo proyecto.
- [x] **El acento es el azul eléctrico actual** (`accent`, `#1688ff`), como en la imagen de referencia. No se cambia al rosa de TikTok. El rosa (`flare`) queda solo para borrar y errores.
- [x] **El negro puro y el gris carbón se aplican solo dentro de la cáscara móvil.** No se repinta el tema global; el escritorio conserva su fondo actual.
- [x] **El dock es plano** (icono arriba, etiqueta de una palabra abajo), con scroll horizontal sin barra visible. No se usan tarjetas cuadradas.
- [x] **El lienzo no usa un porcentaje fijo de alto.** Ocupa el espacio libre entre la cabecera y el transporte, con un mínimo garantizado.
- [x] **El cabezal fijo en el centro va en la última fase, separado.** Es el cambio de mayor riesgo porque invierte el scroll del timeline.
- [x] **No se toca la lógica funcional:** ni el reducer del documento, ni `playbackClock`, ni el payload de exportación, ni los callbacks de guardado. Solo cambian layout, componentes visuales y estilos.

---

## Objetivo

Rediseñar la pantalla principal del editor en móvil para que se use cómodamente con el pulgar de una mano, con una estética minimalista y profesional estilo TikTok / CapCut, manteniendo intactas todas las funciones actuales: recorte, división, velocidad, texto, audio, capas de imagen, plantillas, transiciones, color, fondos y exportación.

## Criterios de éxito

- [ ] La cabecera muestra solo cuatro elementos: menú del proyecto, nombre del proyecto, pastilla de resolución y fps, y Exportar.
- [ ] Guardar, guardar como, abrir, proyectos, renombrar y nuevo proyecto solo existen dentro del menú del proyecto.
- [ ] El lienzo se ve grande y centrado, con esquinas redondeadas y borde fino, y contiene la marca `9:16`, el tiempo actual y el botón de pantalla completa.
- [ ] La fila de transporte tiene deshacer, rehacer, dividir, fotograma anterior, reproducir, fotograma siguiente, contador `00:00 / 00:00` con números tabulares y zoom.
- [ ] El timeline conserva regla de segundos, pista principal con miniaturas, carriles de texto, imagen y audio, y un botón grande de añadir al final de la pista principal.
- [ ] El dock inferior cambia a modo contextual al seleccionar un clip, texto, imagen o audio, con botón de volver fijo a la izquierda.
- [ ] Todos los botones miden al menos 44×44 px; los del dock, 48×48 px.
- [ ] Se respetan `env(safe-area-inset-top)` y `env(safe-area-inset-bottom)` en cabecera y dock.
- [ ] No hay scroll vertical en la pantalla principal del editor.
- [ ] Los avisos aparecen como toasts sobre el dock, nunca sobre el lienzo.
- [ ] El mismo proyecto abierto en escritorio se ve y se comporta exactamente igual que antes.

## Enfoque

Se crea una cáscara móvil nueva y se reutiliza todo lo existente. `App.tsx` ya separa el móvil con `isTablet = useMediaQuery('(min-width: 768px)')`; cuando es falso se monta el layout nuevo en lugar del actual. Dentro se siguen usando `PreviewStage`, `ClipTrack`, `AudioTrackLane`, `LeftSidebar` y `PropertiesPanel` con los mismos callbacks que ya reciben, de modo que el documento, el undo y la exportación no cambian.

El negro y el carbón se aplican con clases propias dentro de la cáscara móvil. No se modifican los tokens globales de `tailwind.config.js` ni las variables de `index.css` que usa el escritorio.

Las herramientas con deslizadores (velocidad, color, recorte, transformación, audio) abren la hoja inferior que ya existe en móvil (`BottomSheet`), reutilizando el contenido del inspector actual. Solo puede haber una hoja abierta a la vez.

---

## Fase 1 — Fundamentos móviles

**Objetivo:** base técnica del rediseño sin cambiar todavía la disposición.

- [x] Añadir `viewport-fit=cover` a la meta viewport en `client/index.html` (hoy es `width=device-width, initial-scale=1.0`, sin `viewport-fit`).
- [x] Crear la cáscara raíz móvil con altura `100dvh`, `overflow: hidden` y fondo negro, montada desde `App.tsx` solo cuando `!isTablet`.
- [x] Aplicar `padding-top: env(safe-area-inset-top)` a la cabecera móvil y `padding-bottom: env(safe-area-inset-bottom)` al dock.
- [x] Reutilizar la utilidad `.touch-target` existente en `client/src/index.css` y garantizar 44×44 px mínimo (48 px en el dock) en todos los controles nuevos.
- [x] En móvil, posicionar `ToastContainer` sobre el dock (no en la esquina inferior derecha actual) y mantenerlo `pointer-events-none` salvo el botón de descarte.
- [x] Mantener `prefers-reduced-motion` en cualquier transición nueva (solo opacidad y transform).

**Archivos:** `client/index.html`, `client/src/index.css`, `client/src/App.tsx`, `client/src/components/ToastContainer.tsx`.

**Verificación:** `npm --prefix client run typecheck` limpio. En el teléfono, ningún control queda bajo la barra de estado ni sobre la barra de gestos.

## Fase 2 — Cabecera móvil y menú del proyecto

**Objetivo:** cabecera de cuatro elementos y todo lo no editorial dentro del menú.

- [x] Crear el componente de cabecera móvil: botón de menú (44 px, con punto indicador si `projectSession.isDirty`), nombre del proyecto truncado, pastilla `1080P · 30fps` y botón Exportar en azul.
- [x] Crear la hoja del menú del proyecto reutilizando `BottomSheet`, con estas filas en orden:
  - [x] Nombre del proyecto y estado «Guardado» / «Sin guardar», con renombrar (mismo flujo de edición que hoy tiene `TopBar`).
  - [x] Guardar (`onSaveProject`).
  - [x] Guardar como `.siwocut` en escritorio / Exportar `.siwocut` en Android (`onSaveProjectAs`).
  - [x] Proyectos (`onOpenProjects`).
  - [x] Abrir / Importar proyecto (`onOpenProjectFile`).
  - [x] Separador y «Nuevo proyecto» (`onReset`) en tono destructivo, al final.
- [x] Cada fila del menú mide al menos 48 px de alto y cierra la hoja antes de ejecutar la acción.
- [x] La pastilla de resolución abre los ajustes de exportación en hoja inferior, reutilizando la lógica y el estado de `ExportButton` (plataforma, resolución, fps, calidad y aceleración) con presentación móvil, porque su popover actual es de ancho fijo y no cabe en pantallas estrechas.
- [x] El botón Exportar conserva los estados actuales: inactivo, subiendo, procesando con porcentaje, guardando, listo y error. Durante el procesado sigue visible el acceso a cancelar.
- [x] En móvil ya no se renderizan `UndoRedoButtons`, los contadores de medios y clips, el estado de autoguardado ni los botones de panel de `TopBar`. `TopBar` sigue intacta para tablet y escritorio.

**Archivos:** nuevo `client/src/components/MobileHeader.tsx`, nuevo `client/src/components/ProjectMenuSheet.tsx`, `client/src/components/ExportButton.tsx` (presentación móvil), `client/src/App.tsx`.

**Verificación:** guardar, guardar como, renombrar, abrir la biblioteca y crear un proyecto nuevo funcionan igual que antes, ahora desde el menú. Exportar a 1080p completa el ciclo con progreso y guardar en `Movies/SiwoCut/` en Android.

## Fase 3 — Lienzo y transporte

**Objetivo:** lienzo protagonista y una sola fila de reproducción.

- [x] En móvil, el lienzo no muestra la barra interna actual de `CanvasWorkspace` (Lienzo / nombre de archivo / guías / zona TikTok). Esas dos acciones, guías y zona segura, pasan al dock o a la hoja de Lienzo.
- [x] El marco del video usa esquinas redondeadas y un borde de 1 px sutil, centrado, ocupando el espacio libre disponible (sin porcentaje fijo).
- [x] Dentro del lienzo, abajo: pastilla `9:16` a la izquierda, tiempo actual a la derecha y botón de pantalla completa junto a él. Pantalla completa es mejora progresiva y nunca bloquea la edición si el dispositivo no la concede.
- [x] Crear la fila de transporte móvil con: deshacer, rehacer, dividir, fotograma anterior, reproducir/pausar, fotograma siguiente, contador `actual / total` con `tabular-nums` y botones de zoom `−` / `+`.
- [x] Deshacer y rehacer usan `undo.canUndo`, `undo.canRedo`, `undo.undo` y `undo.redo` que `App.tsx` ya pasa a `TopBar`.
- [x] Dividir, los pasos de fotograma y el zoom reutilizan `handleSplit`, `handleStepFrame` y `handleTimelineZoomChange` existentes.
- [x] En móvil, `TimelineDock` no renderiza su `TransportBar` interno para no duplicar la fila.
- [x] El botón de reproducir es sobrio (sin degradado con brillo grande), coherente con la referencia.

**Archivos:** `client/src/components/CanvasWorkspace.tsx` (variante sin cabecera en móvil), `client/src/components/PreviewStage.tsx`, nuevo `client/src/components/MobileTransportBar.tsx`, `client/src/components/TimelineDock.tsx`, `client/src/App.tsx`.

**Verificación:** reproducir, pausar, dividir en el cabezal, saltar fotogramas y deshacer/rehacer se comportan igual que antes del rediseño.

## Fase 4 — Timeline móvil

**Objetivo:** timeline legible con carriles etiquetados, sin perder gestos actuales.

- [x] Regla de segundos minimalista arriba, reutilizando `TimelineRuler` con estilo móvil.
- [x] Pista principal con miniaturas, esquinas redondeadas y borde de acento en el clip seleccionado; se conserva el reordenar con pulsación larga (220 ms) y los tiradores de recorte táctiles actuales de `ClipBlock`.
- [x] Carriles de texto, imagen y audio conservan su comportamiento actual (`ClipTrack` escalonado y `AudioTrackLane`), con etiqueta de carril legible y acceso a «Añadir» cuando el carril está vacío.
- [x] Botón `+` grande al final de la pista principal que abre la hoja de medios (`LeftSidebar` en `MobileDrawer`) para añadir clips.
- [x] Se mantienen el zoom con pinza, el scroll horizontal y el seguimiento del cabezal durante la reproducción.
- [x] La altura del timeline en móvil es fija de composición (no se usa el `ResizeHandle` de escritorio) y deja siempre visible el dock.

**Archivos:** `client/src/components/TimelineDock.tsx`, `client/src/components/TimelineRuler.tsx`, `client/src/components/ClipTrack.tsx`, `client/src/components/ClipBlock.tsx`, `client/src/App.tsx`.

**Verificación:** reordenar, recortar bordes, tocar una transición, seleccionar un texto y un audio desde el timeline y añadir un clip nuevo funcionan igual que antes.

## Fase 5 — Dock inferior contextual y hojas

**Objetivo:** todas las herramientas frecuentes en el tercio inferior.

- [x] Crear `MobileToolDock` plano: icono arriba, etiqueta de una palabra en 11–12 px abajo, botones de 48 px, scroll horizontal con `.no-scrollbar`, activo en azul.
- [x] Dock raíz, mapeado sobre las pestañas reales de `LeftSidebar` y el inspector:
  - [x] **Editar** — acciones del clip: dividir, duplicar, eliminar, sustituir.
  - [x] **Audio** — pista de audio, volumen, fundidos, bucle y ducking (contenido actual de audio de `LeftSidebar` / `AudioPanel`).
  - [x] **Texto** — añadir y editar textos (pestaña `text`).
  - [x] **Stickers** — capas de imagen (pestaña `images`).
  - [x] **Superposición** — imagen sobre imagen (PIP) y orden de capas del clip.
  - [x] **Plantillas** — plantillas y temas (pestaña `templates`).
  - [x] **Ajustar** — velocidad, color, recorte y transformación del clip (inspector).
  - [x] **Lienzo** — fondo, guías y zona segura (pestaña `canvas`).
  - [x] **Medios** — biblioteca de archivos (pestaña `media`).
- [x] Las herramientas de biblioteca (Medios, Texto, Stickers, Plantillas, Lienzo) abren `LeftSidebar` en hoja o cajón móvil con la pestaña correspondiente (`activeTab` + `onTabChange`, como hoy).
- [x] Las herramientas de clip (Editar, Audio, Superposición, Ajustar) abren `PropertiesPanel` en `BottomSheet`, como hoy con `mobileRightOpen`.
- [x] **Modo contextual:** si hay clip activo, `selectedTextId`, `selectedImageId` o `selectedAudioClipId`, el dock muestra primero un botón de volver fijo a la izquierda y después solo las acciones de ese objeto. Al volver, se limpia la selección y se regresa al dock raíz.
- [x] Al tocar el lienzo se entra también en el contexto del objeto tocado, porque `VideoPreview` ya selecciona textos e imágenes al tocarlos.
- [x] Una sola hoja abierta a la vez: abrir una cierra la otra (`mobileLeftOpen` / `mobileRightOpen`), como ya ocurre.

**Archivos:** nuevo `client/src/components/MobileToolDock.tsx`, `client/src/App.tsx`, `client/src/components/BottomSheet.tsx`, `client/src/components/MobileDrawer.tsx`.

**Verificación:** cada entrada del dock abre la herramienta correcta, el modo contextual aparece y desaparece al seleccionar y volver, y ninguna función actual queda fuera del dock ni de sus hojas.

## Fase 6 — Cabezal fijo en el centro

**Objetivo:** comportamiento de timeline estilo CapCut. Es la fase de mayor riesgo y va la última, aislada del resto.

- [x] El cabezal pasa a ser una línea blanca fija en el centro horizontal de la pista, con su burbuja de tiempo.
- [x] El contenido del timeline se desplaza bajo el cabezal, con relleno lateral de medio ancho de pista al principio y al final para poder llevar el primer y el último instante al centro.
- [x] El seek se hace arrastrando el timeline; la regla se sincroniza con ese mismo desplazamiento (`scrollContainer` compartido).
- [x] Durante la reproducción, el contenido avanza de forma continua bajo el cabezal en vez de saltar por bordes.
- [x] El zoom con pinza se ancla al centro (al instante bajo el cabezal), no al punto medio entre los dedos.
- [x] Deben seguir funcionando: reordenar por arrastre, tiradores de recorte, transiciones, selección de textos, imágenes y audio, y los carriles escalonados.
- [x] Si esta fase resulta inestable, se descarta solo ella y el rediseño de las fases 1–5 queda válido tal cual.

**Archivos:** `client/src/components/ClipTrack.tsx`, `client/src/components/TimelineRuler.tsx`, `client/src/lib/timelineScale.ts`, `client/src/components/TimelineDock.tsx`.

**Verificación:** buscar un instante arrastrando, reproducir de principio a fin, dividir justo en el cabezal, reordenar clips y recortar un borde, todo sin que el cabezal se desplace del centro.

## Fase 7 — Documentación y cierre

- [x] Actualizar la sección «Tablet y móvil» de `DESIGN.md` con la nueva cáscara móvil, el menú del proyecto, el transporte y el dock contextual.
- [x] Actualizar en `client/AGENTS.md` la línea de shell y móvil que describe drawer y bottom sheet, para recoger cabecera, menú y dock nuevos.
- [x] Dejar constancia en este plan de cualquier desviación tomada durante la implementación y su motivo.

**Desviaciones registradas:** en la Fase 3 se tocó también `VideoPreview.tsx` para alinear la pastilla `9:16`, el tiempo y la pantalla completa con el marco real del video. En la Fase 5, la entrada raíz «Editar» entra en el modo contextual del clip y desde ahí se divide, duplica, elimina o se abre el inspector para sustituir y ajustar; seleccionar un clip en el timeline también entra en ese modo, y «Volver» regresa al dock raíz sin deseleccionar el clip.

**Archivos:** `DESIGN.md`, `client/AGENTS.md`, este `plan.md`.

---

## Verificación general (desarrollador)

Siguiendo la regla del proyecto, el agente no levanta el entorno ni abre la app. Al cerrar el rediseño, el desarrollador debe:

1. Ejecutar `npm --prefix client run typecheck`.
2. En un teléfono Android real: importar un video, dividir, recortar bordes, cambiar velocidad, añadir texto, audio e imagen, aplicar una plantilla, deshacer y rehacer, y exportar a 1080p.
3. Repetir en un teléfono de pantalla baja y en uno alto, comprobando que el lienzo no se aplasta, que el dock no tapa el timeline y que Exportar no choca con la barra de gestos.
4. Abrir el mismo proyecto en escritorio y confirmar que la interfaz de escritorio no cambió.
5. Comprobar que un proyecto guardado antes del rediseño se abre igual después.

## Riesgos

- **Fase 6 (cabezal fijo):** invierte el modelo de scroll; puede romper el reordenar por arrastre o la sincronía de la regla. Mitigación: va aislada al final y se puede revertir sola.
- **Pantalla completa en la WebView de Android:** el soporte varía según el dispositivo. Mitigación: mejora progresiva, nunca un paso obligatorio del flujo.
- **Hojas y dock compitiendo por el tercio inferior:** una hoja abierta debe dejar claro cómo se cierra y nunca debe tapar el botón Exportar durante un proceso. Mitigación: una sola hoja a la vez y el progreso de exportación permanece en la cabecera.
- **Funciones escondidas en el scroll del dock:** con nueve entradas, las últimas pueden pasar inadvertidas. Mitigación: orden por frecuencia de uso real (Editar, Audio y Texto primero; Medios al final porque también se entra por el `+` del timeline).

## Fuera de alcance

- Cambios en tablet y escritorio.
- Cambios en el motor Rust, en Tauri o en el formato del proyecto.
- Nuevas funciones de edición (efectos o filtros nuevos, por ejemplo).
- Cambios en la lógica de importación, en YouTube o en la exportación, más allá de cómo se presentan sus controles en móvil.
