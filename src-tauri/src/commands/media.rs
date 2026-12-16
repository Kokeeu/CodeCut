use std::path::{Path, PathBuf};

use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{CancellationFlag, MediaEngine};
use codecut_media_server::MediaId;
use serde::Serialize;
use tauri::State;
#[cfg(not(target_os = "android"))]
use tauri_plugin_dialog::DialogExt;

use crate::state::AppState;

const VIDEO_EXTENSIONS: [&str; 12] = [
    "mp4", "mov", "webm", "mkv", "m4v", "avi", "mpg", "mpeg", "ogv", "3gp", "mts", "m2ts",
];

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredMedia {
    pub media_id: String,
    pub url: String,
    pub name: String,
    pub source_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_uri: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaFingerprintDto {
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mtime_ms: Option<u64>,
}

fn is_video_path(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());
    match extension.as_deref() {
        Some(ext) => VIDEO_EXTENSIONS.contains(&ext),
        None => false,
    }
}

fn register_one(
    state: &AppState,
    path: &Path,
    display_name: Option<&str>,
    source_uri: Option<String>,
) -> Result<RegisteredMedia, String> {
    if !path.is_file() {
        return Err("Uno de los archivos seleccionados no existe.".to_string());
    }
    let media_id = state
        .media_registry
        .register(UserMediaPath::new(path.to_path_buf()))
        .map_err(crate::errors::public_error)?;
    let url = state.media_url(&media_id)?;
    let name = display_name
        .filter(|value| !value.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            path.file_name()
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_else(|| "video".to_string())
        });
    Ok(RegisteredMedia {
        media_id: media_id.0,
        url,
        name,
        source_path: path.to_string_lossy().into_owned(),
        source_uri,
    })
}

pub fn resolve_media_path(state: &AppState, media_id: &str) -> Result<UserMediaPath, String> {
    let id = MediaId(media_id.to_string());
    state
        .media_registry
        .get(&id)
        .map_err(crate::errors::public_error)?
        .ok_or_else(|| "El medio ya no está registrado en esta sesión.".to_string())
}

