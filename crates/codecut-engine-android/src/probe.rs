use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use codecut_core::error::CoreError;
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{parse_frame_rate, BinaryResolver, MediaProbeInfo};
use serde::Deserialize;

use crate::process::run_capture;
use crate::AndroidBinaryResolver;

const CACHE_TTL: Duration = Duration::from_secs(5 * 60);
const MAX_CACHE_ENTRIES: usize = 32;
const PROBE_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Default)]
pub struct ProbeCache {
    entries: Mutex<HashMap<String, (Instant, MediaProbeInfo)>>,
}

impl ProbeCache {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }

    fn get(&self, key: &str) -> Option<MediaProbeInfo> {
        let entries = match self.entries.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let (at, data) = entries.get(key)?;
        if at.elapsed() < CACHE_TTL {
            Some(data.clone())
        } else {
            None
        }
    }

    fn insert(&self, key: String, data: MediaProbeInfo) {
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
        entries.insert(key, (Instant::now(), data));
    }

    pub fn clear(&self) {
        match self.entries.lock() {
            Ok(mut guard) => guard.clear(),
            Err(poisoned) => poisoned.into_inner().clear(),
        }
    }
}

#[derive(Debug, Deserialize)]
struct FfprobeOutput {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    #[serde(default)]
    format: Option<ProbeFormat>,
}

#[derive(Debug, Deserialize)]
struct ProbeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    r_frame_rate: Option<String>,
    sample_rate: Option<String>,
    channels: Option<u32>,
    channel_layout: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
    bit_rate: Option<String>,
}

fn parse_u32(value: Option<&String>) -> u32 {
    value
        .and_then(|text| text.parse::<u32>().ok())
        .unwrap_or(0)
}

fn parse_f64(value: Option<&String>) -> f64 {
    value
        .and_then(|text| text.parse::<f64>().ok())
        .filter(|number| number.is_finite())
        .unwrap_or(0.0)
}

fn media_probe_from_ffprobe(output: &FfprobeOutput) -> MediaProbeInfo {
    let video = output
        .streams
        .iter()
        .find(|stream| stream.codec_type.as_deref() == Some("video"));
    let audio = output
        .streams
        .iter()
        .find(|stream| stream.codec_type.as_deref() == Some("audio"));
    MediaProbeInfo {
        duration: output
            .format
            .as_ref()
            .map(|format| parse_f64(format.duration.as_ref()))
            .unwrap_or(0.0),
        width: video.and_then(|stream| stream.width).unwrap_or(0),
        height: video.and_then(|stream| stream.height).unwrap_or(0),
        fps: video
            .and_then(|stream| stream.r_frame_rate.as_deref())
            .map(parse_frame_rate)
            .unwrap_or(0.0),
        codec: video
            .and_then(|stream| stream.codec_name.clone())
            .unwrap_or_else(|| "unknown".to_string()),
        has_audio: audio.is_some(),
        audio_codec: audio
            .and_then(|stream| stream.codec_name.clone())
            .unwrap_or_else(|| "unknown".to_string()),
        audio_sample_rate: audio
            .map(|stream| parse_u32(stream.sample_rate.as_ref()))
            .unwrap_or(0),
        audio_channels: audio.and_then(|stream| stream.channels).unwrap_or(0),
        audio_channel_layout: audio
            .and_then(|stream| stream.channel_layout.clone())
            .unwrap_or_else(|| "unknown".to_string()),
        bitrate: output
            .format
            .as_ref()
            .map(|format| parse_u32(format.bit_rate.as_ref()))
            .unwrap_or(0),
    }
}

fn cache_key(path: &Path) -> String {
    match std::fs::metadata(path) {
        Ok(metadata) => {
            let mtime_ms = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis())
                .unwrap_or(0);
            format!("{}:{}:{mtime_ms}", path.to_string_lossy(), metadata.len())
        }
        Err(_) => path.to_string_lossy().into_owned(),
    }
}

pub async fn probe_media(
    resolver: &AndroidBinaryResolver,
    cache: &ProbeCache,
    path: &UserMediaPath,
) -> Result<MediaProbeInfo, CoreError> {
    let key = cache_key(path.path());
    if let Some(cached) = cache.get(&key) {
        return Ok(cached);
    }
    let ffprobe = resolver.ffprobe_path()?;
    let args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-print_format".to_string(),
        "json".to_string(),
        "-show_format".to_string(),
        "-show_streams".to_string(),
        path.path().to_string_lossy().into_owned(),
    ];
    let output = run_capture(&ffprobe, &args, PROBE_TIMEOUT).await?;
    if !output.success {
        return Err(CoreError::internal(
            "FFprobe could not read the media file.",
        ));
    }
    let parsed: FfprobeOutput = serde_json::from_str(&output.stdout)
        .map_err(|_| CoreError::internal("FFprobe returned invalid metadata."))?;
    let info = media_probe_from_ffprobe(&parsed);
    cache.insert(key, info.clone());
    Ok(info)
}
