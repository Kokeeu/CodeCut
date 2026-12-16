use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use codecut_core::pipeline::clip_cache::sha256_hex;
use codecut_core::temp::strip_windows_verbatim_prefix;
use serde::{Deserialize, Serialize};

use crate::paths::write_file_atomic;

pub const DEFAULT_MEDIA_CACHE_MAX_BYTES: u64 = 256 * 1024 * 1024;
const MEDIA_CACHE_SCHEMA_VERSION: &str = "media-cache-v1";
const MAX_CACHE_ENTRY_BYTES: usize = 8 * 1024 * 1024;
const MAX_FRAMES_PER_ENTRY: usize = 96;
const MAX_WAVEFORM_PEAKS: usize = 1024;

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaCacheKeyInput {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub source_path: Option<String>,
    #[serde(default)]
    pub source_uri: Option<String>,
    pub size: u64,
    #[serde(default)]
    pub mtime_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaCacheEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waveform: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub frames: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaCachePatch {
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub thumbnail: Option<String>,
    #[serde(default)]
    pub waveform: Option<Vec<f32>>,
    #[serde(default)]
    pub frames: BTreeMap<String, String>,
}

fn is_valid_hash(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn is_tmp_cache_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.contains(".tmp"))
}

fn is_valid_data_image_url(value: &str) -> bool {
    value.starts_with("data:image/") && value.len() <= 512 * 1024
}

fn display_name_for_key(input: &MediaCacheKeyInput) -> &str {
    if let Some(name) = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        return name;
    }
    if let Some(path) = input
        .source_path
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        if let Some(file_name) = Path::new(path).file_name().and_then(|v| v.to_str()) {
            if !file_name.trim().is_empty() {
                return file_name;
            }
        }
    }
    "media"
}

pub fn compute_media_cache_hash(input: &MediaCacheKeyInput) -> Option<String> {
    if input.size == 0 {
        return None;
    }
    let name = display_name_for_key(input);
    let payload = match input.mtime_ms {
        Some(mtime_ms) => format!(
            "{MEDIA_CACHE_SCHEMA_VERSION}\0{name}\0{}\0{mtime_ms}",
            input.size
        ),
        None => {
            let identity = input
                .source_path
                .as_deref()
                .or(input.source_uri.as_deref())
                .filter(|value| !value.trim().is_empty())
                .unwrap_or(name);
            format!(
                "{MEDIA_CACHE_SCHEMA_VERSION}\0{identity}\0{}\0none",
                input.size
            )
        }
    };
    Some(sha256_hex(payload.as_bytes()))
}

pub struct MediaCache {
    root: PathBuf,
    io_lock: Mutex<()>,
}

impl MediaCache {
    pub fn new(raw_root: &Path) -> Result<Self, String> {
        fs::create_dir_all(raw_root).map_err(crate::errors::public_error)?;
        let canonical = fs::canonicalize(raw_root).map_err(crate::errors::public_error)?;
        Ok(Self {
            root: strip_windows_verbatim_prefix(&canonical),
            io_lock: Mutex::new(()),
        })
    }

    fn confined_existing(&self, candidate: &Path) -> Option<PathBuf> {
        let canonical = fs::canonicalize(candidate).ok()?;
        let normalized = strip_windows_verbatim_prefix(&canonical);
        if normalized.starts_with(&self.root) && normalized != self.root {
            Some(normalized)
        } else {
            None
        }
    }

    fn entry_path(&self, hash: &str) -> Option<PathBuf> {
        if !is_valid_hash(hash) {
            return None;
        }
        let target = self.root.join(format!("{hash}.json"));
        if target.starts_with(&self.root) && target != self.root {
            Some(target)
        } else {
            None
        }
    }

