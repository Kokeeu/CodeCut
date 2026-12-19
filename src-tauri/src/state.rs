use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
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
const MAX_PENDING_STAGING_TOTAL_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum OverlayKind {
    Rating,
    Image,
    Text,
}

pub struct PendingExportStaging {
    pub temp_dir: Arc<ManagedTempDir>,
    pub rating_overlays: BTreeMap<usize, PathBuf>,
    pub image_overlays: BTreeMap<usize, PathBuf>,
    pub text_overlays: BTreeMap<usize, PathBuf>,
    pub overlay_sizes: HashMap<(OverlayKind, usize), u64>,
    pub total_bytes: u64,
    pub created_at_ms: i64,
}

pub struct ExportStaging {
    pub temp_dir: Option<Arc<ManagedTempDir>>,
    #[cfg(target_os = "android")]
    pub receipt: Option<crate::android_export::SaveReceipt>,
    #[cfg(not(target_os = "android"))]
    pub sources: Vec<PathBuf>,
}

pub struct AppState {
    pub engine: Arc<PlatformEngine>,
    pub jobs: Arc<JobManager>,
    pub export_queue: Arc<JobQueue>,
    pub youtube_queue: Arc<JobQueue>,
    pub media_registry: Arc<MediaRegistry>,
    pub media_server: Mutex<Option<MediaServer>>,
    pub pending_export_staging: Mutex<HashMap<String, PendingExportStaging>>,
    pub export_staging: Mutex<HashMap<String, ExportStaging>>,
    pub shutting_down: AtomicBool,
    #[cfg(desktop)]
    pub close_guard_ready: AtomicBool,
    pub temp_root: PathBuf,
    pub fonts_dir: PathBuf,
    pub data_dir: PathBuf,
    pub media_cache: Option<Arc<crate::media_cache::MediaCache>>,
    pub project_library: Arc<crate::project_library::ProjectLibrary>,
    pub authorized_project_paths: Mutex<HashSet<PathBuf>>,
    pub pending_open_project: Mutex<Option<PathBuf>>,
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
                .get_or_try_init(|| async {
                    let Some(bridge) = &self.android_bridge else {
                        return Err(());
                    };
                    let runtime = match bridge.prepare_runtime().await {
                        Ok(info) => info,
                        Err(error) => {
                            tracing::warn!(
                                error = %error,
                                "No se pudo preparar el runtime nativo de Android"
                            );
                            return Err(());
                        }
                    };
                    self.engine
                        .configure_native_lib_dir(runtime.native_lib_dir.clone());
                    let fallback_fonts_dir = self.fonts_dir.clone();
                    let runtime_fonts_dir = runtime.fonts_dir.clone();
                    let saf_root = runtime.saf_cache_dir.clone();
                    let (fonts_dir, saf_cache) =
                        match tauri::async_runtime::spawn_blocking(move || {
                            let resolved_fonts =
                                if runtime_fonts_dir.join("Inter-Bold.ttf").is_file() {
                                    runtime_fonts_dir
                                } else {
                                    fallback_fonts_dir
                                };
                            let saf_cache =
                                match codecut_engine_android::content_uri::ContentUriCache::new(
                                    saf_root,
                                ) {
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
                            (resolved_fonts, saf_cache)
                        })
                        .await
                        {
                            Ok(result) => result,
                            Err(error) => {
                                tracing::warn!(
                                    error = %error,
                                    "No se pudo finalizar la inicialización del runtime de Android"
                                );
                                return Err(());
                            }
                        };
                    Ok::<AndroidRuntimeResolved, ()>(AndroidRuntimeResolved {
                        fonts_dir,
                        saf_cache,
                    })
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
    pub fn saf_cache(&self) -> Option<Arc<codecut_engine_android::content_uri::ContentUriCache>> {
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
                image_overlays: BTreeMap::new(),
                text_overlays: BTreeMap::new(),
                overlay_sizes: HashMap::new(),
                total_bytes: 0,
                created_at_ms: now_ms,
            },
        );
        Ok(expired)
    }

    pub fn check_pending_export_staging_quota(
        &self,
        staging_id: &str,
        kind: OverlayKind,
        index: usize,
        incoming_bytes: u64,
    ) -> Result<Arc<ManagedTempDir>, String> {
        let guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(entry) = guard.get(staging_id) else {
            return Err("La sesión temporal de exportación ya no está disponible.".to_string());
        };
        let previous = entry
            .overlay_sizes
            .get(&(kind, index))
            .copied()
            .unwrap_or(0);
        let projected = entry
            .total_bytes
            .saturating_sub(previous)
            .saturating_add(incoming_bytes);
        if projected > MAX_PENDING_STAGING_TOTAL_BYTES {
            return Err(
                "Los overlays de exportación superan el límite total permitido.".to_string(),
            );
        }
        Ok(Arc::clone(&entry.temp_dir))
    }

    pub fn record_pending_export_overlay(
        &self,
        staging_id: &str,
        kind: OverlayKind,
        index: usize,
        path: PathBuf,
        written_bytes: u64,
    ) -> Result<(), String> {
        let mut guard = match self.pending_export_staging.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(entry) = guard.get_mut(staging_id) else {
            return Err("La sesión temporal de exportación ya no está disponible.".to_string());
        };
        let previous = entry
            .overlay_sizes
            .get(&(kind, index))
            .copied()
            .unwrap_or(0);
        let projected = entry
            .total_bytes
            .saturating_sub(previous)
            .saturating_add(written_bytes);
        if projected > MAX_PENDING_STAGING_TOTAL_BYTES {
            return Err(
                "Los overlays de exportación superan el límite total permitido.".to_string(),
            );
        }
        entry.total_bytes = projected;
        entry.overlay_sizes.insert((kind, index), written_bytes);
        match kind {
            OverlayKind::Rating => {
                entry.rating_overlays.insert(index, path);
            }
            OverlayKind::Image => {
                entry.image_overlays.insert(index, path);
            }
            OverlayKind::Text => {
                entry.text_overlays.insert(index, path);
            }
        }
        Ok(())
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

    #[cfg(not(target_os = "android"))]
    pub fn protected_media_paths(&self) -> Result<HashSet<PathBuf>, String> {
        let mut paths: HashSet<_> = self
            .media_registry
            .registered_paths()
            .map_err(crate::errors::core_error)?
            .into_iter()
            .collect();
        let guard = self
            .export_staging
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        for entry in guard.values() {
            paths.extend(entry.sources.iter().cloned());
        }
        Ok(paths)
    }

    pub fn keep_export_staging(&self, job_id: &str, entry: ExportStaging) {
        self.export_staging
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(job_id.to_string(), entry);
    }

    pub fn release_export_staging(&self, job_id: &str) -> Option<Arc<ManagedTempDir>> {
        self.export_staging
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(job_id)
            .and_then(|entry| entry.temp_dir)
    }

    pub fn take_all_export_staging(&self) -> Vec<Arc<ManagedTempDir>> {
        let mut dirs = Vec::new();
        match self.pending_export_staging.lock() {
            Ok(mut guard) => {
                dirs.extend(guard.drain().map(|(_, entry)| entry.temp_dir));
            }
            Err(poisoned) => {
                dirs.extend(
                    poisoned
                        .into_inner()
                        .drain()
                        .map(|(_, entry)| entry.temp_dir),
                );
            }
        }
        let mut guard = self
            .export_staging
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        dirs.extend(guard.drain().filter_map(|(_, entry)| entry.temp_dir));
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

    pub fn authorize_project_path(&self, path: &Path) {
        let Some(normalized) = normalize_project_path(path) else {
            return;
        };
        match self.authorized_project_paths.lock() {
            Ok(mut guard) => {
                guard.insert(normalized);
            }
            Err(poisoned) => {
                poisoned.into_inner().insert(normalized);
            }
        }
    }

    pub fn resolve_authorized_project_path(&self, path: &Path) -> Option<PathBuf> {
        let normalized = normalize_project_path(path)?;
        let authorized = match self.authorized_project_paths.lock() {
            Ok(guard) => guard.contains(&normalized),
            Err(poisoned) => poisoned.into_inner().contains(&normalized),
        };
        if authorized {
            Some(normalized)
        } else {
            None
        }
    }

    pub fn set_pending_open_project(&self, path: PathBuf) {
        self.authorize_project_path(&path);
        match self.pending_open_project.lock() {
            Ok(mut guard) => *guard = Some(path),
            Err(poisoned) => *poisoned.into_inner() = Some(path),
        }
    }

    pub fn take_pending_open_project(&self) -> Option<PathBuf> {
        match self.pending_open_project.lock() {
            Ok(mut guard) => guard.take(),
            Err(poisoned) => poisoned.into_inner().take(),
        }
    }
}

fn normalize_project_path(path: &Path) -> Option<PathBuf> {
    if let Ok(canonical) = std::fs::canonicalize(path) {
        return Some(codecut_core::temp::strip_windows_verbatim_prefix(
            &canonical,
        ));
    }
    let parent = path.parent()?;
    let file_name = path.file_name()?;
    let canonical_parent = std::fs::canonicalize(parent).ok()?;
    Some(codecut_core::temp::strip_windows_verbatim_prefix(&canonical_parent).join(file_name))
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
