use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use codecut_core::constants::MAX_YOUTUBE_FILE_BYTES;
use codecut_core::error::CoreError;
use codecut_core::model::youtube::{normalize_max_height, normalize_youtube_url};
use codecut_core::progress::{parse_tagged_json, parse_youtube_progress_line};
use codecut_core::temp::{is_within, strip_windows_verbatim_prefix};
use codecut_core::traits::{
    BinaryResolver, CancellationFlag, JsRuntimeInfo, ProgressCallback, YoutubeHealthInfo,
};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::process::{build_command, kill_child_tree, run_capture, ProcessGuard};
use crate::CliBinaryResolver;

const HEALTH_TTL: Duration = Duration::from_secs(60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, Default)]
pub struct YoutubeHealthCache {
    state: Mutex<Option<(Instant, String, YoutubeHealthInfo)>>,
}

impl YoutubeHealthCache {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(None),
        }
    }

    fn get(&self, path_key: &str) -> Option<YoutubeHealthInfo> {
        let guard = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let (at, key, value) = guard.as_ref()?;
        if key.as_str() == path_key && at.elapsed() < HEALTH_TTL {
            Some(value.clone())
        } else {
            None
        }
    }

    fn set(&self, path_key: String, value: YoutubeHealthInfo) {
        match self.state.lock() {
            Ok(mut guard) => *guard = Some((Instant::now(), path_key, value)),
            Err(poisoned) => {
                *poisoned.into_inner() = Some((Instant::now(), path_key, value));
            }
        }
    }

    pub fn invalidate(&self) {
        match self.state.lock() {
            Ok(mut guard) => *guard = None,
            Err(poisoned) => *poisoned.into_inner() = None,
        }
    }
}

pub fn build_yt_dlp_format(max_height: u32) -> Result<String, CoreError> {
    let height = normalize_max_height(max_height)?;
    if height <= 1080 {
        Ok("bv*[vcodec^=avc1]+ba[acodec^=mp4a]/bv*[vcodec^=avc1]+ba/bv*[vcodec!^=av01]+ba/bv*+ba/b".to_string())
    } else {
        Ok("bv*[vcodec!^=av01]+ba/bv*+ba/b".to_string())
    }
}

pub fn build_yt_dlp_args(
    url: &str,
    max_height: u32,
    work_dir: &Path,
    ffmpeg_path: Option<&Path>,
    js_runtime: Option<&JsRuntimeInfo>,
) -> Result<Vec<String>, CoreError> {
    let height = normalize_max_height(max_height)?;
    let mut args = vec![
        "--ignore-config".to_string(),
        "--no-playlist".to_string(),
        "--no-write-playlist-metafiles".to_string(),
        "--no-simulate".to_string(),
        "--newline".to_string(),
        "--progress".to_string(),
        "--color".to_string(),
        "never".to_string(),
        "--progress-delta".to_string(),
        "0.25".to_string(),
        "--socket-timeout".to_string(),
        "30".to_string(),
        "--max-filesize".to_string(),
        "1G".to_string(),
        "--format".to_string(),
        build_yt_dlp_format(height)?,
        "--format-sort".to_string(),
        format!("res:{height}"),
        "--merge-output-format".to_string(),
        "mp4/webm".to_string(),
        "--match-filter".to_string(),
        "!is_live".to_string(),
        "--paths".to_string(),
        work_dir.to_string_lossy().into_owned(),
        "--output".to_string(),
        "source.%(ext)s".to_string(),
    ];
    if let Some(ffmpeg) = ffmpeg_path {
        if let Some(parent) = ffmpeg.parent() {
            args.push("--ffmpeg-location".to_string());
            args.push(parent.to_string_lossy().into_owned());
        }
    }
    if let Some(runtime) = js_runtime {
        args.push("--js-runtimes".to_string());
        args.push(format!(
            "{}:{}",
            runtime.kind.name(),
            runtime.path.to_string_lossy()
        ));
    }
    args.extend([
        "--progress-template".to_string(),
        "download:CODECUT_PROGRESS:%(progress._percent_str)s".to_string(),
        "--print".to_string(),
        "before_dl:CODECUT_TITLE:%(title)j".to_string(),
        "--print".to_string(),
        "after_move:CODECUT_FILE:%(filepath)j".to_string(),
        "--".to_string(),
        url.to_string(),
    ]);
    Ok(args)
}

pub fn sanitize_file_name(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_end_matches(['.', ' ']).trim();
    let base: String = trimmed.chars().take(160).collect();
    if base.is_empty() {
        "youtube-video".to_string()
    } else {
        base
    }
}

pub fn mime_for_extension(extension: &str) -> &'static str {
    if extension == ".webm" {
        "video/webm"
    } else {
        "video/mp4"
    }
}

