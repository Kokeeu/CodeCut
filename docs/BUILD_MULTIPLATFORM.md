# Compilar SiwoCut

[Descargas](../README.md#descargas) · [Escritorio](#escritorio) · [Android](#android) · [Verificación](#verificación) · [Publicación](#publicación)

Si solo quieres editar videos, [descarga el instalador de tu plataforma](https://github.com/Kokeeu/SiwoCut/releases/latest). Para modificar SiwoCut, ejecuta los comandos de esta guía desde la raíz del repositorio.

## Preparar el entorno

Usa Rust estable con `rustup`, Node.js y npm. El [workspace](../Cargo.toml) declara Rust 1.82 como versión mínima. Los flujos de GitHub Actions usan Rust estable y Node.js 20. Instala la CLI de Tauri v2 y las dependencias fijadas en `client/package-lock.json`.

```bash
npm install -g @tauri-apps/cli@2
npm --prefix client ci
```

Si ya instalaste la CLI con `cargo install tauri-cli --version "^2"`, sustituye `tauri` por `cargo tauri` en esta guía.

## Escritorio

### Dependencias del sistema

| Plataforma publicada | Herramientas | Destino de Rust |
| --- | --- | --- |
| Windows x64 | Visual Studio Build Tools 2022 con desarrollo de escritorio en C++, Windows SDK y WebView2 | `x86_64-pc-windows-msvc` |
| macOS con Apple Silicon | Xcode Command Line Tools mediante `xcode-select --install` | `aarch64-apple-darwin` |
| Linux x64 | WebKitGTK, herramientas de compilación y GStreamer | `x86_64-unknown-linux-gnu` |

En Ubuntu, instala las dependencias de Tauri y los complementos de GStreamer para reproducir H.264 y AAC en el editor.

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file xz-utils patchelf xdg-utils \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
  gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav
```

### Descargar las herramientas multimedia

```bash
node scripts/fetch-binaries.mjs
```

El script detecta la plataforma y comprueba los hashes SHA-256 del [manifiesto](../scripts/binaries.manifest.json). Descarga FFmpeg, FFprobe, yt-dlp y Deno en `src-tauri/binaries/`. El manifiesto incluido cubre `win32-x64`, `darwin-arm64` y `linux-x64`. Para otro destino, prepara un manifiesto compatible, apunta `CODECUT_BINARIES_MANIFEST` a ese archivo y especifica `--platform`.

### Abrir el editor en desarrollo

En una terminal, inicia Vite y comprueba que usa el puerto 5173 configurado en [Tauri](../src-tauri/tauri.conf.json).

```bash
npm --prefix client run dev
```

En otra terminal, abre la aplicación nativa. Los diálogos, el acceso a los medios y la exportación dependen de Tauri.

```bash
tauri dev
```

Para generar los instaladores, ejecuta `tauri build`. Tauri compila el cliente mediante `beforeBuildCommand` y deja los paquetes en `target/release/bundle/` para el destino nativo predeterminado.

## Android

La aplicación admite **Android 10 o posterior (API 29) en ARM64**. Usa el [motor Android](../crates/codecut-engine-android/) y puede exportar sin conexión. El APK incluye FFmpeg y FFprobe. La importación de YouTube está disponible en escritorio.

### Generar un APK con GitHub Actions

En [Android APK (ARM64)](https://github.com/Kokeeu/SiwoCut/actions/workflows/android-apk.yml), selecciona **Run workflow**, la rama y el valor de `build_mode`. Mantén activado `include_ffmpeg` para poder exportar.

- `debug` genera un APK firmado con la clave de depuración.
- `release` genera el paquete de distribución. Para firmarlo, configura los secretos de Android descritos en [Publicación](#publicación).

Cuando termine, descarga el artefacto `siwocut-android-arm64-debug` o `siwocut-android-arm64-release` y descomprime el ZIP.

### Preparar una compilación local

| Componente | Versión usada por el proyecto | Variable |
| --- | --- | --- |
| JDK | 17 | `JAVA_HOME` |
| Android SDK | Plataforma 35, Build Tools 35.0.0 y Platform Tools | `ANDROID_HOME` |
| Android NDK | 27.2.12479018 | `NDK_HOME` |

Con las herramientas de línea de comandos del SDK en la ruta de ejecución, instala el destino Rust y las dependencias de Android.

```bash
rustup target add aarch64-linux-android
sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools" "ndk;27.2.12479018"
```

Configura `NDK_HOME` para que apunte al NDK instalado. Por ejemplo, en Bash usa `export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"`. En PowerShell usa `$env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.2.12479018"`.

### Compilar FFmpeg para ARM64

La [compilación de Android](../.github/workflows/android-apk.yml) usa [build-ffmpeg-android.sh](../scripts/build-ffmpeg-android.sh). El script genera los ejecutables para API 29 con x264, FreeType, HarfBuzz, FFmpeg 7.1.1 y MediaCodec. En Ubuntu x64, con el SDK y el NDK ya configurados, ejecuta lo siguiente.

```bash
sudo apt-get install -y build-essential git curl tar xz-utils cmake meson ninja-build pkg-config nasm file
bash scripts/build-ffmpeg-android.sh
```

Comprueba que existen `libffmpeg.so` y `libffprobe.so` en `src-tauri/binaries/android/arm64-v8a/`. Si preparas el proyecto en Windows, puedes generar estos archivos en Linux y copiarlos a esa misma ruta. El manifiesto de escritorio incluido en el repositorio carece de entradas para Android.

### Iniciar Tauri y empaquetar

Cada vez que regeneres el proyecto Android, ejecuta ambos pasos en este orden.

```bash
tauri android init
node scripts/setup-android.mjs
```

[setup-android.mjs](../scripts/setup-android.mjs) instala el puente Kotlin, las reglas de red local y ProGuard, las fuentes y los ejecutables en `src-tauri/gen/android/`. El empaquetado usa `jniLibs/arm64-v8a` y permite que Android extraiga los ejecutables en `nativeLibraryDir`.

Para desarrollo, deja Vite en el puerto 5173 y conecta el dispositivo por ADB con depuración USB. Abre el editor con `tauri android dev --target aarch64`.

Para generar el APK de distribución, ejecuta lo siguiente.

```bash
tauri android build --apk --target aarch64
```

Busca la salida en `src-tauri/gen/android/app/build/outputs/apk/`. Si el archivo termina en `-unsigned.apk`, alinéalo con `zipalign` y fírmalo con `apksigner` antes de instalarlo. El [flujo de Android](../.github/workflows/android-apk.yml) muestra los pasos de firma y verificación. Para actualizar una instalación existente necesitas la misma clave.

## Verificación

Una vez instaladas las dependencias de escritorio y descargadas las herramientas multimedia, puedes comprobar el cliente y el workspace.

```bash
npm --prefix client run typecheck
cargo fmt --all -- --check
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

El [flujo de integración continua](../.github/workflows/ci.yml) comprueba TypeScript y Vite, el formato de Rust, Clippy en Windows y Linux y las bibliotecas de Android ARM64.

Para revisar el editor en un dispositivo físico, importa dos videos, divide un clip y añade texto, música e imagen. Amplía las pistas, cambia de clip y comprueba que los títulos mantienen su posición. Guarda, vuelve a abrir el proyecto y exporta a 1080p. En Android revisa el MP4 en `Movies/SiwoCut/`.

## Publicación

El [flujo multiplataforma](../.github/workflows/release.yml) admite ejecución manual y etiquetas `v*`. Reúne los instaladores de escritorio y el APK en GitHub Releases y genera `SHA256SUMS.txt`.

- Para firmar el APK en GitHub Actions, configura `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` en los secretos del repositorio. Mantén el almacén de claves y las contraseñas fuera de Git.
- El flujo de publicación usa `scripts/binaries.manifest.json`. Si falta ese archivo, busca el manifiesto en `CODECUT_BINARIES_MANIFEST_JSON`.
- Antes de etiquetar una versión estable, revisa la versión en [tauri.conf.json](../src-tauri/tauri.conf.json), los enlaces de descarga del [README](../README.md), el [historial](../CHANGELOG.md) y las notas de `release.yml`. La publicación automática exige que la etiqueta coincida con la condición explícita de ese flujo, que exista el APK firmado y que pasen las comprobaciones SHA-256. Para una etiqueta nueva fuera de esa condición, el flujo prepara un borrador.

SiwoCut se distribuye bajo [GPL-3.0-only](../LICENSE). Consulta la [decisión de distribución](adr/ADR-005-android-foss-offload-lan.md) y los [avisos de yt-dlp](https://github.com/yt-dlp/yt-dlp#licensing). Al distribuir los paquetes, conserva el texto de la licencia, los avisos de FFmpeg y x264 y el código fuente correspondiente.
