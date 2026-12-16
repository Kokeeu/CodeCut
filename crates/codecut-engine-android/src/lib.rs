//! Motor Android personal/FOSS de Codecut.
//!
//! Ejecuta `libffmpeg.so` y `libffprobe.so` empaquetados en `jniLibs/arm64-v8a`
//! desde `applicationInfo.nativeLibraryDir` (patrón FOSS para Android API 29+),
//! prioriza `h264_mediacodec` con fallback a `libx264` en perfil móvil y expone
//! las abstracciones SAF/MediaStore en [`content_uri`].

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

pub mod content_uri;
pub mod loudness;
pub mod mediacodec;
pub mod probe;
pub mod process;
pub mod runner;
pub mod waveform;

use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use async_trait::async_trait;
use codecut_core::error::CoreError;
use codecut_core::model::export::VideoEncoder;
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{
    BinaryResolver, CancellationFlag, JsRuntimeInfo, LogCallback, LoudnessMeasurement, MediaEngine,
    MediaProbeInfo, ProgressCallback,
};

use mediacodec::MediaCodecCache;
use probe::ProbeCache;

pub const ANDROID_FFMPEG_LIB_NAME: &str = "libffmpeg.so";
pub const ANDROID_FFPROBE_LIB_NAME: &str = "libffprobe.so";

