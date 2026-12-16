use std::process::Stdio;
use std::time::{Duration, Instant};

use codecut_core::error::CoreError;
use codecut_core::temp::UserMediaPath;
use codecut_core::traits::{BinaryResolver, CancellationFlag, ProgressCallback};
use tokio::io::{AsyncReadExt, BufReader};

use crate::probe::{probe_media, ProbeCache};
use crate::process::{build_command, kill_child_tree, wait_child_with_cancel, ProcessGuard};
use crate::AndroidBinaryResolver;

pub const DEFAULT_WAVEFORM_PEAKS: usize = 200;
const WAVEFORM_STALL_TIMEOUT: Duration = Duration::from_secs(120);
const FINAL_WAIT_TIMEOUT: Duration = Duration::from_secs(10);

pub async fn extract_waveform_impl(
    resolver: &AndroidBinaryResolver,
    probe_cache: &ProbeCache,
    path: &UserMediaPath,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
) -> Result<Vec<f32>, CoreError> {
    extract_waveform_with_peaks(
        resolver,
        probe_cache,
        path,
        DEFAULT_WAVEFORM_PEAKS,
        cancel,
        on_progress,
    )
    .await
}

pub async fn extract_waveform_with_peaks(
    resolver: &AndroidBinaryResolver,
    probe_cache: &ProbeCache,
    path: &UserMediaPath,
    num_peaks: usize,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
) -> Result<Vec<f32>, CoreError> {
    let num_peaks = num_peaks.max(1);
    let info = probe_media(resolver, probe_cache, path).await?;
    if !info.has_audio {
        return Ok(Vec::new());
    }
    let sample_rate = if info.audio_sample_rate > 0 {
        f64::from(info.audio_sample_rate)
    } else {
        48_000.0
    };
    let total_samples = if info.duration > 0.0 {
        (info.duration * sample_rate).round().max(1.0) as u64
    } else {
        0
    };
    let samples_per_peak = if total_samples > 0 {
        (total_samples / num_peaks as u64).max(1)
    } else {
        1
    };

    let ffmpeg = resolver.ffmpeg_path()?;
    let args = vec![
        "-hide_banner".to_string(),
        "-v".to_string(),
        "error".to_string(),
        "-vn".to_string(),
        "-i".to_string(),
        path.path().to_string_lossy().into_owned(),
        "-map".to_string(),
        "0:a:0".to_string(),
        "-ac".to_string(),
        "1".to_string(),
        "-f".to_string(),
        "f32le".to_string(),
        "-acodec".to_string(),
        "pcm_f32le".to_string(),
        "-".to_string(),
    ];
    let mut command = build_command(&ffmpeg, &args);
    command.stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            CoreError::internal("Android FFmpeg binary is not available.")
        } else {
            CoreError::Io(error)
        }
    })?;
    let mut guard = ProcessGuard::attach(&child);
    let Some(stdout) = child.stdout.take() else {
        kill_child_tree(&mut child, &mut guard).await;
        return Err(CoreError::internal("FFmpeg stdout is not available."));
    };
    let mut reader = BufReader::new(stdout);

    let mut peaks: Vec<f32> = Vec::with_capacity(num_peaks);
    let mut current_peak: f32 = 0.0;
    let mut in_bucket: u64 = 0;
    let mut processed: u64 = 0;
    let mut leftover: Vec<u8> = Vec::with_capacity(3);
    // Buffer en heap para no inflar el Future async en el stack.
    let mut chunk = vec![0u8; 64 * 1024];
    let mut last_reported: f64 = 0.0;
    let mut last_activity_at = Instant::now();

    loop {
        if cancel.is_cancelled() {
            kill_child_tree(&mut child, &mut guard).await;
            return Err(CoreError::Cancelled);
        }
        if last_activity_at.elapsed() > WAVEFORM_STALL_TIMEOUT {
            kill_child_tree(&mut child, &mut guard).await;
            return Err(CoreError::internal(
                "FFmpeg stopped responding while extracting waveform.",
            ));
        }
        let read =
            match tokio::time::timeout(Duration::from_millis(250), reader.read(&mut chunk)).await {
                Ok(Ok(0)) => break,
                Ok(Ok(read)) => {
                    last_activity_at = Instant::now();
                    read
                }
                Ok(Err(error)) => {
                    kill_child_tree(&mut child, &mut guard).await;
                    return Err(CoreError::Io(error));
                }
                Err(_) => continue,
            };
        let mut bytes: Vec<u8> = Vec::with_capacity(leftover.len() + read);
        bytes.extend_from_slice(&leftover);
        bytes.extend_from_slice(&chunk[..read]);
        let complete = bytes.len() / 4 * 4;
        for frame in bytes[..complete].chunks_exact(4) {
            let sample = f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]);
            let magnitude = sample.abs();
            if magnitude.is_finite() && magnitude > current_peak {
                current_peak = magnitude;
            }
            in_bucket += 1;
            processed += 1;
            if in_bucket >= samples_per_peak && peaks.len() < num_peaks {
                peaks.push(current_peak);
                current_peak = 0.0;
                in_bucket = 0;
            }
        }
        leftover = bytes[complete..].to_vec();
        if total_samples > 0 {
            let ratio = (processed as f64 / total_samples as f64).clamp(0.0, 0.99);
            if ratio > last_reported {
                last_reported = ratio;
                on_progress(ratio);
            }
        }
    }

    let status = wait_child_with_cancel(&mut child, &mut guard, cancel, FINAL_WAIT_TIMEOUT).await?;
    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    if !status.success() {
        return Err(CoreError::internal(
            "FFmpeg could not extract the waveform.",
        ));
    }
    if in_bucket > 0 && peaks.len() < num_peaks {
        peaks.push(current_peak);
    }
    while peaks.len() < num_peaks {
        peaks.push(0.0);
    }
    peaks.truncate(num_peaks);
    on_progress(1.0);
    Ok(peaks)
}
