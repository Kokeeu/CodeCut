use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::State;
#[cfg(not(target_os = "android"))]
use tauri_plugin_dialog::DialogExt;

use crate::commands::media::RegisteredMedia;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileDto {
    pub name: String,
    pub contents: String,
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

fn autosave_path(state: &AppState) -> PathBuf {
    state.data_dir.join("autosave.json")
}

#[tauri::command]
#[specta::specta]
pub async fn save_project_file(
    app: tauri::AppHandle,
    suggested_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_file_name(&suggested_name)
                .add_filter("Proyecto Codecut", &["json"])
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
        let destination_for_write = destination.clone();
        tauri::async_runtime::spawn_blocking(move || {
            std::fs::write(&destination_for_write, contents).map_err(crate::errors::public_error)
        })
        .await
        .map_err(crate::errors::public_error)??;
        Ok(Some(destination.to_string_lossy().into_owned()))
    }
    #[cfg(target_os = "android")]
    {
        let state = app
            .try_state::<AppState>()
            .ok_or_else(|| "El estado de la aplicación no está disponible.".to_string())?;
        let bridge = state.require_android_bridge()?;
        bridge
            .save_text_document(&suggested_name, "application/json", &contents)
            .await
    }
}

#[tauri::command]
#[specta::specta]
pub async fn open_project_file(
    app: tauri::AppHandle,
) -> Result<Option<ProjectFileDto>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .add_filter("Proyecto Codecut", &["json"])
                .blocking_pick_file()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path: PathBuf = file_path
            .into_path()
            .map_err(crate::errors::public_error)?;
        let path_for_read = path.clone();
        let contents = tauri::async_runtime::spawn_blocking(move || {
            std::fs::read_to_string(&path_for_read).map_err(crate::errors::public_error)
        })
        .await
        .map_err(crate::errors::public_error)??;
        let name = path
            .file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_else(|| "proyecto.json".to_string());
        Ok(Some(ProjectFileDto { name, contents }))
    }
    #[cfg(target_os = "android")]
    {
        let state = app
            .try_state::<AppState>()
            .ok_or_else(|| "El estado de la aplicación no está disponible.".to_string())?;
        let bridge = state.require_android_bridge()?;
        let Some((name, contents)) = bridge.open_text_document("application/json").await? else {
            return Ok(None);
        };
        Ok(Some(ProjectFileDto { name, contents }))
    }
}

#[tauri::command]
#[specta::specta]
pub async fn save_autosave(
    state: State<'_, AppState>,
    contents: String,
) -> Result<(), String> {
    let data_dir = state.data_dir.clone();
    let target = autosave_path(&state);
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&data_dir).map_err(crate::errors::public_error)?;
        let temp = data_dir.join(format!("autosave-{}.tmp", uuid::Uuid::new_v4()));
        if let Err(error) = std::fs::write(&temp, contents) {
            let _ = std::fs::remove_file(&temp);
            return Err(crate::errors::public_error(error));
        }
        if let Err(error) = std::fs::rename(&temp, &target) {
            let _ = std::fs::remove_file(&temp);
            return Err(crate::errors::public_error(error));
        }
        Ok(())
    })
    .await
    .map_err(crate::errors::public_error)?
}

#[tauri::command]
#[specta::specta]
pub async fn load_autosave(
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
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
                    "Videos",
                    &[
                        "mp4", "mov", "webm", "mkv", "m4v", "avi", "mpg", "mpeg", "ogv", "3gp",
                        "mts", "m2ts",
                    ],
                )
                .blocking_pick_file()
        })
        .await
        .map_err(crate::errors::public_error)?;
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path: PathBuf = file_path
            .into_path()
            .map_err(crate::errors::public_error)?;
        let registered = crate::commands::media::register_media_paths(
            state,
            vec![path.to_string_lossy().into_owned()],
        )
        .await?;
        Ok(registered.into_iter().next())
    }
    #[cfg(target_os = "android")]
    {
        let _ = (&app, &file_name);
        let bridge = state.require_android_bridge()?;
        let Some(uri) = bridge.pick_video_uri().await? else {
            return Ok(None);
        };
        let registered = crate::commands::media::register_media_paths(state, vec![uri]).await?;
        Ok(registered.into_iter().next())
    }
}