fn find_in_dirs(candidates: &[&str], dirs: &[PathBuf]) -> Option<PathBuf> {
    for dir in dirs {
        for name in candidates {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_android_binary(
    env_var: &str,
    candidates: &[&str],
    search_dirs: &[PathBuf],
) -> Option<PathBuf> {
    if let Some(value) = std::env::var_os(env_var) {
        let candidate = PathBuf::from(value);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    find_in_dirs(candidates, search_dirs)
}

#[derive(Debug)]
struct ResolvedBinaries {
    ffmpeg: Option<PathBuf>,
    ffprobe: Option<PathBuf>,
    native_lib_dir: Option<PathBuf>,
    search_dirs: Vec<PathBuf>,
}

#[derive(Debug)]
pub struct AndroidBinaryResolver {
    inner: RwLock<ResolvedBinaries>,
}

impl AndroidBinaryResolver {
    pub fn new(
        ffmpeg: Option<PathBuf>,
        ffprobe: Option<PathBuf>,
        native_lib_dir: Option<PathBuf>,
        search_dirs: Vec<PathBuf>,
    ) -> Self {
        Self {
            inner: RwLock::new(ResolvedBinaries {
                ffmpeg,
                ffprobe,
                native_lib_dir,
                search_dirs,
            }),
        }
    }

    pub fn discover(native_lib_dir: Option<PathBuf>, extra_dirs: Vec<PathBuf>) -> Self {
        let resolved = Self::resolve_paths(native_lib_dir, extra_dirs);
        Self {
            inner: RwLock::new(resolved),
        }
    }

    fn resolve_paths(
        native_lib_dir: Option<PathBuf>,
        extra_dirs: Vec<PathBuf>,
    ) -> ResolvedBinaries {
        let mut search_dirs: Vec<PathBuf> = Vec::new();
        if let Some(dir) = &native_lib_dir {
            search_dirs.push(dir.clone());
        }
        if let Some(env_dir) = std::env::var_os("CODECUT_ANDROID_NATIVE_LIB_DIR") {
            let dir = PathBuf::from(env_dir);
            if !search_dirs.contains(&dir) {
                search_dirs.push(dir);
            }
        }
        for dir in extra_dirs {
            if !search_dirs.contains(&dir) {
                search_dirs.push(dir);
            }
        }
        let ffmpeg = find_android_binary(
            "FFMPEG_PATH",
            &[ANDROID_FFMPEG_LIB_NAME, "ffmpeg"],
            &search_dirs,
        );
        let ffprobe = find_android_binary(
            "FFPROBE_PATH",
            &[ANDROID_FFPROBE_LIB_NAME, "ffprobe"],
            &search_dirs,
        );
        ResolvedBinaries {
            ffmpeg,
            ffprobe,
            native_lib_dir,
            search_dirs,
        }
    }

    pub fn configure_native_lib_dir(&self, native_lib_dir: PathBuf) {
        let extra_dirs = match self.inner.read() {
            Ok(guard) => guard.search_dirs.clone(),
            Err(poisoned) => poisoned.into_inner().search_dirs.clone(),
        };
        let next = Self::resolve_paths(Some(native_lib_dir), extra_dirs);
        match self.inner.write() {
            Ok(mut guard) => *guard = next,
            Err(poisoned) => *poisoned.into_inner() = next,
        }
    }

    pub fn native_lib_dir(&self) -> Option<PathBuf> {
        match self.inner.read() {
            Ok(guard) => guard.native_lib_dir.clone(),
            Err(poisoned) => poisoned.into_inner().native_lib_dir.clone(),
        }
    }

    pub fn search_dirs(&self) -> Vec<PathBuf> {
        match self.inner.read() {
            Ok(guard) => guard.search_dirs.clone(),
            Err(poisoned) => poisoned.into_inner().search_dirs.clone(),
        }
    }
}

impl BinaryResolver for AndroidBinaryResolver {
    fn ffmpeg_path(&self) -> Result<PathBuf, CoreError> {
        let ffmpeg = match self.inner.read() {
            Ok(guard) => guard.ffmpeg.clone(),
            Err(poisoned) => poisoned.into_inner().ffmpeg.clone(),
        };
        ffmpeg.ok_or_else(|| {
            CoreError::internal("Android FFmpeg binary (libffmpeg.so) is not available.")
        })
    }

    fn ffprobe_path(&self) -> Result<PathBuf, CoreError> {
        let ffprobe = match self.inner.read() {
            Ok(guard) => guard.ffprobe.clone(),
            Err(poisoned) => poisoned.into_inner().ffprobe.clone(),
        };
        ffprobe.ok_or_else(|| {
            CoreError::internal("Android FFprobe binary (libffprobe.so) is not available.")
        })
    }

    fn yt_dlp_path(&self) -> Result<PathBuf, CoreError> {
        Err(CoreError::internal("yt-dlp is not available on Android."))
    }

    fn js_runtime(&self) -> Option<JsRuntimeInfo> {
        None
    }
}

pub struct AndroidEngine {
    resolver: Arc<AndroidBinaryResolver>,
    probe_cache: ProbeCache,
    mediacodec_cache: MediaCodecCache,
}

impl AndroidEngine {
    pub fn new(resolver: Arc<AndroidBinaryResolver>) -> Self {
        Self {
            resolver,
            probe_cache: ProbeCache::new(),
            mediacodec_cache: MediaCodecCache::new(),
        }
    }

    pub fn discover(native_lib_dir: Option<PathBuf>, extra_dirs: Vec<PathBuf>) -> Self {
        Self::new(Arc::new(AndroidBinaryResolver::discover(
            native_lib_dir,
            extra_dirs,
        )))
    }

    pub fn resolver(&self) -> &AndroidBinaryResolver {
        &self.resolver
    }

    pub fn configure_native_lib_dir(&self, native_lib_dir: PathBuf) {
        self.resolver.configure_native_lib_dir(native_lib_dir);
        self.mediacodec_cache.clear();
        self.probe_cache.clear();
    }

    pub fn probe_cache(&self) -> &ProbeCache {
        &self.probe_cache
    }

    pub async fn detected_gpu(&self) -> Option<VideoEncoder> {
        let ffmpeg = self.resolver.ffmpeg_path().ok()?;
        mediacodec::probe_mediacodec_encoder(&ffmpeg, &self.mediacodec_cache).await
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
}

#[async_trait]
impl MediaEngine for AndroidEngine {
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

    fn prefers_mobile_profile(&self) -> bool {
        true
    }
}
