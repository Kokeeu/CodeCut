#!/usr/bin/env bash
# Compila libffmpeg.so y libffprobe.so (ejecutables PIE ARM64 para Android API 29+)
# desde fuentes oficiales con x264, FreeType, HarfBuzz (drawtext) y MediaCodec (JNI/NDK).
#
# Salida:
#   src-tauri/binaries/android/arm64-v8a/libffmpeg.so
#   src-tauri/binaries/android/arm64-v8a/libffprobe.so
#
# Variables opcionales:
#   NDK_HOME / ANDROID_NDK_HOME / ANDROID_NDK_LATEST_HOME
#   ANDROID_API_LEVEL (default: 29)
#   FFMPEG_ANDROID_WORK_DIR (default: /tmp/codecut-ffmpeg-android-build)
#   KEEP_BUILD_DIR=1 para conservar el directorio temporal de compilación

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

X264_COMMIT="b35605ace3ddf7c1a5d67a2eb553f034aef41d55"
FREETYPE_VERSION="2.13.3"
FREETYPE_SHA256="0550350666d427c74daeb85d5ac7bb353acba5f76956395995311a9c6f063289"
HARFBUZZ_VERSION="10.2.0"
HARFBUZZ_SHA256="620e3468faec2ea8685d32c46a58469b850ef63040b3565cde05959825b48227"
FFMPEG_VERSION="7.1.1"
FFMPEG_SHA256="733984395e0dbbe5c046abda2dc49a5544e7e0e1e2366bba849222ae9e3a03b1"
API_LEVEL="${ANDROID_API_LEVEL:-29}"

NDK_ROOT="${NDK_HOME:-${ANDROID_NDK_HOME:-${ANDROID_NDK_LATEST_HOME:-}}}"
if [ -z "$NDK_ROOT" ] || [ ! -d "$NDK_ROOT" ]; then
  echo "[build-ffmpeg-android] Error: define NDK_HOME o ANDROID_NDK_HOME apuntando al Android NDK." >&2
  exit 1
fi

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) HOST_TAG="linux-x86_64" ;;
  Darwin-*) HOST_TAG="darwin-x86_64" ;;
  *)
    echo "[build-ffmpeg-android] Host no soportado para compilación cruzada: $(uname -s)-$(uname -m)" >&2
    exit 1
    ;;
esac

TOOLCHAIN="$NDK_ROOT/toolchains/llvm/prebuilt/$HOST_TAG"
SYSROOT="$TOOLCHAIN/sysroot"
CC="$TOOLCHAIN/bin/aarch64-linux-android${API_LEVEL}-clang"
CXX="$TOOLCHAIN/bin/aarch64-linux-android${API_LEVEL}-clang++"
AR="$TOOLCHAIN/bin/llvm-ar"
RANLIB="$TOOLCHAIN/bin/llvm-ranlib"
STRIP="$TOOLCHAIN/bin/llvm-strip"
NM="$TOOLCHAIN/bin/llvm-nm"

for tool_path in "$CC" "$CXX" "$AR" "$RANLIB" "$STRIP" "$NM"; do
  if [ ! -x "$tool_path" ]; then
    echo "[build-ffmpeg-android] No se encontró herramienta NDK: $tool_path" >&2
    exit 1
  fi
done

for host_cmd in curl git tar cmake meson ninja make pkg-config; do
  if ! command -v "$host_cmd" >/dev/null 2>&1; then
    echo "[build-ffmpeg-android] Falta herramienta del sistema: $host_cmd" >&2
    exit 1
  fi
done

NPROC="$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)"
if [ -n "${FFMPEG_ANDROID_WORK_DIR:-}" ]; then
  WORK_DIR="$FFMPEG_ANDROID_WORK_DIR"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
else
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/codecut-ffmpeg-android-build.XXXXXX")"
fi
SRC_DIR="$WORK_DIR/src"
PREFIX="$WORK_DIR/prefix"
STAGE_OUT_DIR="$WORK_DIR/out"
OUT_DIR="$REPO_ROOT/src-tauri/binaries/android/arm64-v8a"

cleanup() {
  if [ "${KEEP_BUILD_DIR:-0}" != "1" ]; then
    rm -rf "$WORK_DIR"
  fi
}
trap cleanup EXIT

mkdir -p "$SRC_DIR" "$PREFIX/lib/pkgconfig" "$STAGE_OUT_DIR"

export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
unset PKG_CONFIG_PATH PKG_CONFIG_SYSROOT_DIR

verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual=""
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "[build-ffmpeg-android] Error: falta sha256sum o shasum para verificar descargas." >&2
    return 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "[build-ffmpeg-android] SHA-256 inválido para $(basename "$file"): esperado $expected, obtenido $actual" >&2
    return 1
  fi
}

download_file() {
  local dest="$1"
  local expected_sha256="$2"
  local primary_url="$3"
  local fallback_url="${4:-}"
  if curl -fsSL --retry 3 --retry-delay 3 -o "$dest" "$primary_url" && verify_sha256 "$dest" "$expected_sha256"; then
    return 0
  fi
  rm -f "$dest"
  if [ -n "$fallback_url" ]; then
    echo "[build-ffmpeg-android] Reintentando descarga desde espejo: $fallback_url"
    curl -fsSL --retry 3 --retry-delay 3 -o "$dest" "$fallback_url"
    verify_sha256 "$dest" "$expected_sha256"
  else
    return 1
  fi
}

