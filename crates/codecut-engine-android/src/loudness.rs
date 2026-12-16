use std::time::Duration;

use codecut_core::error::CoreError;
use codecut_core::pipeline::loudness_cache::{build_loudness_ffmpeg_args, parse_loudnorm_stderr};
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{BinaryResolver, CancellationFlag, LoudnessMeasurement};

use crate::process::run_capture;
use crate::AndroidBinaryResolver;

const LOUDNESS_TIMEOUT: Duration = Duration::from_secs(60);

pub async fn analyze_loudness_impl(
    resolver: &AndroidBinaryResolver,
    path: &UserMediaPath,
    source_start: f64,
    source_end: f64,
    speed: f64,
    cancel: &CancellationFlag,
) -> Result<LoudnessMeasurement, CoreError> {
    cancel.ensure_not_cancelled()?;
    let ffmpeg = resolver.ffmpeg_path()?;
    let args = build_loudness_ffmpeg_args(path.path(), source_start, source_end, speed);
    let output = run_capture(&ffmpeg, &args, LOUDNESS_TIMEOUT).await?;
    cancel.ensure_not_cancelled()?;
    if !output.success {
        return Err(CoreError::internal(
            "FFmpeg could not analyze audio loudness.",
        ));
    }
    Ok(parse_loudnorm_stderr(&output.stderr).unwrap_or_default())
}
