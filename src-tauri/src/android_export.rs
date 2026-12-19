use std::sync::Arc;
use std::time::Duration;

use codecut_core::export_service::StartedExport;
use codecut_core::jobs::{now_ms, JobId, JobManager, JobStatus};
use codecut_core::model::export::{normalize_export_config, ExportConfigRaw};
use codecut_core::temp::ManagedTempDir;
use codecut_engine_android::content_uri::{AndroidSafBridge, MEDIASTORE_RELATIVE_DIR};
use tokio::sync::oneshot;

use crate::android_bridge::AndroidBridge;

pub(crate) type SaveReceipt = oneshot::Receiver<Result<String, String>>;

pub(crate) struct AndroidExport {
    bridge: Arc<AndroidBridge>,
    token: String,
    protected: bool,
    filename: String,
}

impl AndroidExport {
    pub async fn begin(bridge: Arc<AndroidBridge>, config: &ExportConfigRaw) -> Self {
        let token = uuid::Uuid::new_v4().to_string();
        let protected = bridge.begin_background_export(&token).await;
        if !protected {
            tracing::warn!(
                "Android no permitió iniciar el servicio de exportación en segundo plano"
            );
        }
        let width = normalize_export_config(config).resolution.width();
        Self {
            bridge,
            token,
            protected,
            filename: format!("siwocut-{width}p-{}.mp4", now_ms()),
        }
    }

    pub async fn report(&self, status: &str, percent: u8) {
        if self.protected {
            self.bridge
                .update_background_export(&self.token, status, percent)
                .await;
        }
    }

    // El guardado pertenece al trabajo nativo. La WebView solo recoge el resultado al despertar.
    pub fn follow(
        self,
        jobs: Arc<JobManager>,
        started: StartedExport,
        overlays: Option<Arc<ManagedTempDir>>,
    ) -> SaveReceipt {
        let (send, receive) = oneshot::channel();
        tauri::async_runtime::spawn(async move {
            let id = &started.job_id;
            let result = match self.wait_for_render(&jobs, id).await {
                Some(JobStatus::Ready) => {
                    self.report("saving", 100).await;
                    let saved = self
                        .bridge
                        .save_video_to_mediastore(
                            &started.output_path,
                            &self.filename,
                            MEDIASTORE_RELATIVE_DIR,
                        )
                        .await;
                    match saved {
                        Ok(exported) => {
                            self.report("done", 100).await;
                            Ok(exported.display_path)
                        }
                        Err(error) => {
                            let message = crate::errors::core_error(error);
                            jobs.set_error(id, message.clone()).await;
                            self.report("error", 0).await;
                            Err(message)
                        }
                    }
                }
                Some(JobStatus::Cancelled) | None => {
                    self.report("cancelled", 0).await;
                    Err("Exportación cancelada.".to_string())
                }
                _ => {
                    self.report("error", 0).await;
                    Err(jobs
                        .get_job(id)
                        .await
                        .and_then(|job| job.error)
                        .unwrap_or_else(|| "No se pudo exportar el video.".to_string()))
                }
            };
            // Al cancelar, el estado puede ser terminal antes de que FFmpeg cierre los PNG.
            while jobs.get_canceler(id).await.is_some() {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            let temp = jobs.remove_temp_dir(id).await;
            let _ = tauri::async_runtime::spawn_blocking(move || {
                drop((temp, started, overlays));
            })
            .await;
            let _ = send.send(result);
        });
        receive
    }

    async fn wait_for_render(&self, jobs: &JobManager, id: &JobId) -> Option<JobStatus> {
        let mut events = jobs.subscribe();
        let mut last_notice = None;
        let mut next_notice = tokio::time::Instant::now();
        loop {
            let job = jobs.get_job(id).await?;
            if job.status.is_terminal() {
                return Some(job.status);
            }
            let now = tokio::time::Instant::now();
            if now >= next_notice {
                let status = if job.status == JobStatus::Queued {
                    "queued"
                } else {
                    "processing"
                };
                let percent = (job.progress * 100.0).clamp(0.0, 99.0) as u8;
                if last_notice != Some((status, percent))
                    || now.duration_since(next_notice) >= Duration::from_secs(30)
                {
                    self.report(status, percent).await;
                    last_notice = Some((status, percent));
                    next_notice = now + Duration::from_secs(1);
                }
            }
            // También se consulta el registro si se pierde un evento o FFmpeg tarda en avanzar.
            let _ = tokio::time::timeout(Duration::from_secs(30), events.recv()).await;
        }
    }
}