fetch_x264_commit() {
  local dest="$1"
  local url="$2"
  rm -rf "$dest"
  mkdir -p "$dest"
  if git -C "$dest" init -q && git -C "$dest" fetch --depth 1 "$url" "$X264_COMMIT" && git -C "$dest" checkout -q FETCH_HEAD; then
    [ "$(git -C "$dest" rev-parse HEAD)" = "$X264_COMMIT" ] && return 0
  fi
  rm -rf "$dest"
  git clone --no-checkout "$url" "$dest"
  git -C "$dest" checkout -q "$X264_COMMIT"
  [ "$(git -C "$dest" rev-parse HEAD)" = "$X264_COMMIT" ]
}

echo "==> [1/4] Compilando x264 estático @ ${X264_COMMIT:0:12} (aarch64-linux-android${API_LEVEL})"
if ! fetch_x264_commit "$SRC_DIR/x264" "https://code.videolan.org/videolan/x264.git"; then
  echo "[build-ffmpeg-android] Clonando x264 desde espejo GitHub..."
  fetch_x264_commit "$SRC_DIR/x264" "https://github.com/mirror/x264.git"
fi
pushd "$SRC_DIR/x264" >/dev/null
if ! CC="$CC" AS="$CC" AR="$AR" RANLIB="$RANLIB" STRIP="$STRIP" \
  ./configure \
    --prefix="$PREFIX" \
    --host=aarch64-linux-android \
    --cross-prefix="$TOOLCHAIN/bin/llvm-" \
    --enable-static \
    --enable-pic \
    --disable-cli \
    --disable-opencl \
    --sysroot="$SYSROOT" \
    --extra-cflags="-fPIC -O3 -D__ANDROID_API__=${API_LEVEL}"; then
  echo "[build-ffmpeg-android] Falló ./configure de x264. Últimas líneas de config.log:" >&2
  tail -n 60 config.log >&2 || true
  exit 1
fi
make -j"$NPROC"
make install
popd >/dev/null
pkg-config --static --cflags --libs x264

echo "==> [2/4] Compilando FreeType ${FREETYPE_VERSION} estático"
download_file \
  "$SRC_DIR/freetype-${FREETYPE_VERSION}.tar.xz" \
  "$FREETYPE_SHA256" \
  "https://download.savannah.gnu.org/releases/freetype/freetype-${FREETYPE_VERSION}.tar.xz" \
  "https://sourceforge.net/projects/freetype/files/freetype2/${FREETYPE_VERSION}/freetype-${FREETYPE_VERSION}.tar.xz/download"
tar -xf "$SRC_DIR/freetype-${FREETYPE_VERSION}.tar.xz" -C "$SRC_DIR"
cmake -S "$SRC_DIR/freetype-${FREETYPE_VERSION}" -B "$WORK_DIR/build-freetype" -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE="$NDK_ROOT/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a \
  -DANDROID_PLATFORM="android-${API_LEVEL}" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$PREFIX" \
  -DCMAKE_INSTALL_LIBDIR=lib \
  -DBUILD_SHARED_LIBS=OFF \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
  -DFT_DISABLE_ZLIB=ON \
  -DFT_DISABLE_BZIP2=ON \
  -DFT_DISABLE_PNG=ON \
  -DFT_DISABLE_BROTLI=ON \
  -DFT_DISABLE_HARFBUZZ=ON
cmake --build "$WORK_DIR/build-freetype" -j"$NPROC"
cmake --install "$WORK_DIR/build-freetype"
pkg-config --static --cflags --libs freetype2

echo "==> [3/4] Compilando HarfBuzz ${HARFBUZZ_VERSION} estático"
download_file \
  "$SRC_DIR/harfbuzz-${HARFBUZZ_VERSION}.tar.xz" \
  "$HARFBUZZ_SHA256" \
  "https://github.com/harfbuzz/harfbuzz/releases/download/${HARFBUZZ_VERSION}/harfbuzz-${HARFBUZZ_VERSION}.tar.xz"
tar -xf "$SRC_DIR/harfbuzz-${HARFBUZZ_VERSION}.tar.xz" -C "$SRC_DIR"

PKG_CONFIG_BIN="$(command -v pkg-config)"
cat > "$WORK_DIR/meson-android-arm64.ini" <<EOF
[binaries]
c = '${CC}'
cpp = '${CXX}'
ar = '${AR}'
strip = '${STRIP}'
pkg-config = '${PKG_CONFIG_BIN}'

[built-in options]
c_args = ['-fPIC', '-O3', '-D__ANDROID_API__=${API_LEVEL}']
cpp_args = ['-fPIC', '-O3', '-D__ANDROID_API__=${API_LEVEL}']
c_link_args = ['-Wl,-z,max-page-size=16384']
cpp_link_args = ['-Wl,-z,max-page-size=16384']

