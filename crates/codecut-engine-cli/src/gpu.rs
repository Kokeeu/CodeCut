use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use codecut_core::model::export::VideoEncoder;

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
    // VAAPI no se anuncia: build_ffmpeg_args aún no emite init_hw_device ni hwupload.
    VideoEncoder::gpu_candidates().into_iter().collect()
}

fn smoke_args(encoder: VideoEncoder) -> Vec<String> {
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
        _ => {
            cache.set(None);
            return None;
        }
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
