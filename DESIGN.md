# SiwoCut 9:16 — Sistema de diseño del editor

## Identidad y legibilidad

La vista previa y la línea de tiempo ocupan el centro del trabajo. El fondo oscuro neutro permite juzgar los colores del video. Las marcas de terminal se reservan para el marco, los encabezados y algunos controles. Se mantienen fuera de la composición exportada.

- Inter para las acciones, los mensajes, los formularios y el inspector. Space Grotesk para la marca y el título de inicio. JetBrains Mono para tiempos, cifras y detalles ASCII.
- Los encabezados de panel se muestran sin prefijos decorativos. El menú móvil usa tres barras horizontales. La marca termina en `_` y las secciones del inspector indican `[+]` o `[-]`. Los símbolos decorativos se ocultan a los lectores de pantalla. Los botones llevan texto o un nombre accesible en español.
- La línea de tiempo muestra miniaturas del material real y formas de onda cuando están disponibles. El área de trabajo usa fondo de puntos y cuatro marcas de esquina alrededor del lienzo 9:16.

## Paleta

Los valores se definen en `client/tailwind.config.js`. Las variables de `client/src/index.css` consumen esos mismos tokens.

| Token | Valor | Uso |
| --- | --- | --- |
| `editor-bg` | `#090909` | Fondo y barra superior |
| `editor-panel` | `#111111` | Paneles y herramientas |
| `editor-surface` | `#191919` | Formularios y ventanas flotantes |
| `editor-border` | `#303030` | Separación entre regiones |
| `ink` | `#f2f2f2` | Texto principal |
| `ink-muted` | `#b8b8b8` | Texto secundario |
| `ink-subtle` | `#999999` | Metadatos |
| `accent` | `#1688ff` | Selección y escalas |
| `accent-dim` | `#0965c3` | Fondo de acciones principales con texto blanco |
| `signal` | `#77baff` | Foco, tiempo actual y marcas de sección |
| `flare` | `#ff5252` | Avisos y acciones destructivas |
| `success` | `#4ade80` | Estado guardado |

## Escritorio y tablet

A partir de 1280 px, la barra de 56 px reúne el proyecto, el historial, el estado de guardado y la exportación. La columna de herramientas de 72 px permite acceder a Medios, Texto, Imágenes, Plantillas y Lienzo. La biblioteca ocupa el lado izquierdo y el inspector el derecho. Entre 768 y 1279 px los paneles se superponen al área de trabajo.

| Región | Inicial | Intervalo |
| --- | ---: | ---: |
| Biblioteca | 288 px | 240–380 px |
| Inspector | 344 px | 300–440 px |
| Línea de tiempo | 240 px | 180–420 px |

Un doble clic en un separador restaura su tamaño. Las flechas ajustan cada dimensión y Mayús aumenta el paso. El transporte adapta el zoom y el contador al espacio entre paneles. El tiempo de la cabecera del lienzo corresponde al clip y el del transporte al proyecto entero.

## Pistas y ritmo

El botón Pistas en móvil y ≡ en escritorio abren el mismo panel. Ver todo y Ver clip encuadran el proyecto y la selección. En móvil sitúan el cabezal en el centro de ese intervalo. Precisión mantiene el tiempo actual y amplía la escala a 12 px por fotograma de salida. El deslizador de zoom usa una escala logarítmica.

Los audios simultáneos ocupan filas distintas. Cada forma de onda sigue el fragmento audible, incluidas sus repeticiones. Al recortar el inicio de un audio, el resto conserva su sincronía. Los bucles duran hasta el final del proyecto y su fragmento se ajusta en el inspector.

Los rombos de la regla señalan marcas manuales y golpes estimados. El ajuste magnético acerca el corte a marcas y bordes próximos. Plegar conserva una fila compacta, ocultar libera ese espacio y bloquear protege la edición en la línea de tiempo. Estas preferencias y las marcas son locales por proyecto.

## Móvil

Con menos de 768 px, el editor usa `100dvh` y respeta las áreas seguras del dispositivo.

