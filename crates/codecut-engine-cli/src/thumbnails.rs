//! Extracción nativa opcional de miniaturas JPEG vía `ffmpeg` (sin shell).
//!
//! Usa `-ss` antes de `-i` (fast input seek por keyframe) para responder en
//! milisegundos incluso en videos largos o códecs pesados donde `<video>` en
//! WebView es lento o no soporta el códec. Solo lectura sobre [`UserMediaPath`].

use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use codecut_core::error::CoreError;
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{BinaryResolver, CancellationFlag};
use tokio::io::AsyncReadExt;

use crate::process::{build_command, kill_child_tree, ProcessGuard};
use crate::CliBinaryResolver;

pub const DEFAULT_THUMBNAIL_WIDTH: u32 = 224;
const MIN_THUMBNAIL_WIDTH: u32 = 64;
const MAX_THUMBNAIL_WIDTH: u32 = 640;
const MAX_THUMBNAIL_BYTES: usize = 512 * 1024;
const MAX_BATCH_THUMBNAILS: usize = 24;
const THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(8);
const FINAL_WAIT_TIMEOUT: Duration = Duration::from_secs(2);
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);
const MAX_CACHE_ENTRIES: usize = 256;
const JPEG_MAGIC: [u8; 3] = [0xFF, 0xD8, 0xFF];

#[derive(Debug, Default)]
pub struct ThumbnailCache {
    entries: Mutex<HashMap<String, (Instant, Vec<u8>)>>,
}

impl ThumbnailCache {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }

    fn get(&self, key: &str) -> Option<Vec<u8>> {
        let entries = match self.entries.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let (at, bytes) = entries.get(key)?;
        if at.elapsed() < CACHE_TTL {
            Some(bytes.clone())
        } else {
            None
        }
    }

    fn insert(&self, key: String, bytes: Vec<u8>) {
        let mut entries = match self.entries.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        entries.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
        while entries.len() >= MAX_CACHE_ENTRIES {
            let mut oldest_key: Option<String> = None;
            let mut oldest_at: Option<Instant> = None;
            for (entry_key, (at, _)) in entries.iter() {
                let is_oldest = match oldest_at {
                    Some(current) => *at < current,
                    None => true,
                };
                if is_oldest {
                    oldest_at = Some(*at);
                    oldest_key = Some(entry_key.clone());
                }
            }
            match oldest_key {
                Some(remove_key) => {
                    entries.remove(&remove_key);
                }
                None => break,
            }
        }
        entries.insert(key, (Instant::now(), bytes));
    }

    pub fn clear(&self) {
        match self.entries.lock() {
            Ok(mut guard) => guard.clear(),
            Err(poisoned) => poisoned.into_inner().clear(),
        }
    }
}

fn normalize_width(width: u32) -> u32 {
    let clamped = width.clamp(MIN_THUMBNAIL_WIDTH, MAX_THUMBNAIL_WIDTH);
    ((clamped / 2) * 2).max(MIN_THUMBNAIL_WIDTH)
}

fn cache_key(path: &Path, time_sec: f64, width: u32) -> String {
    let time_ms = (time_sec * 1000.0).round().max(0.0) as u64;
    match std::fs::metadata(path) {
        Ok(metadata) => {
            let mtime_ms = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis())
                .unwrap_or(0);
            format!(
                "{}:{}:{mtime_ms}:{time_ms}:{width}",
                path.to_string_lossy(),
                metadata.len()
            )
        }
        Err(_) => format!("{}:{time_ms}:{width}", path.to_string_lossy()),
    }
}

