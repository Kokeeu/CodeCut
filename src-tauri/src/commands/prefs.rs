use tauri::State;

use crate::paths::write_file_atomic;
use crate::state::AppState;

const MAX_PREF_JSON_BYTES: usize = 16 * 1024 * 1024;

fn resolve_pref_filename(key: &str) -> Result<&'static str, String> {
    match key {
        "custom-templates" => Ok("custom-templates.json"),
        "custom-themes" => Ok("custom-themes.json"),
        "workspace-layout" => Ok("workspace-layout.json"),
        _ => Err("Clave de preferencia no permitida.".to_string()),
    }
}

#[tauri::command]
#[specta::specta]
pub async fn read_app_pref(
    state: State<'_, AppState>,
    key: String,
) -> Result<Option<String>, String> {
    let filename = resolve_pref_filename(key.trim())?;
    let target = state.data_dir.join("prefs").join(filename);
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
pub async fn write_app_pref(
    state: State<'_, AppState>,
    key: String,
    contents: String,
) -> Result<(), String> {
    let filename = resolve_pref_filename(key.trim())?;
    if contents.len() > MAX_PREF_JSON_BYTES {
        return Err("Las preferencias superan el tamaño máximo permitido.".to_string());
    }
    if serde_json::from_str::<serde_json::Value>(&contents).is_err() {
        return Err("El formato JSON de las preferencias no es válido.".to_string());
    }
    let target = state.data_dir.join("prefs").join(filename);
    tauri::async_runtime::spawn_blocking(move || write_file_atomic(&target, contents.as_bytes()))
        .await
        .map_err(crate::errors::public_error)?
}
