#!/usr/bin/env node
// Sincroniza el puente nativo Kotlin (SAF + MediaStore + fuentes), la configuración
// de red loopback, reglas ProGuard y los binarios ARM64 (libffmpeg.so / libffprobe.so)
// dentro del proyecto generado por `tauri android init` (`src-tauri/gen/android/`).
//
// Es idempotente y nunca versiona archivos dentro de `src-tauri/gen/` (ignorado en Git).
//
// Uso:
//   node scripts/setup-android.mjs

import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = path.join(rootDir, 'src-tauri');
const templatesDir = path.join(tauriDir, 'android');
const genAppDir = path.join(tauriDir, 'gen', 'android', 'app');
const binariesDir = path.join(tauriDir, 'binaries', 'android', 'arm64-v8a');
const fontsSrcDir = path.join(rootDir, 'assets', 'fonts');

const PROGUARD_MARKER_START = '# --- codecut-android-plugin start ---';
const PROGUARD_MARKER_END = '# --- codecut-android-plugin end ---';
const GRADLE_MARKER = '// --- codecut-android-gradle ---';

async function copyIfExists(src, dest) {
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(src, dest);
}

async function patchManifest(manifestPath) {
  let xml = await readFile(manifestPath, 'utf8');
  const appTagMatch = xml.match(/<application\b[^>]*>/);
  if (!appTagMatch) {
    throw new Error(`No se encontró la etiqueta <application> en ${manifestPath}.`);
  }
  let appTag = appTagMatch[0];
  let changed = false;

  for (const name of ['icon', 'roundIcon']) {
    const attr = new RegExp('android:' + name + '="[^"]*"');
    const value = `android:${name}="@mipmap/siwocut"`;
    if (!appTag.includes(value)) {
      appTag = attr.test(appTag) ? appTag.replace(attr, value) : appTag.replace(/>$/, `\n        ${value}>`);
      changed = true;
    }
  }

  if (!/android:extractNativeLibs=/.test(appTag)) {
    appTag = appTag.replace(/>$/, '\n        android:extractNativeLibs="true">');
    changed = true;
  } else if (/android:extractNativeLibs="false"/.test(appTag)) {
    appTag = appTag.replace(/android:extractNativeLibs="false"/, 'android:extractNativeLibs="true"');
    changed = true;
  }

  if (!/android:networkSecurityConfig=/.test(appTag)) {
    appTag = appTag.replace(/>$/, '\n        android:networkSecurityConfig="@xml/network_security_config">');
    changed = true;
  }

  const permissions = [
    'FOREGROUND_SERVICE',
    'FOREGROUND_SERVICE_DATA_SYNC',
    'FOREGROUND_SERVICE_MEDIA_PROCESSING',
    'POST_NOTIFICATIONS',
    'WAKE_LOCK',
  ];
  const missing = permissions.filter(name => !xml.includes(`android:name="android.permission.${name}"`));
  if (missing.length) {
    const entries = missing.map(name => `<uses-permission android:name="android.permission.${name}" />`);
    appTag = [...entries, appTag].join('\n    ');
    changed = true;
  }
  const service = 'com.siwocut.editor.SiwoCutExportService';
  if (!xml.includes(`android:name="${service}"`)) {
    appTag += `
        <service android:name="${service}"
            android:exported="false"
            android:foregroundServiceType="dataSync|mediaProcessing" />`;
    changed = true;
  }

  if (changed) {
    xml = xml.replace(appTagMatch[0], appTag);
    await writeFile(manifestPath, xml, 'utf8');
    console.log('ok AndroidManifest.xml actualizado');
  } else {
    console.log('ok AndroidManifest.xml ya estaba configurado');
  }
}

async function patchBuildGradle(gradlePath) {
  if (!existsSync(gradlePath)) {
    console.warn(`aviso: no existe ${path.relative(rootDir, gradlePath)}; omite parche Gradle.`);
    return;
  }
  let content = await readFile(gradlePath, 'utf8');
  if (content.includes(GRADLE_MARKER)) {
    console.log('ok app/build.gradle.kts ya tiene la configuración de SiwoCut');
    return;
  }
  const snippet = [
    '',
    `    ${GRADLE_MARKER}`,
    '    packaging {',
    '        jniLibs {',
    '            useLegacyPackaging = true',
    '        }',
    '    }',
    '    sourceSets {',
    '        getByName("main") {',
    '            jniLibs.srcDir("src/main/siwocutJniLibs")',
    '            assets.srcDir("src/main/siwocutAssets")',
    '        }',
    '    }',
  ].join('\n');

  const androidBlock = content.indexOf('android {');
  if (androidBlock < 0) {
    throw new Error(`No se encontró el bloque android { ... } en ${gradlePath}.`);
  }
  const insertAt = content.indexOf('{', androidBlock) + 1;
  content = `${content.slice(0, insertAt)}${snippet}${content.slice(insertAt)}`;
  await writeFile(gradlePath, content, 'utf8');
  console.log('ok app/build.gradle.kts actualizado (useLegacyPackaging + sourceSets)');
}

