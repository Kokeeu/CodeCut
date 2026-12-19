<p align="center">
  <img src="client/public/siwocut.svg" width="76" height="76" alt="">
</p>
<h1 align="center">SiwoCut</h1>
<p align="center">
  <strong>Editor de video vertical 9:16 para Android, Windows, macOS y Linux</strong><br>
  Corta al ritmo de la música, anima los títulos y exporta tu MP4 en el dispositivo.
</p>
<p align="center">
  <a href="#descargas"><strong>Descargar SiwoCut</strong></a> &nbsp;·&nbsp;
  <a href="docs/USO.md">Guía de uso</a> &nbsp;·&nbsp;
  <a href="CHANGELOG.md">Novedades</a> &nbsp;·&nbsp;
  <a href="docs/BUILD_MULTIPLATFORM.md">Compilar</a>
</p>

![Proyecto Horizontes en SiwoCut. El lienzo muestra un atardecer con el título Ocaso entre la biblioteca y el inspector. Debajo hay cuatro clips con transiciones y una pista de música.](docs/capturas/editor-escritorio.png)

## Descargas

Elige el instalador de **[SiwoCut v0.20.4](https://github.com/Kokeeu/SiwoCut/releases/tag/v0.20.4)** para tu equipo. Puedes editar archivos locales y exportar sin conexión.

| Sistema | Arquitectura | Descarga directa |
| --- | --- | --- |
| Android 10 o posterior | ARM64 | [APK firmado][apk] |
| Windows | x64 | [Instalador EXE][exe] · [MSI][msi] |
| macOS | Apple Silicon | [DMG][dmg] |
| Linux | x64 | [AppImage][appimage] · [DEB][deb] · [RPM][rpm] |

[Última versión estable](https://github.com/Kokeeu/SiwoCut/releases/latest) · [Sumas SHA-256 de v0.20.4][hashes]

## Tu primer montaje

1. En **Mis proyectos**, elige **Nuevo proyecto** y abre tus videos. El primero aparece en la línea de tiempo. Añade los demás desde **Medios**.
2. **Marca los cortes.** Arrastra los bordes de cada clip o divide en el cabezal. Con **Pistas → Detectar ritmo** puedes usar los golpes de la música como guía.
3. **Diseña el encuadre.** Coloca títulos, imágenes y un segundo video sobre el lienzo. Puedes partir de una plantilla y guardar tu propio diseño.
4. Pulsa **Exportar** y elige TikTok, Reels, Shorts o una configuración personalizada. En Android encontrarás el MP4 en `Movies/SiwoCut/`.

## En el móvil

Desliza las pistas para recorrer el video, pellizca para cambiar el zoom y toca un título para moverlo o editarlo.

![Tres vistas móviles del proyecto Horizontes. De izquierda a derecha se ven la línea de tiempo, los controles del título Cumbres y los ajustes para exportar a 1080p.](docs/capturas/editor-movil.png)

*Capturas de la interfaz de SiwoCut en Chrome local con el proyecto de ejemplo Horizontes.*

## Más formas de editar

- **Rankings musicales.** Con [Top Colaborativo](docs/USO.md#top-colaborativo) puedes pegar una tabla de canciones y notas. SiwoCut suma las puntuaciones y actualiza los puestos cuando reordenas los clips.
- **Letras y subtítulos.** Importa archivos `.lrc` o `.srt`, anima las palabras y guarda el estilo para otro proyecto.
- **Sonido.** Mezcla música y voz, añade fundidos o baja automáticamente la música mientras suena el audio del clip.
- **Proyectos.** Guarda en la biblioteca o en un archivo `.siwocut`. [Conserva los videos originales](docs/USO.md#guardar-y-recuperar-proyectos) para poder volver a abrir el montaje.

## Desarrollo

[![Estado de la integración continua](https://github.com/Kokeeu/SiwoCut/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Kokeeu/SiwoCut/actions/workflows/ci.yml)

La interfaz usa React y TypeScript. Tauri conecta el editor con el motor en Rust y FFmpeg. Para trabajar en el proyecto, empieza por la [guía de compilación](docs/BUILD_MULTIPLATFORM.md) y el [mapa de arquitectura](docs/ARCHITECTURE.md).

[Diseño de la interfaz](DESIGN.md) · [Decisiones técnicas](docs/adr/) · [Informar de un fallo](https://github.com/Kokeeu/SiwoCut/issues/new)

SiwoCut se distribuye bajo [GPL-3.0-only](LICENSE). Las herramientas y fuentes incluidas conservan sus respectivas licencias.

[apk]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/siwocut-android-arm64-release-signed.apk
[exe]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut_0.20.4_x64-setup.exe
[msi]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut_0.20.4_x64_en-US.msi
[dmg]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut_0.20.4_aarch64.dmg
[appimage]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut_0.20.4_amd64.AppImage
[deb]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut_0.20.4_amd64.deb
[rpm]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SiwoCut-0.20.4-1.x86_64.rpm
[hashes]: https://github.com/Kokeeu/SiwoCut/releases/download/v0.20.4/SHA256SUMS.txt
