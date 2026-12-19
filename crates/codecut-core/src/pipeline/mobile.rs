use std::collections::BTreeMap;
use std::ops::Range;
use std::path::PathBuf;

use crate::constants::AUDIO_RATE;
use crate::model::audio::AudioTrackClipExport;
use crate::model::clip::ClipExport;
use crate::model::transition::{
    resolve_all_xfades, transition_key, TransitionLink, TransitionSpec,
};

use super::args::{FfmpegInput, RenderMode};
use super::{audio_graph, build_clip_input_options, ffmpeg_inputs, resolved_total_duration};

pub(crate) struct MobileSegment {
    pub range: Range<usize>,
    pub transitions: BTreeMap<String, TransitionSpec>,
    pub skip: f64,
    pub duration: f64,
}

pub(crate) fn segment_timing(start: f64, end: f64, skip: f64, fps: u32) -> (RenderMode, f64) {
    // Redondear los instantes globales evita acumular un error de hasta medio fotograma por corte.
    let count = |rate: f64| {
        let first = (start * rate).round();
        let len = ((end * rate).round() - first).max(1.0) as i64;
        let offset = (first - ((start - skip) * rate).round()) as i64;
        (len, offset)
    };
    let (frames, skip_frames) = count(f64::from(fps));
    let (samples, skip_samples) = count(f64::from(AUDIO_RATE));
    (
        RenderMode::MobileUhdSegment {
            frames,
            samples,
            skip_frames,
            skip_samples,
        },
        frames as f64 / f64::from(fps),
    )
}

pub(crate) fn finish_segment(graph: &mut String, mode: RenderMode, fps: u32) {
    if let RenderMode::MobileUhdSegment {
        frames,
        samples,
        skip_frames,
        skip_samples,
    } = mode
    {
        let last_frame = skip_frames + frames;
        let last_sample = skip_samples + samples;
        graph.push_str(&format!(
            ";[vout]fps={fps},tpad=stop_mode=clone:stop=-1,trim=start_frame={skip_frames}:end_frame={last_frame},setpts=N/({fps}*TB)[vpart];[aout]apad=whole_len={last_sample},atrim=start_sample={skip_samples}:end_sample={last_sample},asetpts=N/SR/TB[apart]"
        ));
    }
}

pub(crate) fn plan_segments(
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
) -> Vec<MobileSegment> {
    if clips.len() <= 2 {
        return Vec::new();
    }
    let durations: Vec<_> = clips.iter().map(ClipExport::source_duration).collect();
    let links = resolve_all_xfades(clips, transitions, &durations);
    let mut segments = Vec::new();
    let mut i = 0;
    let mut skip = 0.0;
    while i < clips.len() {
        let link = links.get(i).copied().unwrap_or(TransitionLink::NONE);
        let next_fade = links
            .get(i + 1)
            .is_some_and(|l| l.transition_type.is_some());
        let pair = i + 1 < clips.len() && (link.transition_type.is_some() || !next_fade);
        let end = if pair { i + 2 } else { i + 1 };
        let mut local = BTreeMap::new();
        if let Some(kind) = link.transition_type {
            // El límite de duración depende también de las transiciones vecinas.
            local.insert(
                transition_key(&clips[i], &clips[i + 1]),
                TransitionSpec {
                    transition_type: Some(kind.ffmpeg_name().to_string()),
                    duration_sec: Some(link.duration),
                },
            );
        }
        // En A→B→C, A→B incluye solo la entrada de B. B→C omite esa parte
        // después de aplicar los efectos para conservar su tiempo local.
        let overlap = pair && next_fade;
        let mut duration = durations[i] - skip;
        if pair && !overlap {
            duration += durations[i + 1] - link.duration;
        }
        segments.push(MobileSegment {
            range: i..end,
            transitions: local,
            skip,
            duration,
        });
        skip = if overlap { link.duration } else { 0.0 };
        i = if overlap { i + 1 } else { end };
    }
    segments
}

pub(crate) fn join_audio(
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    audio_track: &[AudioTrackClipExport],
    paths: &[PathBuf],
    audio_input_indices: &[Option<usize>],
) -> (Vec<FfmpegInput>, String) {
    let options = build_clip_input_options(
        &[],
        audio_track,
        paths.len(),
        &[],
        audio_input_indices,
        &Default::default(),
        None,
    );
    // La entrada 0 contiene los segmentos. La música y el ducking usan el reloj global.
    let indices: Vec<_> = audio_input_indices
        .iter()
        .map(|i| i.map(|n| n + 1))
        .collect();
    let durations: Vec<_> = clips.iter().map(ClipExport::source_duration).collect();
    let mut filters = vec![
        "[0:a]asetpts=N/SR/TB,aformat=sample_fmts=fltp:channel_layouts=stereo[ac]".to_string(),
    ];
    audio_graph::append_audio_track_graph(
        &mut filters,
        clips,
        transitions,
        &durations,
        resolved_total_duration(clips, transitions),
        audio_track,
        &indices,
        &options.audio_seek_offsets,
    );
    (ffmpeg_inputs(paths, &options.options), filters.join(";"))
}
