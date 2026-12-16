# ADR-005 — Android personal/FOSS + offload LAN opcional

- Estado: aceptado (Fase 0), con decisión cerrada el 2026-12-13
- Fecha: 2026-12-13

## Contexto

El destino incluye Android en uso personal / código libre, sin pasar por Play Store. Había que decidir si `codecut-server` (Axum LAN para delegar renders 4K desde Android al PC) entra desde la Fase 2 o queda como módulo opcional post-Fase 5.

## Decisión

- **Licencia objetivo: GPLv3.** Compatible con `ffmpeg` + `libx264` en escritorio y Android FOSS. La alternativa MIT/Apache exigiría builds LGPL de FFmpeg y encoders de hardware.
- **`codecut-server` queda como módulo opcional post-Fase 5.** No se crea en las Fases 0–4. Android (Fase 5) renderiza offline con binario ARM64 en `jniLibs` (`h264_mediacodec` → fallback `libx264`) y solo después se añade el offload LAN.

## Consecuencias

- Las Fases 0–4 no incluyen servidor Axum ni scaffolding muerto para él.
- Al distribuir hay que publicar el código bajo GPLv3 y los avisos correspondientes de FFmpeg.
- Si en el futuro se quiere una licencia permisiva, hay que rehacer el empaquetado de FFmpeg (builds LGPL).
