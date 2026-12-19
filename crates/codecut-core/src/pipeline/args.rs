use std::path::{Path, PathBuf};

use crate::constants::AUDIO_RATE;
use crate::model::export::{EncodingSettings, VideoEncoder};
use crate::pipeline::hw_filters::HardwareFilterPlan;

pub const MEDIACODEC_PIXEL_FORMAT: &str = "nv12";

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum RenderMode {
    Standard(usize),
    MobileUhd,
    MobileUhdSegment {
        frames: i64,
        samples: i64,
        skip_frames: i64,
        skip_samples: i64,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct FfmpegInput {
    pub path: PathBuf,
    pub threads: Option<usize>,
    pub start_sec: Option<f64>,
    pub duration_sec: Option<f64>,
    pub hwaccel: Option<&'static str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CacheOutputSpec {
    pub video_label: String,
    pub audio_label: String,
    pub output_path: PathBuf,
}

pub fn worker_threads_for(cpu_count: usize) -> usize {
    (cpu_count / 2).max(2)
}

pub fn mobile_worker_threads_for(cpu_count: usize) -> usize {
    worker_threads_for(cpu_count).min(4)
}

fn to_args(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_string()).collect()
}

pub fn build_video_encoder_args(encoding: &EncodingSettings, worker_threads: usize) -> Vec<String> {
    let max_rate = format!("{}k", encoding.max_rate_kbps);
    let buf_size = format!("{}k", encoding.buffer_size_kbps);
    let gpu_qp = (i32::from(encoding.crf) + 3).clamp(14, 32).to_string();
    match encoding.encoder() {
        VideoEncoder::Nvenc => {
            let preset = if encoding.quality.key() == "ultra" {
                "p5"
            } else {
                "p4"
            };
            vec![
                "-c:v".to_string(),
                "h264_nvenc".to_string(),
                "-preset".to_string(),
                preset.to_string(),
                "-rc".to_string(),
                "vbr".to_string(),
                "-cq".to_string(),
                gpu_qp,
                "-b:v".to_string(),
                "0".to_string(),
                "-maxrate".to_string(),
                max_rate,
                "-bufsize".to_string(),
                buf_size,
                "-profile:v".to_string(),
                "high".to_string(),
                "-tag:v".to_string(),
                "avc1".to_string(),
            ]
        }
        VideoEncoder::Qsv => vec![
            "-c:v".to_string(),
            "h264_qsv".to_string(),
            "-preset".to_string(),
            "medium".to_string(),
            "-global_quality".to_string(),
            gpu_qp,
            "-maxrate".to_string(),
            max_rate,
            "-bufsize".to_string(),
            buf_size,
            "-profile:v".to_string(),
            "high".to_string(),
            "-tag:v".to_string(),
            "avc1".to_string(),
        ],
        VideoEncoder::Amf => vec![
            "-c:v".to_string(),
            "h264_amf".to_string(),
            "-quality".to_string(),
            "balanced".to_string(),
            "-rc".to_string(),
            "cqp".to_string(),
            "-qp_i".to_string(),
            gpu_qp.clone(),
            "-qp_p".to_string(),
            gpu_qp,
            "-maxrate".to_string(),
            max_rate,
            "-bufsize".to_string(),
            buf_size,
            "-profile:v".to_string(),
            "high".to_string(),
            "-tag:v".to_string(),
            "avc1".to_string(),
        ],
        VideoEncoder::VideoToolbox | VideoEncoder::MediaCodec => {
            let target_bitrate =
                ((f64::from(encoding.max_rate_kbps) * 0.7).round() as i64).max(1500);
            let encoder = encoding.encoder().ffmpeg_name();
            vec![
                "-c:v".to_string(),
                encoder.to_string(),
                "-b:v".to_string(),
                format!("{target_bitrate}k"),
                "-maxrate".to_string(),
                max_rate,
                "-bufsize".to_string(),
                buf_size,
                "-profile:v".to_string(),
                "high".to_string(),
                "-tag:v".to_string(),
                "avc1".to_string(),
            ]
        }
        VideoEncoder::Vaapi => {
            let target_bitrate =
                ((f64::from(encoding.max_rate_kbps) * 0.7).round() as i64).max(1500);
            vec![
                "-c:v".to_string(),
                "h264_vaapi".to_string(),
                "-b:v".to_string(),
                format!("{target_bitrate}k"),
                "-maxrate".to_string(),
                max_rate,
                "-bufsize".to_string(),
                buf_size,
                "-profile:v".to_string(),
                "high".to_string(),
                "-tag:v".to_string(),
                "avc1".to_string(),
            ]
        }
        VideoEncoder::Libx264 => vec![
            "-c:v".to_string(),
            "libx264".to_string(),
            "-threads".to_string(),
            worker_threads.to_string(),
            "-preset".to_string(),
            encoding.preset.clone(),
            "-crf".to_string(),
            encoding.crf.to_string(),
            "-maxrate".to_string(),
            max_rate,
            "-bufsize".to_string(),
            buf_size,
            "-profile:v".to_string(),
            "high".to_string(),
            "-tag:v".to_string(),
            "avc1".to_string(),
        ],
    }
}

pub fn build_ffmpeg_args(
    inputs: &[FfmpegInput],
    filter_script_path: Option<&Path>,
    filter_graph: &str,
    output_path: &Path,
    encoding: &EncodingSettings,
    worker_threads: usize,
) -> Vec<String> {
    build_ffmpeg_args_with_cache(
        inputs,
        filter_script_path,
        filter_graph,
        output_path,
        encoding,
        worker_threads,
        &[],
    )
}

pub fn build_ffmpeg_args_with_cache(
    inputs: &[FfmpegInput],
    filter_script_path: Option<&Path>,
    filter_graph: &str,
    output_path: &Path,
    encoding: &EncodingSettings,
    worker_threads: usize,
    cache_outputs: &[CacheOutputSpec],
) -> Vec<String> {
    build_render_args(
        inputs,
        filter_script_path,
        filter_graph,
        output_path,
        encoding,
        RenderMode::Standard(worker_threads),
        cache_outputs,
    )
}

fn append_inputs(args: &mut Vec<String>, inputs: &[FfmpegInput], single_thread: bool) {
    for input in inputs {
        if let Some(hwaccel) = input.hwaccel {
            args.push("-hwaccel".to_string());
            args.push(hwaccel.to_string());
        }
        let threads = if single_thread {
            Some(1)
        } else {
            input.threads
        };
        if let Some(threads) = threads.filter(|n| *n > 0) {
            args.push("-threads".to_string());
            args.push(threads.to_string());
        }
        if let Some(start) = input.start_sec {
            if start.is_finite() && start > 0.0 {
                args.push("-ss".to_string());
                args.push(format!("{start:.3}"));
            }
        }
        if let Some(duration) = input.duration_sec {
            if duration.is_finite() && duration > 0.0 {
                args.push("-t".to_string());
                args.push(format!("{duration:.3}"));
            }
        }
        args.push("-i".to_string());
        args.push(input.path.to_string_lossy().into_owned());
    }
}

fn append_mp4_audio(args: &mut Vec<String>, encoding: &EncodingSettings) {
    args.extend(to_args(&["-c:a", "aac", "-b:a"]));
    args.push(format!("{}k", encoding.audio_bitrate_kbps));
    args.push("-ar".to_string());
    args.push(AUDIO_RATE.to_string());
    args.extend(to_args(&["-ac", "2", "-movflags", "+faststart"]));
}

pub(crate) fn build_render_args(
    inputs: &[FfmpegInput],
    filter_script_path: Option<&Path>,
    filter_graph: &str,
    output_path: &Path,
    encoding: &EncodingSettings,
    mode: RenderMode,
    cache_outputs: &[CacheOutputSpec],
) -> Vec<String> {
    let worker_threads = match mode {
        RenderMode::Standard(count) => count,
        RenderMode::MobileUhd | RenderMode::MobileUhdSegment { .. } => 2,
    };
    let mobile_uhd = !matches!(mode, RenderMode::Standard(_));
    let hw_plan = HardwareFilterPlan::for_encoder(encoding.encoder());
    let mut args: Vec<String> = vec![
        "-hide_banner".to_string(),
        "-y".to_string(),
        "-filter_threads".to_string(),
        worker_threads.to_string(),
        "-filter_complex_threads".to_string(),
        worker_threads.to_string(),
    ];
    args.extend(hw_plan.global_device_args());
    append_inputs(&mut args, inputs, mobile_uhd);
    match filter_script_path {
        Some(script) => {
            args.push("-filter_complex_script".to_string());
            args.push(script.to_string_lossy().into_owned());
        }
        None => {
            args.push("-filter_complex".to_string());
            args.push(filter_graph.to_string());
        }
    }
    let segment = matches!(mode, RenderMode::MobileUhdSegment { .. });
    if segment {
        args.extend(to_args(&["-map", "[vpart]", "-map", "[apart]"]));
    } else {
        args.extend(to_args(&["-map", "[vout]", "-map", "[aout]"]));
    }
    args.extend(build_video_encoder_args(encoding, worker_threads));
    if mobile_uhd && encoding.encoder() == VideoEncoder::Libx264 {
        args.extend(to_args(&[
            "-x264-params",
            "rc-lookahead=4:sync-lookahead=0",
        ]));
    }
    let fps = encoding.fps.value();
    args.extend([
        "-r".to_string(),
        fps.to_string(),
        "-g".to_string(),
        (fps * 2).to_string(),
        "-keyint_min".to_string(),
        fps.to_string(),
    ]);
    if segment {
        // Cada corte comienza en un fotograma independiente. El AAC se codifica una sola vez.
        args.extend(to_args(&["-bf", "0", "-c:a", "pcm_f32le", "-f", "mov"]));
    } else {
        append_mp4_audio(&mut args, encoding);
    }
    if hw_plan.emit_software_pix_fmt() {
        args.push("-pix_fmt".to_string());
        let format = if encoding.encoder() == VideoEncoder::MediaCodec {
            MEDIACODEC_PIXEL_FORMAT
        } else {
            "yuv420p"
        };
        args.push(format.to_string());
    }
    args.extend(to_args(&["-max_muxing_queue_size", "1024"]));
    if !segment {
        args.push("-shortest".to_string());
    }
    args.push(output_path.to_string_lossy().into_owned());

    for cache_out in cache_outputs {
        args.extend([
            "-map".to_string(),
            format!("[{}]", cache_out.video_label),
            "-map".to_string(),
            format!("[{}]", cache_out.audio_label),
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            "ultrafast".to_string(),
            "-crf".to_string(),
            "12".to_string(),
            "-threads".to_string(),
            "2".to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-r".to_string(),
            fps.to_string(),
            "-c:a".to_string(),
            "pcm_s16le".to_string(),
            "-ar".to_string(),
            AUDIO_RATE.to_string(),
            "-ac".to_string(),
            "2".to_string(),
            "-f".to_string(),
            "matroska".to_string(),
            cache_out.output_path.to_string_lossy().into_owned(),
        ]);
    }

    args
}

pub(crate) fn build_join_args(
    manifest: &Path,
    audio_inputs: &[FfmpegInput],
    audio_script: &Path,
    output_path: &Path,
    encoding: &EncodingSettings,
) -> Vec<String> {
    let mut args = to_args(&[
        "-hide_banner",
        "-y",
        "-filter_complex_threads",
        "2",
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
    ]);
    args.push(manifest.to_string_lossy().into_owned());
    append_inputs(&mut args, audio_inputs, true);
    args.push("-filter_complex_script".to_string());
    args.push(audio_script.to_string_lossy().into_owned());
    args.extend(to_args(&[
        "-map", "0:v:0", "-map", "[aout]", "-c:v", "copy",
    ]));
    append_mp4_audio(&mut args, encoding);
    args.push(output_path.to_string_lossy().into_owned());
    args
}
