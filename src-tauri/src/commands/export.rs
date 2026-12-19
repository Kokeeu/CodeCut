use std::borrow::Cow;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use codecut_core::constants::{
    MAX_EXPORT_MEDIA_FILES, MAX_IMAGE_OVERLAY_FILES, MAX_OVERLAY_FILE_MB, MAX_RATING_OVERLAY_FILES,
    MAX_TEXT_OVERLAY_FILES, PNG_SIGNATURE,
};
use codecut_core::export_service::{start_export, ExportInputs};
use codecut_core::jobs::{now_ms, JobId, JobRecord, PublicJobRecord};
use codecut_core::model::audio::AudioTrackClipExport;
use codecut_core::model::clip::ClipExport;
use codecut_core::model::export::{ExportConfigRaw, MetaExport};
use codecut_core::model::transition::TransitionSpec;
use codecut_core::temp::{ManagedTempDir, UserMediaPath};
use codecut_core::validation::{validate_export_request, ExportRequestRaw};
use serde::{Deserialize, Serialize};
use tauri::State;
#[cfg(not(target_os = "android"))]
use tauri_plugin_dialog::DialogExt;

use crate::commands::media::resolve_media_path;
use crate::state::{AppState, OverlayKind};

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ExportStagingDto {
    pub staging_id: String,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StartExportRequest {
    pub media_ids: Vec<String>,
    pub clips: Vec<ClipExport>,
    #[serde(default)]
    pub audio_track: Vec<AudioTrackClipExport>,
    pub transitions: BTreeMap<String, TransitionSpec>,
    pub meta: MetaExport,
    pub export_config: ExportConfigRaw,
    #[serde(default)]
    pub staging_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StartedExportDto {
    pub job_id: String,
}

fn header_str<'a>(request: &'a tauri::ipc::Request<'_>, name: &str) -> Result<&'a str, String> {
    let value = request
        .headers()
        .get(name)
        .ok_or_else(|| format!("Falta la cabecera requerida '{name}'."))?;
    let text = value
        .to_str()
        .map_err(|_| format!("La cabecera '{name}' no es válida."))?
        .trim();
    if text.is_empty() {
        return Err(format!("La cabecera '{name}' está vacía."));
    }
    Ok(text)
}

fn collect_contiguous_overlays(
    kind: &str,
    overlays: &BTreeMap<usize, PathBuf>,
) -> Result<Vec<PathBuf>, String> {
    let mut paths = Vec::with_capacity(overlays.len());
    for expected in 0..overlays.len() {
        match overlays.get(&expected) {
            Some(path) => paths.push(path.clone()),
            None => {
                return Err(format!(
                    "Falta el overlay {kind} {} en la sesión temporal de exportación.",
                    expected + 1
                ));
            }
        }
    }
    Ok(paths)
}

#[tauri::command]
#[specta::specta]
pub async fn begin_export_staging(state: State<'_, AppState>) -> Result<ExportStagingDto, String> {
    let staging_id = uuid::Uuid::new_v4().to_string();
    let temp_root = state.temp_root.clone();
    let dir_id = staging_id.clone();
    let temp_dir = tauri::async_runtime::spawn_blocking(move || {
        ManagedTempDir::create(&temp_root, &dir_id).map(Arc::new)
    })
    .await
    .map_err(crate::errors::public_error)?
    .map_err(crate::errors::core_error)?;

    let expired = state.insert_pending_export_staging(staging_id.clone(), temp_dir, now_ms())?;
    if !expired.is_empty() {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            drop(expired);
        })
        .await;
    }

    Ok(ExportStagingDto { staging_id })
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_export_staging(
    state: State<'_, AppState>,
    staging_id: String,
) -> Result<bool, String> {
    let removed = state.take_pending_export_staging(&staging_id);
    if let Some(entry) = removed {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            drop(entry);
        })
        .await;
        return Ok(true);
    }
    Ok(false)
}

// Primeros 60 bits de PNG_SIGNATURE (\x89PNG\r\n\x1a\n) en base64 RFC 4648.
const PNG_BASE64_PREFIX: &str = "iVBORw0KGg";

