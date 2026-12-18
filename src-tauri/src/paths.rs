use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

pub fn fonts_dir_candidates(app: &AppHandle) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir.join("fonts"));
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("assets").join("fonts"));
        candidates.push(resource_dir.join("_up_").join("assets").join("fonts"));
        candidates.push(resource_dir.join("fonts"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("assets").join("fonts"));
            candidates.push(parent.join("fonts"));
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest_dir.join("..").join("assets").join("fonts"));
    candidates.push(manifest_dir.join("assets").join("fonts"));
    candidates
}

pub fn resolve_fonts_dir(app: &AppHandle) -> PathBuf {
    for candidate in fonts_dir_candidates(app) {
        if candidate.join("Inter-Bold.ttf").is_file() {
            return candidate;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("assets")
        .join("fonts")
}

pub fn sidecar_search_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        dirs.push(resource_dir.clone());
        dirs.push(resource_dir.join("binaries"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
            dirs.push(parent.join("binaries"));
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    dirs.push(manifest_dir.join("binaries"));
    dirs.push(manifest_dir.clone());
    dirs
}

pub fn temp_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_cache_dir().map_err(|error| {
        tracing::error!(error = %error, "No se pudo resolver la carpeta temporal");
        "No se pudo preparar la carpeta temporal.".to_string()
    })?;
    let root = base.join("siwocut-temp");
    std::fs::create_dir_all(&root).map_err(|error| {
        tracing::error!(error = %error, "No se pudo crear la carpeta temporal");
        "No se pudo preparar la carpeta temporal.".to_string()
    })?;
    Ok(root)
}

pub fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|error| {
        tracing::error!(error = %error, "No se pudo resolver la carpeta de datos");
        "No se pudo preparar la carpeta de datos de la aplicación.".to_string()
    })?;
    std::fs::create_dir_all(&dir).map_err(|error| {
        tracing::error!(error = %error, "No se pudo crear la carpeta de datos");
        "No se pudo preparar la carpeta de datos de la aplicación.".to_string()
    })?;
    Ok(dir)
}

const LEGACY_APP_DATA_ID: &str = "com.codecut.editor";
const LEGACY_MIGRATION_MARKER: &str = "siwocut-migration-v1.done";

fn copy_missing_recursive(source: &Path, destination: &Path) {
    let Ok(entries) = std::fs::read_dir(source) else {
        return;
    };
    for entry in entries.flatten() {
        let target = destination.join(entry.file_name());
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            let _ = std::fs::create_dir_all(&target);
            copy_missing_recursive(&entry.path(), &target);
        } else if kind.is_file() && !target.exists() {
            if let Some(parent) = target.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::copy(entry.path(), &target);
        }
    }
}

pub fn migrate_legacy_app_data(data_dir: &Path) {
    let marker = data_dir.join(LEGACY_MIGRATION_MARKER);
    if marker.exists() {
        return;
    }
    let Some(parent) = data_dir.parent() else {
        return;
    };
    let legacy_dir = parent.join(LEGACY_APP_DATA_ID);
    if legacy_dir == data_dir || !legacy_dir.is_dir() {
        return;
    }
    copy_missing_recursive(&legacy_dir, data_dir);
    let _ = std::fs::write(&marker, b"ok");
}

pub fn media_cache_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_cache_dir().map_err(|error| {
        tracing::error!(error = %error, "No se pudo resolver la carpeta de caché");
        "No se pudo preparar la carpeta de caché de medios.".to_string()
    })?;
    let root = base.join("media-cache");
    std::fs::create_dir_all(&root).map_err(|error| {
        tracing::error!(error = %error, "No se pudo crear la carpeta de caché de medios");
        "No se pudo preparar la carpeta de caché de medios.".to_string()
    })?;
    Ok(root)
}

#[cfg(not(target_os = "android"))]
pub fn check_output_path(
    target: &Path,
    protected: &std::collections::HashSet<PathBuf>,
) -> Result<(), String> {
    let conflict = || "Elige otro destino para conservar el archivo original.".to_string();
    if protected.contains(target) {
        return Err(conflict());
    }
    if !target.try_exists().map_err(crate::errors::public_error)? {
        return Ok(());
    }
    let destination = same_file::Handle::from_path(target).map_err(crate::errors::public_error)?;
    for path in protected {
        match same_file::Handle::from_path(path) {
            Ok(source) if source == destination => return Err(conflict()),
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("No se pudo verificar el destino. Elige un nombre nuevo.".into()),
        }
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
pub fn copy_export_atomic(
    source: &Path,
    target: &Path,
    protected: &std::collections::HashSet<PathBuf>,
) -> Result<(), String> {
    check_output_path(target, protected)?;
    let temp = target.with_file_name(format!(".siwocut-{}.tmp", uuid::Uuid::new_v4()));
    let mut input = std::fs::File::open(source).map_err(crate::errors::public_error)?;
    let mut output = std::fs::File::create_new(&temp).map_err(crate::errors::public_error)?;
    let result = std::io::copy(&mut input, &mut output).and_then(|_| output.sync_all());
    drop(output);
    if let Err(error) = result.and_then(|_| std::fs::rename(&temp, target)) {
        let _ = std::fs::remove_file(&temp);
        return Err(crate::errors::public_error(error));
    }
    Ok(())
}

pub fn write_file_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let Some(parent) = target.parent() else {
        return Err("La ruta de destino no es válida.".to_string());
    };
    let Some(file_name) = target.file_name().and_then(|value| value.to_str()) else {
        return Err("El nombre del archivo de destino no es válido.".to_string());
    };
    std::fs::create_dir_all(parent).map_err(crate::errors::public_error)?;
    let temp = parent.join(format!("{file_name}.{}.tmp", uuid::Uuid::new_v4()));
    if let Err(error) = std::fs::write(&temp, bytes) {
        let _ = std::fs::remove_file(&temp);
        return Err(crate::errors::public_error(error));
    }
    if let Err(error) = std::fs::rename(&temp, target) {
        let _ = std::fs::remove_file(&temp);
        return Err(crate::errors::public_error(error));
    }
    Ok(())
}

pub fn cleanup_orphan_temp_dirs(root: &Path) {
    let Ok(canonical_root) = std::fs::canonicalize(root) else {
        return;
    };
    let Ok(entries) = std::fs::read_dir(&canonical_root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
        if !is_dir {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("job-") {
            continue;
        }
        let Ok(canonical) = std::fs::canonicalize(&path) else {
            continue;
        };
        if canonical.starts_with(&canonical_root) && canonical != canonical_root {
            let _ = std::fs::remove_dir_all(&canonical);
        }
    }
}
