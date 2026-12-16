use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use codecut_core::constants::{
    MAX_OVERLAY_FILE_MB, MAX_RATING_OVERLAY_FILES, MAX_TEXT_OVERLAY_FILES, MAX_VIDEO_FILES,
    PNG_SIGNATURE,
};
use codecut_core::export_service::{start_export, ExportInputs};
use codecut_core::jobs::{now_ms, JobId, JobRecord, PublicJobRecord};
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
pub async fn begin_export_staging(
    state: State<'_, AppState>,
) -> Result<ExportStagingDto, String> {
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

// Canal binario crudo (Uint8Array como cuerpo raíz + cabeceras) sin serialización JSON.
// No lleva #[specta::specta] porque tauri-specta 2.0.0-rc.21 no soporta tauri::ipc::Request.
#[tauri::command(async)]
pub fn upload_export_overlay(
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("El overlay debe enviarse como datos binarios PNG.".to_string());
    };
    let staging_id = header_str(&request, "x-staging-id")?;
    let kind_raw = header_str(&request, "x-overlay-kind")?;
    let index_raw = header_str(&request, "x-overlay-index")?;

    let (kind, kind_label, max_count, file_prefix) = match kind_raw {
        "rating" => (
            OverlayKind::Rating,
            "de ranking",
            MAX_RATING_OVERLAY_FILES,
            "rating-overlay",
        ),
        "text" => (
            OverlayKind::Text,
            "de texto",
            MAX_TEXT_OVERLAY_FILES,
            "text-overlay",
        ),
        _ => return Err("Tipo de overlay no válido.".to_string()),
    };

    let index: usize = index_raw
        .parse()
        .map_err(|_| "Índice de overlay no válido.".to_string())?;
    if index >= max_count {
        return Err(format!(
            "Hay demasiados overlays {kind_label}. El máximo es {max_count}."
        ));
    }

    let max_bytes = MAX_OVERLAY_FILE_MB * 1024 * 1024;
    if bytes.len() as u64 > max_bytes {
        return Err(format!(
            "El overlay {kind_label} {} supera el tamaño máximo permitido.",
            index + 1
        ));
    }
    if !bytes.starts_with(&PNG_SIGNATURE) {
        return Err(format!(
            "El overlay {kind_label} {} no es un PNG válido.",
            index + 1
        ));
    }

    let temp_dir = state
        .get_pending_export_staging_dir(staging_id)
        .ok_or_else(|| "La sesión temporal de exportación ya no está disponible.".to_string())?;
    let written = temp_dir
        .write_file(&format!("{file_prefix}-{index}.png"), bytes)
        .map_err(crate::errors::core_error)?;
    if !state.record_pending_export_overlay(staging_id, kind, index, written) {
        return Err("La sesión temporal de exportación ya no está disponible.".to_string());
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn start_export_command(
    state: State<'_, AppState>,
    request: StartExportRequest,
) -> Result<StartedExportDto, String> {
    state.ensure_android_runtime().await;
    if request.media_ids.len() > MAX_VIDEO_FILES {
        return Err(format!(
            "Hay demasiados archivos de video. El máximo es {MAX_VIDEO_FILES}."
        ));
    }

    let staged = match request.staging_id.as_deref() {
        Some(id) if !id.is_empty() => Some(
            state
                .take_pending_export_staging(id)
                .ok_or_else(|| {
                    "La sesión temporal de exportación ya no está disponible.".to_string()
                })?,
        ),
        _ => None,
    };

    let (staging_dir, rating_paths, text_paths) = match staged {
        Some(entry) => {
            let rating_paths = collect_contiguous_overlays("de ranking", &entry.rating_overlays)?;
            let text_paths = collect_contiguous_overlays("de texto", &entry.text_overlays)?;
            (Some(entry.temp_dir), rating_paths, text_paths)
        }
        None => (None, Vec::new(), Vec::new()),
    };

    let mut media: Vec<UserMediaPath> = Vec::with_capacity(request.media_ids.len());
    for media_id in &request.media_ids {
        media.push(resolve_media_path(&state, media_id)?);
    }

    let validated = validate_export_request(
        &ExportRequestRaw {
            clips: request.clips,
            transitions: request.transitions,
            meta: request.meta,
            export_config: request.export_config,
        },
        media.len(),
        rating_paths.len(),
        text_paths.len(),
    )
    .map_err(crate::errors::core_error)?;

    let detected_gpu = state.engine.detected_gpu().await;

    let inputs = ExportInputs {
        media,
        rating_overlays: rating_paths,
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
    .await
    .map_err(crate::errors::core_error)?;

    if let Some(staging) = staging_dir {
        state.keep_export_staging(&started.job_id.0, staging);
    }

    Ok(StartedExportDto {
        job_id: started.job_id.0,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_export(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<bool, String> {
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
    let record = state
        .jobs
        .get_job(&JobId(job_id.clone()))
        .await
        .ok_or_else(|| "La exportación ya no está disponible.".to_string())?;
    let Some(source) = record.output_path.clone() else {
        return Err("La exportación todavía no ha terminado.".to_string());
    };
    if record.status != codecut_core::jobs::JobStatus::Ready {
        return Err("La exportación todavía no ha terminado.".to_string());
    }

    #[cfg(not(target_os = "android"))]
    let saved_location = {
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
        let destination: PathBuf = file_path
            .into_path()
            .map_err(crate::errors::public_error)?;
        let destination_for_copy = destination.clone();
        let source_for_copy = source.clone();
        tauri::async_runtime::spawn_blocking(move || {
            std::fs::copy(&source_for_copy, &destination_for_copy)
                .map_err(crate::errors::public_error)
        })
        .await
        .map_err(crate::errors::public_error)??;
        destination.to_string_lossy().into_owned()
    };

    #[cfg(target_os = "android")]
    let saved_location = {
        let _ = &app;
        let bridge = state.require_android_bridge()?;
        let safe_name =
            codecut_engine_android::content_uri::sanitize_export_filename(&suggested_name);
        let exported =
            codecut_engine_android::content_uri::AndroidSafBridge::save_video_to_mediastore(
                bridge.as_ref(),
                &source,
                &safe_name,
                codecut_engine_android::content_uri::MEDIASTORE_RELATIVE_DIR,
            )
            .await
            .map_err(crate::errors::core_error)?;
        exported.display_path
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