async function syncProguard(srcPath, destPath) {
  const rules = (await readFile(srcPath, 'utf8')).trim();
  const block = `${PROGUARD_MARKER_START}\n${rules}\n${PROGUARD_MARKER_END}\n`;
  let existing = existsSync(destPath) ? await readFile(destPath, 'utf8') : '';
  const startIdx = existing.indexOf(PROGUARD_MARKER_START);
  const endIdx = existing.indexOf(PROGUARD_MARKER_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const afterEnd = endIdx + PROGUARD_MARKER_END.length;
    existing = `${existing.slice(0, startIdx)}${block}${existing.slice(afterEnd).replace(/^\r?\n/, '')}`;
  } else {
    const separator = existing.length > 0 && !existing.endsWith('\n') ? '\n\n' : '\n';
    existing = existing.length > 0 ? `${existing}${separator}${block}` : block;
  }
  await writeFile(destPath, existing, 'utf8');
  console.log('ok proguard-rules.pro sincronizado');
}

async function syncBundledFonts() {
  if (!existsSync(fontsSrcDir)) {
    console.warn(`aviso: no existe ${path.relative(rootDir, fontsSrcDir)}; omite copia de fuentes TTF.`);
    return;
  }
  const destDir = path.join(genAppDir, 'src', 'main', 'siwocutAssets', 'fonts');
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(fontsSrcDir);
  const ttfFiles = entries.filter((name) => name.toLowerCase().endsWith('.ttf')).sort();
  for (const name of ttfFiles) {
    await copyFile(path.join(fontsSrcDir, name), path.join(destDir, name));
  }
  console.log(`ok ${ttfFiles.length} fuentes TTF copiadas en siwocutAssets/fonts/`);
}

async function syncJniBinaries() {
  const jniDestDir = path.join(genAppDir, 'src', 'main', 'siwocutJniLibs', 'arm64-v8a');
  await mkdir(jniDestDir, { recursive: true });
  const required = ['libffmpeg.so', 'libffprobe.so'];
  const missing = [];

  for (const fileName of required) {
    const src = path.join(binariesDir, fileName);
    if (!existsSync(src)) {
      missing.push(fileName);
      continue;
    }
    const dest = path.join(jniDestDir, fileName);
    await copyFile(src, dest);
    console.log(`ok siwocutJniLibs/arm64-v8a/${fileName} copiado`);
  }

  if (missing.length > 0) {
    console.warn(
      `aviso: faltan binarios ARM64 (${missing.join(', ')}) en ${path.relative(rootDir, binariesDir)}.\n` +
      '       Descárgalos con: node scripts/fetch-binaries.mjs --platform android-arm64 --only ffmpeg,ffprobe\n' +
      '       y vuelve a ejecutar: node scripts/setup-android.mjs',
    );
  }
}

async function main() {
  if (!existsSync(genAppDir)) {
    throw new Error(
      'No existe src-tauri/gen/android/. Inicializa primero el proyecto Android con:\n' +
      '  cargo tauri android init   (o npx @tauri-apps/cli android init)',
    );
  }

  const kotlinDir = path.join('src', 'main', 'java', 'com', 'siwocut', 'editor');
  for (const file of ['SiwoCutAndroidPlugin.kt', 'SiwoCutExportService.kt']) {
    await copyIfExists(path.join(templatesDir, kotlinDir, file), path.join(genAppDir, kotlinDir, file));
    console.log(`ok ${file} copiado`);
  }

  const netCfgSrc = path.join(templatesDir, 'res', 'xml', 'network_security_config.xml');
  const netCfgDest = path.join(genAppDir, 'src', 'main', 'res', 'xml', 'network_security_config.xml');
  await copyIfExists(netCfgSrc, netCfgDest);
  for (const resource of ['mipmap-anydpi-v26/siwocut.xml', 'drawable/siwocut_foreground.xml', 'drawable/ic_siwocut_export.xml']) {
    await copyIfExists(
      path.join(templatesDir, 'res', resource),
      path.join(genAppDir, 'src', 'main', 'res', resource),
    );
  }
  console.log('ok network_security_config.xml copiado');

  await syncProguard(
    path.join(templatesDir, 'proguard-rules.pro'),
    path.join(genAppDir, 'proguard-rules.pro'),
  );

  await patchManifest(path.join(genAppDir, 'src', 'main', 'AndroidManifest.xml'));
  await patchBuildGradle(path.join(genAppDir, 'build.gradle.kts'));
  await syncBundledFonts();
  await syncJniBinaries();
}

main().catch((error) => {
  console.error(`[setup-android] ${error.message}`);
  process.exitCode = 1;
});
