# ADR-008 — Cliente 100 % nativo Tauri (retiro de `httpAdapter` e IndexedDB)

- Estado: aceptado (Fase 0 de evolución v0.19)
- Fecha: 2026-12-16

## Contexto

Con el cierre de la migración a Tauri v2 + workspace Rust en `v0.18.1`, el antiguo servidor Node.js (`server/`) fue retirado por completo. Sin embargo, el cliente React mantenía `client/src/lib/backend/httpAdapter.ts`, `client/src/lib/mediaStore.ts` (IndexedDB `codecut-media`), ramas de fallback `<input type="file">`, `createExportFormData`, lectura/decodificación de waveform en el hilo principal (`fetch` + `AudioContext`), `localStorage` para preferencias de usuario y cupos artificiales heredados de Express/multer (`10` archivos, `1 GB` por video, `60` clips).

Conservar esa doble vía introducía código muerto, ramas imposibles en errores de exportación/carga, límite de 200 MB heredado de IndexedDB y fragmentación de preferencias en el WebView.

## Decisión

1. **Cliente 100 % nativo Tauri:**
   - Se eliminan `httpAdapter.ts`, `mediaStore.ts` (`codecut-media` IndexedDB), `mediaDrop.ts` (`DataTransfer`/`webkitdirectory`) y `createExportFormData`.
   - `BackendAdapter` (`client/src/lib/backend/adapter.ts`) expone únicamente el contrato nativo Tauri (`transport: 'tauri'`, `platform: 'desktop' | 'android'`), haciendo obligatorios `backend.project` y `backend.prefs`.
   - Si en el futuro se implementa `codecut-server` LAN (ADR-005), se acoplará como un modo explícito de descarga de render sobre Tauri, sin revivir uploads multipart de navegador ni almacenamiento en IndexedDB.
2. **Cupos nativos ampliados:**
   - Se amplían los límites compartidos en `crates/codecut-core/src/constants.rs`, `src-tauri/src/commands/export.rs`, `client/src/lib/mediaImport.ts` y `client/src/lib/backend/tauriAdapter.ts`: `MAX_VIDEO_FILES = 50`, `MAX_CLIPS = 120`, `MAX_RATING_OVERLAY_FILES = 120` y `MAX_TEXT_OVERLAY_FILES = 360`.
   - Se retira el tope artificial de `1 GB` (`MAX_UPLOAD_FILE_MB`/`MAX_UPLOAD_TOTAL_MB`) para medios locales en escritorio (manteniendo validación de archivo existente, legible y no vacío); en Android la caché SAF mantiene el presupuesto de `2 GB` (`DEFAULT_SAF_CACHE_MAX_BYTES`) con aviso suave en UI a partir de `1.5 GB`.
   - La cuota de staging de overlays PNG en `src-tauri/src/state.rs` sube de `256 MB` a `512 MB` (`MAX_PENDING_STAGING_TOTAL_BYTES`) en proporción al doble de clips permitidos.
3. **Preferencias de usuario en `app_data_dir/prefs/`:**
   - `src-tauri/src/commands/prefs.rs` expone `read_app_pref` y `write_app_pref` con lista blanca cerrada (`custom-templates`, `custom-themes`, `workspace-layout`), validación de JSON y escritura atómica (`*.tmp.<uuid>` + `rename`).
   - `customTemplates.ts`, `templateThemes.ts` y `useWorkspaceLayout.ts` hidratan al arranque desde `app_data_dir/prefs/` vía `prefsStorage.ts` y realizan una migración única desde `localStorage` solo tras confirmar la escritura y lectura verificada en disco.

## Consecuencias

- Todo el flujo de medios, proyectos, preferencias y export pasa exclusivamente por IPC Tauri + `codecut-media-server`.
- Los límites de tamaño de video local en escritorio dependen únicamente del disco y de FFmpeg, no de límites de navegador ni de multer.
- Las plantillas personalizadas, temas personalizados y layout del workspace sobreviven a limpiezas de caché del WebView y quedan almacenados de forma atómica junto a los datos de la aplicación.
