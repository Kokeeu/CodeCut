# Compilación multiplataforma — Codecut 9:16

Guía reproducible para preparar el toolchain, descargar sidecars verificados por SHA-256 y compilar Codecut 9:16 en **Windows**, **macOS**, **Linux** y **Android (ARM64, uso personal / FOSS bajo GPLv3)**.

---

## 1. Requisitos comunes

- **Rust:** `1.82` o superior vía `rustup` (`rust-version = "1.82"` en `Cargo.toml`).
- **Node.js:** `20 LTS` o superior (`npm` para `client/` y scripts en `scripts/`).
- **Tauri CLI v2:** `cargo install tauri-cli --version "^2"` o `npx @tauri-apps/cli`.
- **Dependencias del cliente:**
  ```bash
  npm --prefix client ci
  ```

---

## 2. Escritorio (Windows, macOS y Linux)

### Windows (x64 / ARM64)
- **Compilador C++:** Visual Studio Build Tools 2022 con carga de trabajo *«Desarrollo para el escritorio con C++»* y Windows 10/11 SDK.
- **WebView2 Runtime** (preinstalado en Windows 11).
- **Target Rust:** `x86_64-pc-windows-msvc` (o `aarch64-pc-windows-msvc`).
- **Encoders GPU:** `h264_nvenc` (NVIDIA), `h264_qsv` (Intel), `h264_amf` (AMD) con fallback automático a `libx264`.

### macOS (Apple Silicon / Intel)
- **Xcode Command Line Tools:** `xcode-select --install`.
- **Targets Rust:** `aarch64-apple-darwin` y/o `x86_64-apple-darwin`.
- **Encoder GPU:** `h264_videotoolbox` con fallback automático a `libx264`.

### Linux (x64 / ARM64)
- **Paquetes del sistema (Debian/Ubuntu):**
  ```bash
  sudo apt-get update
  sudo apt-get install -y \
    libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
    gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav
  ```
  > Los plugins de GStreamer (`good`, `bad`, `libav`) son necesarios para que WebKitGTK decodifique MP4/H.264/AAC en `<video>`.

### Sidecars de escritorio (sin commitear binarios)
1. El repositorio incluye `scripts/binaries.manifest.json` con URLs `https://` inmutables y hashes `sha256` verificados para `win32-x64`, `darwin-arm64` y `linux-x64` (`ffmpeg`, `ffprobe`, `yt-dlp` y `deno`; soporta binarios directos y extracción verificada desde `archive: "zip" | "tar.xz"` + `entry`).
2. Descarga y verifica los binarios en `src-tauri/binaries/` (ignorado por `.gitignore`):
   ```bash
   node scripts/fetch-binaries.mjs --platform win32-x64
   # o darwin-arm64 / darwin-x64 / linux-x64 / linux-arm64
   ```
3. Desarrollo / compilación:
   ```bash
   cargo tauri dev
   cargo tauri build
   ```

---

## 3. Android (ARM64, uso personal / código libre FOSS)

Codecut para Android compila sobre **Tauri v2**, **API 29+ (Android 10+)** y el motor [`crates/codecut-engine-android`](../crates/codecut-engine-android/). Renderiza 100 % offline con `h264_mediacodec` y fallback automático a `libx264` en perfil móvil (`veryfast`/`faster`, máximo 4 hilos para evitar sobrecalentamiento).

### 3.1 Requisitos SDK / NDK / JDK

| Componente | Versión recomendada | Variable de entorno |
|---|---|---|
| **JDK** | OpenJDK 17 (Temurin / JetBrains Runtime de Android Studio) | `JAVA_HOME` |
| **Android SDK** | Command-line Tools + `platforms;android-35` + `build-tools;35.0.0` + `platform-tools` | `ANDROID_HOME` |
| **Android NDK** | `ndk;27.2.12479018` (o r26d+) | `NDK_HOME` (`$ANDROID_HOME/ndk/<versión>`) |
| **Rust target** | `aarch64-linux-android` | Instalado con `rustup` |

Instalación del target Rust y componentes Android:
```bash
rustup target add aarch64-linux-android

# Con sdkmanager del Android SDK:
sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools" "ndk;27.2.12479018"
```

Variables de entorno de ejemplo en PowerShell (Windows):
```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.2.12479018"
```

### 3.2 Binarios `ffmpeg` y `ffprobe` ARM64 (`jniLibs`)

