//! Motor desktop de Codecut sobre procesos `ffmpeg`/`ffprobe`/`yt-dlp`.
//!
//! Implementa los traits de `codecut-core` sin usar shell. Los archivos del
//! usuario entran como [`UserMediaPath`] de solo lectura; este crate nunca
//! los borra.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

pub mod gpu;
pub mod loudness;
pub mod probe;
pub mod process;
pub mod runner;
pub mod thumbnails;
pub mod waveform;
pub mod youtube;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use codecut_core::error::CoreError;
use codecut_core::model::export::VideoEncoder;
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{
    BinaryResolver, CancellationFlag, DownloaderEngine, JsRuntimeInfo, JsRuntimeKind, LogCallback,
    LoudnessMeasurement, MediaEngine, MediaProbeInfo, ProgressCallback, YoutubeHealthInfo,
};

use gpu::GpuCache;
use probe::ProbeCache;
use thumbnails::ThumbnailCache;
use youtube::YoutubeHealthCache;

pub fn target_triple() -> &'static str {
    #[cfg(all(target_arch = "x86_64", target_os = "windows", target_env = "msvc"))]
    {
        "x86_64-pc-windows-msvc"
    }
    #[cfg(all(target_arch = "aarch64", target_os = "windows", target_env = "msvc"))]
    {
        "aarch64-pc-windows-msvc"
    }
    #[cfg(all(target_arch = "x86_64", target_os = "macos"))]
    {
        "x86_64-apple-darwin"
    }
    #[cfg(all(target_arch = "aarch64", target_os = "macos"))]
    {
        "aarch64-apple-darwin"
    }
    #[cfg(all(target_arch = "x86_64", target_os = "linux", target_env = "gnu"))]
    {
        "x86_64-unknown-linux-gnu"
    }
    #[cfg(all(target_arch = "aarch64", target_os = "linux", target_env = "gnu"))]
    {
        "aarch64-unknown-linux-gnu"
    }
    #[cfg(not(any(
        all(target_arch = "x86_64", target_os = "windows", target_env = "msvc"),
        all(target_arch = "aarch64", target_os = "windows", target_env = "msvc"),
        all(target_arch = "x86_64", target_os = "macos"),
        all(target_arch = "aarch64", target_os = "macos"),
        all(target_arch = "x86_64", target_os = "linux", target_env = "gnu"),
        all(target_arch = "aarch64", target_os = "linux", target_env = "gnu")
    )))]
    {
        "unknown"
    }
}

fn executable_names(name: &str) -> Vec<String> {
    let triple = target_triple();
    if cfg!(windows) {
        vec![
            format!("{name}-{triple}.exe"),
            format!("{name}.exe"),
            format!("{name}-{triple}"),
            name.to_string(),
        ]
    } else {
        vec![format!("{name}-{triple}"), name.to_string()]
    }
}

