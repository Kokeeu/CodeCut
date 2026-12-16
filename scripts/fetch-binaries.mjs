#!/usr/bin/env node
// Descarga sidecars de Codecut a src-tauri/binaries/ verificando SHA-256.
//
// Sin manifiesto fijado el script falla a propósito: nunca escribe un binario
// sin hash verificado. El desarrollador fija `url` y `sha256` por plataforma
// desde la release oficial de cada proyecto antes de ejecutarlo.
//
// Uso:
//   node scripts/fetch-binaries.mjs --platform win32-x64
//   node scripts/fetch-binaries.mjs --platform darwin-arm64 --only yt-dlp,deno
//   node scripts/fetch-binaries.mjs --platform android-arm64 --only ffmpeg,ffprobe
//   CODECUT_BINARIES_MANIFEST=/ruta/manifest.json node scripts/fetch-binaries.mjs
//
// Formato del manifiesto (scripts/binaries.manifest.json):
// {
//   "win32-x64": {
//     "targetTriple": "x86_64-pc-windows-msvc",
//     "binaries": {
//       "ffmpeg":  { "url": "https://.../ffmpeg.exe",  "sha256": "<64 hex>" },
//       "ffprobe": { "url": "https://.../ffprobe.exe", "sha256": "<64 hex>" },
//       "yt-dlp":  { "url": "https://.../yt-dlp.exe",  "sha256": "<64 hex>" },
//       "deno":    { "url": "https://.../deno.exe",    "sha256": "<64 hex>" }
//     }
//   },
//   "android-arm64": {
//     "targetTriple": "aarch64-linux-android",
//     "binaries": {
//       "ffmpeg":  { "url": "https://.../ffmpeg-arm64",  "sha256": "<64 hex>" },
//       "ffprobe": { "url": "https://.../ffprobe-arm64", "sha256": "<64 hex>" }
//     }
//   }
// }

import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(rootDir, 'src-tauri', 'binaries');
const defaultManifestPath = path.join(rootDir, 'scripts', 'binaries.manifest.json');

const KNOWN_PLATFORMS = [
  'win32-x64',
  'win32-arm64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64',
  'linux-arm64',
  'android-arm64',
];

function hostPlatform() {
  return `${process.platform}-${process.arch}`;
}

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

function parseArgs(argv) {
  const args = { platform: hostPlatform(), only: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--platform') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--platform requiere un valor, por ejemplo --platform win32-x64.');
      }
      args.platform = value;
      i += 1;
    } else if (argv[i] === '--only') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--only requiere un valor, por ejemplo --only yt-dlp,deno.');
      }
      const names = value.split(',').map((name) => name.trim()).filter(Boolean);
      if (names.length === 0) {
        throw new Error('--only requiere al menos un nombre de binario.');
      }
      for (const name of names) assertSafeName(name, '--only');
      args.only = names;
      i += 1;
    } else {
      throw new Error(`Argumento desconocido: "${argv[i]}". Usa --platform <plataforma> [--only <lista>].`);
    }
  }
  return args;
}

function assertSafeName(value, label) {
  if (!SAFE_NAME.test(String(value || '')) || value === '.' || value === '..') {
    throw new Error(`${label}: valor no válido "${value}". Solo se permite [A-Za-z0-9._-].`);
  }
}

function assertSha256(value, label) {
  if (!/^[a-f0-9]{64}$/i.test(String(value || ''))) {
    throw new Error(`${label}: falta un sha256 fijado de 64 caracteres hex en el manifiesto.`);
  }
}

function outputDirFor(platformKey) {
  if (platformKey === 'android-arm64') {
    return path.join(outputDir, 'android', 'arm64-v8a');
  }
  return outputDir;
}

function sidecarFileName(name, targetTriple, platformKey) {
  if (platformKey === 'android-arm64') {
    return `lib${name}.so`;
  }
  const extension = platformKey.startsWith('win32') ? '.exe' : '';
  return `${name}-${targetTriple}${extension}`;
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Descarga fallida (${response.status}) para ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const { platform, only } = parseArgs(process.argv.slice(2));
  if (!KNOWN_PLATFORMS.includes(platform)) {
    throw new Error(`Plataforma no soportada: ${platform}. Usa una de: ${KNOWN_PLATFORMS.join(', ')}`);
  }
  const manifestPath = process.env.CODECUT_BINARIES_MANIFEST || defaultManifestPath;
  if (!existsSync(manifestPath)) {
    throw new Error(
      `No existe el manifiesto de binarios (${path.relative(rootDir, manifestPath)}). ` +
      'Crea ese archivo con url y sha256 oficiales por plataforma; sin hash no se escribe ningún binario.',
    );
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const entry = manifest[platform];
  if (!entry || !entry.targetTriple || !entry.binaries) {
    throw new Error(`El manifiesto no define "${platform}" con targetTriple y binaries.`);
  }
  assertSafeName(entry.targetTriple, `${platform}/targetTriple`);
  const names = only || Object.keys(entry.binaries);
  const platformOutputDir = outputDirFor(platform);
  await mkdir(platformOutputDir, { recursive: true });

  for (const name of names) {
    assertSafeName(name, `${platform}/binaries`);
    const spec = entry.binaries[name];
    if (!spec) throw new Error(`${platform}/${name}: entrada ausente en el manifiesto.`);
    assertSha256(spec.sha256, `${platform}/${name}`);
    if (!spec.url || !String(spec.url).startsWith('https://')) {
      throw new Error(`${platform}/${name}: la url del manifiesto debe empezar por https://.`);
    }

    const bytes = await download(spec.url);
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual.toLowerCase() !== String(spec.sha256).toLowerCase()) {
      throw new Error(`${platform}/${name}: SHA-256 no coincide (esperado ${spec.sha256}, obtenido ${actual}).`);
    }
    const fileName = sidecarFileName(name, entry.targetTriple, platform);
    assertSafeName(fileName, `${platform}/${name}`);
    const targetPath = path.join(platformOutputDir, fileName);
    if (!path.resolve(targetPath).startsWith(path.resolve(platformOutputDir) + path.sep)) {
      throw new Error(`${platform}/${name}: la ruta de salida sale de src-tauri/binaries/.`);
    }
    const tempPath = `${targetPath}.tmp`;
    try {
      await writeFile(tempPath, bytes);
      if (!platform.startsWith('win32')) await chmod(tempPath, 0o755);
      await rename(tempPath, targetPath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
    console.log(`ok ${path.relative(outputDir, targetPath)} (${bytes.length} bytes, sha256 verificado)`);
  }
}

main().catch(async (error) => {
  console.error(`[fetch-binaries] ${error.message}`);
  process.exitCode = 1;
});