- La cabecera agrupa el menú del proyecto, el nombre, el tiempo actual y total y el botón Exportar. El menú contiene las acciones de archivo.
- Exportar abre una hoja con los ajustes de plataforma, resolución, fotogramas por segundo y calidad. El proceso comienza al pulsar Iniciar exportación.
- El video ocupa el espacio libre. El control de pantalla completa se sitúa abajo a la derecha.
- Los botones de reproducción y edición miden 44 × 44 px. La lupa abre el zoom encima del transporte y Listo lo cierra. Los controles de reproducción permanecen visibles.
- El separador de Pistas permite arrastrar y cambiar la altura entre el 20 % y el 55 % de la pantalla, según el espacio disponible. Las miniaturas también crecen. Dos toques restablecen el 35 %. Ampliar y Reducir permiten cambiar el tamaño sin arrastrar. La preferencia se guarda por separado de la altura de escritorio.
- La barra sobre la regla indica el progreso global. El cabezal queda centrado desde el inicio hasta el final. La pinza cambia el zoom alrededor del cabezal. Un deslizamiento horizontal pausa y busca en el video. El desplazamiento vertical recorre las filas de video, texto, imagen y audio.
- Al deslizar rápido, el recorrido se frena de forma gradual. Un toque detiene el movimiento. Con movimiento reducido, el recorrido termina al levantar el dedo.
- Un toque selecciona y amplía los clips cortos. Una pulsación larga permite mover un clip o un audio. Al arrastrar un tirador de video, una guía muestra el fotograma del material original y la duración resultante. El corte se aplica al soltar el dedo y se descarta si comienza una pinza. Ir a un clip y Ajustar corte permiten seleccionar y recortar incluso si el clip apenas se distingue.
- La barra inferior ofrece iconos con etiquetas. Se puede desplazar o pulsar Más para ver todas las herramientas. Editar muestra las acciones del clip. Al seleccionar un texto, una imagen o un audio aparecen sus acciones y el botón Volver.
- Las bibliotecas se abren en un panel lateral. Audio y Superponer llevan a sus controles específicos. Ajustar abre el inspector. Las hojas inferiores se pueden ampliar y reducir con botones o por arrastre.

## Proyectos

El inicio y la ventana Mis proyectos comparten la biblioteca. La ventana ocupa la pantalla del teléfono y admite hasta 1240 px de ancho en escritorio. Nuevo proyecto y Abrir proyecto están disponibles incluso cuando la lista está vacía.

- Nuevo proyecto permite indicar un nombre antes de elegir videos. Si se deja vacío se usa el nombre del primer video. En escritorio también se puede empezar con una carpeta, arrastrar archivos o importar de YouTube.
- Abrir proyecto muestra el selector de archivos del dispositivo. La lista Recientes permite buscar por nombre, alternar entre cuadrícula y lista y filtrar por origen cuando hay archivos externos.
- Las tarjetas muestran portada, duración, nombre, origen y fecha. Pulsar la tarjeta abre el proyecto. El botón de opciones separa las acciones de renombrar, duplicar y eliminar de la acción de abrir. Quitar de recientes conserva el archivo externo.
- Guardar proyecto muestra la portada, el nombre editable y el destino. Se puede guardar en la biblioteca, actualizar el archivo actual de escritorio o elegir una ubicación para un archivo `.siwocut`, según el proyecto abierto. Los atajos de guardado directo se mantienen.

## Inspector y accesibilidad

El inspector responde a la selección de clip, texto, capa de imagen o audio. Las secciones usan `details` y `summary` nativos. La exportación muestra el tamaño estimado por minuto con los parámetros de codificación desplegables.

- Los nombres de controles, avisos y acciones están en español. Las selecciones combinan color y señales como bordes, texto o estado pulsado.
- Usar `.focus-ring` en controles interactivos. Las hojas y el panel lateral móvil reciben el foco al abrirse, responden a Escape y devuelven el foco al control de origen cuando sigue disponible.
- Las entradas de paneles usan opacidad y transformaciones. Respetar `prefers-reduced-motion`.

## Componentes y persistencia

`App.tsx` compone las regiones de `EditorShell`. `CanvasWorkspace`, `PreviewStage` y `TimelineDock` reciben el estado de edición. `MobileHeader`, `MobileTransportBar` y `MobileToolDock` organizan los controles móviles. `PlaybackTime` comparte el reloj del proyecto entre formatos.

`useWorkspaceLayout` persiste preferencias nativas mediante `prefsStorage.ts`. `workspaceLayout.ts` valida los tamaños antes de aplicarlos. El historial de `useProjectState` se limita al documento.

## Revisión manual

Comprobar la apertura de un proyecto, los nombres largos, la selección de clips, el cambio de zoom, la navegación por teclado, el guardado y la exportación. En Android revisar también el teclado en pantalla, los márgenes del sistema, la pinza y la alternativa de zoom con botones.
