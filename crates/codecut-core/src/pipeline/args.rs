use std::path::{Path, PathBuf};

use crate::constants::AUDIO_RATE;
use crate::model::export::{EncodingSettings, VideoEncoder};
use crate::pipeline::hw_filters::HardwareFilterPlan;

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
    for input in inputs {
        if let Some(hwaccel) = input.hwaccel {
            args.push("-hwaccel".to_string());
            args.push(hwaccel.to_string());
        }
        if let Some(threads) = input.threads {
            if threads > 0 {
                args.push("-threads".to_string());
                args.push(threads.to_string());
            }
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
    args.extend(to_args(&["-map", "[vout]", "-map", "[aout]"]));
    args.extend(build_video_encoder_args(encoding, worker_threads));
    let fps = encoding.fps.value();
    args.extend([
        "-r".to_string(),
        fps.to_string(),
        "-g".to_string(),
        (fps * 2).to_string(),
        "-keyint_min".to_string(),
        fps.to_string(),
        "-c:a".to_string(),
        "aac".to_string(),
        "-b:a".to_string(),
        format!("{}k", encoding.audio_bitrate_kbps),
        "-ar".to_string(),
        AUDIO_RATE.to_string(),
        "-ac".to_string(),
        "2".to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
    ]);
    if hw_plan.emit_software_pix_fmt() {
        args.push("-pix_fmt".to_string());
        args.push("yuv420p".to_string());
    }
    args.extend([
        "-max_muxing_queue_size".to_string(),
        "1024".to_string(),
        "-shortest".to_string(),
        output_path.to_string_lossy().into_owned(),
    ]);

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
