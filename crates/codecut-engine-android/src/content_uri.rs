//! Contrato puro y caché confinada para URIs SAF (`content://`) y exportación
//! a `MediaStore` (`Movies/Codecut/`) en Android.
//!
//! La copia en caché dentro de `app_cache_dir/codecut-saf-cache/` existe solo
//! para ofrecer lectura aleatoria y streaming `Range` a `ffmpeg`/`codecut-media-server`.
//! El archivo original en la galería del usuario jamás se modifica ni se borra.

use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use async_trait::async_trait;
use codecut_core::error::CoreError;
use codecut_core::temp::strip_windows_verbatim_prefix;
use serde::{Deserialize, Serialize};

pub const MEDIASTORE_RELATIVE_DIR: &str = "Movies/Codecut";
pub const DEFAULT_SAF_CACHE_MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_URI_LEN: usize = 2048;
const MAX_FILENAME_LEN: usize = 120;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ContentUri(String);

impl ContentUri {
    pub fn parse(raw: &str) -> Result<Self, CoreError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_URI_LEN {
            return Err(CoreError::validation("Invalid Android content URI."));
        }
        let Some(rest) = trimmed.strip_prefix("content://") else {
            return Err(CoreError::validation(
                "Android media URI must start with content://.",
            ));
        };
        let authority = rest.split('/').next().unwrap_or("");
        if authority.is_empty() {
            return Err(CoreError::validation(
                "Android content URI is missing its authority.",
            ));
        }
        if trimmed.chars().any(|ch| ch.is_control() || ch == '\0') {
            return Err(CoreError::validation(
                "Android content URI contains invalid characters.",
            ));
        }
        Ok(Self(trimmed.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for ContentUri {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

pub fn is_content_uri(raw: &str) -> bool {
    raw.trim_start().starts_with("content://")
}

pub fn sanitize_display_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = base
        .chars()
        .map(|ch| {
            if ch.is_control()
                || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(['.', ' ']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "video.mp4".to_string();
    }
    let truncated: String = trimmed.chars().take(MAX_FILENAME_LEN).collect();
    if truncated.is_empty() {
        "video.mp4".to_string()
    } else {
        truncated
    }
}

pub fn sanitize_export_filename(raw: &str) -> String {
    let safe = sanitize_display_name(raw);
    if safe.to_ascii_lowercase().ends_with(".mp4") {
        safe
    } else {
        format!("{safe}.mp4")
    }
}

fn fnv1a_64(bytes: &[u8], seed: u64) -> u64 {
    let mut hash = seed;
    for &byte in bytes {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01B3);
    }
    hash
}

pub fn uri_cache_key(uri: &ContentUri) -> String {
    let bytes = uri.as_str().as_bytes();
    let high = fnv1a_64(bytes, 0xcbf2_9ce4_8422_2325);
    let low = fnv1a_64(bytes, 0x8422_2325_cbf2_9ce4 ^ (bytes.len() as u64));
    format!("{high:016x}{low:016x}")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedContentMedia {
    pub local_path: PathBuf,
    pub display_name: String,
    pub source_uri: ContentUri,
    pub size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mtime_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaStoreExportResult {
    pub content_uri: String,
    pub display_path: String,
}

#[async_trait]
pub trait AndroidSafBridge: Send + Sync {
    async fn resolve_content_uri(
        &self,
        uri: &ContentUri,
        cache_dir: &Path,
        max_bytes: u64,
    ) -> Result<ResolvedContentMedia, CoreError>;

    async fn can_read_content_uri(&self, uri: &ContentUri) -> Result<bool, CoreError>;

    async fn save_video_to_mediastore(
        &self,
        source_path: &Path,
        file_name: &str,
        relative_dir: &str,
    ) -> Result<MediaStoreExportResult, CoreError>;
}

#[derive(Debug, Clone)]
pub struct ContentUriCache {
    root: PathBuf,
}

impl ContentUriCache {
    pub fn new(cache_root: impl Into<PathBuf>) -> Result<Self, CoreError> {
        let raw_root = cache_root.into();
        fs::create_dir_all(&raw_root)?;
        let canonical = strip_windows_verbatim_prefix(&fs::canonicalize(&raw_root)?);
        Ok(Self { root: canonical })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn entry_path(&self, uri: &ContentUri, display_name: &str) -> Result<PathBuf, CoreError> {
        let key = uri_cache_key(uri);
        let safe_name = sanitize_display_name(display_name);
        let candidate = self.root.join(&key).join(&safe_name);
        for component in Path::new(&safe_name).components() {
            if !matches!(component, Component::Normal(_)) {
                return Err(CoreError::validation(
                    "SAF cache file name escaped cache root.",
                ));
            }
        }
        if !candidate.starts_with(&self.root) {
            return Err(CoreError::internal(
                "SAF cache target escaped cache root.",
            ));
        }
        Ok(candidate)
    }

    pub fn cleanup_stale_temps(&self) {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            if file_type.is_file() {
                let is_tmp = path
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("tmp"));
                if is_tmp && self.is_confined(&path) {
                    let _ = fs::remove_file(&path);
                }
            } else if file_type.is_dir() && self.is_confined(&path) {
                let Ok(sub_entries) = fs::read_dir(&path) else {
                    continue;
                };
                for sub in sub_entries.flatten() {
                    let sub_path = sub.path();
                    let is_tmp = sub_path
                        .extension()
                        .and_then(|ext| ext.to_str())
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("tmp"));
                    if is_tmp && self.is_confined(&sub_path) {
                        let _ = fs::remove_file(&sub_path);
                    }
                }
            }
        }
    }

    pub fn evict_if_over_budget(
        &self,
        max_bytes: u64,
        protected_paths: &[PathBuf],
    ) -> Result<usize, CoreError> {
        let protected: HashSet<PathBuf> = protected_paths
            .iter()
            .filter_map(|path| fs::canonicalize(path).ok())
            .map(|path| strip_windows_verbatim_prefix(&path))
            .collect();

        let mut items: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total_bytes: u64 = 0;

        let Ok(entries) = fs::read_dir(&self.root) else {
            return Ok(0);
        };
        for entry in entries.flatten() {
            let dir_path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_dir() || !self.is_confined(&dir_path) {
                continue;
            }
            let Ok(children) = fs::read_dir(&dir_path) else {
                continue;
            };
            let mut dir_bytes: u64 = 0;
            let mut dir_modified = SystemTime::UNIX_EPOCH;
            let mut is_protected = false;
            for child in children.flatten() {
                let child_path = child.path();
                if let Ok(canonical) = fs::canonicalize(&child_path) {
                    let normalized = strip_windows_verbatim_prefix(&canonical);
                    if protected.contains(&normalized) {
                        is_protected = true;
                    }
                }
                if let Ok(meta) = child.metadata() {
                    dir_bytes = dir_bytes.saturating_add(meta.len());
                    if let Ok(modified) = meta.modified() {
                        if modified > dir_modified {
                            dir_modified = modified;
                        }
                    }
                }
            }
            total_bytes = total_bytes.saturating_add(dir_bytes);
            if !is_protected {
                items.push((dir_path, dir_bytes, dir_modified));
            }
        }

        if total_bytes <= max_bytes {
            return Ok(0);
        }

        items.sort_by_key(|(_, _, modified)| *modified);
        let mut removed = 0usize;
        for (dir_path, bytes, _) in items {
            if total_bytes <= max_bytes {
                break;
            }
            if !self.is_confined(&dir_path) {
                continue;
            }
            if fs::remove_dir_all(&dir_path).is_ok() {
                total_bytes = total_bytes.saturating_sub(bytes);
                removed += 1;
            }
        }
        Ok(removed)
    }

    fn is_confined(&self, candidate: &Path) -> bool {
        let Ok(canonical) = fs::canonicalize(candidate) else {
            return false;
        };
        let normalized = strip_windows_verbatim_prefix(&canonical);
        normalized.starts_with(&self.root) && normalized != self.root
    }
}
