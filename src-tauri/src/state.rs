use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use codecut_core::constants::JOB_TTL_SECS;
use codecut_core::jobs::JobManager;
use codecut_core::queue::JobQueue;
use codecut_core::temp::ManagedTempDir;
use codecut_media_server::{MediaRegistry, MediaServer};

#[cfg(not(target_os = "android"))]
pub type PlatformEngine = codecut_engine_cli::CliEngine;

#[cfg(target_os = "android")]
pub type PlatformEngine = codecut_engine_android::AndroidEngine;

const MAX_PENDING_EXPORT_STAGINGS: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OverlayKind {
    Rating,
    Text,
}

pub struct PendingExportStaging {
    pub temp_dir: Arc<ManagedTempDir>,
    pub rating_overlays: BTreeMap<usize, PathBuf>,
    pub text_overlays: BTreeMap<usize, PathBuf>,
    pub created_at_ms: i64,
}

pub struct AppState {
    pub engine: Arc<PlatformEngine>,
    pub jobs: Arc<JobManager>,
    pub export_queue: Arc<JobQueue>,
    pub youtube_queue: Arc<JobQueue>,
    pub media_registry: Arc<MediaRegistry>,
    pub media_server: Mutex<Option<MediaServer>>,
    pub pending_export_staging: Mutex<HashMap<String, PendingExportStaging>>,
    pub export_staging: Mutex<HashMap<String, Arc<ManagedTempDir>>>,
    pub shutting_down: AtomicBool,
    pub temp_root: PathBuf,
    pub fonts_dir: PathBuf,
    pub data_dir: PathBuf,
    #[cfg(target_os = "android")]
    pub android_bridge: Option<Arc<crate::android_bridge::AndroidBridge>>,
    #[cfg(target_os = "android")]
    pub android_runtime: tokio::sync::OnceCell<AndroidRuntimeResolved>,
}

#[cfg(target_os = "android")]
#[derive(Clone)]
pub struct AndroidRuntimeResolved {
    pub fonts_dir: PathBuf,
    pub saf_cache: Option<Arc<codecut_engine_android::content_uri::ContentUriCache>>,
}

impl AppState {
    #[cfg(target_os = "android")]
    pub fn require_android_bridge(
        &self,
    ) -> Result<Arc<crate::android_bridge::AndroidBridge>, String> {
        self.android_bridge
            .clone()
            .ok_or_else(|| "El puente nativo de Android no está disponible.".to_string())
    }

    pub async fn ensure_android_runtime(&self) {
        #[cfg(target_os = "android")]
        {
            let _ = self
                .android_runtime
                .get_or_init(|| async {
                    let info = match &self.android_bridge {
                        Some(bridge) => match bridge.prepare_runtime().await {
                            Ok(info) => Some(info),
                            Err(error) => {
                                tracing::warn!(
                                    error = %error,
                                    "No se pudo preparar el runtime nativo de Android"
                                );
                                None
                            }
                        },
                        None => None,
                    };
                    if let Some(ref runtime) = info {
                        self.engine
                            .configure_native_lib_dir(runtime.native_lib_dir.clone());
                    }
                    let fonts_dir = info
                        .as_ref()
                        .map(|runtime| runtime.fonts_dir.clone())
                        .filter(|dir| dir.join("Inter-Bold.ttf").is_file())
                        .unwrap_or_else(|| self.fonts_dir.clone());
                    let saf_root = info
                        .as_ref()
                        .map(|runtime| runtime.saf_cache_dir.clone())
                        .unwrap_or_else(|| self.temp_root.join("saf-cache"));
                    let saf_cache =
                        match codecut_engine_android::content_uri::ContentUriCache::new(saf_root) {
                            Ok(cache) => {
                                cache.cleanup_stale_temps();
                                Some(Arc::new(cache))
                            }
                            Err(error) => {
                                tracing::warn!(
                                    error = %error,
                                    "No se pudo inicializar la caché SAF de Android"
                                );
                                None
                            }
                        };
                    AndroidRuntimeResolved {
                        fonts_dir,
                        saf_cache,
                    }
                })
                .await;
        }
    }

    pub fn resolved_fonts_dir(&self) -> PathBuf {
        #[cfg(target_os = "android")]
        if let Some(resolved) = self.android_runtime.get() {
            return resolved.fonts_dir.clone();
        }
        self.fonts_dir.clone()
    }

    #[cfg(target_os = "android")]
    pub fn saf_cache(
        &self,
    ) -> Option<Arc<codecut_engine_android::content_uri::ContentUriCache>> {
        self.android_runtime
            .get()
            .and_then(|resolved| resolved.saf_cache.clone())
    }

