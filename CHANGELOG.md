# Historial de SiwoCut

Consulta los [instaladores y las notas de cada versión](https://github.com/Kokeeu/SiwoCut/releases) o vuelve al [inicio](README.md).

## [v0.20.5](https://github.com/Kokeeu/SiwoCut/releases/tag/v0.20.5) · Exportación con la pantalla apagada y mejoras de 4K

- En Android puedes bloquear la pantalla o cambiar de aplicación cuando aparezca la notificación de progreso. Funciona en todas las resoluciones. Mantén el editor abierto durante la preparación.
- La notificación muestra el porcentaje con una barra ASCII como `[####------] 40%`. Tócala para volver al editor. SiwoCut avisa cuando el MP4 está guardado en `Movies/SiwoCut/`.
- Las exportaciones a 2160 × 3840 y 2304 × 4096 pausan la vista previa y procesan hasta dos clips a la vez para reducir el consumo de memoria. Los proyectos con varios tramos requieren espacio temporal adicional.
- Se corrigió la detección del codificador de Android y se añadieron mensajes para errores de memoria y espacio disponible.

## [v0.20.4](https://github.com/Kokeeu/SiwoCut/releases/tag/v0.20.4) · Vista previa y exportación en móvil

- Al ampliar la línea de tiempo, el video y sus capas cambian de tamaño juntos. Los textos conservan sus saltos de línea y los puestos del ranking muestran el degradado sobre el contorno.
- Los ajustes de exportación muestran las opciones completas y mantienen el botón de pantalla completa detrás del panel. Se corrigieron los mensajes de progreso y cancelación.
- El menú móvil usa tres barras y los encabezados de panel prescinden de los prefijos decorativos.
- La vista previa prepara los textos del siguiente clip y aprovecha el primer fotograma precargado en los cortes directos.
- Durante la exportación se reutilizan textos y avatares repetidos y se transfieren los PNG de uno en uno para reducir el consumo de memoria.

## [v0.20.3](https://github.com/Kokeeu/SiwoCut/releases/tag/v0.20.3) · Correcciones del editor

- En Android, la vista previa se amplía dentro de la aplicación e incluye controles de reproducción y salida.
- Durante la exportación se bloquea la edición en móvil y escritorio.
- En escritorio queda un único botón de guardado. `Ctrl+Shift+S` conserva la opción «Guardar como».
- La línea de tiempo de escritorio permite desplazarse manualmente durante la reproducción.

## v0.20.2 · Nueva identidad visual

- El icono de escritorio, el icono adaptable de Android y el favicon adoptan el símbolo azul `[▶]` del editor.

## v0.20.1-beta.1 · Prueba de la línea de tiempo

- En Android se puede recorrer el video desde las pistas, ampliar el espacio de edición y ver el fotograma antes de soltar un recorte.
- **Pistas y ritmo** reúne zoom, marcas, detección de golpes y controles de visibilidad y bloqueo por pista.
- Los audios superpuestos ocupan filas separadas. El recorte de su inicio conserva la sincronización con el video.
- El reproductor avisa si se interrumpe la carga y ofrece reintentar desde la posición actual.

## v0.20.0

- **Mis proyectos** reúne la creación, la apertura de archivos y los proyectos recientes con portadas grandes, búsqueda y vistas de lista o cuadrícula.
- **Guardar proyecto** permite revisar el nombre y el destino. En escritorio se avisa de cambios pendientes al cerrar y se protege el material original al guardar.
- En móvil, **Exportar** abre los ajustes antes de iniciar el renderizado.
- El formato de proyecto 0.23 evita duplicar imágenes repetidas y mantiene la lectura de formatos anteriores.

## Versiones anteriores

v0.19 — Pista de audio independiente con normalización `loudnorm`, capas de imagen y stickers, color por clip y fondos `blur`/`solid`/`gradient`/`cover`, guardado híbrido (biblioteca local y archivos `.codecut`), retirada del modo navegador y límites ampliados (50 videos, 120 clips), sobre la base nativa Tauri v2 + Rust de v0.18.

Después de la versión 0.19, el editor se llama **SiwoCut** y guarda los proyectos en archivos `.siwocut`. Puedes seguir abriendo los archivos `.codecut`. En escritorio, SiwoCut migra la biblioteca y las preferencias de Codecut al primer arranque.
