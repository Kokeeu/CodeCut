pub mod args;
pub mod audio_graph;
pub mod clip_cache;
pub mod clip_graph;
pub mod escape;
pub mod hw_filters;
pub mod image_graph;
pub mod loudness_cache;
pub(crate) mod mobile;
pub mod text_graph;
pub mod transitions;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use crate::constants::{INPUT_READ_PAD_SEC, MAIN_Y, OUTPUT_W};
use crate::model::animation::{get_karaoke_segments, get_typewriter_segments};
use crate::model::audio::AudioTrackClipExport;
use crate::model::clip::{ClipExport, ClipText};
use crate::model::export::{EncodingSettings, MetaExport};
use crate::model::transition::TransitionSpec;
use crate::model::{clamp_finite, js_round};

use clip_graph::ClipGraphContext;
use image_graph::{append_clip_image_filters, ImageGraphContext};
use text_graph::{append_clip_text_filters, color_to_hex, TextGraphContext};

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct InputOption {
    pub threads: Option<usize>,
    pub start_sec: Option<f64>,
    pub duration_sec: Option<f64>,
    pub hwaccel: Option<&'static str>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ClipInputOptions {
    pub options: Vec<InputOption>,
    pub seek_offsets: Vec<f64>,
    pub audio_seek_offsets: Vec<f64>,
}

pub fn multi_clip_decoder_threads(cpu_count: usize) -> usize {
    (cpu_count / 4).clamp(2, 4)
}

pub fn available_parallelism_count() -> usize {
    std::thread::available_parallelism()
        .map(std::num::NonZeroUsize::get)
        .unwrap_or(1)
}

fn valid_file_index(value: Option<f64>, file_count: usize) -> Option<usize> {
    match value {
        Some(number)
            if number.is_finite()
                && number.fract() == 0.0
                && number >= 0.0
                && number < file_count as f64
                && (number as usize) as f64 == number =>
        {
            Some(number as usize)
        }
        _ => None,
    }
}

pub fn build_clip_input_options(
    clips: &[ClipExport],
    audio_track: &[AudioTrackClipExport],
    input_count: usize,
    pip_input_index_by_clip: &[Option<usize>],
    audio_input_indices: &[Option<usize>],
    cached_clip_indices: &BTreeSet<usize>,
    video_hwaccel: Option<&'static str>,
) -> ClipInputOptions {
    let mut options = vec![InputOption::default(); input_count];
    let mut seek_offsets = vec![0.0; clips.len()];
    let mut audio_seek_offsets = vec![0.0; audio_track.len()];
    let cap_threads = if clips.len() > 1 {
        Some(multi_clip_decoder_threads(available_parallelism_count()))
    } else {
        None
    };

    for (i, clip) in clips.iter().enumerate() {
        let raw_start = clip.source_start.unwrap_or(0.0).max(0.0);
        let raw_end = clip.source_end.unwrap_or(raw_start).max(raw_start);
        let raw_duration = raw_end - raw_start;
        if cached_clip_indices.contains(&i) {
            seek_offsets[i] = 0.0;
            if i < options.len() {
                options[i] = InputOption {
                    threads: cap_threads,
                    start_sec: None,
                    duration_sec: None,
                    hwaccel: None,
                };
            }
        } else {
            let seek_offset = raw_start;
            seek_offsets[i] = seek_offset;
            if i < options.len() {
                options[i] = InputOption {
                    threads: cap_threads,
                    start_sec: if seek_offset > 0.0 {
                        Some(seek_offset)
                    } else {
                        None
                    },
                    duration_sec: if raw_duration > 0.0 {
                        Some(raw_duration + INPUT_READ_PAD_SEC)
                    } else {
                        None
                    },
                    hwaccel: video_hwaccel,
                };
            }
        }

        if let Some(Some(pip_idx)) = pip_input_index_by_clip.get(i) {
            if *pip_idx < options.len() {
                let speed = clip.speed_value();
                let pip_read_dur = raw_duration.max(raw_duration / speed);
                options[*pip_idx] = InputOption {
                    threads: cap_threads,
                    start_sec: None,
                    duration_sec: if pip_read_dur > 0.0 {
                        Some(pip_read_dur + INPUT_READ_PAD_SEC)
                    } else {
                        None
                    },
                    hwaccel: video_hwaccel,
                };
            }
        }
    }

    for (idx, audio_clip) in audio_track.iter().enumerate() {
        let Some(input_idx) = audio_input_indices.get(idx).copied().flatten() else {
            continue;
        };
        if input_idx >= options.len() {
            continue;
        }
        let raw_start = audio_clip.safe_source_start();
        let raw_end = audio_clip.safe_source_end();
        let raw_dur = (raw_end - raw_start).max(0.0);
        audio_seek_offsets[idx] = raw_start;
        options[input_idx] = InputOption {
            threads: Some(1),
            start_sec: if raw_start > 0.0 {
                Some(raw_start)
            } else {
                None
            },
            duration_sec: if raw_dur > 0.0 {
                Some(raw_dur + INPUT_READ_PAD_SEC)
            } else {
                None
            },
            hwaccel: None,
        };
    }

    ClipInputOptions {
        options,
        seek_offsets,
        audio_seek_offsets,
    }
}