pub fn humanize_youtube_error(lines: &[String]) -> String {
    let message = lines.join("\n").to_lowercase();
    if message.contains("sign in")
        || message.contains("login")
        || message.contains("age-restricted")
        || message.contains("age restricted")
        || message.contains("private video")
    {
        return "This video requires authentication or is not public.".to_string();
    }
    if message.contains("live event") || message.contains("is live") || message.contains("premiere")
    {
        return "Live and upcoming videos are not supported.".to_string();
    }
    if message.contains("larger than max-filesize") || message.contains("max-filesize") {
        return "The selected quality exceeds the 1 GB file limit. Choose a lower quality."
            .to_string();
    }
    for line in lines.iter().rev() {
        let lowered = line.to_ascii_lowercase();
        if let Some(index) = lowered.find("error:") {
            let detail = &line[index + "error:".len()..];
            let cleaned: String = detail.trim().chars().take(500).collect();
            if !cleaned.is_empty() {
                return cleaned;
            }
        }
    }
    "yt-dlp could not download this video.".to_string()
}

pub fn find_output_file(work_dir: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(work_dir).ok()?;
    let mut files: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let name = path
            .file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default();
        if name.ends_with(".part") || name.ends_with(".ytdl") {
            continue;
        }
        if entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false)
        {
            files.push(path);
        }
    }
    if files.len() == 1 {
        files.into_iter().next()
    } else {
        None
    }
}

#[derive(Debug, Clone)]
pub struct YoutubeDownloadResult {
    pub output_path: PathBuf,
    pub output_name: String,
    pub title: String,
    pub mime_type: String,
    pub size: u64,
}

#[derive(Debug, Default)]
struct ProgressMapper {
    stream_phase: u32,
    last_raw: f64,
    max_emitted: f64,
}

impl ProgressMapper {
    fn map(&mut self, raw: f64) -> f64 {
        if self.stream_phase == 0 && self.last_raw > 0.5 && raw < self.last_raw - 0.35 {
            self.stream_phase = 1;
        }
        self.last_raw = raw;
        let mapped = if self.stream_phase == 0 {
            raw * 0.76
        } else {
            0.76 + raw * 0.2
        };
        self.max_emitted = self.max_emitted.max(mapped.min(0.96));
        self.max_emitted
    }

    fn merging(&mut self) -> f64 {
        self.max_emitted = self.max_emitted.max(0.98);
        self.max_emitted
    }
}

fn with_js_runtime(mut info: YoutubeHealthInfo, resolver: &CliBinaryResolver) -> YoutubeHealthInfo {
    match resolver.js_runtime() {
        Some(runtime) => {
            info.js_runtime = Some(runtime.kind.name().to_string());
            info.warning = None;
        }
        None => {
            info.js_runtime = None;
            info.warning = Some(
                "No se encontró un runtime JavaScript (deno, node, bun o qjs). \
                 YouTube puede fallar al resolver firmas; instala deno o incluye el sidecar deno."
                    .to_string(),
            );
        }
    }
    info
}

pub async fn youtube_health(
    resolver: &CliBinaryResolver,
    cache: &YoutubeHealthCache,
) -> Result<YoutubeHealthInfo, CoreError> {
    let binary = match resolver.yt_dlp_path() {
        Ok(path) => path,
        Err(_) => {
            return Ok(with_js_runtime(
                YoutubeHealthInfo {
                    available: false,
                    version: None,
                    error: None,
                    js_runtime: None,
                    warning: None,
                },
                resolver,
            ))
        }
    };
    let key = binary.to_string_lossy().into_owned();
    if let Some(cached) = cache.get(&key) {
        return Ok(with_js_runtime(cached, resolver));
    }
    let value =
        match run_capture(&binary, &["--version".to_string()], Duration::from_secs(15)).await {
            Ok(output) if output.success => YoutubeHealthInfo {
                available: true,
                version: Some(output.stdout.trim().to_string()),
                error: None,
                js_runtime: None,
                warning: None,
            },
            Ok(_) => YoutubeHealthInfo {
                available: false,
                version: None,
                error: Some("yt-dlp could not be executed. Check the bundled binary.".to_string()),
                js_runtime: None,
                warning: None,
            },
            Err(error) => {
                let timed_out = error.to_string().contains("timed out");
                YoutubeHealthInfo {
                    available: false,
                    version: None,
                    error: Some(if timed_out {
                        "yt-dlp did not respond within 15 seconds.".to_string()
                    } else {
                        "yt-dlp could not be executed. Check the bundled binary.".to_string()
                    }),
                    js_runtime: None,
                    warning: None,
                }
            }
        };
    cache.set(key, value.clone());
    Ok(with_js_runtime(value, resolver))
}

