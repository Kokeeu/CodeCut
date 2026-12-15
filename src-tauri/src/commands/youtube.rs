use std::sync::Arc;

use codecut_core::error::CoreError;
use codecut_core::jobs::{JobId, JobKind, JobRecord, JobStatus, PublicJobRecord};
use codecut_core::model::youtube::{normalize_max_height, validate_youtube_urls};
use codecut_core::temp::{ManagedTempDir, UserMediaPath};
use codecut_core::traits::{CancellationFlag, DownloaderEngine, ProgressCallback, YoutubeHealthInfo};
use serde::Serialize;
use tauri::State;

use crate::state::AppState;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeJobDto {
    pub id: String,
    pub source_url: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeOutputDto {
    pub path: String,
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_path: Option<String>,
}

#[tauri::command]
#[specta::specta]
pub async fn youtube_health(
    state: State<'_, AppState>,
) -> Result<YoutubeHealthInfo, String> {
    state
        .engine
        .health()
        .await
        .map_err(crate::errors::core_error)
}

#[tauri::command]
#[specta::specta]
pub async fn start_youtube_import(
    state: State<'_, AppState>,
    urls: Vec<String>,
    max_height: u32,
) -> Result<Vec<YoutubeJobDto>, String> {
    let normalized = validate_youtube_urls(&urls).map_err(crate::errors::core_error)?;
    let height = normalize_max_height(max_height).map_err(crate::errors::core_error)?;

    let mut jobs = Vec::new();
    for url in normalized {
        let job_id = JobId(format!("job-{}", uuid::Uuid::new_v4()));
        let mut record = JobRecord::new(JobKind::Youtube);
        record.id = job_id.clone();
        record.source_url = Some(url.clone());
        record.max_height = Some(height);
        record.status = JobStatus::Queued;
        state.jobs.set_job(record).await;

        let cancel = CancellationFlag::new();
        state
            .jobs
            .register_canceler(job_id.clone(), cancel.clone())
            .await;

        let temp_root = state.temp_root.clone();
        let youtube_dir = state.data_dir.join("youtube");
        let engine = state.engine.clone();
        let jobs_ref = state.jobs.clone();
        let queue = state.youtube_queue.clone();
        let registry = state.media_registry.clone();
        let id_for_task = job_id.clone();
        let url_for_task = url.clone();

        tokio::spawn(async move {
            let progress_jobs = jobs_ref.clone();
            let progress_id = id_for_task.clone();
            let on_progress: ProgressCallback = Arc::new(move |progress: f64| {
                let jobs_inner = progress_jobs.clone();
                let id_inner = progress_id.clone();
                tokio::spawn(async move {
                    jobs_inner.update_job_progress(&id_inner, progress).await;
                });
            });
            let managed = match ManagedTempDir::create(
                &temp_root,
                &format!("yt-{}", uuid::Uuid::new_v4()),
            ) {
                Ok(dir) => Arc::new(dir),
                Err(error) => {
                    jobs_ref
                        .set_error(&id_for_task, crate::errors::core_error(error))
                        .await;
                    jobs_ref.remove_canceler(&id_for_task).await;
                    return;
                }
            };
            let work_dir = managed.path().to_path_buf();
            let jobs_for_queue = jobs_ref.clone();
            let id_for_queue = id_for_task.clone();
            let result = queue
                .run(async {
                    if cancel.is_cancelled() {
                        return Err(CoreError::Cancelled);
                    }
                    jobs_for_queue
                        .set_status(&id_for_queue, JobStatus::Downloading)
                        .await;
                    engine
                        .download_youtube_detailed(
                            &url_for_task,
                            height,
                            &work_dir,
                            &cancel,
                            &on_progress,
                        )
                        .await
                })
                .await;
            match result {
                Ok(download) => {
                    if cancel.is_cancelled() {
                        jobs_ref.cancel_job(&id_for_task).await;
                        drop(managed);
                        jobs_ref.remove_canceler(&id_for_task).await;
                        return;
                    }
                    let dest_dir = youtube_dir.clone();
                    let source = download.output_path.clone();
                    let file_name = format!(
                        "{}-{}",
                        uuid::Uuid::new_v4(),
                        download.output_name
                    );
                    let moved = tauri::async_runtime::spawn_blocking(move || {
                        std::fs::create_dir_all(&dest_dir)
                            .map_err(crate::errors::public_error)?;
                        let destination = dest_dir.join(&file_name);
                        match std::fs::rename(&source, &destination) {
                            Ok(()) => Ok(destination),
                            Err(_) => {
                                std::fs::copy(&source, &destination)
                                    .map_err(crate::errors::public_error)?;
                                let _ = std::fs::remove_file(&source);
                                Ok(destination)
                            }
                        }
                    })
                    .await;
                    match moved {
                        Ok(Ok(destination)) => {
                            if cancel.is_cancelled() {
                                let dest_cleanup = destination.clone();
                                let _ = tauri::async_runtime::spawn_blocking(move || {
                                    let _ = std::fs::remove_file(&dest_cleanup);
                                })
                                .await;
                                jobs_ref.cancel_job(&id_for_task).await;
                                drop(managed);
                                jobs_ref.remove_canceler(&id_for_task).await;
                                return;
                            }
                            match registry.register(UserMediaPath::new(destination.clone())) {
                                Ok(media_id) => {
                                    let attached = jobs_ref
                                        .set_youtube_metadata(
                                            &id_for_task,
                                            download.title.clone(),
                                            download.mime_type.clone(),
                                            download.size,
                                            media_id.0.clone(),
                                        )
                                        .await;
                                    if !attached || cancel.is_cancelled() {
                                        let _ = registry.release(&media_id);
                                        let dest_cleanup = destination.clone();
                                        let _ = tauri::async_runtime::spawn_blocking(move || {
                                            let _ = std::fs::remove_file(&dest_cleanup);
                                        })
                                        .await;
                                        jobs_ref.cancel_job(&id_for_task).await;
                                        drop(managed);
                                        jobs_ref.remove_canceler(&id_for_task).await;
                                        return;
                                    }
                                    jobs_ref
                                        .complete_ready(
                                            &id_for_task,
                                            destination,
                                            download.output_name,
                                            Vec::new(),
                                        )
                                        .await;
                                    drop(managed);
                                }
                                Err(error) => {
                                    let dest_cleanup = destination.clone();
                                    let _ = tauri::async_runtime::spawn_blocking(move || {
                                        let _ = std::fs::remove_file(&dest_cleanup);
                                    })
                                    .await;
                                    jobs_ref
                                        .set_error(&id_for_task, crate::errors::public_error(error))
                                        .await;
                                    drop(managed);
                                }
                            }
                        }
                        Ok(Err(error)) => {
                            jobs_ref.set_error(&id_for_task, error).await;
                            drop(managed);
                        }
                        Err(error) => {
                            jobs_ref
                                .set_error(&id_for_task, crate::errors::public_error(error))
                                .await;
                            drop(managed);
                        }
                    }
                }
                Err(error) if matches!(error, CoreError::Cancelled) || cancel.is_cancelled() => {
                    jobs_ref.cancel_job(&id_for_task).await;
                    drop(managed);
                }
                Err(error) => {
                    jobs_ref
                        .set_error(&id_for_task, crate::errors::core_error(error))
                        .await;
                    drop(managed);
                }
            }
            jobs_ref.remove_canceler(&id_for_task).await;
        });

        jobs.push(YoutubeJobDto {
            id: job_id.0,
            source_url: url,
            status: "queued".to_string(),
        });
    }
    Ok(jobs)
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_youtube_import(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<bool, String> {
    Ok(state.jobs.cancel_job(&JobId(job_id)).await)
}

#[tauri::command]
#[specta::specta]
pub async fn get_youtube_job(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<Option<PublicJobRecord>, String> {
    Ok(state
        .jobs
        .get_job(&JobId(job_id))
        .await
        .filter(|record| record.kind == JobKind::Youtube)
        .as_ref()
        .map(JobRecord::to_public))
}

#[tauri::command]
#[specta::specta]
pub async fn get_youtube_output(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<Option<YoutubeOutputDto>, String> {
    let Some(record) = state.jobs.get_job(&JobId(job_id)).await else {
        return Ok(None);
    };
    if record.status != JobStatus::Ready {
        return Ok(None);
    }
    let Some(path) = record.output_path else {
        return Ok(None);
    };
    let url = match record.media_id.as_deref() {
        Some(media_id) => state
            .media_url(&codecut_media_server::MediaId(media_id.to_string()))
            .ok(),
        None => None,
    };
    Ok(Some(YoutubeOutputDto {
        path: path.to_string_lossy().into_owned(),
        name: record
            .output_name
            .unwrap_or_else(|| "youtube-video.mp4".to_string()),
        mime_type: record
            .mime_type
            .unwrap_or_else(|| "video/mp4".to_string()),
        size: record.size.unwrap_or(0),
        media_id: record.media_id.clone(),
        url,
        source_path: Some(path.to_string_lossy().into_owned()),
    }))
}