[host_machine]
system = 'android'
cpu_family = 'aarch64'
cpu = 'armv8-a'
endian = 'little'
EOF

meson setup "$WORK_DIR/build-harfbuzz" "$SRC_DIR/harfbuzz-${HARFBUZZ_VERSION}" \
  --cross-file "$WORK_DIR/meson-android-arm64.ini" \
  --prefix="$PREFIX" \
  --libdir=lib \
  --buildtype=release \
  -Ddefault_library=static \
  -Dfreetype=enabled \
  -Dglib=disabled \
  -Dgobject=disabled \
  -Dcairo=disabled \
  -Dicu=disabled \
  -Dgraphite2=disabled \
  -Dtests=disabled \
  -Ddocs=disabled \
  -Dbenchmark=disabled \
  -Dutilities=disabled
meson compile -C "$WORK_DIR/build-harfbuzz" -j "$NPROC"
meson install -C "$WORK_DIR/build-harfbuzz"
pkg-config --static --cflags --libs harfbuzz

echo "==> [4/4] Compilando FFmpeg ${FFMPEG_VERSION} (libffmpeg.so + libffprobe.so)"
download_file \
  "$SRC_DIR/ffmpeg-${FFMPEG_VERSION}.tar.xz" \
  "$FFMPEG_SHA256" \
  "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz"
tar -xf "$SRC_DIR/ffmpeg-${FFMPEG_VERSION}.tar.xz" -C "$SRC_DIR"

pushd "$SRC_DIR/ffmpeg-${FFMPEG_VERSION}" >/dev/null
if ! ./configure \
  --prefix="$PREFIX" \
  --target-os=android \
  --arch=aarch64 \
  --cpu=armv8-a \
  --enable-cross-compile \
  --cc="$CC" \
  --cxx="$CXX" \
  --ar="$AR" \
  --ranlib="$RANLIB" \
  --strip="$STRIP" \
  --nm="$NM" \
  --sysroot="$SYSROOT" \
  --enable-static \
  --disable-shared \
  --enable-pic \
  --enable-gpl \
  --enable-version3 \
  --enable-libx264 \
  --enable-libfreetype \
  --enable-libharfbuzz \
  --enable-jni \
  --enable-mediacodec \
  --enable-encoder=h264_mediacodec \
  --enable-decoder=h264_mediacodec \
  --enable-decoder=hevc_mediacodec \
  --enable-filter=drawtext \
  --disable-doc \
  --disable-ffplay \
  --disable-debug \
  --disable-avdevice \
  --disable-symver \
  --pkg-config="$PKG_CONFIG_BIN" \
  --pkg-config-flags="--static" \
  --extra-cflags="-I$PREFIX/include -fPIC -O3 -D__ANDROID_API__=${API_LEVEL}" \
  --extra-cxxflags="-I$PREFIX/include -fPIC -O3 -D__ANDROID_API__=${API_LEVEL}" \
  --extra-ldflags="-L$PREFIX/lib -Wl,-z,max-page-size=16384" \
  --extra-libs="-lc++_static -lc++abi -lm -lz -ldl"; then
  echo "[build-ffmpeg-android] Falló ./configure de FFmpeg. Últimas líneas de ffbuild/config.log:" >&2
  tail -n 80 ffbuild/config.log >&2 || true
  exit 1
fi

for required_flag in \
  "CONFIG_DRAWTEXT_FILTER 1" \
  "CONFIG_LIBX264_ENCODER 1" \
  "CONFIG_H264_MEDIACODEC_ENCODER 1" \
  "CONFIG_PNG_DECODER 1" \
  "CONFIG_AAC_ENCODER 1" \
  "CONFIG_XFADE_FILTER 1" \
  "CONFIG_GBLUR_FILTER 1"; do
  if ! grep -q "$required_flag" config_components.h config.h; then
    echo "[build-ffmpeg-android] Error: falta capacidad requerida en FFmpeg: $required_flag" >&2
    exit 1
  fi
done

make -j"$NPROC" ffmpeg ffprobe

cp ffmpeg "$STAGE_OUT_DIR/libffmpeg.so"
cp ffprobe "$STAGE_OUT_DIR/libffprobe.so"
"$STRIP" "$STAGE_OUT_DIR/libffmpeg.so" "$STAGE_OUT_DIR/libffprobe.so"
chmod 0755 "$STAGE_OUT_DIR/libffmpeg.so" "$STAGE_OUT_DIR/libffprobe.so"
popd >/dev/null

# Publicar en OUT_DIR solo cuando ambos binarios estén completos y stripped.
mkdir -p "$OUT_DIR"
mv -f "$STAGE_OUT_DIR/libffmpeg.so" "$OUT_DIR/libffmpeg.so"
mv -f "$STAGE_OUT_DIR/libffprobe.so" "$OUT_DIR/libffprobe.so"

echo "==> Binarios ARM64 listos:"
ls -lh "$OUT_DIR/libffmpeg.so" "$OUT_DIR/libffprobe.so"
if command -v file >/dev/null 2>&1; then
  file "$OUT_DIR/libffmpeg.so" "$OUT_DIR/libffprobe.so"
fi
