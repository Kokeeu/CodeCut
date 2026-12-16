use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use codecut_core::constants::PNG_SIGNATURE;
use codecut_core::temp::strip_windows_verbatim_prefix;
use serde::{Deserialize, Serialize};

use crate::paths::write_file_atomic;

const MAX_PROJECT_ID_LEN: usize = 64;
const MAX_ASSET_ID_LEN: usize = 80;
const MAX_COVER_BYTES: usize = 512 * 1024;
const MAX_ASSET_BYTES: usize = 15 * 1024 * 1024;
const MAX_EXTERNAL_RECENT: usize = 25;
const JPEG_SIGNATURE: [u8; 3] = [0xff, 0xd8, 0xff];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ProjectStorageKind {
    Library,
    External,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIndexEntry {
    pub id: String,
    pub name: String,
    pub kind: ProjectStorageKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub updated_at: i64,
    pub clip_count: u32,
    pub duration_sec: f64,
    pub has_cover: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummaryDto {
    pub id: String,
    pub name: String,
    pub kind: ProjectStorageKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub updated_at: i64,
    pub clip_count: u32,
    pub duration_sec: f64,
    pub has_cover: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_data_url: Option<String>,
    pub file_exists: bool,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveLibraryProjectInput {
    pub id: String,
    pub name: String,
    pub contents: String,
    pub clip_count: u32,
    pub duration_sec: f64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RecordExternalProjectInput {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub clip_count: u32,
    pub duration_sec: f64,
    pub updated_at: i64,
}

pub fn validate_project_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_PROJECT_ID_LEN
        || trimmed == "."
        || trimmed == ".."
        || trimmed.starts_with('.')
        || !trimmed
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err("Identificador de proyecto no válido.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_asset_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_ASSET_ID_LEN
        || trimmed.starts_with('.')
        || trimmed.ends_with('.')
        || trimmed.contains("..")
        || !trimmed.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_' || byte == b'.'
        })
    {
        return Err("Identificador de asset no válido.".to_string());
    }
    Ok(trimmed.to_string())
}

fn sanitize_project_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        "Proyecto sin título".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn decode_base64_byte(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn decode_base64_bytes(encoded: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
    let clean = encoded.trim();
    let bytes = clean.as_bytes();
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return Err("Los datos de imagen en base64 no son válidos.".to_string());
    }
    let padding = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let decoded_len = (bytes.len() / 4).saturating_mul(3).saturating_sub(padding);
    if decoded_len == 0 || decoded_len > max_bytes {
        return Err("La imagen supera el tamaño máximo permitido.".to_string());
    }
    let mut output = Vec::with_capacity(decoded_len);
    let total_chunks = bytes.len() / 4;
    for (chunk_idx, chunk) in bytes.chunks_exact(4).enumerate() {
        let is_last = chunk_idx + 1 == total_chunks;
        let invalid = || "Los datos de imagen no son válidos.".to_string();
        let v0 = decode_base64_byte(chunk[0]).ok_or_else(invalid)?;
        let v1 = decode_base64_byte(chunk[1]).ok_or_else(invalid)?;
        output.push((v0 << 2) | (v1 >> 4));
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return Err(invalid());
            }
            break;
        }
        let v2 = decode_base64_byte(chunk[2]).ok_or_else(invalid)?;
        output.push((v1 << 4) | (v2 >> 2));
        if chunk[3] == b'=' {
            if !is_last {
                return Err(invalid());
            }
            break;
        }
        let v3 = decode_base64_byte(chunk[3]).ok_or_else(invalid)?;
        output.push((v2 << 6) | v3);
    }
    Ok(output)
}

