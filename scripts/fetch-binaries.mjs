#!/usr/bin/env node
// Descarga sidecars de Codecut a src-tauri/binaries/ verificando SHA-256.
//
// Sin manifiesto fijado el script falla a propósito: nunca escribe un binario
// sin hash verificado. El manifiesto fija `url` y `sha256` por plataforma
// desde la release oficial de cada proyecto (opcionalmente con `archive`:
// "zip" | "tar.xz" y `entry` relativo dentro del archivo).
//
// Uso:
//   node scripts/fetch-binaries.mjs --platform win32-x64
//   node scripts/fetch-binaries.mjs --platform darwin-arm64 --only yt-dlp,deno
//   node scripts/fetch-binaries.mjs --platform android-arm64 --only ffmpeg,ffprobe
//   CODECUT_BINARIES_MANIFEST=/ruta/manifest.json node scripts/fetch-binaries.mjs

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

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

const SUPPORTED_ARCHIVES = new Set(['zip', 'tar.xz']);
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;
const SAFE_ENTRY_SEGMENT = /^[A-Za-z0-9._+-]+$/;

function hostPlatform() {
  return `${process.platform}-${process.arch}`;
}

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

function validateArchiveSpec(spec, label) {
  const archive = spec.archive ?? null;
  const entry = spec.entry ?? null;
  if (archive === null) {
    if (entry !== null) {
      throw new Error(`${label}: "entry" requiere definir "archive" ("zip" o "tar.xz").`);
    }
    return null;
  }
  if (!SUPPORTED_ARCHIVES.has(archive)) {
    throw new Error(`${label}: formato de archivo no soportado "${archive}". Usa "zip" o "tar.xz".`);
  }
  if (typeof entry !== 'string' || entry.length === 0) {
    throw new Error(`${label}: "archive": "${archive}" requiere una ruta relativa en "entry".`);
  }
  if (entry.includes('\0') || entry.includes('\\') || entry.startsWith('/') || !/^[A-Za-z0-9]/.test(entry)) {
    throw new Error(`${label}: ruta de entrada no válida "${entry}".`);
  }
  const segments = entry.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || !SAFE_ENTRY_SEGMENT.test(segment)) {
      throw new Error(`${label}: segmento no válido "${segment}" en "entry" ("${entry}").`);
    }
  }
  return { archive, entry };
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

let crc32Table = null;

function getCrc32Table() {
  if (crc32Table) return crc32Table;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  crc32Table = table;
  return table;
}

function crc32(buffer) {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function extractFromZip(zipBuffer, entryName, label) {
  const minEocdPos = Math.max(0, zipBuffer.length - 65557);
  let eocdPos = -1;
  for (let pos = zipBuffer.length - 22; pos >= minEocdPos; pos -= 1) {
    if (
      zipBuffer.readUInt32LE(pos) === 0x06054b50 &&
      zipBuffer.readUInt16LE(pos + 20) === zipBuffer.length - (pos + 22)
    ) {
      eocdPos = pos;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error(`${label}: archivo ZIP corrupto o sin End of Central Directory.`);
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdPos + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdPos + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdPos + 16);
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error(`${label}: ZIP64 no está soportado.`);
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new Error(`${label}: Central Directory fuera de los límites del ZIP.`);
  }

  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (pos + 46 > cdOffset + cdSize || zipBuffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`${label}: cabecera Central Directory inválida en el ZIP.`);
    }
    const flags = zipBuffer.readUInt16LE(pos + 8);
    const method = zipBuffer.readUInt16LE(pos + 10);
    const expectedCrc = zipBuffer.readUInt32LE(pos + 16);
    const compSize = zipBuffer.readUInt32LE(pos + 20);
    const uncompSize = zipBuffer.readUInt32LE(pos + 24);
    const nameLen = zipBuffer.readUInt16LE(pos + 28);
    const extraLen = zipBuffer.readUInt16LE(pos + 30);
    const commentLen = zipBuffer.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(pos + 42);
    const name = zipBuffer.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (name !== entryName) continue;

    if ((flags & 0x1) !== 0) {
      throw new Error(`${label}: la entrada "${entryName}" está cifrada.`);
    }
    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`${label}: cabecera local ZIP inválida para "${entryName}".`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuffer.length) {
      throw new Error(`${label}: datos comprimidos truncados para "${entryName}".`);
    }

    const compressed = zipBuffer.subarray(dataStart, dataEnd);
    let extracted;
    if (method === 0) {
      extracted = Buffer.from(compressed);
    } else if (method === 8) {
      extracted = inflateRawSync(compressed);
    } else {
      throw new Error(`${label}: método de compresión ZIP no soportado (${method}) para "${entryName}".`);
    }

    if (extracted.length !== uncompSize) {
      throw new Error(
        `${label}: tamaño descomprimido inválido para "${entryName}" (esperado ${uncompSize}, obtenido ${extracted.length}).`,
      );
    }
    const actualCrc = crc32(extracted);
    if (actualCrc !== expectedCrc) {
      throw new Error(
        `${label}: CRC-32 no coincide para "${entryName}" (esperado ${expectedCrc.toString(16)}, obtenido ${actualCrc.toString(16)}).`,
      );
    }
    return extracted;
  }

  throw new Error(`${label}: no se encontró "${entryName}" dentro del ZIP.`);
}

