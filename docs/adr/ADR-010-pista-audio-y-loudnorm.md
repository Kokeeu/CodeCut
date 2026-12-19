# ADR-010: Pista de audio independiente y normalización `loudnorm`

- **Estado:** Aceptado (Fase 3)
- **Fecha:** 2026-12-16
- Fase 3 del [plan de evolución](https://github.com/Kokeeu/SiwoCut/blob/cedeed3efaa34744d15e2054e1886f6302b041e1/plan.md) · [ADR-008](ADR-008-cliente-nativo-tauri.md) · [ADR-009](ADR-009-persistencia-hibrida-proyectos.md)

## Contexto

Codecut 9:16 procesaba únicamente el stream de audio propio de cada clip de video (`ClipAudio`: volumen, silencio, *fade in* / *fade out*). Para armar Tops, intros o *edits* se necesitan dos capacidades de producción:

1. Una **pista de audio independiente** (música de fondo, efectos o voz en off) colocada en tiempo global del timeline (`timelineStart`), con recorte (`sourceStart`/`sourceEnd`), volumen (`0..200%`), *fades*, bucle (`loopEnabled`) y atenuación automática (*ducking*) cuando hablan o suenan los clips principales.
2. **Normalización de volumen (`-14 LUFS`, `TP = -1.5 dB`, `LRA = 11`) por clip** para equilibrar videos de distintas fuentes sin re-ejecutar un análisis lento en cada exportación iterativa ni invalidar la caché de clips intactos.

## Decisión

1. **Esquema aditivo `PROJECT_VERSION = '0.20'`:**
   - `ProjectDocument` añade `audioTrack: AudioTrackClip[]` con acciones puras y reversibles en `reduceProjectDocument` (`audio-clip/added`, `audio-clip/updated`, `audio-clip/trimmed`, `audio-clip/moved`, `audio-clip/deleted`).
   - `ClipAudio` añade `normalize?: boolean` (por defecto `false`). Los proyectos `0.17`–`0.19` se cargan con `audioTrack: []` y `normalize: false`.
2. **Soporte nativo de archivos de audio en el pool:**
   - `MediaRegistry`, `probe_media`, `codecut-media-server` y `extract_waveform` aceptan audio dedicado (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`), además de poder reutilizar el audio de cualquier video ya importado en el pool.
   - `pick_native_audio` expone filtro de audio en escritorio y selector `audio/*` vía SAF en Android (`CodecutAndroidPlugin`).
3. **Medición `loudnorm` cacheada y clave de `clip-cache`:**
   - `MediaEngine::analyze_loudness` mide la sonoridad integrada (`loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json` sobre `-f null -`) únicamente para los clips con `normalize: true`, `has_audio != false` y `!mute`.
   - El resultado (`gain_db` seguro acotado a `[-24, +24] dB` respetando techo `TP = -1.5 dB`) se persiste atómicamente en `temp_root/loudness-cache/` por huella de archivo (`canonicalPath + size + mtime_ms`) + rango (`sourceStart`, `sourceEnd`, `speed`).
   - `CLIP_CACHE_SCHEMA_VERSION` sube a `clip-base-v2` e incorpora `normalize` y la ganancia resuelta en `compute_clip_base_hash`, aislando la invalidación al clip modificado.
4. **Mezcla global y *ducking* en `crates/codecut-core/src/pipeline/audio_graph.rs`:**
   - Tras `transitions.rs` (`[vc]` y `[ac]`), cada `AudioTrackClipExport` activo pasa por `atrim`, `aloop` opcional, `afade`, `volume`, `adelay` en tiempo global y envolvente determinista de *ducking* (`volume=...:eval=frame`) sobre los intervalos globales donde hay audio principal activo.
   - La mezcla final combina `[ac]` + pistas activas con `amix=inputs=...:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95:attack=5:release=50[aout]`, conservando intacto el nivel base del timeline principal y evitando saturación.
5. **Previsualización sincronizada en cliente:**
   - `client/src/lib/audioTrackPlayer.ts` sincroniza elementos `<audio>` en un `AudioContext` + `GainNode` con `playbackClock` para reproducir en tiempo real volumen, fades, loop, *shuttle* y *ducking* aproximado. La normalización `-14 LUFS` se aplica con precisión de medición FFmpeg al exportar.

## Consecuencias

- Las exportaciones iterativas solo re-analizan o re-renderizan los clips cuya normalización o parámetros cambien.
- Preview y exportación comparten la misma función de intervalos audibles (`computeTimelineAudibleIntervals`) para el comportamiento de *ducking*.
- Todo borrado temporal sigue confinado a `ManagedTempDir`, `clip-cache/` y `loudness-cache/`; los archivos originales del usuario (`UserMediaPath`) permanecen de solo lectura.