pub fn collect_pip_inputs(
    clips: &[ClipExport],
    files: &[PathBuf],
) -> (Vec<PathBuf>, Vec<Option<usize>>) {
    let mut extra_paths: Vec<PathBuf> = Vec::new();
    let mut pip_input_index_by_clip: Vec<Option<usize>> = vec![None; clips.len()];
    let mut next_idx = clips.len();
    for (i, clip) in clips.iter().enumerate() {
        let Some(pip) = &clip.pip else {
            continue;
        };
        if !pip.enabled {
            continue;
        }
        let Some(file_index) = valid_file_index(pip.file_index, files.len()) else {
            continue;
        };
        pip_input_index_by_clip[i] = Some(next_idx);
        if let Some(file) = files.get(file_index) {
            extra_paths.push(file.clone());
        }
        next_idx += 1;
    }
    (extra_paths, pip_input_index_by_clip)
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TextWindow {
    pub start_off: f64,
    pub end_off: f64,
    pub total_dur: f64,
}

pub fn resolve_clip_offset_window(
    clip: &ClipExport,
    start_offset: Option<f64>,
    end_offset: Option<f64>,
) -> TextWindow {
    let speed = clip.speed_value();
    let clip_dur = clip.source_duration();
    let raw_start = (start_offset.unwrap_or(0.0) / speed).max(0.0);
    let raw_end = match end_offset {
        Some(end) => (end / speed).max(0.0),
        None => clip_dur,
    };
    let start_off = raw_start.min(clip_dur);
    let end_off = raw_end.min(clip_dur);
    TextWindow {
        start_off,
        end_off,
        total_dur: (end_off - start_off).max(0.0),
    }
}

pub fn resolve_clip_text_window(clip: &ClipExport, text: &ClipText) -> TextWindow {
    resolve_clip_offset_window(clip, text.start_offset, text.end_offset)
}

#[derive(Debug, Clone, PartialEq)]
pub struct TextFileSpec {
    pub key: String,
    pub content: String,
}

pub fn plan_text_files(
    clips: &[ClipExport],
    text_overlay_input_index_by_key: &BTreeMap<String, usize>,
) -> Vec<TextFileSpec> {
    let mut specs: Vec<TextFileSpec> = Vec::new();
    for (ci, clip) in clips.iter().enumerate() {
        for (ti, text) in clip.texts_slice().iter().enumerate() {
            if text_overlay_input_index_by_key.contains_key(&format!("{ci}:{ti}")) {
                continue;
            }
            if text.is_blank() {
                continue;
            }
            let content = text.rendered_content();
            let window = resolve_clip_text_window(clip, text);
            if window.total_dur <= 0.0 {
                continue;
            }
            let anim_type = text
                .animation
                .as_ref()
                .and_then(|spec| spec.animation_type.as_deref())
                .unwrap_or("");
            let anim_dur = match text.animation.as_ref().and_then(|spec| spec.duration) {
                Some(value) if value.is_finite() && value != 0.0 => value,
                _ => 0.5,
            };
            if anim_type == "typewriter" {
                let segments =
                    get_typewriter_segments(&content, window.start_off, anim_dur, window.total_dur);
                for (si, segment) in segments.iter().enumerate() {
                    specs.push(TextFileSpec {
                        key: format!("c{ci}-t{ti}-s{si}"),
                        content: segment.text.clone(),
                    });
                }
            } else if anim_type == "karaoke" {
                specs.push(TextFileSpec {
                    key: format!("c{ci}-t{ti}-base"),
                    content: content.clone(),
                });
                let segments =
                    get_karaoke_segments(&content, window.start_off, anim_dur, window.total_dur);
                for (si, segment) in segments.iter().enumerate() {
                    specs.push(TextFileSpec {
                        key: format!("c{ci}-t{ti}-k{si}"),
                        content: segment.text.clone(),
                    });
                }
            } else {
                specs.push(TextFileSpec {
                    key: format!("c{ci}-t{ti}"),
                    content,
                });
            }
        }
    }
    specs
}

pub struct FilterGraphInput<'a> {
    pub clips: &'a [ClipExport],
    pub audio_track: &'a [AudioTrackClipExport],
    pub transitions: &'a BTreeMap<String, TransitionSpec>,
    pub meta: &'a MetaExport,
    pub encoding: &'a EncodingSettings,
    pub text_files: &'a BTreeMap<String, PathBuf>,
    pub pip_input_index_by_clip: &'a [Option<usize>],
    pub audio_input_indices: &'a [Option<usize>],
    pub rating_overlay_input_index_by_clip: &'a [Option<usize>],
    pub input_seek_offsets: &'a [f64],
    pub audio_seek_offsets: &'a [f64],
    pub normalized_gain_db_by_clip: &'a [Option<f64>],
    pub image_overlay_input_index_by_key: &'a BTreeMap<String, usize>,
    pub text_overlay_input_index_by_key: &'a BTreeMap<String, usize>,
    pub fonts_dir: &'a Path,
    pub cached_clip_indices: &'a BTreeSet<usize>,
    pub cache_capture_indices: &'a BTreeSet<usize>,
}

