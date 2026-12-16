use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use codecut_core::model::export::VideoEncoder;
use codecut_core::pipeline::hw_filters::DEFAULT_VAAPI_DEVICE;

use crate::process::run_capture;

const PROBE_TIMEOUT: Duration = Duration::from_secs(6);

#[derive(Debug, Default)]
pub struct GpuCache {
    state: Mutex<Option<Option<VideoEncoder>>>,
}

impl GpuCache {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(None),
        }
    }

    fn get(&self) -> Option<Option<VideoEncoder>> {
        match self.state.lock() {
            Ok(guard) => *guard,
            Err(poisoned) => *poisoned.into_inner(),
        }
    }

    fn set(&self, value: Option<VideoEncoder>) {
        match self.state.lock() {
            Ok(mut guard) => *guard = Some(value),
            Err(poisoned) => *poisoned.into_inner() = Some(value),
        }
    }
}

fn candidates() -> Vec<(VideoEncoder, &'static str)> {
    #[cfg(target_os = "linux")]
    {
        let mut list: Vec<(VideoEncoder, &'static str)> =
            VideoEncoder::gpu_candidates().into_iter().collect();
        if Path::new(DEFAULT_VAAPI_DEVICE).exists() {
            list.push((VideoEncoder::Vaapi, "Linux VA-API"));
        }
        list
    }
    #[cfg(not(target_os = "linux"))]
    {
        VideoEncoder::gpu_candidates().into_iter().collect()
    }
}

fn smoke_args(encoder: VideoEncoder) -> Vec<String> {
    if encoder == VideoEncoder::Vaapi {
        return vec![
            "-hide_banner".to_string(),
            "-init_hw_device".to_string(),
            format!("vaapi=va:{DEFAULT_VAAPI_DEVICE}"),
            "-filter_hw_device".to_string(),
            "va".to_string(),
            "-f".to_string(),
            "lavfi".to_string(),
            "-i".to_string(),
            "color=c=black:s=256x256:r=30:d=0.04".to_string(),
            "-frames:v".to_string(),
            "1".to_string(),
            "-vf".to_string(),
            "format=nv12,hwupload".to_string(),
            "-c:v".to_string(),
            VideoEncoder::Vaapi.ffmpeg_name().to_string(),
            "-f".to_string(),
            "null".to_string(),
            "-".to_string(),
        ];
    }
    let name = encoder.ffmpeg_name().to_string();
    vec![
        "-hide_banner".to_string(),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        "color=c=black:s=256x256:r=30:d=0.04".to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-c:v".to_string(),
        name,
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
        "-f".to_string(),
        "null".to_string(),
        "-".to_string(),
    ]
}

pub async fn probe_gpu_encoder(ffmpeg_path: &Path, cache: &GpuCache) -> Option<VideoEncoder> {
    if let Some(cached) = cache.get() {
        return cached;
    }
    let listed = run_capture(
        ffmpeg_path,
        &["-hide_banner".to_string(), "-encoders".to_string()],
        PROBE_TIMEOUT,
    )
    .await;
    let listed = match listed {
        Ok(output) if output.success => output,
        Ok(_) | Err(_) => return None,
    };
    for (encoder, label) in candidates() {
        if !listed.stdout.contains(encoder.ffmpeg_name()) {
            continue;
        }
        let smoke = run_capture(ffmpeg_path, &smoke_args(encoder), PROBE_TIMEOUT).await;
        if let Ok(output) = smoke {
            if output.success {
                tracing::info!(
                    encoder = encoder.ffmpeg_name(),
                    label,
                    "Hardware H.264 encoder available"
                );
                cache.set(Some(encoder));
                return Some(encoder);
            }
        }
    }
    cache.set(None);
    None
}