fn find_in_dirs(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    for dir in dirs {
        for candidate_name in executable_names(name) {
            let candidate = dir.join(candidate_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_in_path(name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let dirs: Vec<PathBuf> = std::env::split_paths(&path_var).collect();
    find_in_dirs(name, &dirs)
}

fn find_binary(name: &str, env_var: &str, search_dirs: &[PathBuf]) -> Option<PathBuf> {
    if let Some(value) = std::env::var_os(env_var) {
        let candidate = PathBuf::from(value);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    find_in_dirs(name, search_dirs).or_else(|| find_in_path(name))
}

fn find_js_runtime(search_dirs: &[PathBuf]) -> Option<JsRuntimeInfo> {
    let kinds = [
        JsRuntimeKind::Deno,
        JsRuntimeKind::Node,
        JsRuntimeKind::Bun,
        JsRuntimeKind::Qjs,
    ];
    for kind in kinds {
        let name = kind.name();
        let found = find_in_dirs(name, search_dirs).or_else(|| find_in_path(name));
        if let Some(path) = found {
            return Some(JsRuntimeInfo { kind, path });
        }
    }
    None
}

#[derive(Debug, Clone)]
pub struct CliBinaryResolver {
    ffmpeg: Option<PathBuf>,
    ffprobe: Option<PathBuf>,
    yt_dlp: Option<PathBuf>,
    search_dirs: Vec<PathBuf>,
}

impl CliBinaryResolver {
    pub fn new(
        ffmpeg: Option<PathBuf>,
        ffprobe: Option<PathBuf>,
        yt_dlp: Option<PathBuf>,
        search_dirs: Vec<PathBuf>,
    ) -> Self {
        Self {
            ffmpeg,
            ffprobe,
            yt_dlp,
            search_dirs,
        }
    }

    pub fn discover(search_dirs: Vec<PathBuf>) -> Self {
        let ffmpeg = find_binary("ffmpeg", "FFMPEG_PATH", &search_dirs);
        let ffprobe = find_binary("ffprobe", "FFPROBE_PATH", &search_dirs);
        let yt_dlp = find_binary("yt-dlp", "YT_DLP_PATH", &search_dirs);
        Self {
            ffmpeg,
            ffprobe,
            yt_dlp,
            search_dirs,
        }
    }

    pub fn search_dirs(&self) -> &[PathBuf] {
        &self.search_dirs
    }
}

impl BinaryResolver for CliBinaryResolver {
    fn ffmpeg_path(&self) -> Result<PathBuf, CoreError> {
        self.ffmpeg
            .clone()
            .ok_or_else(|| CoreError::internal("FFmpeg binary is not available."))
    }

    fn ffprobe_path(&self) -> Result<PathBuf, CoreError> {
        self.ffprobe
            .clone()
            .ok_or_else(|| CoreError::internal("FFprobe binary is not available."))
    }

    fn yt_dlp_path(&self) -> Result<PathBuf, CoreError> {
        self.yt_dlp
            .clone()
            .ok_or_else(|| CoreError::internal("yt-dlp binary is not available."))
    }

    fn js_runtime(&self) -> Option<JsRuntimeInfo> {
        find_js_runtime(&self.search_dirs)
    }
}

pub struct CliEngine {
    resolver: Arc<CliBinaryResolver>,
    probe_cache: ProbeCache,
    gpu_cache: GpuCache,
    thumbnail_cache: ThumbnailCache,
    youtube_health_cache: YoutubeHealthCache,
}

impl CliEngine {
    pub fn new(resolver: Arc<CliBinaryResolver>) -> Self {
        Self {
            resolver,
            probe_cache: ProbeCache::new(),
            gpu_cache: GpuCache::new(),
            thumbnail_cache: ThumbnailCache::new(),
            youtube_health_cache: YoutubeHealthCache::new(),
        }
    }

    pub fn discover(search_dirs: Vec<PathBuf>) -> Self {
        Self::new(Arc::new(CliBinaryResolver::discover(search_dirs)))
    }

    pub fn resolver(&self) -> &CliBinaryResolver {
        &self.resolver
    }

    pub fn probe_cache(&self) -> &ProbeCache {
        &self.probe_cache
    }

    pub fn thumbnail_cache(&self) -> &ThumbnailCache {
        &self.thumbnail_cache
    }

    pub async fn extract_thumbnails(
        &self,
        path: &UserMediaPath,
        times_sec: &[f64],
        width: u32,
        cancel: &CancellationFlag,
    ) -> Result<Vec<(f64, Vec<u8>)>, CoreError> {
        thumbnails::extract_thumbnails(
            &self.resolver,
            &self.thumbnail_cache,
            path,
            times_sec,
            width,
            cancel,
        )
        .await
    }

    pub async fn detected_gpu(&self) -> Option<VideoEncoder> {
        let ffmpeg = self.resolver.ffmpeg_path().ok()?;
        gpu::probe_gpu_encoder(&ffmpeg, &self.gpu_cache).await
    }

    pub async fn extract_waveform_with_peaks(
        &self,
        path: &UserMediaPath,
        num_peaks: usize,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<Vec<f32>, CoreError> {
        waveform::extract_waveform_with_peaks(
            &self.resolver,
            &self.probe_cache,
            path,
            num_peaks,
            cancel,
            on_progress,
        )
        .await
    }

    pub async fn download_youtube_detailed(
        &self,
        url: &str,
        max_height: u32,
        work_dir: &Path,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<youtube::YoutubeDownloadResult, CoreError> {
        youtube::download_youtube_detailed(
            &self.resolver,
            url,
            max_height,
            work_dir,
            cancel,
            on_progress,
        )
        .await
    }
}

#[async_trait]
impl MediaEngine for CliEngine {
    async fn probe(&self, path: &UserMediaPath) -> Result<MediaProbeInfo, CoreError> {
        probe::probe_media(&self.resolver, &self.probe_cache, path).await
    }

    async fn run_ffmpeg(
        &self,
        args: &[String],
        total_duration: f64,
        total_frames: i64,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
        on_log: &LogCallback,
    ) -> Result<(), CoreError> {
        runner::run_ffmpeg_impl(
            &self.resolver,
            args,
            total_duration,
            total_frames,
            cancel,
            on_progress,
            on_log,
        )
        .await
    }

    async fn extract_waveform(
        &self,
        path: &UserMediaPath,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<Vec<f32>, CoreError> {
        waveform::extract_waveform_impl(
            &self.resolver,
            &self.probe_cache,
            path,
            cancel,
            on_progress,
        )
        .await
    }

    async fn extract_thumbnail(
        &self,
        path: &UserMediaPath,
        time_sec: f64,
        width: u32,
        cancel: &CancellationFlag,
    ) -> Result<Option<Vec<u8>>, CoreError> {
        let bytes = thumbnails::extract_thumbnail(
            &self.resolver,
            &self.thumbnail_cache,
            path,
            time_sec,
            width,
            cancel,
        )
        .await?;
        Ok(Some(bytes))
    }

    async fn analyze_loudness(
        &self,
        path: &UserMediaPath,
        source_start: f64,
        source_end: f64,
        speed: f64,
        cancel: &CancellationFlag,
    ) -> Result<LoudnessMeasurement, CoreError> {
        loudness::analyze_loudness_impl(
            &self.resolver,
            path,
            source_start,
            source_end,
            speed,
            cancel,
        )
        .await
    }
}

#[async_trait]
impl DownloaderEngine for CliEngine {
    async fn health(&self) -> Result<YoutubeHealthInfo, CoreError> {
        youtube::youtube_health(&self.resolver, &self.youtube_health_cache).await
    }

    async fn download(
        &self,
        url: &str,
        max_height: u32,
        work_dir: &Path,
        cancel: &CancellationFlag,
        on_progress: &ProgressCallback,
    ) -> Result<PathBuf, CoreError> {
        youtube::download_youtube(
            &self.resolver,
            url,
            max_height,
            work_dir,
            cancel,
            on_progress,
        )
        .await
    }
}