fn encode_base64_bytes(input: &[u8]) -> String {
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

fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&JPEG_SIGNATURE) {
        Some("image/jpeg")
    } else if bytes.starts_with(&PNG_SIGNATURE) {
        Some("image/png")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

fn decode_image_data_url(data_url: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
    let Some((header, payload)) = data_url.trim().split_once(',') else {
        return Err("La imagen no tiene un formato data URL válido.".to_string());
    };
    if !header.starts_with("data:image/") || !header.ends_with(";base64") {
        return Err("Solo se admiten imágenes codificadas en base64.".to_string());
    }
    let bytes = decode_base64_bytes(payload, max_bytes)?;
    if detect_image_mime(&bytes).is_none() {
        return Err("El archivo de imagen no corresponde a JPEG, PNG ni WebP.".to_string());
    }
    Ok(bytes)
}

fn encode_image_data_url(bytes: &[u8]) -> Option<String> {
    let mime = detect_image_mime(bytes)?;
    Some(format!("data:{mime};base64,{}", encode_base64_bytes(bytes)))
}

pub struct ProjectLibrary {
    data_dir: PathBuf,
    io_lock: Mutex<()>,
}

impl ProjectLibrary {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            io_lock: Mutex::new(()),
        }
    }

    fn index_path(&self) -> PathBuf {
        self.data_dir.join("projects-index.json")
    }

    fn projects_root_canonical(&self) -> Result<PathBuf, String> {
        let root = self.data_dir.join("projects");
        fs::create_dir_all(&root).map_err(crate::errors::public_error)?;
        let canonical = fs::canonicalize(&root).map_err(crate::errors::public_error)?;
        Ok(strip_windows_verbatim_prefix(&canonical))
    }

    fn confined_project_dir(&self, project_id: &str) -> Result<PathBuf, String> {
        let safe_id = validate_project_id(project_id)?;
        let root = self.projects_root_canonical()?;
        let dir = root.join(&safe_id);
        fs::create_dir_all(&dir).map_err(crate::errors::public_error)?;
        let canonical_dir = strip_windows_verbatim_prefix(
            &fs::canonicalize(&dir).map_err(crate::errors::public_error)?,
        );
        if !canonical_dir.starts_with(&root) || canonical_dir == root {
            return Err("La carpeta del proyecto escapó del directorio gestionado.".to_string());
        }
        Ok(canonical_dir)
    }

    fn existing_project_dir(&self, project_id: &str) -> Result<Option<PathBuf>, String> {
        let safe_id = validate_project_id(project_id)?;
        let root = self.projects_root_canonical()?;
        let dir = root.join(&safe_id);
        if !dir.exists() {
            return Ok(None);
        }
        let canonical_dir = strip_windows_verbatim_prefix(
            &fs::canonicalize(&dir).map_err(crate::errors::public_error)?,
        );
        if !canonical_dir.starts_with(&root) || canonical_dir == root {
            return Err("La carpeta del proyecto escapó del directorio gestionado.".to_string());
        }
        Ok(Some(canonical_dir))
    }

    fn read_index_locked(&self) -> Vec<ProjectIndexEntry> {
        let path = self.index_path();
        let Ok(bytes) = fs::read(&path) else {
            return Vec::new();
        };
        serde_json::from_slice::<Vec<ProjectIndexEntry>>(&bytes).unwrap_or_default()
    }

    fn write_index_locked(&self, entries: &[ProjectIndexEntry]) -> Result<(), String> {
        let mut trimmed = entries.to_vec();
        trimmed.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        let mut external_kept = 0usize;
        trimmed.retain(|entry| match entry.kind {
            ProjectStorageKind::Library => true,
            ProjectStorageKind::External => {
                if external_kept < MAX_EXTERNAL_RECENT {
                    external_kept += 1;
                    true
                } else {
                    false
                }
            }
        });
        let bytes = serde_json::to_vec_pretty(&trimmed).map_err(crate::errors::public_error)?;
        write_file_atomic(&self.index_path(), &bytes)
    }

    fn to_summary_locked(&self, entry: &ProjectIndexEntry) -> ProjectSummaryDto {
        let (cover_data_url, file_exists) = match entry.kind {
            ProjectStorageKind::Library => {
                let project_exists = self
                    .existing_project_dir(&entry.id)
                    .ok()
                    .flatten()
                    .map(|dir| dir.join("project.json").is_file())
                    .unwrap_or(false);
                let cover = if entry.has_cover {
                    self.existing_project_dir(&entry.id)
                        .ok()
                        .flatten()
                        .and_then(|dir| fs::read(dir.join("cover.jpg")).ok())
                        .filter(|bytes| bytes.len() <= MAX_COVER_BYTES)
                        .and_then(|bytes| encode_image_data_url(&bytes))
                } else {
                    None
                };
                (cover, project_exists)
            }
            ProjectStorageKind::External => {
                let exists = entry
                    .file_path
                    .as_deref()
                    .is_some_and(|raw| Path::new(raw).is_file());
                (None, exists)
            }
        };
        ProjectSummaryDto {
            id: entry.id.clone(),
            name: entry.name.clone(),
            kind: entry.kind.clone(),
            file_path: entry.file_path.clone(),
            updated_at: entry.updated_at,
            clip_count: entry.clip_count,
            duration_sec: if entry.duration_sec.is_finite() {
                entry.duration_sec.max(0.0)
            } else {
                0.0
            },
            has_cover: cover_data_url.is_some() || entry.has_cover,
            cover_data_url,
            file_exists,
        }
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectSummaryDto>, String> {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let mut index = self.read_index_locked();
        index.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        Ok(index
            .iter()
            .map(|entry| self.to_summary_locked(entry))
            .collect())
    }

    pub fn is_known_external_path(&self, candidate: &Path) -> bool {
        let Ok(canonical_candidate) = fs::canonicalize(candidate) else {
            return false;
        };
        let normalized_candidate = strip_windows_verbatim_prefix(&canonical_candidate);
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let index = self.read_index_locked();
        index.iter().any(|entry| {
            entry.kind == ProjectStorageKind::External
                && entry
                    .file_path
                    .as_deref()
                    .and_then(|raw| fs::canonicalize(raw).ok())
                    .map(|p| strip_windows_verbatim_prefix(&p))
                    .is_some_and(|known| known == normalized_candidate)
        })
    }

    pub fn save_library_project(
        &self,
        input: SaveLibraryProjectInput,
    ) -> Result<ProjectSummaryDto, String> {
        let safe_id = validate_project_id(&input.id)?;
        let safe_name = sanitize_project_name(&input.name);
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let dir = self.confined_project_dir(&safe_id)?;
        write_file_atomic(&dir.join("project.json"), input.contents.as_bytes())?;
        let has_cover = dir.join("cover.jpg").is_file();

        let mut index = self.read_index_locked();
        index.retain(|item| !(item.id == safe_id && item.kind == ProjectStorageKind::Library));
        let entry = ProjectIndexEntry {
            id: safe_id,
            name: safe_name,
            kind: ProjectStorageKind::Library,
            file_path: None,
            updated_at: input.updated_at,
            clip_count: input.clip_count,
            duration_sec: input.duration_sec.max(0.0),
            has_cover,
        };
        index.push(entry.clone());
        self.write_index_locked(&index)?;
        Ok(self.to_summary_locked(&entry))
    }

    pub fn record_external_project(
        &self,
        input: RecordExternalProjectInput,
    ) -> Result<ProjectSummaryDto, String> {
        let safe_id = validate_project_id(&input.id)?;
        let safe_name = sanitize_project_name(&input.name);
        let normalized_path = fs::canonicalize(&input.file_path)
            .map(|p| strip_windows_verbatim_prefix(&p))
            .unwrap_or_else(|_| PathBuf::from(input.file_path.trim()))
            .to_string_lossy()
            .into_owned();
        if normalized_path.is_empty() {
            return Err("La ruta del proyecto externo no es válida.".to_string());
        }

        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let mut index = self.read_index_locked();
        index.retain(|item| {
            !(item.kind == ProjectStorageKind::External
                && (item.file_path.as_deref() == Some(normalized_path.as_str())
                    || item.id == safe_id))
        });
        let entry = ProjectIndexEntry {
            id: safe_id,
            name: safe_name,
            kind: ProjectStorageKind::External,
            file_path: Some(normalized_path),
            updated_at: input.updated_at,
            clip_count: input.clip_count,
            duration_sec: input.duration_sec.max(0.0),
            has_cover: false,
        };
        index.push(entry.clone());
        self.write_index_locked(&index)?;
        Ok(self.to_summary_locked(&entry))
    }

    pub fn load_library_project(&self, project_id: &str) -> Result<String, String> {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(dir) = self.existing_project_dir(project_id)? else {
            return Err("El proyecto no existe en la biblioteca local.".to_string());
        };
        fs::read_to_string(dir.join("project.json")).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                "El archivo principal del proyecto ya no existe.".to_string()
            } else {
                crate::errors::public_error(error)
            }
        })
    }

    pub fn delete_project_entry(
        &self,
        project_id: &str,
        kind: ProjectStorageKind,
    ) -> Result<bool, String> {
        let safe_id = validate_project_id(project_id)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if kind == ProjectStorageKind::Library {
            if let Some(dir) = self.existing_project_dir(&safe_id)? {
                let root = self.projects_root_canonical()?;
                if dir.starts_with(&root) && dir != root {
                    fs::remove_dir_all(&dir).map_err(crate::errors::public_error)?;
                }
            }
        }
        let mut index = self.read_index_locked();
        let before = index.len();
        index.retain(|item| !(item.id == safe_id && item.kind == kind));
        self.write_index_locked(&index)?;
        Ok(index.len() != before)
    }

    pub fn rename_library_project(
        &self,
        project_id: &str,
        new_name: &str,
        updated_at: i64,
    ) -> Result<Option<ProjectSummaryDto>, String> {
        let safe_id = validate_project_id(project_id)?;
        let safe_name = sanitize_project_name(new_name);
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(dir) = self.existing_project_dir(&safe_id)? {
            let project_file = dir.join("project.json");
            if let Ok(raw) = fs::read_to_string(&project_file) {
                if let Ok(mut doc) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(obj) = doc.as_object_mut() {
                        obj.insert(
                            "name".to_string(),
                            serde_json::Value::String(safe_name.clone()),
                        );
                        obj.insert("updatedAt".to_string(), serde_json::json!(updated_at));
                        if let Ok(updated_bytes) = serde_json::to_vec(&doc) {
                            let _ = write_file_atomic(&project_file, &updated_bytes);
                        }
                    }
                }
            }
        }
        let mut index = self.read_index_locked();
        let mut updated_entry: Option<ProjectIndexEntry> = None;
        for item in &mut index {
            if item.id == safe_id && item.kind == ProjectStorageKind::Library {
                item.name = safe_name.clone();
                item.updated_at = updated_at;
                updated_entry = Some(item.clone());
                break;
            }
        }
        self.write_index_locked(&index)?;
        Ok(updated_entry
            .as_ref()
            .map(|entry| self.to_summary_locked(entry)))
    }

    pub fn duplicate_library_project(
        &self,
        project_id: &str,
        new_id: &str,
        new_name: &str,
        now_ms: i64,
    ) -> Result<ProjectSummaryDto, String> {
        let safe_src_id = validate_project_id(project_id)?;
        let safe_dst_id = validate_project_id(new_id)?;
        if safe_src_id == safe_dst_id {
            return Err("El identificador duplicado debe ser distinto al original.".to_string());
        }
        let safe_name = sanitize_project_name(new_name);
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(src_dir) = self.existing_project_dir(&safe_src_id)? else {
            return Err("El proyecto original no existe en la biblioteca.".to_string());
        };
        let src_project = fs::read_to_string(src_dir.join("project.json"))
            .map_err(|_| "No se pudo leer el proyecto original.".to_string())?;
        let mut doc = serde_json::from_str::<serde_json::Value>(&src_project)
            .map_err(|_| "El proyecto original está dañado.".to_string())?;
        if let Some(obj) = doc.as_object_mut() {
            obj.insert(
                "projectId".to_string(),
                serde_json::Value::String(safe_dst_id.clone()),
            );
            obj.insert(
                "name".to_string(),
                serde_json::Value::String(safe_name.clone()),
            );
            obj.insert("createdAt".to_string(), serde_json::json!(now_ms));
            obj.insert("updatedAt".to_string(), serde_json::json!(now_ms));
        }
        let dst_dir = self.confined_project_dir(&safe_dst_id)?;
        let doc_bytes = serde_json::to_vec(&doc).map_err(crate::errors::public_error)?;
        write_file_atomic(&dst_dir.join("project.json"), &doc_bytes)?;

        let src_cover = src_dir.join("cover.jpg");
        let has_cover = if src_cover.is_file() {
            if let Ok(cover_bytes) = fs::read(&src_cover) {
                write_file_atomic(&dst_dir.join("cover.jpg"), &cover_bytes).is_ok()
            } else {
                false
            }
        } else {
            false
        };

        let src_assets = src_dir.join("assets");
        if src_assets.is_dir() {
            let dst_assets = dst_dir.join("assets");
            let _ = fs::create_dir_all(&dst_assets);
            if let Ok(entries) = fs::read_dir(&src_assets) {
                for entry in entries.flatten() {
                    if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                        continue;
                    }
                    let file_name = entry.file_name();
                    let Some(name_str) = file_name.to_str() else {
                        continue;
                    };
                    if validate_asset_id(name_str).is_err() {
                        continue;
                    }
                    if let Ok(bytes) = fs::read(entry.path()) {
                        let _ = write_file_atomic(&dst_assets.join(name_str), &bytes);
                    }
                }
            }
        }

        let mut index = self.read_index_locked();
        let src_entry = index
            .iter()
            .find(|item| item.id == safe_src_id && item.kind == ProjectStorageKind::Library)
            .cloned();
        let new_entry = ProjectIndexEntry {
            id: safe_dst_id,
            name: safe_name,
            kind: ProjectStorageKind::Library,
            file_path: None,
            updated_at: now_ms,
            clip_count: src_entry.as_ref().map(|item| item.clip_count).unwrap_or(0),
            duration_sec: src_entry
                .as_ref()
                .map(|item| item.duration_sec)
                .unwrap_or(0.0),
            has_cover,
        };
        index.push(new_entry.clone());
        self.write_index_locked(&index)?;
        Ok(self.to_summary_locked(&new_entry))
    }

    pub fn save_project_cover(&self, project_id: &str, data_url: &str) -> Result<(), String> {
        let safe_id = validate_project_id(project_id)?;
        let bytes = decode_image_data_url(data_url, MAX_COVER_BYTES)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let dir = self.confined_project_dir(&safe_id)?;
        write_file_atomic(&dir.join("cover.jpg"), &bytes)?;
        let mut index = self.read_index_locked();
        let mut changed = false;
        for item in &mut index {
            if item.id == safe_id && item.kind == ProjectStorageKind::Library {
                item.has_cover = true;
                changed = true;
            }
        }
        if changed {
            self.write_index_locked(&index)?;
        }
        Ok(())
    }

    pub fn save_project_asset(
        &self,
        project_id: &str,
        asset_id: &str,
        data_url: &str,
    ) -> Result<(), String> {
        let safe_id = validate_project_id(project_id)?;
        let safe_asset = validate_asset_id(asset_id)?;
        let bytes = decode_image_data_url(data_url, MAX_ASSET_BYTES)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let dir = self.confined_project_dir(&safe_id)?;
        let assets_dir = dir.join("assets");
        fs::create_dir_all(&assets_dir).map_err(crate::errors::public_error)?;
        let canonical_assets = strip_windows_verbatim_prefix(
            &fs::canonicalize(&assets_dir).map_err(crate::errors::public_error)?,
        );
        if !canonical_assets.starts_with(&dir) || canonical_assets == dir {
            return Err("La carpeta de assets escapó del proyecto.".to_string());
        }
        write_file_atomic(&canonical_assets.join(safe_asset), &bytes)
    }

    pub fn load_project_asset(
        &self,
        project_id: &str,
        asset_id: &str,
    ) -> Result<Option<String>, String> {
        let safe_id = validate_project_id(project_id)?;
        let safe_asset = validate_asset_id(asset_id)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(dir) = self.existing_project_dir(&safe_id)? else {
            return Ok(None);
        };
        let asset_path = dir.join("assets").join(safe_asset);
        match fs::read(&asset_path) {
            Ok(bytes) => Ok(encode_image_data_url(&bytes)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(crate::errors::public_error(error)),
        }
    }

    pub fn save_project_autosave(&self, project_id: &str, contents: &str) -> Result<(), String> {
        let safe_id = validate_project_id(project_id)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let dir = self.confined_project_dir(&safe_id)?;
        write_file_atomic(&dir.join("autosave.json"), contents.as_bytes())
    }

    pub fn load_project_autosave(&self, project_id: &str) -> Result<Option<String>, String> {
        let safe_id = validate_project_id(project_id)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(dir) = self.existing_project_dir(&safe_id)? else {
            return Ok(None);
        };
        match fs::read_to_string(dir.join("autosave.json")) {
            Ok(contents) => Ok(Some(contents)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(crate::errors::public_error(error)),
        }
    }

    pub fn clear_project_autosave(&self, project_id: &str) -> Result<(), String> {
        let safe_id = validate_project_id(project_id)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(dir) = self.existing_project_dir(&safe_id)? else {
            return Ok(());
        };
        match fs::remove_file(dir.join("autosave.json")) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(crate::errors::public_error(error)),
        }
    }
}