    pub fn media_url(&self, media_id: &codecut_media_server::MediaId) -> Result<String, String> {
        let guard = self
            .media_server
            .lock()
            .map_err(|_| "Media server lock poisoned.".to_string())?;
        match guard.as_ref() {
            Some(server) => Ok(server.media_url(media_id)),
            None => Err("El servidor local de medios no está disponible.".to_string()),
        }
    }

    pub fn insert_pending_export_staging(
        &self,
        staging_id: String,
        temp_dir: Arc<ManagedTempDir>,
        now_ms: i64,
    ) -> Result<Vec<Arc<ManagedTempDir>>, String> {
        let mut guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let expired = drain_expired_stagings(&mut guard, now_ms);
        if guard.len() >= MAX_PENDING_EXPORT_STAGINGS {
            return Err(
                "Hay demasiadas exportaciones preparándose al mismo tiempo. Espera un momento."
                    .to_string(),
            );
        }
        guard.insert(
            staging_id,
            PendingExportStaging {
                temp_dir,
                rating_overlays: BTreeMap::new(),
                text_overlays: BTreeMap::new(),
                created_at_ms: now_ms,
            },
        );
        Ok(expired)
    }

    pub fn get_pending_export_staging_dir(&self, staging_id: &str) -> Option<Arc<ManagedTempDir>> {
        let guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.get(staging_id).map(|entry| Arc::clone(&entry.temp_dir))
    }

    pub fn record_pending_export_overlay(
        &self,
        staging_id: &str,
        kind: OverlayKind,
        index: usize,
        path: PathBuf,
    ) -> bool {
        let mut guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(entry) = guard.get_mut(staging_id) else {
            return false;
        };
        match kind {
            OverlayKind::Rating => {
                entry.rating_overlays.insert(index, path);
            }
            OverlayKind::Text => {
                entry.text_overlays.insert(index, path);
            }
        }
        true
    }

    pub fn take_pending_export_staging(&self, staging_id: &str) -> Option<PendingExportStaging> {
        let mut guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.remove(staging_id)
    }

    pub fn purge_expired_pending_staging(&self, now_ms: i64) -> Vec<Arc<ManagedTempDir>> {
        let mut guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        drain_expired_stagings(&mut guard, now_ms)
    }

    pub fn keep_export_staging(&self, job_id: &str, temp_dir: Arc<ManagedTempDir>) {
        match self.export_staging.lock() {
            Ok(mut guard) => {
                guard.insert(job_id.to_string(), temp_dir);
            }
            Err(poisoned) => {
                poisoned
                    .into_inner()
                    .insert(job_id.to_string(), temp_dir);
            }
        }
    }

    pub fn release_export_staging(&self, job_id: &str) -> Option<Arc<ManagedTempDir>> {
        match self.export_staging.lock() {
            Ok(mut guard) => guard.remove(job_id),
            Err(poisoned) => poisoned.into_inner().remove(job_id),
        }
    }

    pub fn take_all_export_staging(&self) -> Vec<Arc<ManagedTempDir>> {
        let mut dirs = Vec::new();
        match self.pending_export_staging.lock() {
            Ok(mut guard) => {
                dirs.extend(guard.drain().map(|(_, entry)| entry.temp_dir));
            }
            Err(poisoned) => {
                dirs.extend(poisoned.into_inner().drain().map(|(_, entry)| entry.temp_dir));
            }
        }
        match self.export_staging.lock() {
            Ok(mut guard) => {
                dirs.extend(guard.drain().map(|(_, dir)| dir));
            }
            Err(poisoned) => {
                dirs.extend(poisoned.into_inner().drain().map(|(_, dir)| dir));
            }
        }
        dirs
    }

    pub fn shutdown_media_server(&self) {
        let server = match self.media_server.lock() {
            Ok(mut guard) => guard.take(),
            Err(poisoned) => poisoned.into_inner().take(),
        };
        if let Some(server) = server {
            server.shutdown();
        }
    }
}

fn drain_expired_stagings(
    map: &mut HashMap<String, PendingExportStaging>,
    now_ms: i64,
) -> Vec<Arc<ManagedTempDir>> {
    let ttl_ms = JOB_TTL_SECS * 1000;
    let expired_ids: Vec<String> = map
        .iter()
        .filter(|(_, entry)| now_ms - entry.created_at_ms >= ttl_ms)
        .map(|(id, _)| id.clone())
        .collect();
    let mut dirs = Vec::with_capacity(expired_ids.len());
    for id in expired_ids {
        if let Some(entry) = map.remove(&id) {
            dirs.push(entry.temp_dir);
        }
    }
    dirs
}