En Android API 29+ (SELinux W^X), los ejecutables lanzados por la app deben vivir dentro de `applicationInfo.nativeLibraryDir` con nombre `lib*.so`. Codecut empaqueta los ejecutables ARM64 en `jniLibs/arm64-v8a/libffmpeg.so` y `libffprobe.so` con `android:extractNativeLibs="true"` y `packaging.jniLibs.useLegacyPackaging = true`.

Requisitos de la compilación de `ffmpeg` ARM64 (GPLv3):
- Compilado para `aarch64-linux-android` (API 29+) con:
  - `--enable-gpl --enable-libx264 --enable-jni --enable-mediacodec` (habilita `h264_mediacodec` + fallback `libx264`)
  - `--enable-libfreetype --enable-libharfbuzz --enable-filter=drawtext` (para textos `typewriter`/`karaoke` con las 17 fuentes TTF empaquetadas)
  - Filtros estándar (`scale`, `crop`, `gblur`, `eq`, `overlay`, `alphamerge`, `xfade`, `acrossfade`, `atempo`, `drawbox`).
  - Binario estático o acompañado de sus `.so` en `jniLibs/arm64-v8a/` (`process.rs` antepone `nativeLibraryDir` a `LD_LIBRARY_PATH`).

Añade la entrada `android-arm64` en `scripts/binaries.manifest.json`:
```json
{
  "android-arm64": {
    "targetTriple": "aarch64-linux-android",
    "binaries": {
      "ffmpeg": {
        "url": "https://.../ffmpeg-android-arm64",
        "sha256": "<64-caracteres-hex>"
      },
      "ffprobe": {
        "url": "https://.../ffprobe-android-arm64",
        "sha256": "<64-caracteres-hex>"
      }
    }
  }
}
```

Descarga verificada (escribe en `src-tauri/binaries/android/arm64-v8a/libffmpeg.so` y `libffprobe.so`):
```bash
node scripts/fetch-binaries.mjs --platform android-arm64 --only ffmpeg,ffprobe
```

### 3.3 Inicializar el target Android y aplicar el puente nativo

`src-tauri/gen/` está ignorado en Git. Cada vez que inicialices o regeneres el proyecto Android:

```bash
# 1. Genera src-tauri/gen/android/ (fusiona automáticamente src-tauri/tauri.android.conf.json)
cargo tauri android init

# 2. Instala CodecutAndroidPlugin.kt (SAF + MediaStore + extracción de fuentes TTF),
#    network_security_config.xml (HTTP solo en 127.0.0.1/localhost), reglas ProGuard,
#    extractNativeLibs="true", useLegacyPackaging = true y copia libffmpeg.so / libffprobe.so
node scripts/setup-android.mjs
```

### 3.4 Ejecutar y generar APK ARM64

```bash
# Desarrollo en dispositivo físico conectado por ADB (depuración USB):
cargo tauri android dev --target aarch64

# Compilar APK release ARM64 (sin pasar por Play Store):
cargo tauri android build --apk --target aarch64
```

El APK generado queda en `src-tauri/gen/android/app/build/outputs/apk/universal/release/` (o `arm64/`). Para instalar en el dispositivo:
```bash
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
```
*(Firma el APK con `apksigner` y tu keystore personal antes de instalar en producción.)*

### 3.5 Compilar el APK en la nube con GitHub Actions (sin instalar Android SDK en local)

El repositorio incluye el workflow [`.github/workflows/android-apk.yml`](../.github/workflows/android-apk.yml) y el script [`scripts/build-ffmpeg-android.sh`](../scripts/build-ffmpeg-android.sh) para compilar el APK ARM64 completo en `ubuntu-latest`:

