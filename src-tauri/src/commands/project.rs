use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::State;
#[cfg(not(target_os = "android"))]
use tauri_plugin_dialog::DialogExt;

use crate::commands::media::RegisteredMedia;
use crate::paths::write_file_atomic;
use crate::project_library::{
    ProjectStorageKind, ProjectSummaryDto, RecordExternalProjectInput, SaveLibraryProjectInput,
};
use crate::state::AppState;

const MAX_PROJECT_FILE_BYTES: usize = 32 * 1024 * 1024;
#[cfg(not(target_os = "android"))]
const MAX_RELINK_SCAN_DEPTH: usize = 6;
#[cfg(not(target_os = "android"))]
const MAX_RELINK_SCAN_VIDEOS: usize = 2000;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileDto {
    pub name: String,
    pub contents: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaExistenceEntry {
    pub name: String,
    #[serde(default)]
    pub source_path: Option<String>,
    #[serde(default)]
    pub source_uri: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MissingMediaDto {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_uri: Option<String>,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RelinkMissingEntry {
    pub file_id: String,
    pub name: String,
    #[serde(default)]
    pub expected_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RelinkedFolderMatch {
    pub file_id: String,
    pub media: RegisteredMedia,
}

fn autosave_path(state: &AppState) -> PathBuf {
    state.data_dir.join("autosave.json")
}

fn read_project_at_path_blocking(path: &Path) -> Result<ProjectFileDto, String> {
    let contents = std::fs::read_to_string(path).map_err(crate::errors::public_error)?;
    if contents.len() > MAX_PROJECT_FILE_BYTES {
        return Err("El archivo de proyecto supera el tamaño máximo permitido.".to_string());
    }
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "proyecto.siwocut".to_string());
    Ok(ProjectFileDto {
        name,
        contents,
        path: Some(path.to_string_lossy().into_owned()),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn save_project_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    suggested_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    if contents.len() > MAX_PROJECT_FILE_BYTES {
        return Err("El archivo de proyecto supera el tamaño máximo permitido.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_file_name(&suggested_name)
                .add_filter("Proyecto SiwoCut", &["siwocut", "codecut", "json"])
                .blocking_save_file()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let destination: PathBuf = file_path.into_path().map_err(crate::errors::public_error)?;
        let destination_for_write = destination.clone();
        let protected = state.protected_media_paths()?;
        tauri::async_runtime::spawn_blocking(move || {
            crate::paths::check_output_path(&destination_for_write, &protected)?;
            write_file_atomic(&destination_for_write, contents.as_bytes())
        })
        .await
        .map_err(crate::errors::public_error)??;
        state.authorize_project_path(&destination);
        Ok(Some(destination.to_string_lossy().into_owned()))
    }
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        let bridge = state.require_android_bridge()?;
        let lower_name = suggested_name.to_ascii_lowercase();
        let mime = if lower_name.ends_with(".siwocut") || lower_name.ends_with(".codecut") {
            "application/octet-stream"
        } else {
            "application/json"
        };
        bridge
            .save_text_document(&suggested_name, mime, &contents)
            .await
    }
}

#[tauri::command]
#[specta::specta]
pub async fn write_project_path(
    state: State<'_, AppState>,
    path: String,
    contents: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = (&state, &path, &contents);
        Err("El guardado directo por ruta solo está disponible en escritorio.".to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        if contents.len() > MAX_PROJECT_FILE_BYTES {
            return Err("El archivo de proyecto supera el tamaño máximo permitido.".to_string());
        }
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err("La ruta del proyecto no es válida.".to_string());
        }
        let Some(authorized_target) = state.resolve_authorized_project_path(Path::new(trimmed))
        else {
            return Err(
                "La ruta del proyecto no fue autorizada en esta sesión. Usa «Guardar como…»."
                    .to_string(),
            );
        };
        let protected = state.protected_media_paths()?;
        tauri::async_runtime::spawn_blocking(move || {
            crate::paths::check_output_path(&authorized_target, &protected)?;
            write_file_atomic(&authorized_target, contents.as_bytes())
        })
        .await
        .map_err(crate::errors::public_error)?
    }
}

#[tauri::command]
#[specta::specta]
pub async fn open_project_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<ProjectFileDto>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .add_filter("Proyecto SiwoCut", &["siwocut", "codecut", "json"])
                .blocking_pick_file()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path: PathBuf = file_path.into_path().map_err(crate::errors::public_error)?;
        let path_for_read = path.clone();
        let dto = tauri::async_runtime::spawn_blocking(move || {
            read_project_at_path_blocking(&path_for_read)
        })
        .await
        .map_err(crate::errors::public_error)??;
        state.authorize_project_path(&path);
        Ok(Some(dto))
    }
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        let bridge = state.require_android_bridge()?;
        let Some((name, contents)) = bridge.open_text_document("application/json").await? else {
            return Ok(None);
        };
        Ok(Some(ProjectFileDto {
            name,
            contents,
            path: None,
        }))
    }
}

#[tauri::command]
#[specta::specta]
pub async fn open_project_at_path(
    state: State<'_, AppState>,
    path: String,
) -> Result<ProjectFileDto, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (&state, &path);
        Err("La apertura directa por ruta solo está disponible en escritorio.".to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let candidate = PathBuf::from(path.trim());
        let is_authorized = state.resolve_authorized_project_path(&candidate).is_some()
            || state.project_library.is_known_external_path(&candidate);
        if !is_authorized {
            return Err("La ruta del proyecto no está autorizada.".to_string());
        }
        let read_path = candidate.clone();
        let dto =
            tauri::async_runtime::spawn_blocking(move || read_project_at_path_blocking(&read_path))
                .await
                .map_err(crate::errors::public_error)??;
        state.authorize_project_path(&candidate);
        Ok(dto)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn take_pending_open_project(
    state: State<'_, AppState>,
) -> Result<Option<ProjectFileDto>, String> {
    let Some(path) = state.take_pending_open_project() else {
        return Ok(None);
    };
    state.authorize_project_path(&path);
    let dto = tauri::async_runtime::spawn_blocking(move || read_project_at_path_blocking(&path))
        .await
        .map_err(crate::errors::public_error)??;
    Ok(Some(dto))
}

#[tauri::command]
#[specta::specta]
pub async fn list_projects(state: State<'_, AppState>) -> Result<Vec<ProjectSummaryDto>, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.list_projects())
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn load_library_project(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<String, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.load_library_project(&project_id))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn save_library_project(
    state: State<'_, AppState>,
    input: SaveLibraryProjectInput,
) -> Result<ProjectSummaryDto, String> {
    if input.contents.len() > MAX_PROJECT_FILE_BYTES {
        return Err("El archivo de proyecto supera el tamaño máximo permitido.".to_string());
    }
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.save_library_project(input))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn record_external_project(
    state: State<'_, AppState>,
    input: RecordExternalProjectInput,
) -> Result<ProjectSummaryDto, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.record_external_project(input))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn delete_library_project(
    state: State<'_, AppState>,
    project_id: String,
    kind: ProjectStorageKind,
) -> Result<bool, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.delete_project_entry(&project_id, kind))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn duplicate_library_project(
    state: State<'_, AppState>,
    project_id: String,
    new_id: String,
    new_name: String,
) -> Result<ProjectSummaryDto, String> {
    let now_ms = codecut_core::jobs::now_ms();
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || {
        library.duplicate_library_project(&project_id, &new_id, &new_name, now_ms)
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn rename_library_project(
    state: State<'_, AppState>,
    project_id: String,
    new_name: String,
) -> Result<Option<ProjectSummaryDto>, String> {
    let now_ms = codecut_core::jobs::now_ms();
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || {
        library.rename_library_project(&project_id, &new_name, now_ms)
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn save_project_cover(
    state: State<'_, AppState>,
    project_id: String,
    data_url: String,
) -> Result<(), String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.save_project_cover(&project_id, &data_url))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn save_project_asset(
    state: State<'_, AppState>,
    project_id: String,
    asset_id: String,
    data_url: String,
) -> Result<(), String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || {
        library.save_project_asset(&project_id, &asset_id, &data_url)
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn load_project_asset(
    state: State<'_, AppState>,
    project_id: String,
    asset_id: String,
) -> Result<Option<String>, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.load_project_asset(&project_id, &asset_id))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn save_project_autosave(
    state: State<'_, AppState>,
    project_id: String,
    contents: String,
) -> Result<(), String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || {
        library.save_project_autosave(&project_id, &contents)
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn load_project_autosave(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Option<String>, String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.load_project_autosave(&project_id))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn clear_project_autosave(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<(), String> {
    let library = std::sync::Arc::clone(&state.project_library);
    tauri::async_runtime::spawn_blocking(move || library.clear_project_autosave(&project_id))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn save_autosave(state: State<'_, AppState>, contents: String) -> Result<(), String> {
    let target = autosave_path(&state);
    tauri::async_runtime::spawn_blocking(move || write_file_atomic(&target, contents.as_bytes()))
        .await
        .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn load_autosave(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let target = autosave_path(&state);
    tauri::async_runtime::spawn_blocking(move || match std::fs::read_to_string(&target) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(crate::errors::public_error(error)),
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn clear_autosave(state: State<'_, AppState>) -> Result<(), String> {
    let target = autosave_path(&state);
    tauri::async_runtime::spawn_blocking(move || match std::fs::remove_file(&target) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(crate::errors::public_error(error)),
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn check_missing_media(
    app: tauri::AppHandle,
    entries: Vec<MediaExistenceEntry>,
) -> Result<Vec<MissingMediaDto>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = &app;
        tauri::async_runtime::spawn_blocking(move || {
            let mut missing = Vec::new();
            for entry in entries {
                let exists = match entry.source_path.as_deref() {
                    Some(path) if !path.is_empty() => Path::new(path).is_file(),
                    _ => false,
                };
                if !exists {
                    missing.push(MissingMediaDto {
                        name: entry.name,
                        source_path: entry.source_path,
                        source_uri: entry.source_uri,
                    });
                }
            }
            missing
        })
        .await
        .map_err(crate::errors::public_error)
    }
    #[cfg(target_os = "android")]
    {
        let bridge = app
            .try_state::<AppState>()
            .and_then(|state| state.android_bridge.clone());
        let mut missing = Vec::new();
        for entry in entries {
            let local_exists = match entry.source_path.as_deref() {
                Some(path) if !path.is_empty() => Path::new(path).is_file(),
                _ => false,
            };
            let uri_readable = if local_exists {
                true
            } else if let (Some(raw_uri), Some(bridge_ref)) =
                (entry.source_uri.as_deref(), bridge.as_ref())
            {
                match codecut_engine_android::content_uri::ContentUri::parse(raw_uri) {
                    Ok(parsed) => {
                        codecut_engine_android::content_uri::AndroidSafBridge::can_read_content_uri(
                            bridge_ref.as_ref(),
                            &parsed,
                        )
                        .await
                        .unwrap_or(false)
                    }
                    Err(_) => false,
                }
            } else {
                false
            };
            if !uri_readable {
                missing.push(MissingMediaDto {
                    name: entry.name,
                    source_path: entry.source_path,
                    source_uri: entry.source_uri,
                });
            }
        }
        Ok(missing)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn relink_media_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    file_name: String,
) -> Result<Option<RegisteredMedia>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_title(format!("Re-vincular {file_name}"))
                .add_filter(
                    "Medios",
                    &[
                        "mp4", "mov", "webm", "mkv", "m4v", "avi", "mpg", "mpeg", "ogv", "3gp",
                        "mts", "m2ts", "mp3", "wav", "m4a", "aac", "ogg", "flac", "opus",
                    ],
                )
                .blocking_pick_file()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path: PathBuf = file_path.into_path().map_err(crate::errors::public_error)?;
        let registered = crate::commands::media::register_media_paths(
            state,
            vec![path.to_string_lossy().into_owned()],
        )
        .await?;
        Ok(registered.into_iter().next())
    }
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        let bridge = state.require_android_bridge()?;
        let uri_opt = if crate::commands::media::is_audio_path(Path::new(&file_name)) {
            bridge.pick_audio_uris(false).await?.into_iter().next()
        } else {
            bridge.pick_video_uri().await?
        };
        let Some(uri) = uri_opt else {
            return Ok(None);
        };
        let registered = crate::commands::media::register_media_paths(state, vec![uri]).await?;
        Ok(registered.into_iter().next())
    }
}

#[cfg(not(target_os = "android"))]
struct ScannedCandidate {
    path: PathBuf,
    name_lower: String,
    size: u64,
}

#[cfg(not(target_os = "android"))]
fn collect_relink_candidates(dir: &Path, depth: usize, output: &mut Vec<ScannedCandidate>) {
    if depth > MAX_RELINK_SCAN_DEPTH || output.len() >= MAX_RELINK_SCAN_VIDEOS {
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
        if output.len() >= MAX_RELINK_SCAN_VIDEOS {
            break;
        }
        if file_type.is_dir() {
            collect_relink_candidates(&path, depth + 1, output);
        } else if file_type.is_file() && crate::commands::media::is_media_path(&path) {
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            if meta.len() == 0 {
                continue;
            }
            let name_lower = path
                .file_name()
                .map(|n| n.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            output.push(ScannedCandidate {
                path,
                name_lower,
                size: meta.len(),
            });
        }
    }
}

#[tauri::command]
#[specta::specta]
pub async fn relink_media_folder(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    missing_entries: Vec<RelinkMissingEntry>,
) -> Result<Vec<RelinkedFolderMatch>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (&app, &state, &missing_entries);
        Ok(Vec::new())
    }
    #[cfg(not(target_os = "android"))]
    {
        if missing_entries.is_empty() {
            return Ok(Vec::new());
        }
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_title("Seleccionar carpeta para re-vincular videos")
                .blocking_pick_folder()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(folder_path) = picked else {
            return Ok(Vec::new());
        };
        let folder: PathBuf = folder_path
            .into_path()
            .map_err(crate::errors::public_error)?;
        let candidates = tauri::async_runtime::spawn_blocking(move || {
            let mut found = Vec::new();
            collect_relink_candidates(&folder, 0, &mut found);
            found
        })
        .await
        .map_err(crate::errors::public_error)?;
        if candidates.is_empty() {
            return Ok(Vec::new());
        }

        let mut matched: Vec<RelinkedFolderMatch> = Vec::new();
        let mut matched_ids: HashSet<String> = HashSet::new();
        let mut used_paths: HashSet<PathBuf> = HashSet::new();

        // Pasada 1: nombre exacto + tamaño exacto.
        for entry in &missing_entries {
            let Some(expected_size) = entry.expected_size.filter(|s| *s > 0) else {
                continue;
            };
            let target_name = entry.name.to_lowercase();
            if let Some(candidate) = candidates.iter().find(|c| {
                !used_paths.contains(&c.path)
                    && c.size == expected_size
                    && c.name_lower == target_name
            }) {
                if let Ok(media) =
                    crate::commands::media::register_one(&state, &candidate.path, None, None)
                {
                    used_paths.insert(candidate.path.clone());
                    matched_ids.insert(entry.file_id.clone());
                    matched.push(RelinkedFolderMatch {
                        file_id: entry.file_id.clone(),
                        media,
                    });
                }
            }
        }

        // Pasada 2: tamaño exacto por fingerprint (por si se renombró).
        for entry in &missing_entries {
            if matched_ids.contains(&entry.file_id) {
                continue;
            }
            let Some(expected_size) = entry.expected_size.filter(|s| *s > 0) else {
                continue;
            };
            if let Some(candidate) = candidates
                .iter()
                .find(|c| !used_paths.contains(&c.path) && c.size == expected_size)
            {
                if let Ok(media) =
                    crate::commands::media::register_one(&state, &candidate.path, None, None)
                {
                    used_paths.insert(candidate.path.clone());
                    matched_ids.insert(entry.file_id.clone());
                    matched.push(RelinkedFolderMatch {
                        file_id: entry.file_id.clone(),
                        media,
                    });
                }
            }
        }

        // Pasada 3: nombre exacto sin depender del tamaño.
        for entry in &missing_entries {
            if matched_ids.contains(&entry.file_id) {
                continue;
            }
            let target_name = entry.name.to_lowercase();
            if let Some(candidate) = candidates
                .iter()
                .find(|c| !used_paths.contains(&c.path) && c.name_lower == target_name)
            {
                if let Ok(media) =
                    crate::commands::media::register_one(&state, &candidate.path, None, None)
                {
                    used_paths.insert(candidate.path.clone());
                    matched_ids.insert(entry.file_id.clone());
                    matched.push(RelinkedFolderMatch {
                        file_id: entry.file_id.clone(),
                        media,
                    });
                }
            }
        }

        Ok(matched)
    }
}
