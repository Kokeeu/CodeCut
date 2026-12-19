use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use codecut_core::model::export::VideoEncoder;
use codecut_core::pipeline::args::MEDIACODEC_PIXEL_FORMAT;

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

    pub fn clear(&self) {
        match self.state.lock() {
            Ok(mut guard) => *guard = None,
            Err(poisoned) => *poisoned.into_inner() = None,
        }
    }
}

fn smoke_args() -> Vec<String> {
    vec![
        "-hide_banner".to_string(),
        // El APK se compila sin libavdevice, por lo que no existe la entrada -f lavfi.
        "-filter_complex".to_string(),
        "color=c=black:s=256x256:r=30:d=0.04[probe]".to_string(),
        "-map".to_string(),
        "[probe]".to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-c:v".to_string(),
        VideoEncoder::MediaCodec.ffmpeg_name().to_string(),
        "-b:v".to_string(),
        "2000k".to_string(),
        "-maxrate".to_string(),
        "3000k".to_string(),
        "-bufsize".to_string(),
        "6000k".to_string(),
        "-profile:v".to_string(),
        "high".to_string(),
        "-pix_fmt".to_string(),
        MEDIACODEC_PIXEL_FORMAT.to_string(),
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
        Ok(_) => return None,
        Err(error) => {
            tracing::warn!(
                error = %error,
                "Transient failure probing Android FFmpeg encoders"
            );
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
    match run_capture(ffmpeg_path, &smoke_args(), PROBE_TIMEOUT).await {
        Ok(output) if output.success => {
            tracing::info!(
                encoder = VideoEncoder::MediaCodec.ffmpeg_name(),
                "Android MediaCodec H.264 hardware encoder available"
            );
            cache.set(Some(VideoEncoder::MediaCodec));
            Some(VideoEncoder::MediaCodec)
        }
        Ok(_) => {
            cache.set(None);
            None
        }
        Err(error) => {
            tracing::warn!(
                error = %error,
                "Transient failure running Android MediaCodec smoke test"
            );
            None
        }
    }
}