    pub fn cleanup_stale_temps(&self) {
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Ok(entries) = fs::read_dir(&self.root) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_file() {
                continue;
            }
            if is_tmp_cache_file(&path) {
                if let Some(confined) = self.confined_existing(&path) {
                    let _ = fs::remove_file(&confined);
                }
            }
        }
    }

    pub fn get(&self, input: &MediaCacheKeyInput) -> Option<MediaCacheEntry> {
        let hash = compute_media_cache_hash(input)?;
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let candidate = self.entry_path(&hash)?;
        let confined = self.confined_existing(&candidate)?;
        let bytes = fs::read(&confined).ok()?;
        let Ok(parsed) = serde_json::from_slice::<MediaCacheEntry>(&bytes) else {
            let _ = fs::remove_file(&confined);
            return None;
        };
        if let Ok(file) = fs::OpenOptions::new().write(true).open(&confined) {
            let _ = file.set_modified(SystemTime::now());
        }
        Some(parsed)
    }

    pub fn put(&self, input: &MediaCacheKeyInput, patch: MediaCachePatch) -> Result<(), String> {
        let Some(hash) = compute_media_cache_hash(input) else {
            return Ok(());
        };
        let _guard = match self.io_lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(target) = self.entry_path(&hash) else {
            return Err("Clave de caché de medios no válida.".to_string());
        };

        let mut entry = if let Some(existing) = self.confined_existing(&target) {
            fs::read(&existing)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<MediaCacheEntry>(&bytes).ok())
                .unwrap_or_default()
        } else {
            MediaCacheEntry::default()
        };

        if let Some(duration) = patch
            .duration
            .filter(|value| value.is_finite() && *value > 0.0)
        {
            entry.duration = Some(duration);
        }
        if let Some(thumbnail) = patch
            .thumbnail
            .filter(|value| is_valid_data_image_url(value))
        {
            entry.thumbnail = Some(thumbnail);
        }
        if let Some(waveform) = patch.waveform.filter(|peaks| !peaks.is_empty()) {
            let sanitized: Vec<f32> = waveform
                .into_iter()
                .take(MAX_WAVEFORM_PEAKS)
                .map(|peak| {
                    if peak.is_finite() {
                        peak.clamp(0.0, 1.0)
                    } else {
                        0.0
                    }
                })
                .collect();
            entry.waveform = Some(sanitized);
        }
        for (time_key, data_url) in patch.frames {
            let trimmed_key = time_key.trim();
            if trimmed_key.is_empty() || trimmed_key.len() > 32 {
                continue;
            }
            if is_valid_data_image_url(&data_url) {
                entry.frames.insert(trimmed_key.to_string(), data_url);
            }
        }
        while entry.frames.len() > MAX_FRAMES_PER_ENTRY {
            let Some(first_key) = entry.frames.keys().next().cloned() else {
                break;
            };
            entry.frames.remove(&first_key);
        }

        let bytes = serde_json::to_vec(&entry).map_err(crate::errors::public_error)?;
        if bytes.len() > MAX_CACHE_ENTRY_BYTES {
            return Err(
                "La entrada de caché de medios supera el tamaño máximo permitido.".to_string(),
            );
        }
        write_file_atomic(&target, &bytes)?;
        self.evict_over_budget_locked(DEFAULT_MEDIA_CACHE_MAX_BYTES, Some(&hash));
        Ok(())
    }

    fn evict_over_budget_locked(&self, max_bytes: u64, protected_hash: Option<&str>) {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return;
        };
        let mut total_bytes: u64 = 0;
        let mut evictable: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_file() {
                continue;
            }
            let Some(confined) = self.confined_existing(&path) else {
                continue;
            };
            let Ok(meta) = fs::metadata(&confined) else {
                continue;
            };
            let size = meta.len();
            total_bytes = total_bytes.saturating_add(size);
            if is_tmp_cache_file(&confined) {
                continue;
            }
            let Some(stem) = confined
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.strip_suffix(".json"))
            else {
                continue;
            };
            if !is_valid_hash(stem) || protected_hash == Some(stem) {
                continue;
            }
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            evictable.push((confined, size, modified));
        }

        if total_bytes <= max_bytes {
            return;
        }
        evictable.sort_by_key(|(_, _, modified)| *modified);
        for (path, size, _) in evictable {
            if total_bytes <= max_bytes {
                break;
            }
            if let Some(confined) = self.confined_existing(&path) {
                if fs::remove_file(&confined).is_ok() {
                    total_bytes = total_bytes.saturating_sub(size);
                }
            }
        }
    }
}