pub async fn extract_thumbnail(
    resolver: &CliBinaryResolver,
    cache: &ThumbnailCache,
    path: &UserMediaPath,
    time_sec: f64,
    width: u32,
    cancel: &CancellationFlag,
) -> Result<Vec<u8>, CoreError> {
    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    let safe_time = if time_sec.is_finite() {
        time_sec.max(0.0)
    } else {
        0.0
    };
    let safe_width = normalize_width(if width == 0 {
        DEFAULT_THUMBNAIL_WIDTH
    } else {
        width
    });
    let key = cache_key(path.path(), safe_time, safe_width);
    if let Some(cached) = cache.get(&key) {
        return Ok(cached);
    }

    let ffmpeg = resolver.ffmpeg_path()?;
    let args = vec![
        "-hide_banner".to_string(),
        "-v".to_string(),
        "error".to_string(),
        "-nostdin".to_string(),
        "-noaccurate_seek".to_string(),
        "-ss".to_string(),
        format!("{safe_time:.3}"),
        "-i".to_string(),
        path.path().to_string_lossy().into_owned(),
        "-an".to_string(),
        "-sn".to_string(),
        "-dn".to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-vf".to_string(),
        format!("scale={safe_width}:-2:flags=fast_bilinear"),
        "-c:v".to_string(),
        "mjpeg".to_string(),
        "-q:v".to_string(),
        "6".to_string(),
        "-f".to_string(),
        "image2pipe".to_string(),
        "-".to_string(),
    ];

    let mut command = build_command(&ffmpeg, &args);
    command.stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            CoreError::internal("FFmpeg binary is not available.")
        } else {
            CoreError::Io(error)
        }
    })?;
    let guard = ProcessGuard::attach(&child);
    let Some(mut stdout) = child.stdout.take() else {
        kill_child_tree(&mut child, &guard).await;
        return Err(CoreError::internal("FFmpeg stdout is not available."));
    };

    let started = Instant::now();
    let mut bytes: Vec<u8> = Vec::with_capacity(16 * 1024);
    let mut chunk = vec![0u8; 16 * 1024];

    loop {
        if cancel.is_cancelled() {
            kill_child_tree(&mut child, &guard).await;
            return Err(CoreError::Cancelled);
        }
        if started.elapsed() > THUMBNAIL_TIMEOUT {
            kill_child_tree(&mut child, &guard).await;
            return Err(CoreError::internal(
                "FFmpeg timed out while extracting thumbnail.",
            ));
        }
        match tokio::time::timeout(Duration::from_millis(250), stdout.read(&mut chunk)).await {
            Ok(Ok(0)) => break,
            Ok(Ok(read)) => {
                if bytes.len().saturating_add(read) > MAX_THUMBNAIL_BYTES {
                    kill_child_tree(&mut child, &guard).await;
                    return Err(CoreError::internal(
                        "Extracted thumbnail exceeded maximum allowed size.",
                    ));
                }
                bytes.extend_from_slice(&chunk[..read]);
            }
            Ok(Err(error)) => {
                kill_child_tree(&mut child, &guard).await;
                return Err(CoreError::Io(error));
            }
            Err(_) => continue,
        }
    }

    let status = match tokio::time::timeout(FINAL_WAIT_TIMEOUT, child.wait()).await {
        Ok(Ok(status)) => status,
        Ok(Err(error)) => {
            kill_child_tree(&mut child, &guard).await;
            return Err(CoreError::Io(error));
        }
        Err(_) => {
            kill_child_tree(&mut child, &guard).await;
            return Err(CoreError::internal(
                "FFmpeg timed out closing thumbnail extraction.",
            ));
        }
    };
    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    if !status.success() || !bytes.starts_with(&JPEG_MAGIC) {
        return Err(CoreError::internal(
            "FFmpeg could not extract a valid JPEG thumbnail.",
        ));
    }

    cache.insert(key, bytes.clone());
    Ok(bytes)
}

pub async fn extract_thumbnails(
    resolver: &CliBinaryResolver,
    cache: &ThumbnailCache,
    path: &UserMediaPath,
    times_sec: &[f64],
    width: u32,
    cancel: &CancellationFlag,
) -> Result<Vec<(f64, Vec<u8>)>, CoreError> {
    let limit = times_sec.len().min(MAX_BATCH_THUMBNAILS);
    let mut results = Vec::with_capacity(limit);
    for &time_sec in times_sec.iter().take(limit) {
        if cancel.is_cancelled() {
            return Err(CoreError::Cancelled);
        }
        if let Ok(jpeg) = extract_thumbnail(resolver, cache, path, time_sec, width, cancel).await {
            results.push((time_sec, jpeg));
        }
    }
    Ok(results)
}