1. Sube tus cambios a GitHub (`git push`).
2. Abre en GitHub la pestaña **Actions → Android APK (ARM64) → Run workflow** y selecciona tu rama.
   - `build_mode`:
     - `debug` *(recomendado para probar rápido)*: genera `codecut-android-arm64-debug.apk` ya firmado con la clave debug de Android, listo para instalar directamente en tu teléfono.
     - `release`: genera APK release; si configuras los Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` lo alinea y firma automáticamente con `apksigner`.
   - `include_ffmpeg`: activado por defecto (`true`). Compila desde fuentes oficiales `x264`, `FreeType 2.13.3`, `HarfBuzz 10.2.0` y `FFmpeg 7.1.1` para `aarch64-linux-android29` y los cachea en GitHub Actions para que las siguientes compilaciones solo tarden unos minutos.
3. Cuando termine el job, descarga el **Artifact** `codecut-android-arm64-debug` (o `release`), descomprime el `.zip`, pasa el `.apk` a tu teléfono Android e instálalo (habilitando *«Instalar apps desconocidas»* para tu gestor de archivos).

### 3.6 Notas de arquitectura Android

- **Fuentes TTF:** `CodecutAndroidPlugin.prepareRuntime()` extrae las 17 fuentes TTF del APK hacia `filesDir/fonts/` al arrancar para que `libffmpeg.so` pueda leerlas con `fontfile=` (respaldo del sistema: `/system/fonts/Roboto-Bold.ttf`).
- **Galería (SAF `content://`):** `pick_native_media` abre `ACTION_OPEN_DOCUMENT` con `FLAG_GRANT_PERSISTABLE_URI_PERMISSION`; los videos elegidos se leen de forma estrictamente solo lectura vía `ContentResolver` y se almacenan en caché confinada (`cacheDir/codecut-saf-cache/`, tope 2 GB con evicción LRU que protege medios activos en `MediaRegistry` y copias `.tmp` en curso). Los originales de la galería nunca se modifican ni borran.
- **Overlays PNG en Android WebView:** como el WebView Android de Tauri v2 envía `postMessage` JSON en lugar de cuerpo binario crudo, `tauriAdapter.ts` transfiere cada PNG como `{ stagingId, kind, index, dataBase64 }` y `upload_export_overlay` valida sesión, cuota total (256 MB) y firma PNG antes de decodificar y escribir en `ManagedTempDir`.
- **Exportación (`Movies/Codecut/`):** `save_export` guarda el MP4 final mediante `MediaStore.Video.Media` (`RELATIVE_PATH = Movies/Codecut`, `IS_PENDING = 1 → 0`), visible inmediatamente en la galería del dispositivo, y elimina `ManagedTempDir` al concluir.
- **YouTube en Android:** desactivado por diseño (`capabilities.youtubeEnabled = false`; `yt-dlp` no se empaqueta en el APK).

---

## 4. CI/CD y releases multiplataforma (GitHub Actions)

- **CI continuo ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)):** corre en `push` a `main`/`master` y en `pull_request`:
  - `client`: `npm --prefix client ci`, `npm --prefix client run typecheck` (`strict: true`, `allowJs: false`) y `npm --prefix client run build`.
  - `rust-fmt`: `cargo fmt --all -- --check`.
  - `rust-clippy`: `cargo clippy --workspace --all-targets -- -D warnings` en `ubuntu-22.04` y `windows-latest` (generando stubs vacíos de `src-tauri/binaries/*` y `client/dist/` para `tauri_build`).
  - `rust-android-clippy`: `cargo clippy` de las librerías Android (`codecut-core`, `codecut-engine-android`, `codecut-media-server`) para `aarch64-linux-android`.
- **Releases multiplataforma ([`.github/workflows/release.yml`](../.github/workflows/release.yml)):** se dispara en tags `v*` o manualmente con `workflow_dispatch`:
  - Matriz: `windows-latest` (`win32-x64`, `.msi`/`.exe`), `macos-latest` (`darwin-arm64`, `.dmg`), `ubuntu-22.04` (`linux-x64`, `.AppImage`/`.deb`/`.rpm`) y `android-arm64` (APK con FFmpeg 7.1.1 + MediaCodec).
  - **Sidecars desktop en CI:** utiliza directamente `scripts/binaries.manifest.json` del repositorio (o el Secret opcional `CODECUT_BINARIES_MANIFEST_JSON` si se sustituye). Sin hashes fijados el job falla a propósito.
  - **Firma Android en CI:** opcionalmente define `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` en Secrets.
  - **Publicación:** consolida `SHA256SUMS.txt` y crea o actualiza un borrador en GitHub Releases con los avisos GPLv3.

---

## 5. Licencia y distribución (GPLv3)

Según [ADR-005](adr/ADR-005-android-foss-offload-lan.md), Codecut se distribuye bajo **GPL-3.0-only** para compatibilidad con compilaciones GPL de `ffmpeg` + `libx264`. Al publicar instaladores o APKs, incluye el texto de GPLv3, los avisos de copyright de FFmpeg/x264 y el código fuente correspondiente.
