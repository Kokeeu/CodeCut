use std::process::Stdio;
use std::time::{Duration, Instant};

use codecut_core::constants::STALL_TIMEOUT_SECS;
use codecut_core::error::CoreError;
use codecut_core::progress::ProgressTracker;
use codecut_core::traits::{BinaryResolver, CancellationFlag, LogCallback, ProgressCallback};
use tokio::io::{AsyncReadExt, BufReader};

use crate::process::{build_command, kill_child_tree, wait_child_with_cancel, ProcessGuard};
use crate::AndroidBinaryResolver;

fn drain_lines(buffer: &mut String) -> Vec<String> {
    let mut lines = Vec::new();
    while let Some(index) = buffer.find(['\r', '\n']) {
        let line: String = buffer.drain(..index).collect();
        if buffer.starts_with("\r\n") {
            buffer.drain(..2);
        } else if buffer.starts_with('\r') || buffer.starts_with('\n') {
            buffer.drain(..1);
        }
        lines.push(line);
    }
    lines
}

#[allow(clippy::too_many_arguments)]
pub async fn run_ffmpeg_impl(
    resolver: &AndroidBinaryResolver,
    args: &[String],
    total_duration: f64,
    total_frames: i64,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
    on_log: &LogCallback,
) -> Result<(), CoreError> {
    let ffmpeg = resolver.ffmpeg_path()?;
    let mut command = build_command(&ffmpeg, args);
    command.stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            CoreError::internal("Android FFmpeg binary is not available.")
        } else {
            CoreError::Io(error)
        }
    })?;
    let mut guard = ProcessGuard::attach(&child);
    let Some(stderr) = child.stderr.take() else {
        kill_child_tree(&mut child, &mut guard).await;
        return Err(CoreError::internal("FFmpeg stderr is not available."));
    };
    let mut reader = BufReader::new(stderr);
    on_progress(0.005);
    on_log("start", "ffmpeg started");

    let mut tracker = ProgressTracker::new();
    let mut recent: Vec<String> = Vec::new();
    let mut buffer = String::new();
    let mut chunk = vec![0u8; 8192];
    let mut last_progress_at = Instant::now();
    let stall = Duration::from_secs(STALL_TIMEOUT_SECS);

    let report_line = |line: &str,
                       tracker: &mut ProgressTracker,
                       recent: &mut Vec<String>,
                       last_progress_at: &mut Instant| {
        if line.is_empty() {
            return;
        }
        recent.push(line.to_string());
        if recent.len() > 40 {
            recent.remove(0);
        }
        on_log("stderr", line);
        if let Some(progress) = tracker.feed_line(line, total_duration, total_frames) {
            *last_progress_at = Instant::now();
            on_progress(progress);
        }
    };

    loop {
        if cancel.is_cancelled() {
            kill_child_tree(&mut child, &mut guard).await;
            return Err(CoreError::Cancelled);
        }
        if last_progress_at.elapsed() > stall {
            kill_child_tree(&mut child, &mut guard).await;
            return Err(CoreError::internal(
                "FFmpeg stopped responding for 5 minutes",
            ));
        }
        match tokio::time::timeout(Duration::from_millis(250), reader.read(&mut chunk)).await {
            Ok(Ok(0)) => break,
            Ok(Ok(read)) => {
                buffer.push_str(&String::from_utf8_lossy(&chunk[..read]));
                for line in drain_lines(&mut buffer) {
                    report_line(&line, &mut tracker, &mut recent, &mut last_progress_at);
                }
            }
            Ok(Err(error)) => {
                kill_child_tree(&mut child, &mut guard).await;
                return Err(CoreError::Io(error));
            }
            Err(_) => continue,
        }
    }

    if !buffer.is_empty() {
        let rest = buffer.clone();
        report_line(&rest, &mut tracker, &mut recent, &mut last_progress_at);
    }
    let status =
        wait_child_with_cancel(&mut child, &mut guard, cancel, Duration::from_secs(30)).await?;
    if status.success() {
        on_progress(1.0);
        on_log("end", "");
        return Ok(());
    }
    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    let detail = recent
        .iter()
        .rev()
        .take(8)
        .cloned()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n");
    let reason = match status.code() {
        Some(code) => format!("exit code {code}"),
        #[cfg(unix)]
        None => {
            use std::os::unix::process::ExitStatusExt;
            format!("signal {}", status.signal().unwrap_or_default())
        }
        #[cfg(not(unix))]
        None => "signal".to_string(),
    };
    let message = if detail.is_empty() {
        format!("FFmpeg failed with {reason}")
    } else {
        format!("FFmpeg failed with {reason}:\n{detail}")
    };
    on_log("error", &message);
    Err(CoreError::internal(message))
}