pub fn fingerprint_for_path(path: &Path) -> Option<MediaFingerprintDto> {
    let metadata = std::fs::metadata(path).ok()?;
    let mtime_ms = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64);
    Some(MediaFingerprintDto {
        size: metadata.len(),
        mtime_ms,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn pick_native_media(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        state.ensure_android_runtime().await;
        let bridge = state.require_android_bridge()?;
        bridge.pick_video_uris(true).await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = &state;
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .add_filter("Videos", &VIDEO_EXTENSIONS)
                .blocking_pick_files()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(files) = picked else {
            return Ok(Vec::new());
        };
        let mut paths = Vec::with_capacity(files.len());
        for file_path in files {
            let path = file_path.into_path().map_err(crate::errors::public_error)?;
            paths.push(path.to_string_lossy().into_owned());
        }
        Ok(paths)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn register_media_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<RegisteredMedia>, String> {
    state.ensure_android_runtime().await;
    let mut registered: Vec<RegisteredMedia> = Vec::new();
    for raw in &paths {
        #[cfg(target_os = "android")]
        let next_item: Result<RegisteredMedia, String> = async {
            if codecut_engine_android::content_uri::is_content_uri(raw) {
                let uri = codecut_engine_android::content_uri::ContentUri::parse(raw)
                    .map_err(crate::errors::core_error)?;
                let bridge = state.require_android_bridge()?;
                let cache_dir = state
                    .saf_cache()
                    .map(|cache| cache.root().to_path_buf())
                    .unwrap_or_else(|| state.temp_root.join("saf-cache"));
                let max_bytes = codecut_core::constants::MAX_UPLOAD_FILE_MB * 1024 * 1024;
                let resolved =
                    codecut_engine_android::content_uri::AndroidSafBridge::resolve_content_uri(
                        bridge.as_ref(),
                        &uri,
                        &cache_dir,
                        max_bytes,
                    )
                    .await
                    .map_err(crate::errors::core_error)?;
                register_one(
                    &state,
                    &resolved.local_path,
                    Some(&resolved.display_name),
                    Some(resolved.source_uri.as_str().to_string()),
                )
            } else {
                register_one(&state, Path::new(raw), None, None)
            }
        }
        .await;

        #[cfg(not(target_os = "android"))]
        let next_item = register_one(&state, Path::new(raw), None, None);

        match next_item {
            Ok(item) => registered.push(item),
            Err(error) => {
                for item in &registered {
                    let _ = state
                        .media_registry
                        .release(&MediaId(item.media_id.clone()));
                }
                return Err(error);
            }
        }
    }

    #[cfg(target_os = "android")]
    if let Some(cache) = state.saf_cache() {
        let protected = state.media_registry.registered_paths().unwrap_or_default();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let _ = cache.evict_if_over_budget(
                codecut_engine_android::content_uri::DEFAULT_SAF_CACHE_MAX_BYTES,
                &protected,
            );
        })
        .await;
    }

    Ok(registered)
}

const MAX_SCAN_DEPTH: usize = 8;
const MAX_SCAN_VIDEOS: usize = 1000;

fn collect_videos(dir: &Path, depth: usize, output: &mut Vec<PathBuf>) {
    if depth > MAX_SCAN_DEPTH || output.len() >= MAX_SCAN_VIDEOS {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut items: Vec<(PathBuf, std::fs::FileType)> = Vec::new();
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        items.push((entry.path(), file_type));
    }
    items.sort_by(|a, b| a.0.to_string_lossy().cmp(&b.0.to_string_lossy()));
    for (path, file_type) in items {
        if output.len() >= MAX_SCAN_VIDEOS {
            break;
        }
        if file_type.is_dir() {
            collect_videos(&path, depth + 1, output);
        } else if file_type.is_file() && is_video_path(&path) {
            output.push(path);
        }
    }
}

#[tauri::command]
#[specta::specta]
pub async fn scan_folder_videos(folder: String) -> Result<Vec<String>, String> {
    let root = PathBuf::from(&folder);
    let videos = tauri::async_runtime::spawn_blocking(move || {
        if !root.is_dir() {
            return Err("La carpeta seleccionada no existe.".to_string());
        }
        let mut videos: Vec<PathBuf> = Vec::new();
        collect_videos(&root, 0, &mut videos);
        videos.sort_by(|a, b| a.to_string_lossy().cmp(&b.to_string_lossy()));
        Ok(videos)
    })
    .await
    .map_err(crate::errors::public_error)??;
    Ok(videos
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
#[specta::specta]
pub async fn probe_media(
    state: State<'_, AppState>,
    media_id: String,
) -> Result<codecut_core::traits::MediaProbeInfo, String> {
    state.ensure_android_runtime().await;
    let path = resolve_media_path(&state, &media_id)?;
    state
        .engine
        .probe(&path)
        .await
        .map_err(crate::errors::core_error)
}

#[tauri::command]
#[specta::specta]
pub async fn extract_waveform(
    state: State<'_, AppState>,
    media_id: String,
    num_peaks: Option<u32>,
) -> Result<Vec<f32>, String> {
    state.ensure_android_runtime().await;
    let path = resolve_media_path(&state, &media_id)?;
    let cancel = CancellationFlag::new();
    let on_progress: codecut_core::traits::ProgressCallback = std::sync::Arc::new(|_| {});
    let peaks = num_peaks.unwrap_or(200).max(1) as usize;
    state
        .engine
        .extract_waveform_with_peaks(&path, peaks, &cancel, &on_progress)
        .await
        .map_err(crate::errors::core_error)
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[tauri::command]
#[specta::specta]
pub async fn extract_thumbnail(
    state: State<'_, AppState>,
    media_id: String,
    time_sec: f64,
    width: Option<u32>,
) -> Result<Option<String>, String> {
    state.ensure_android_runtime().await;
    let path = resolve_media_path(&state, &media_id)?;
    let cancel = CancellationFlag::new();
    let target_width = width.unwrap_or(224).clamp(64, 640);
    let safe_time = if time_sec.is_finite() {
        time_sec.max(0.0)
    } else {
        0.0
    };
    let Some(jpeg_bytes) = state
        .engine
        .extract_thumbnail(&path, safe_time, target_width, &cancel)
        .await
        .map_err(crate::errors::core_error)?
    else {
        return Ok(None);
    };
    Ok(Some(format!(
        "data:image/jpeg;base64,{}",
        encode_base64(&jpeg_bytes)
    )))
}

#[tauri::command]
#[specta::specta]
pub async fn release_media(state: State<'_, AppState>, media_id: String) -> Result<bool, String> {
    state
        .media_registry
        .release(&MediaId(media_id))
        .map_err(crate::errors::public_error)
}

#[tauri::command]
#[specta::specta]
pub async fn media_fingerprint(
    state: State<'_, AppState>,
    media_id: String,
) -> Result<Option<MediaFingerprintDto>, String> {
    let path = resolve_media_path(&state, &media_id)?.into_path_buf();
    tauri::async_runtime::spawn_blocking(move || fingerprint_for_path(&path))
        .await
        .map_err(crate::errors::public_error)
}