pub fn resolved_total_duration(
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
) -> f64 {
    let clip_durations: Vec<f64> = clips.iter().map(ClipExport::source_duration).collect();
    let links = crate::model::transition::resolve_all_xfades(clips, transitions, &clip_durations);
    let mut total_duration: f64 = clip_durations.iter().sum();
    for link in &links {
        if link.transition_type.is_some() {
            total_duration -= link.duration;
        }
    }
    total_duration.max(0.05)
}

pub fn total_frames(total_duration: f64, fps: u32) -> i64 {
    (js_round(total_duration * f64::from(fps)) as i64).max(1)
}

pub fn ffmpeg_inputs(paths: &[PathBuf], options: &[InputOption]) -> Vec<args::FfmpegInput> {
    paths
        .iter()
        .enumerate()
        .map(|(index, path)| {
            let option = options.get(index).copied().unwrap_or_default();
            args::FfmpegInput {
                path: path.clone(),
                threads: option.threads,
                start_sec: option.start_sec,
                duration_sec: option.duration_sec,
                hwaccel: option.hwaccel,
            }
        })
        .collect()
}

pub fn build_filter_graph(input: &FilterGraphInput<'_>) -> String {
    build_render_graph(input, false)
}

pub(crate) fn build_render_graph(input: &FilterGraphInput<'_>, pad_clips: bool) -> String {
    let clips = input.clips;
    let meta = input.meta;
    let encoding = input.encoding;
    let output_w_dyn = i64::from(encoding.width);
    let output_h_dyn = i64::from(encoding.height);
    let output_fps = encoding.fps.value();
    let scale_factor = f64::from(encoding.width) / f64::from(OUTPUT_W);
    let main_y_dyn = js_round(f64::from(MAIN_Y) * scale_factor) as i64;
    let main_slot_h_dyn = js_round(f64::from(encoding.width) * 9.0 / 16.0) as i64;

    let blur_sigma = match meta.blur {
        Some(value) if value.is_finite() && value != 0.0 => value.clamp(0.0, 200.0),
        _ => 0.0,
    };
    let frame_border_color = match meta.frame_border_color.as_deref() {
        Some(color) if !color.is_empty() => {
            format!("{}@0.6", color_to_hex(Some(color), "0xFFFFFF"))
        }
        _ => "white@0.28".to_string(),
    };

    let ctx = ClipGraphContext {
        output_w_dyn,
        output_h_dyn,
        output_fps,
        scale_factor,
        main_y_dyn,
        main_slot_h_dyn,
        blur_sigma,
        background: meta.resolved_background(),
        scrim_top: clamp_finite(meta.scrim_top, 0.0, 0.85, 0.0),
        scrim_bottom: clamp_finite(meta.scrim_bottom, 0.0, 0.85, 0.0),
        show_progress_bar: meta.progress_bar,
        progress_bar_color: color_to_hex(meta.progress_bar_color.as_deref(), "0x22D3EE"),
        show_frame_border: meta.frame_border,
        frame_border_color,
    };

    let image_ctx = ImageGraphContext {
        scale_factor,
        output_fps,
        image_overlay_input_index_by_key: input.image_overlay_input_index_by_key,
    };

    let text_ctx = TextGraphContext {
        scale_factor,
        output_fps,
        text_files: input.text_files,
        text_overlay_input_index_by_key: input.text_overlay_input_index_by_key,
        fonts_dir: input.fonts_dir,
    };

    let mut filters: Vec<String> = Vec::new();
    for (i, clip) in clips.iter().enumerate() {
        let seek_offset = input
            .input_seek_offsets
            .get(i)
            .copied()
            .unwrap_or(0.0)
            .max(0.0);
        let pip_idx = input.pip_input_index_by_clip.get(i).copied().flatten();
        let rating_idx = input
            .rating_overlay_input_index_by_clip
            .get(i)
            .copied()
            .flatten();
        let composed = if input.cached_clip_indices.contains(&i) {
            clip_graph::append_cached_clip_video_audio(
                &mut filters,
                &ctx,
                clip,
                i,
                pip_idx,
                rating_idx,
            )
        } else {
            clip_graph::append_clip_video_audio(
                &mut filters,
                &ctx,
                clip,
                i,
                seek_offset,
                pip_idx,
                rating_idx,
                input.normalized_gain_db_by_clip.get(i).copied().flatten(),
                input.cache_capture_indices.contains(&i),
            )
        };
        let composed = append_clip_image_filters(&mut filters, &composed, clip, i, &image_ctx);
        let composed = append_clip_text_filters(&mut filters, &composed, clip, i, &text_ctx);
        if pad_clips {
            // Un final anticipado de los overlays puede interrumpir el fundido antes del corte.
            let frames = total_frames(clip.source_duration(), output_fps);
            filters.push(format!(
                "[{composed}]tpad=stop_mode=clone:stop=-1,trim=end_frame={frames},setpts=N/({output_fps}*TB)[c{i}]"
            ));
        } else {
            filters.push(format!("[{composed}]null[c{i}]"));
        }
    }

    let clip_durations: Vec<f64> = clips.iter().map(ClipExport::source_duration).collect();
    transitions::append_transition_graph(
        &mut filters,
        clips,
        input.transitions,
        &clip_durations,
        output_fps,
    );
    let hw_plan = hw_filters::HardwareFilterPlan::for_encoder(encoding.encoder());
    filters.push(hw_plan.output_video_sink_filter().to_string());
    let total_dur = resolved_total_duration(clips, input.transitions);
    audio_graph::append_audio_track_graph(
        &mut filters,
        clips,
        input.transitions,
        &clip_durations,
        total_dur,
        input.audio_track,
        input.audio_input_indices,
        input.audio_seek_offsets,
    );

    filters.join(";")
}
