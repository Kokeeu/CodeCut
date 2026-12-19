# Guía de SiwoCut

[Inicio y descargas](../README.md) · [Línea de tiempo](#línea-de-tiempo) · [Top Colaborativo](#top-colaborativo) · [Atajos](#atajos-de-escritorio) · [Exportación](#exportar-el-video)

## Empezar un proyecto

En **Mis proyectos**, elige **Nuevo proyecto** para importar videos o **Abrir proyecto** para continuar un montaje. El primer video entra en la línea de tiempo. Desde **Medios** puedes previsualizar los originales y añadir más clips. Un proyecto admite hasta 50 videos y 120 clips.

En escritorio también puedes arrastrar archivos o carpetas al editor. La opción **Importar desde YouTube** acepta enlaces a videos públicos individuales en 720p, 1080p, 1440p o 2160p. Si compartes un enlace con una lista, se importa solo el video indicado. Se excluyen directos, listas completas, cuentas, cookies y contenido protegido. Importa únicamente material propio, de dominio público o que tengas permiso para usar.

## Línea de tiempo

| Quiero… | En el móvil |
| --- | --- |
| Buscar un fotograma | Desliza las pistas bajo el cabezal fijo. La reproducción se pausa al empezar. |
| Ver más pistas | Desliza hacia arriba sobre las filas o arrastra el separador de **Pistas**. Tócalo dos veces para recuperar la altura inicial. |
| Cambiar el zoom | Pellizca la línea de tiempo o usa la lupa. **Pistas** también ofrece **Ver todo**, **Ver clip** y **Precisión**. |
| Mover un clip o un audio | Mantén pulsado el elemento y arrástralo. |
| Afinar un corte | Arrastra un borde para ver el fotograma. En **Pistas → Ajustar corte** puedes avanzar de fotograma en fotograma según los fps de salida. |
| Encontrar un clip muy corto | Tócalo para acercar la vista o elígelo en **Pistas → Ir a un clip**. |

En escritorio, abre **Pistas y ritmo** con el botón **≡**. En ambas vistas puedes activar el ajuste magnético, bloquear pistas y cambiar qué filas se ven. Esas opciones afectan a la edición. El MP4 conserva el contenido de las pistas ocultas.

### Cortar al ritmo de la música

1. Añade música desde **Audio** en móvil o **Medios** en escritorio.
2. Abre **Pistas y ritmo**, elige el audio y pulsa **Detectar ritmo** para estimar los golpes. Si repites el análisis, se conservan las marcas manuales.
3. Salta entre marcas y divide el clip en los puntos que quieras. Usa **+ Marca** en móvil o **◆** en escritorio para poner o quitar una marca en el cabezal.

Las marcas se guardan por proyecto en ese dispositivo. Si mueves un clip, cada marca conserva su posición en el tiempo.

## Imagen, texto y audio

- **Encuadre.** Recorta las franjas negras, ajusta la escala y la posición o superpón otro video. En **Lienzo** puedes cubrir el fondo con el video, desenfocarlo o elegir un color o degradado.
- **Transiciones.** Pulsa la unión entre dos clips para elegir un fundido, barrido, deslizamiento o círculo. Ajusta la duración y revisa el cambio en la vista previa.
- **Textos.** Toca un título para moverlo, cambiar su tamaño o girarlo. En **Texto** puedes importar letras o subtítulos desde `.lrc` y `.srt`. El karaoke avanza por palabras.
- **Imágenes.** Añade logotipos, portadas o stickers en PNG, JPEG o WebP de hasta 15 MB por imagen. Puedes usar hasta 30 capas por clip.
- **Audio.** Ajusta el volumen del clip hasta el 200 % o usa **Igualar volumen**. La pista de audio independiente admite música, efectos, voz, fundidos y reducción automática de la música cuando se oye el clip.
- **Plantillas.** Aplica un diseño a todo el montaje o solo al clip activo. Puedes combinar una introducción, el contenido principal y un cierre. Guarda tus propios temas y plantillas para reutilizarlos.

## Top Colaborativo

La plantilla abre **Datos del Top**. Puedes volver a entrar desde el inspector, incluso con un texto seleccionado.

1. Escribe el título y añade los nombres, fotos y colores de los participantes. El título se comparte entre canciones, incluso cuando lo editas en el lienzo.
2. Elige el formato de los nombres de archivo, por ejemplo `Artista - Canción.mp4`, `Canción - Artista.mp4` o solo la canción. **Completar desde archivos** respeta lo que ya escribiste. Marca **Reemplazar** si quieres volver a interpretar los nombres. También puedes definir un artista predeterminado.
3. Introduce notas de 0 a 10 en la tabla o pega filas desde una hoja de cálculo. El orden de las columnas es canción, artista y una nota por participante. Por ejemplo, con dos participantes puedes copiar estas filas separadas por tabuladores.

```text
Canción	Artista	Ana	Luis
Horizontes	Luz del Sur	9,5	8
Ecos	Norte	8	9
```

Las celdas vacías conservan los valores anteriores. Si un total se escribió a mano, **Manual · usar suma** vuelve a calcularlo. Los puestos automáticos siguen el orden de la línea de tiempo, incluso al dividir o duplicar clips. Para clasificar por puntuación, reordena los clips. También puedes asignar los puestos a mano.

**Aplicar diseño del clip activo a todos** copia la posición, fuente, tamaño y colores de los cuatro textos vinculados. Cada canción conserva su contenido y sus tiempos. Los clips nuevos heredan el diseño del primero. Puedes deshacer los cambios en bloque.

## Guardar y recuperar proyectos

En móvil abre el menú de tres barras. En escritorio pulsa **Guardar**. Elige la biblioteca local o un archivo `.siwocut` y revisa el nombre y el destino.

**Conserva los archivos originales.** El proyecto guarda referencias a los videos y al audio externo. Si trasladas el montaje, lleva también esos archivos. Usa **Re-vincular** si cambia una ruta o **Re-vincular carpeta…** en escritorio para buscar varios medios a la vez.

Los archivos `.siwocut` guardan una sola copia de cada imagen repetida y admiten hasta 32 MiB. La biblioteca guarda las imágenes por separado. También puedes abrir proyectos anteriores `.codecut` y `.json`.

Al iniciar, SiwoCut ofrece recuperar el último autoguardado disponible. Al abrir un proyecto, puedes restaurar o descartar una copia más reciente de ese montaje. Al cerrar en escritorio con cambios pendientes, puedes guardar, descartar los cambios o cancelar el cierre.

## Atajos de escritorio

| Teclas | Acción |
| --- | --- |
| `Espacio` | Reproducir o pausar |
| `J` · `K` · `L` | Retroceder, pausar o avanzar |
| `S` | Dividir el clip en el cabezal |
| `I` · `O` | Marcar el inicio o el fin del clip |
| `[` · `]` | Ir al clip anterior o siguiente |
| `←` · `→` | Retroceder o avanzar un fotograma en pausa, o diez con `Shift` |
| Flechas con texto o imagen seleccionados | Mover 2 px, o 20 px con `Shift` |
| `M` | Silenciar el clip activo |
| `Ctrl+D` | Duplicar el texto, la imagen o el clip |
| `Supr` · `Retroceso` | Borrar el elemento seleccionado o pedir confirmación para borrar el clip activo |
| `Ctrl+Z` · `Ctrl+Y` o `Ctrl+Shift+Z` | Deshacer y rehacer |
| `Ctrl+S` · `Ctrl+Shift+S` | Guardar y guardar como |
| `Alt` + rueda, o `Option` + rueda en Mac | Cambiar el zoom sobre la línea de tiempo |
| `?` | Abrir la ayuda de atajos |

## Exportar el video

En **Exportar**, TikTok y Reels parten de 1080 × 1920 a 30 fps. Shorts usa la misma resolución a 60 fps. Los tres ajustes usan calidad alta. En **Personalizado** puedes elegir 24, 30 o 60 fps y resoluciones de 720 × 1280, 1080 × 1920, 1440 × 2560, 2160 × 3840 o 2304 × 4096.

SiwoCut genera un MP4 con video H.264 y audio AAC estéreo a 48 kHz mediante FFmpeg. La aceleración por hardware depende del equipo. Si el codificador de hardware falla, el motor puede usar `libx264`.

En Android, pulsa **Iniciar exportación** y busca el resultado en la galería o en `Movies/SiwoCut/`. En escritorio elige la ubicación del MP4 al terminar.

### Exportar con la pantalla apagada en Android

1. Mantén abierto el editor durante **Preparando video**. En Android 13 o posterior, acepta el permiso de notificaciones si quieres ver el progreso.
2. Cuando veas la notificación de SiwoCut, por ejemplo `[####------] 40%`, puedes bloquear la pantalla o cambiar de aplicación. Toca la notificación para volver al editor y cancelar si lo necesitas.
3. La notificación **Video guardado** confirma que el MP4 ya está en la galería. El guardado es automático en todas las resoluciones.

Si desactivas las notificaciones, SiwoCut sigue intentando exportar en segundo plano. Evita forzar el cierre de la aplicación. Las restricciones de batería del teléfono pueden interrumpir el proceso.

En Android, al exportar a 2160 × 3840 o 2304 × 4096, SiwoCut pausa la vista previa para liberar memoria. Si el proyecto tiene más de dos clips, lo procesa por tramos. Deja espacio libre para los archivos temporales y el MP4 final. La vista previa vuelve al terminar o cancelar.