fn decode_base64_byte(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn validate_base64_png_length(
    encoded: &str,
    max_bytes: u64,
    kind_label: &str,
    index: usize,
) -> Result<usize, String> {
    let bytes = encoded.as_bytes();
    if bytes.len() < PNG_BASE64_PREFIX.len()
        || bytes.len() % 4 != 0
        || !encoded.starts_with(PNG_BASE64_PREFIX)
    {
        return Err(format!(
            "El overlay {kind_label} {} no es un PNG válido.",
            index + 1
        ));
    }
    let padding = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let decoded_len = (bytes.len() / 4).saturating_mul(3).saturating_sub(padding);
    if decoded_len as u64 > max_bytes {
        return Err(format!(
            "El overlay {kind_label} {} supera el tamaño máximo permitido.",
            index + 1
        ));
    }
    Ok(decoded_len)
}

fn decode_base64_overlay(
    encoded: &str,
    decoded_len: usize,
    kind_label: &str,
    index: usize,
) -> Result<Vec<u8>, String> {
    let bytes = encoded.as_bytes();
    let mut output = Vec::with_capacity(decoded_len);
    let total_chunks = bytes.len() / 4;
    for (chunk_idx, chunk) in bytes.chunks_exact(4).enumerate() {
        let is_last = chunk_idx + 1 == total_chunks;
        let (b0, b1, b2, b3) = (chunk[0], chunk[1], chunk[2], chunk[3]);
        let invalid = || format!("El overlay {kind_label} {} no es un PNG válido.", index + 1);
        let v0 = decode_base64_byte(b0).ok_or_else(invalid)?;
        let v1 = decode_base64_byte(b1).ok_or_else(invalid)?;
        output.push((v0 << 2) | (v1 >> 4));
        if b2 == b'=' {
            if !is_last || b3 != b'=' {
                return Err(invalid());
            }
            break;
        }
        let v2 = decode_base64_byte(b2).ok_or_else(invalid)?;
        output.push((v1 << 4) | (v2 >> 2));
        if b3 == b'=' {
            if !is_last {
                return Err(invalid());
            }
            break;
        }
        let v3 = decode_base64_byte(b3).ok_or_else(invalid)?;
        output.push((v2 << 6) | v3);
    }
    Ok(output)
}

fn resolve_overlay_meta(
    kind_raw: &str,
) -> Result<(OverlayKind, &'static str, usize, &'static str), String> {
    match kind_raw {
        "rating" => Ok((
            OverlayKind::Rating,
            "de ranking",
            MAX_RATING_OVERLAY_FILES,
            "rating-overlay",
        )),
        "image" => Ok((
            OverlayKind::Image,
            "de imagen",
            MAX_IMAGE_OVERLAY_FILES,
            "image-overlay",
        )),
        "text" => Ok((
            OverlayKind::Text,
            "de texto",
            MAX_TEXT_OVERLAY_FILES,
            "text-overlay",
        )),
        _ => Err("Tipo de overlay no válido.".to_string()),
    }
}

// Escritorio envía cuerpo binario crudo (Uint8Array + cabeceras) sin serialización JSON.
// Android WebView cae a postMessage JSON, por lo que también se acepta { stagingId, kind, index, dataBase64 }.
// No lleva #[specta::specta] porque tauri-specta 2.0.0-rc.21 no soporta tauri::ipc::Request.
#[tauri::command(async)]
pub fn upload_export_overlay(
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let max_bytes = MAX_OVERLAY_FILE_MB * 1024 * 1024;
    let (staging_id, kind, file_prefix, index, temp_dir, bytes): (
        &str,
        OverlayKind,
        &'static str,
        usize,
        Arc<ManagedTempDir>,
        Cow<'_, [u8]>,
    ) = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw_bytes) => {
            let staging_id = header_str(&request, "x-staging-id")?;
            let kind_raw = header_str(&request, "x-overlay-kind")?;
            let index_raw = header_str(&request, "x-overlay-index")?;
            let (kind, kind_label, max_count, file_prefix) = resolve_overlay_meta(kind_raw)?;
            let index: usize = index_raw
                .parse()
                .map_err(|_| "Índice de overlay no válido.".to_string())?;
            if index >= max_count {
                return Err(format!(
                    "Hay demasiados overlays {kind_label}. El máximo es {max_count}."
                ));
            }
            if raw_bytes.len() as u64 > max_bytes {
                return Err(format!(
                    "El overlay {kind_label} {} supera el tamaño máximo permitido.",
                    index + 1
                ));
            }
            if !raw_bytes.starts_with(&PNG_SIGNATURE) {
                return Err(format!(
                    "El overlay {kind_label} {} no es un PNG válido.",
                    index + 1
                ));
            }
            let temp_dir = state.check_pending_export_staging_quota(
                staging_id,
                kind,
                index,
                raw_bytes.len() as u64,
            )?;
            (
                staging_id,
                kind,
                file_prefix,
                index,
                temp_dir,
                Cow::Borrowed(raw_bytes.as_slice()),
            )
        }
        tauri::ipc::InvokeBody::Json(value) => {
            let object = value
                .as_object()
                .ok_or_else(|| "El overlay debe enviarse como datos binarios PNG.".to_string())?;
            let staging_id = object
                .get("stagingId")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "Falta la sesión temporal de exportación.".to_string())?;
            let kind_raw = object
                .get("kind")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .ok_or_else(|| "Tipo de overlay no válido.".to_string())?;
            let (kind, kind_label, max_count, file_prefix) = resolve_overlay_meta(kind_raw)?;
            let index_u64 = object
                .get("index")
                .and_then(serde_json::Value::as_u64)
                .ok_or_else(|| "Índice de overlay no válido.".to_string())?;
            let index = usize::try_from(index_u64)
                .map_err(|_| "Índice de overlay no válido.".to_string())?;
            if index >= max_count {
                return Err(format!(
                    "Hay demasiados overlays {kind_label}. El máximo es {max_count}."
                ));
            }
            let encoded = object
                .get("dataBase64")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .ok_or_else(|| "El overlay debe enviarse como datos binarios PNG.".to_string())?;
            let decoded_len = validate_base64_png_length(encoded, max_bytes, kind_label, index)?;
            let temp_dir = state.check_pending_export_staging_quota(
                staging_id,
                kind,
                index,
                decoded_len as u64,
            )?;
            let decoded = decode_base64_overlay(encoded, decoded_len, kind_label, index)?;
            if !decoded.starts_with(&PNG_SIGNATURE) {
                return Err(format!(
                    "El overlay {kind_label} {} no es un PNG válido.",
                    index + 1
                ));
            }
            (
                staging_id,
                kind,
                file_prefix,
                index,
                temp_dir,
                Cow::Owned(decoded),
            )
        }
    };

    let written_bytes = bytes.len() as u64;
    let written = temp_dir
        .write_file(&format!("{file_prefix}-{index}.png"), bytes.as_ref())
        .map_err(crate::errors::core_error)?;
    state.record_pending_export_overlay(staging_id, kind, index, written, written_bytes)?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn start_export_command(
    state: State<'_, AppState>,
    request: StartExportRequest,
) -> Result<StartedExportDto, String> {
    state.ensure_android_runtime().await;
    if request.media_ids.len() > MAX_EXPORT_MEDIA_FILES {
        return Err(format!(
            "Hay demasiados archivos multimedia. El máximo es {MAX_EXPORT_MEDIA_FILES}."
        ));
    }

    let staged = match request.staging_id.as_deref() {
        Some(id) if !id.is_empty() => {
            Some(state.take_pending_export_staging(id).ok_or_else(|| {
                "La sesión temporal de exportación ya no está disponible.".to_string()
            })?)
        }
        _ => None,
    };

    let (staging_dir, rating_paths, image_paths, text_paths) = match staged {
        Some(entry) => {
            let rating_paths = collect_contiguous_overlays("de ranking", &entry.rating_overlays)?;
            let image_paths = collect_contiguous_overlays("de imagen", &entry.image_overlays)?;
            let text_paths = collect_contiguous_overlays("de texto", &entry.text_overlays)?;
            (Some(entry.temp_dir), rating_paths, image_paths, text_paths)
        }
        None => (None, Vec::new(), Vec::new(), Vec::new()),
    };

    let mut media: Vec<UserMediaPath> = Vec::with_capacity(request.media_ids.len());
    for media_id in &request.media_ids {
        media.push(resolve_media_path(&state, media_id)?);
    }

    let validated = validate_export_request(
        &ExportRequestRaw {
            clips: request.clips,
            audio_track: request.audio_track,
            transitions: request.transitions,
            meta: request.meta,
            export_config: request.export_config,
        },
        media.len(),
        rating_paths.len(),
        image_paths.len(),
        text_paths.len(),
    )
    .map_err(crate::errors::core_error)?;

    let detected_gpu = state.engine.detected_gpu().await;

    #[cfg(target_os = "android")]
    let session = crate::android_export::AndroidExport::begin(
        state.require_android_bridge()?,
        &validated.export_config,
    )
    .await;
    #[cfg(not(target_os = "android"))]
    let staging = crate::state::ExportStaging {
        temp_dir: staging_dir,
        sources: media.iter().map(UserMediaPath::as_path_buf).collect(),
    };
    let inputs = ExportInputs {
        media,
        rating_overlays: rating_paths,
        image_overlays: image_paths,
        text_overlays: text_paths,
    };

    let fonts_dir = state.resolved_fonts_dir();
    let started = start_export(
        state.engine.clone(),
        state.export_queue.clone(),
        state.jobs.clone(),
        &state.temp_root,
        &fonts_dir,
        detected_gpu,
        validated,
        inputs,
    )
    .await;
    let started = match started {
        Ok(started) => started,
        Err(error) => {
            #[cfg(target_os = "android")]
            session.report("error", 0).await;
            return Err(crate::errors::core_error(error));
        }
    };

    let job_id = started.job_id.0.clone();
    #[cfg(target_os = "android")]
    let staging = crate::state::ExportStaging {
        temp_dir: None,
        receipt: Some(session.follow(state.jobs.clone(), started, staging_dir)),
    };
    state.keep_export_staging(&job_id, staging);
    Ok(StartedExportDto { job_id })
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_export(state: State<'_, AppState>, job_id: String) -> Result<bool, String> {
    // El staging solo se libera cuando el job ya es terminal (purga, guardado o cierre),
    // nunca aquí: FFmpeg puede seguir leyendo los overlays tras pedir la cancelación.
    Ok(state.jobs.cancel_job(&JobId(job_id)).await)
}

#[tauri::command]
#[specta::specta]
pub async fn get_export_job(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<Option<PublicJobRecord>, String> {
    Ok(state
        .jobs
        .get_job(&JobId(job_id))
        .await
        .as_ref()
        .map(JobRecord::to_public))
}

#[tauri::command]
#[specta::specta]
pub async fn save_export(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    suggested_name: String,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "android"))]
    let saved_location = {
        let record = state
            .jobs
            .get_job(&JobId(job_id.clone()))
            .await
            .ok_or_else(|| "La exportación ya no está disponible.".to_string())?;
        if record.status != codecut_core::jobs::JobStatus::Ready {
            return Err("La exportación todavía no ha terminado.".to_string());
        }
        let Some(source) = record.output_path else {
            return Err("La exportación todavía no ha terminado.".to_string());
        };
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_file_name(&suggested_name)
                .add_filter("Video MP4", &["mp4"])
                .blocking_save_file()
        })
        .await
        .map_err(crate::errors::public_error)?;

        let Some(file_path) = picked else {
            return Ok(None);
        };
        let destination: PathBuf = file_path.into_path().map_err(crate::errors::public_error)?;
        let destination_for_copy = destination.clone();
        let source_for_copy = source.clone();
        let protected = state.protected_media_paths()?;
        tauri::async_runtime::spawn_blocking(move || {
            crate::paths::copy_export_atomic(&source_for_copy, &destination_for_copy, &protected)
        })
        .await
        .map_err(crate::errors::public_error)??;
        destination.to_string_lossy().into_owned()
    };

    #[cfg(target_os = "android")]
    let saved_location = {
        let _ = (&app, &suggested_name);
        let receipt = state
            .export_staging
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .get_mut(&job_id)
            .and_then(|entry| entry.receipt.take())
            .ok_or_else(|| "La exportación ya no está disponible.".to_string())?;
        receipt
            .await
            .map_err(|_| "Se interrumpió el guardado en la galería.".to_string())??
    };

    let staging = state.release_export_staging(&job_id);
    let job_id_obj = JobId(job_id);
    let job_temp = state.jobs.remove_temp_dir(&job_id_obj).await;
    state.jobs.delete_job(&job_id_obj).await;
    let _ = tauri::async_runtime::spawn_blocking(move || {
        drop(staging);
        drop(job_temp);
    })
    .await;
    Ok(Some(saved_location))
}