async function extractFromTarXz(archiveBuffer, entryName, label) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'codecut-fetch-'));
  const archiveFile = path.join(workDir, 'archive.tar.xz');
  try {
    await writeFile(archiveFile, archiveBuffer);
    return await new Promise((resolve, reject) => {
      const child = spawn('tar', ['-xJf', archiveFile, '-O', entryName], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const stdoutChunks = [];
      const stderrChunks = [];
      child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
      child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
      child.on('error', (error) => {
        reject(new Error(`${label}: no se pudo ejecutar tar para extraer "${entryName}": ${error.message}`));
      });
      child.on('close', (code) => {
        const output = Buffer.concat(stdoutChunks);
        const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
        if (code !== 0 || output.length === 0) {
          reject(
            new Error(
              `${label}: tar falló al extraer "${entryName}" (código ${code ?? 'desconocido'})${stderr ? `: ${stderr}` : ''}.`,
            ),
          );
          return;
        }
        resolve(output);
      });
    });
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function download(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'codecut-fetch-binaries' },
  });
  if (!response.ok) {
    throw new Error(`Descarga fallida (${response.status}) para ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function downloadVerified(url, expectedSha256, label, cache) {
  const expectedLower = String(expectedSha256).toLowerCase();
  const cached = cache.get(url);
  if (cached) {
    if (cached.sha256 !== expectedLower) {
      throw new Error(
        `${label}: SHA-256 inconsistente para la misma URL en caché (esperado ${expectedSha256}, obtenido ${cached.sha256}).`,
      );
    }
    return cached.bytes;
  }
  const bytes = await download(url);
  const actual = createHash('sha256').update(bytes).digest('hex').toLowerCase();
  if (actual !== expectedLower) {
    throw new Error(`${label}: SHA-256 no coincide (esperado ${expectedSha256}, obtenido ${actual}).`);
  }
  cache.set(url, { sha256: actual, bytes });
  return bytes;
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

  const downloadCache = new Map();

  for (const name of names) {
    assertSafeName(name, `${platform}/binaries`);
    const label = `${platform}/${name}`;
    const spec = entry.binaries[name];
    if (!spec) throw new Error(`${label}: entrada ausente en el manifiesto.`);
    assertSha256(spec.sha256, label);
    if (!spec.url || !String(spec.url).startsWith('https://')) {
      throw new Error(`${label}: la url del manifiesto debe empezar por https://.`);
    }
    const archiveSpec = validateArchiveSpec(spec, label);

    const downloaded = await downloadVerified(spec.url, spec.sha256, label, downloadCache);
    let binaryBytes = downloaded;
    if (archiveSpec?.archive === 'zip') {
      binaryBytes = extractFromZip(downloaded, archiveSpec.entry, label);
    } else if (archiveSpec?.archive === 'tar.xz') {
      binaryBytes = await extractFromTarXz(downloaded, archiveSpec.entry, label);
    }

    const fileName = sidecarFileName(name, entry.targetTriple, platform);
    assertSafeName(fileName, label);
    const targetPath = path.join(platformOutputDir, fileName);
    if (!path.resolve(targetPath).startsWith(path.resolve(platformOutputDir) + path.sep)) {
      throw new Error(`${label}: la ruta de salida sale de src-tauri/binaries/.`);
    }
    const tempPath = `${targetPath}.tmp`;
    try {
      await writeFile(tempPath, binaryBytes);
      if (!platform.startsWith('win32')) await chmod(tempPath, 0o755);
      await rename(tempPath, targetPath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
    const sourceDetail = archiveSpec ? `extraído de ${archiveSpec.archive}, sha256 verificado` : 'sha256 verificado';
    console.log(`ok ${path.relative(outputDir, targetPath)} (${binaryBytes.length} bytes, ${sourceDetail})`);
  }
}

main().catch((error) => {
  console.error(`[fetch-binaries] ${error.message}`);
  process.exitCode = 1;
});
