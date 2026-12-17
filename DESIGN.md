# SiwoCut 9:16 — Sistema de diseño v1.0

## Objetivo

SiwoCut es un estudio de edición vertical para personas que editan a diario sin ser expertas en software profesional. El diseño manda sobre la técnica: cada zona tiene una acción principal clara, cada icono lleva texto cuando hay espacio y cada estado vacío dice qué hacer después.

La identidad es un estudio casi negro con verde lima sobre Roboto. Esta versión simplifica la interfaz, corrige lo que la guía anterior ya no describía y pone el móvil al mismo nivel que el escritorio. Los colores de plantillas, textos y badges que el usuario pone en sus vídeos no forman parte de esta paleta: son contenido, no interfaz.

## Principios

1. **Una acción principal por zona.** La barra superior guarda y exporta; el rail elige herramienta; el lienzo edita; el inspector ajusta lo seleccionado; la línea de tiempo ordena y reproduce.
2. **Icono con texto.** En escritorio el rail muestra icono y etiqueta. En móvil la barra inferior muestra icono y etiqueta corta. Nunca un icono solo para una acción principal.
3. **Menos a la vez.** Un solo panel superpuesto abierto. El inspector responde a la selección y no tiene pestañas de navegación.
4. **El siguiente paso siempre visible.** Los estados vacíos explican la acción posible («Importa un video para empezar»), no solo que no hay nada.
5. **Tocar sin precisión.** Todo objetivo táctil mide al menos 44 px en móvil y en pantallas táctiles. Los controles densos de escritorio no se encogen en móvil: se reorganizan.
6. **El vídeo manda.** El lienzo y la línea de tiempo ocupan el espacio sobrante. La decoración nunca tapa metadatos de trabajo (tiempos, resolución, estado de guardado).

## Paleta

| Rol | Token | Valor | Uso |
| --- | --- | --- | --- |
| Fondo | `editor-bg` | `#050805` | Base del estudio, negro verdoso |
| Panel | `editor-panel` | `#090d09` | Barras y paneles principales |
| Superficie | `editor-surface` | `#10160f` | Controles, tarjetas y campos |
| Borde | `editor-border` | `#24301f` | Separación estructural |
| Acción | `accent` | `#a3e635` | Selección y acciones principales |
| Señal | `signal` | `#4ade80` | Estado correcto, foco y detalle |
| Énfasis | `flare` | `#ff4d5e` | Destructivo, errores y YouTube |
| Texto | `#f0f6e8` | — | Lectura principal |
| Texto tenue | `#a9bda0` | — | Metadatos y ayudas |

El lima concentra la interacción y siempre lleva texto oscuro (`#071006`) cuando rellena un botón. El verde comunica estado y foco. El coral se reserva para borrar, errores y YouTube. Sin morado, sin azul como color de interfaz y sin degradados de texto.

## Tipografía

- `Roboto`: interfaz, formularios, metadatos, marca y títulos. Pesos 400, 500, 700 y 900.
- `JetBrains Mono`: solo tiempos, escalas, resolución y valores técnicos.

Roboto se carga como fuente de interfaz. Las 17 fuentes locales de texto en vídeo (badges, karaoke, plantillas) no cambian: son contenido exportable, no interfaz.

Texto mínimo de interfaz: 10 px solo para metadatos secundarios en escritorio. En móvil ningún texto interactivo baja de 11 px.

## Controles base

- Botón principal: altura 36 px en escritorio y 44 px en móvil, fondo `accent` solo para la acción principal de cada zona (Exportar, Guardar, Importar).
- Botón de icono: 32 px en escritorio y 44 px en móvil, siempre con `title` o `aria-label` en español.
- Campos: altura mínima 32 px en escritorio y 40 px en móvil, etiqueta visible encima o a la izquierda, nunca solo `placeholder`.
- Deslizadores (`range`): pulgar de 14 px con ratón y 20 px en pantallas táctiles (`pointer: coarse`), pista de 4 px.
- Foco visible común mediante `.focus-ring`. El estado activo se comunica con color, borde y forma, no solo con color.
- Radio único por tipo: 8 px campos, 12 px tarjetas y botones de herramienta, 16 px paneles flotantes. Nada de tarjetas dentro de tarjetas.

## Composición del editor

### Escritorio (`xl`, desde 1280 px)

- Barra superior de 64 px con identidad, historial, métricas, autoguardado, proyecto y exportación.
- Rail de herramientas de 64 px para Medios, Texto, Imágenes, Audio, Plantillas y Lienzo.
- Biblioteca con ancho inicial de 288 px, ajustable entre 240 y 380 px.
- Lienzo flexible con barra contextual y escenario cuadriculado.
- Inspector con ancho inicial de 344 px, ajustable entre 300 y 440 px.
- Línea de tiempo de 240 px, ajustable entre 180 y 420 px.

El doble clic sobre un separador restaura su dimensión. Los separadores también responden a flechas del teclado; `Shift` aumenta el paso.

### Tablet (`md`–`xl`, 768–1279 px)

- Se conserva el rail y los paneles aparecen como overlays laterales sobre un fondo oscurecido.
- Solo un overlay abierto a la vez; tocar fuera lo cierra.

### Móvil (menos de 768 px)

El móvil no es el escritorio encogido. Cambia la estructura:

- **Barra inferior de herramientas** con los cinco destinos del rail (Medios, Texto, Imágenes, Plantillas, Lienzo), icono y etiqueta corta, altura 56 px más el área segura del sistema (`env(safe-area-inset-bottom)`). Es la vía principal para abrir paneles.
- **Lienzo arriba y línea de tiempo compacta debajo** (120–160 px), con transporte grande: reproducir, clip anterior y clip siguiente de 44 px.
- **Paneles como hojas desde abajo** (`MobileDrawer` lateral para biblioteca e inspector en hoja inferior cuando ajusta selección), con tirador visible, título y botón de cierre de 44 px. Una sola hoja abierta.
- **Barra superior reducida**: marca, guardado y exportar. El resto vive en el menú de proyecto.
- Sin separadores redimensionables ni atajos de teclado; la ayuda de atajos se oculta.
- Todo objetivo táctil de al menos 44 px y sin acciones que dependan de hover.

## Inspector contextual

El inspector responde al objeto seleccionado:

- Texto seleccionado: contenido, tipografía y color, alineación, tamaño, rotación, tiempo, animación, fondo y contorno.
- Clip seleccionado: lienzo, transformación, recorte preciso, velocidad, audio, imagen sobre imagen y ranking colaborativo cuando corresponde.
- Capa de imagen o clip de audio seleccionado: sus controles propios.
- Sin selección: estado vacío con la indicación de tocar un clip, un texto o una capa.

Las secciones usan disclosure nativo (`details`/`summary`) para conservar semántica y navegación por teclado. En móvil el inspector abre en hoja inferior y la primera sección relevante llega abierta.

## Biblioteca y línea de tiempo

- El rail mantiene las herramientas principales visibles y reduce cambios de contexto.
- La biblioteca muestra una sola herramienta a la vez y deja de duplicar su navegación en escritorio.
- Transporte, tiempo global, zoom y acciones de clip se agrupan en la cabecera de la línea de tiempo. En móvil el zoom vive en botones `+` y `−` de 44 px, no en un deslizador fino.
- Las transiciones usan miniaturas animadas y nombres en español.
- Los estados vacíos explican la siguiente acción posible.

## Movimiento

Movimiento solo con opacidad y transform, corto (150–350 ms) y con sentido: abrir, cerrar, seleccionar. Nada de barridos decorativos repetidos ni resplandores en cada tarjeta. Se respeta `prefers-reduced-motion` en toda la interfaz.

## Accesibilidad

- Controles iconográficos con `title` o `aria-label` en español.
- Separadores con rol, orientación, límites y valor accesibles.
- Foco visible común mediante `.focus-ring`.
- Contraste alto sobre fondos oscuros; el texto tenue no baja de `#a9bda0` sobre panel, y el texto sobre lima es siempre `#071006`.
- Áreas táctiles de 44 px en móvil, drawers, sheets y barra superior.
- Hojas y drawers con `role="dialog"`, título y cierre con Escape o tocando fuera.

## Arquitectura y persistencia

- `EditorShell` define regiones; no contiene lógica de edición.
- `CanvasWorkspace` y `TimelineDock` componen UI sin duplicar estado del proyecto.
- `useWorkspaceLayout` contiene el estado visual y expone callbacks estables.
- `workspaceLayout.ts` valida y limita datos persistidos antes de usarlos.
- Las dimensiones y visibilidad se guardan con debounce en preferencias nativas (`app_data_dir/prefs/`, vía `prefsStorage.ts`).
- El estado documental y el historial continúan centralizados en `useProjectState`; el layout no entra en el undo del contenido.

## Plan de aplicación por partes

| Parte | Contenido | Estado |
| --- | --- | --- |
| 1 | Esta guía (principios, móvil primero, controles base) | Hecha |
| 2 | Base visual: negro y lima, Roboto, áreas seguras y táctil grueso | Hecha |
| 3 | Shell y móvil: barra inferior, hojas, barra superior reducida | Pendiente |
| 4 | Línea de tiempo y transporte simples en móvil | Pendiente |
| 5 | Inspector y paneles: primera sección abierta, campos táctiles | Pendiente |
| 6 | Revisión final de estados vacíos y textos de ayuda | Pendiente |

## Archivos principales

- `client/src/App.tsx`: ensamblaje del workspace y flujos responsive.
- `client/src/components/EditorShell.tsx`: rejilla adaptable y paneles.
- `client/src/components/ToolRail.tsx`: navegación primaria.
- `client/src/components/MobileDrawer.tsx`: hojas y drawers móviles.
- `client/src/components/CanvasWorkspace.tsx`: chrome del lienzo.
- `client/src/components/TimelineDock.tsx`: composición de la línea de tiempo.
- `client/src/components/PropertiesPanel.tsx`: inspector contextual.
- `client/src/components/ResizeHandle.tsx`: redimensionado accesible.
- `client/src/hooks/useWorkspaceLayout.ts`: coordinación y persistencia.
- `client/src/lib/workspaceLayout.ts`: reglas puras y validación.
- `client/src/index.css` y `client/tailwind.config.js`: tokens, superficies y movimiento.

## Verificación

La hace el desarrollador en cada parte: `npm run typecheck`, arranque de la app y revisión visual en escritorio (1280 px), tablet (900 px) y móvil (390 px), incluyendo abrir cada panel, editar un texto y exportar. Esta guía no promete paridad visual exacta entre el blur de preview y el `gblur` de exportación.
