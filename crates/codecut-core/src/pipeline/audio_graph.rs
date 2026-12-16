//! Ramas de FFmpeg para la pista de audio independiente (BGM / SFX / voz)
//! y mezcla final sobre `[ac]` con atenuación automática (*ducking*).

use std::collections::BTreeMap;

use crate::constants::AUDIO_RATE;
use crate::model::audio::AudioTrackClipExport;
use crate::model::clip::ClipExport;
use crate::model::transition::{resolve_all_xfades, TransitionSpec};

pub fn compute_timeline_audible_intervals(
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    clip_durations: &[f64],
) -> Vec<(f64, f64)> {
    if clips.is_empty() {
        return Vec::new();
    }
    let links = resolve_all_xfades(clips, transitions, clip_durations);
    let mut raw_intervals: Vec<(f64, f64)> = Vec::new();
    let mut cursor = 0.0f64;

    for (i, clip) in clips.iter().enumerate() {
        let dur = clip_durations.get(i).copied().unwrap_or(0.0).max(0.0);
        let start = cursor.max(0.0);
        let end = (start + dur).max(start);

        let audio = clip.audio.unwrap_or_default();
        let volume = match audio.volume {
            Some(v) if v.is_finite() => v.clamp(0.0, 2.0),
            _ => 1.0,
        };
        let is_audible =
            clip.has_audio != Some(false) && !audio.mute && volume > 0.005 && dur > 0.02;
        if is_audible {
            raw_intervals.push((start, end));
        }

        let overlap = if i < links.len() && links[i].transition_type.is_some() {
            links[i].duration
        } else {
            0.0
        };
        cursor = (end - overlap).max(0.0);
    }

    let mut merged: Vec<(f64, f64)> = Vec::with_capacity(raw_intervals.len());
    for (start, end) in raw_intervals {
        if let Some(last) = merged.last_mut() {
            if last.1 + 0.02 >= start {
                last.1 = last.1.max(end);
                continue;
            }
        }
        merged.push((start, end));
    }
    merged
}

#[allow(clippy::too_many_arguments)]
pub fn append_audio_track_graph(
    filters: &mut Vec<String>,
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    clip_durations: &[f64],
    total_duration: f64,
    audio_track: &[AudioTrackClipExport],
    audio_input_indices: &[Option<usize>],
    audio_seek_offsets: &[f64],
) {
    let safe_total = total_duration.max(0.05);
    let audible_intervals = compute_timeline_audible_intervals(clips, transitions, clip_durations);
    let ducking_condition: Option<String> = if audible_intervals.is_empty() {
        None
    } else {
        Some(
            audible_intervals
                .iter()
                .map(|(s, e)| format!("between(t,{s:.3},{e:.3})"))
                .collect::<Vec<_>>()
                .join("+"),
        )
    };

    let mut active_labels: Vec<String> = Vec::new();

    for (idx, audio_clip) in audio_track.iter().enumerate() {
        if audio_clip.mute || audio_clip.has_audio == Some(false) {
            continue;
        }
        let Some(input_idx) = audio_input_indices.get(idx).copied().flatten() else {
            continue;
        };
        let src_dur = audio_clip.source_duration();
        if src_dur <= 0.02 {
            continue;
        }
        let timeline_start = audio_clip.safe_timeline_start();
        if timeline_start >= safe_total - 0.02 {
            continue;
        }

        let seek_offset = audio_seek_offsets.get(idx).copied().unwrap_or(0.0).max(0.0);
        let trim_start = (audio_clip.safe_source_start() - seek_offset).max(0.0);
        let trim_end = (audio_clip.safe_source_end() - seek_offset).max(trim_start + 0.02);
        let max_play_dur = (safe_total - timeline_start).max(0.05);
        let effective_dur = if audio_clip.loop_enabled {
            max_play_dur
        } else {
            src_dur.min(max_play_dur)
        };

        let mut chain = format!(
            "[{input_idx}:a]atrim=start={trim_start:.3}:end={trim_end:.3},asetpts=PTS-STARTPTS,aresample={AUDIO_RATE},aformat=sample_fmts=fltp:sample_rates={AUDIO_RATE}:channel_layouts=stereo"
        );

        if audio_clip.loop_enabled && max_play_dur > src_dur {
            let loop_samples =
                ((src_dur * f64::from(AUDIO_RATE)).ceil() as u64).clamp(1, i32::MAX as u64);
            chain.push_str(&format!(
                ",aloop=loop=-1:size={loop_samples},atrim=duration={effective_dur:.3},asetpts=PTS-STARTPTS"
            ));
        } else {
            chain.push_str(&format!(
                ",atrim=duration={effective_dur:.3},asetpts=PTS-STARTPTS"
            ));
        }

        let vol = audio_clip.safe_volume();
        if (vol - 1.0).abs() > 0.001 {
            chain.push_str(&format!(",volume={vol:.3}"));
        }

        let fade_in = audio_clip.safe_fade_in();
        if fade_in > 0.0 {
            let safe_fade_in = fade_in.min(effective_dur / 2.0);
            if safe_fade_in > 0.01 {
                chain.push_str(&format!(",afade=t=in:st=0:d={safe_fade_in:.3}"));
            }
        }

        let fade_out = audio_clip.safe_fade_out();
        if fade_out > 0.0 {
            let safe_fade_out = fade_out.min(effective_dur / 2.0);
            if safe_fade_out > 0.01 {
                let fade_start = (effective_dur - safe_fade_out).max(0.0);
                chain.push_str(&format!(
                    ",afade=t=out:st={fade_start:.3}:d={safe_fade_out:.3}"
                ));
            }
        }

        let delay_ms = (timeline_start * 1000.0).round() as u64;
        if delay_ms > 0 {
            chain.push_str(&format!(",adelay={delay_ms}|{delay_ms}"));
        }

        chain.push_str(&format!(
            ",apad,atrim=duration={safe_total:.3},asetpts=PTS-STARTPTS"
        ));

        if audio_clip.ducking_enabled {
            if let Some(ref cond) = ducking_condition {
                let k = audio_clip.safe_ducking_factor();
                chain.push_str(&format!(",volume='if({cond},{k:.3},1.000)':eval=frame"));
            }
        }

        let label = format!("at{idx}");
        chain.push_str(&format!(
            ",aformat=sample_fmts=fltp:sample_rates={AUDIO_RATE}:channel_layouts=stereo[{label}]"
        ));
        filters.push(chain);
        active_labels.push(label);
    }

    if active_labels.is_empty() {
        filters.push("[ac]anull[aout]".to_string());
    } else {
        let mut mix_inputs = String::from("[ac]");
        for label in &active_labels {
            mix_inputs.push('[');
            mix_inputs.push_str(label);
            mix_inputs.push(']');
        }
        let total_inputs = 1 + active_labels.len();
        filters.push(format!(
            "{mix_inputs}amix=inputs={total_inputs}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95:attack=5:release=50,aformat=sample_fmts=fltp:sample_rates={AUDIO_RATE}:channel_layouts=stereo[aout]"
        ));
    }
}
