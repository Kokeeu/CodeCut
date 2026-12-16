use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use codecut_core::model::export::VideoEncoder;

use crate::process::run_capture;

const PROBE_TIMEOUT: Duration = Duration::from_secs(6);

#[derive(Debug, Default)]
pub struct MediaCodecCache {
    state: Mutex<Option<Option<VideoEncoder>>>,
}

impl MediaCodecCache {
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

fn smoke_args() -> Vec<String> {
    vec![
        "-hide_banner".to_string(),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        "color=c=black:s=256x256:r=30:d=0.04".to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-c:v".to_string(),
        VideoEncoder::MediaCodec.ffmpeg_name().to_string(),
        "-b:v".to_string(),
        "2000k".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
        "-f".to_string(),
        "null".to_string(),
        "-".to_string(),
    ]
}

pub async fn probe_mediacodec_encoder(
    ffmpeg_path: &Path,
    cache: &MediaCodecCache,
) -> Option<VideoEncoder> {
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
    if !listed
        .stdout
        .contains(VideoEncoder::MediaCodec.ffmpeg_name())
    {
        cache.set(None);
        return None;
    }
    let smoke = run_capture(ffmpeg_path, &smoke_args(), PROBE_TIMEOUT).await;
    if let Ok(output) = smoke {
        if output.success {
            tracing::info!(
                encoder = VideoEncoder::MediaCodec.ffmpeg_name(),
                "Android MediaCodec H.264 hardware encoder available"
            );
            cache.set(Some(VideoEncoder::MediaCodec));
            return Some(VideoEncoder::MediaCodec);
        }
    }
    cache.set(None);
    None
}
