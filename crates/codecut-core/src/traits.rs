use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::temp::UserMediaPath;

#[derive(Debug, Clone)]
pub struct CancellationFlag {
    cancelled: Arc<AtomicBool>,
}

impl Default for CancellationFlag {
    fn default() -> Self {
        Self::new()
    }
}

impl CancellationFlag {
    pub fn new() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub fn ensure_not_cancelled(&self) -> Result<(), CoreError> {
        if self.is_cancelled() {
            Err(CoreError::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub type ProgressCallback = Arc<dyn Fn(f64) + Send + Sync>;
pub type LogCallback = Arc<dyn Fn(&str, &str) + Send + Sync>;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeInfo {
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub codec: String,
    pub has_audio: bool,
    pub audio_codec: String,
    pub audio_sample_rate: u32,
    pub audio_channels: u32,
    pub audio_channel_layout: String,
    pub bitrate: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoudnessMeasurement {
    pub input_i: f64,
    pub input_tp: f64,
    pub input_lra: f64,
    pub gain_db: f64,
}

pub fn parse_frame_rate(value: &str) -> f64 {
    let mut parts = value.split('/');
    let numerator: f64 = parts.next().unwrap_or("0").trim().parse().unwrap_or(0.0);
    let denominator: f64 = match parts.next() {
        Some(part) => part.trim().parse().unwrap_or(f64::NAN),
        None => 1.0,
    };
    let rate = numerator / denominator;
    if rate.is_finite() {
        rate
    } else {
        0.0
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct YoutubeHealthInfo {
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub js_runtime: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JsRuntimeKind {
    Deno,
    Node,
    Bun,
    Qjs,
}

impl JsRuntimeKind {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Deno => "deno",
            Self::Node => "node",
            Self::Bun => "bun",
            Self::Qjs => "qjs",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsRuntimeInfo {
    pub kind: JsRuntimeKind,
    pub path: PathBuf,
}

#[async_trait]
pub trait MediaEngine: Send + Sync {
    async fn probe(&self, path: &UserMediaPath) -> Result<MediaProbeInfo, CoreError>;

    async fn run_ffmpeg(
        &self,
        args: &[String],
        total_duration: f64,
        total_frames: i64,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
        on_log: &LogCallback,
    ) -> Result<(), CoreError>;

    async fn extract_waveform(
        &self,
        path: &UserMediaPath,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<Vec<f32>, CoreError>;

    async fn extract_thumbnail(
        &self,
        _path: &UserMediaPath,
        _time_sec: f64,
        _width: u32,
        _cancel: &CancellationFlag,
    ) -> Result<Option<Vec<u8>>, CoreError> {
        Ok(None)
    }

    async fn analyze_loudness(
        &self,
        _path: &UserMediaPath,
        _source_start: f64,
        _source_end: f64,
        _speed: f64,
        _cancel: &CancellationFlag,
    ) -> Result<LoudnessMeasurement, CoreError> {
        Ok(LoudnessMeasurement::default())
    }

    fn prefers_mobile_profile(&self) -> bool {
        false
    }
}

#[async_trait]
pub trait DownloaderEngine: Send + Sync {
    async fn health(&self) -> Result<YoutubeHealthInfo, CoreError>;

    async fn download(
        &self,
        url: &str,
        max_height: u32,
        work_dir: &Path,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<PathBuf, CoreError>;
}

pub trait BinaryResolver: Send + Sync {
    fn ffmpeg_path(&self) -> Result<PathBuf, CoreError>;
    fn ffprobe_path(&self) -> Result<PathBuf, CoreError>;
    fn yt_dlp_path(&self) -> Result<PathBuf, CoreError>;
    fn js_runtime(&self) -> Option<JsRuntimeInfo>;
}
