use std::path::{Path, PathBuf};

use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{CancellationFlag, MediaEngine};
use codecut_media_server::MediaId;
use serde::Serialize;
use tauri::State;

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

fn register_one(state: &AppState, path: &Path) -> Result<RegisteredMedia, String> {
    if !path.is_file() {
        return Err("Uno de los archivos seleccionados no existe.".to_string());
    }
    let media_id = state
        .media_registry
        .register(UserMediaPath::new(path.to_path_buf()))
        .map_err(crate::errors::public_error)?;
    let url = state.media_url(&media_id)?;
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "video".to_string());
    Ok(RegisteredMedia {
        media_id: media_id.0,
        url,
        name,
        source_path: path.to_string_lossy().into_owned(),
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
pub async fn register_media_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<RegisteredMedia>, String> {
    let mut registered: Vec<RegisteredMedia> = Vec::new();
    for raw in &paths {
        match register_one(&state, Path::new(raw)) {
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
    let path = resolve_media_path(&state, &media_id)?;
    let cancel = CancellationFlag::new();
    let on_progress: codecut_core::traits::ProgressCallback =
        std::sync::Arc::new(|_| {});
    let peaks = num_peaks.unwrap_or(200).max(1) as usize;
    state
        .engine
        .extract_waveform_with_peaks(&path, peaks, &cancel, &on_progress)
        .await
        .map_err(crate::errors::core_error)
}

#[tauri::command]
#[specta::specta]
pub async fn release_media(
    state: State<'_, AppState>,
    media_id: String,
) -> Result<bool, String> {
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