pub async fn download_youtube_detailed(
    resolver: &CliBinaryResolver,
    url: &str,
    max_height: u32,
    work_dir: &Path,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
) -> Result<YoutubeDownloadResult, CoreError> {
    let normalized = normalize_youtube_url(url)?;
    let height = normalize_max_height(max_height)?;
    std::fs::create_dir_all(work_dir)?;
    let canonical_work = std::fs::canonicalize(work_dir)?;
    if !canonical_work.is_dir() {
        return Err(CoreError::validation("Download directory is not valid."));
    }
    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    let binary = resolver.yt_dlp_path()?;
    let ffmpeg_path = resolver.ffmpeg_path().ok();
    let runtime = resolver.js_runtime();
    let cli_work_dir = strip_windows_verbatim_prefix(&canonical_work);
    let args = build_yt_dlp_args(
        &normalized,
        height,
        &cli_work_dir,
        ffmpeg_path.as_deref(),
        runtime.as_ref(),
    )?;

    let mut command = build_command(&binary, &args);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(CoreError::Io)?;
    let guard = ProcessGuard::attach(&child);
    let Some(stdout) = child.stdout.take() else {
        return Err(CoreError::internal("yt-dlp stdout is not available."));
    };
    let Some(stderr) = child.stderr.take() else {
        return Err(CoreError::internal("yt-dlp stderr is not available."));
    };

    let (tx, mut rx) = tokio::sync::mpsc::channel::<String>(128);
    let stdout_tx = tx.clone();
    let stdout_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if stdout_tx.send(line).await.is_err() {
                break;
            }
        }
    });
    let stderr_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if tx.send(line).await.is_err() {
                break;
            }
        }
    });

    let mut title = "youtube-video".to_string();
    let mut output_path: Option<PathBuf> = None;
    let mut mapper = ProgressMapper::default();
    let mut diagnostics: Vec<String> = Vec::new();
    let deadline = Instant::now() + DOWNLOAD_TIMEOUT;

    loop {
        if cancel.is_cancelled() {
            kill_child_tree(&mut child, &guard).await;
            stdout_task.abort();
            stderr_task.abort();
            return Err(CoreError::Cancelled);
        }
        if Instant::now() > deadline {
            kill_child_tree(&mut child, &guard).await;
            stdout_task.abort();
            stderr_task.abort();
            return Err(CoreError::DownloadFailed {
                message: "The YouTube download timed out.".to_string(),
            });
        }
        match tokio::time::timeout(Duration::from_millis(250), rx.recv()).await {
            Ok(Some(line)) => {
                if let Some(raw) = parse_youtube_progress_line(&line) {
                    on_progress(mapper.map(raw));
                    continue;
                }
                if let Some(value) = parse_tagged_json(&line, "CODECUT_TITLE") {
                    if let Some(text) = value.as_str() {
                        if !text.trim().is_empty() {
                            title = text.trim().to_string();
                        }
                    }
                }
                if let Some(value) = parse_tagged_json(&line, "CODECUT_FILE") {
                    if let Some(text) = value.as_str() {
                        output_path = Some(PathBuf::from(text));
                    }
                }
                let lowered = line.to_lowercase();
                if lowered.contains("merging formats")
                    || lowered.contains("post-process")
                    || lowered.contains("remuxing")
                {
                    on_progress(mapper.merging());
                }
                if !line.trim().is_empty() {
                    diagnostics.push(line.trim().to_string());
                    if diagnostics.len() > 100 {
                        diagnostics.remove(0);
                    }
                }
            }
            Ok(None) => break,
            Err(_) => continue,
        }
    }

    let status = child.wait().await.map_err(CoreError::Io)?;
    let _ = stdout_task.await;
    let _ = stderr_task.await;

    if cancel.is_cancelled() {
        return Err(CoreError::Cancelled);
    }
    if !status.success() {
        return Err(CoreError::DownloadFailed {
            message: humanize_youtube_error(&diagnostics),
        });
    }

    let candidate = match output_path {
        Some(path) if is_within(&canonical_work, &path) => Some(path),
        _ => find_output_file(&canonical_work),
    };
    let Some(candidate) = candidate else {
        return Err(CoreError::DownloadFailed {
            message: "yt-dlp finished without producing a video file.".to_string(),
        });
    };
    if !candidate.is_file() {
        return Err(CoreError::DownloadFailed {
            message: "yt-dlp finished without producing a video file.".to_string(),
        });
    }
    let extension = candidate
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy().to_lowercase()))
        .unwrap_or_default();
    if extension != ".mp4" && extension != ".webm" {
        return Err(CoreError::DownloadFailed {
            message: format!(
                "Unsupported downloaded container: {}.",
                if extension.is_empty() {
                    "unknown"
                } else {
                    &extension
                }
            ),
        });
    }
    let size = std::fs::metadata(&candidate)?.len();
    if size > MAX_YOUTUBE_FILE_BYTES {
        return Err(CoreError::DownloadFailed {
            message: "The selected quality exceeds the 1 GB file limit. Choose a lower quality."
                .to_string(),
        });
    }
    on_progress(1.0);
    Ok(YoutubeDownloadResult {
        output_name: format!("{}{}", sanitize_file_name(&title), extension),
        output_path: candidate,
        title,
        mime_type: mime_for_extension(&extension).to_string(),
        size,
    })
}

pub async fn download_youtube(
    resolver: &CliBinaryResolver,
    url: &str,
    max_height: u32,
    work_dir: &Path,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
) -> Result<PathBuf, CoreError> {
    download_youtube_detailed(resolver, url, max_height, work_dir, cancel, on_progress)
        .await
        .map(|result| result.output_path)
}
