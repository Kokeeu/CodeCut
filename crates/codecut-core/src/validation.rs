use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::constants::{
    MAX_AUDIO_TRACK_CLIPS, MAX_CLIPS, MAX_IMAGE_LAYERS_PER_CLIP, MAX_TEXTS_PER_CLIP,
    MAX_TEXT_LENGTH,
};
use crate::error::CoreError;
use crate::model::audio::AudioTrackClipExport;
use crate::model::clip::ClipExport;
use crate::model::export::{ExportConfigRaw, MetaExport};
use crate::model::speed::Speed;
use crate::model::transition::TransitionSpec;
use crate::traits::MediaProbeInfo;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ExportRequestRaw {
    pub clips: Vec<ClipExport>,
    pub audio_track: Vec<AudioTrackClipExport>,
    pub transitions: BTreeMap<String, TransitionSpec>,
    pub meta: MetaExport,
    pub export_config: ExportConfigRaw,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ValidatedExportRequest {
    pub clips: Vec<ClipExport>,
    pub audio_track: Vec<AudioTrackClipExport>,
    pub transitions: BTreeMap<String, TransitionSpec>,
    pub meta: MetaExport,
    pub export_config: ExportConfigRaw,
}

fn js_number_display(value: Option<f64>) -> String {
    match value {
        Some(number) => format!("{number}"),
        None => "undefined".to_string(),
    }
}

fn is_valid_index(value: Option<f64>, count: usize) -> bool {
    match value {
        Some(number) => {
            number.is_finite() && number.fract() == 0.0 && number >= 0.0 && number < count as f64
        }
        None => false,
    }
}

pub fn validate_clips(clips: &[ClipExport]) -> Result<(), CoreError> {
    if clips.is_empty() {
        return Err(CoreError::validation("At least one clip is required."));
    }
    if clips.len() > MAX_CLIPS {
        return Err(CoreError::validation(format!(
            "A maximum of {MAX_CLIPS} clips is supported per export."
        )));
    }
    for (index, clip) in clips.iter().enumerate() {
        let (Some(source_start), Some(source_end)) = (clip.source_start, clip.source_end) else {
            return Err(CoreError::validation(format!(
                "Clip {index}: sourceStart and sourceEnd must be finite numbers."
            )));
        };
        if !source_start.is_finite() || !source_end.is_finite() {
            return Err(CoreError::validation(format!(
                "Clip {index}: sourceStart and sourceEnd must be finite numbers."
            )));
        }
        if source_start < 0.0 {
            return Err(CoreError::validation(format!(
                "Clip {index}: sourceStart must be >= 0."
            )));
        }
        if source_end <= source_start {
            return Err(CoreError::validation(format!(
                "Clip {index}: sourceEnd must be greater than sourceStart."
            )));
        }
        let speed = clip.speed.unwrap_or(1.0);
        if Speed::from_number(speed).is_none() {
            return Err(CoreError::validation(format!(
                "Clip {index}: unsupported speed {}.",
                js_number_display(clip.speed)
            )));
        }
        if let Some(crop) = &clip.crop {
            let sides = [
                ("top", crop.top),
                ("bottom", crop.bottom),
                ("left", crop.left),
                ("right", crop.right),
            ];
            for (side, value) in sides {
                if !value.is_finite() || value < 0.0 {
                    return Err(CoreError::validation(format!(
                        "Clip {index}: crop.{side} must be a non-negative number."
                    )));
                }
            }
        }
        if let Some(texts) = &clip.texts {
            if texts.len() > MAX_TEXTS_PER_CLIP {
                return Err(CoreError::validation(format!(
                    "Clip {index}: a maximum of {MAX_TEXTS_PER_CLIP} texts per clip is supported."
                )));
            }
            for (text_index, text) in texts.iter().enumerate() {
                let length = text
                    .text
                    .as_ref()
                    .map(|value| value.encode_utf16().count())
                    .unwrap_or(0);
                if length > MAX_TEXT_LENGTH {
                    return Err(CoreError::validation(format!(
                        "Clip {index}, text {text_index}: exceeds {MAX_TEXT_LENGTH} characters."
                    )));
                }
            }
        }
        if let Some(images) = &clip.image_layers {
            if images.len() > MAX_IMAGE_LAYERS_PER_CLIP {
                return Err(CoreError::validation(format!(
                    "Clip {index}: a maximum of {MAX_IMAGE_LAYERS_PER_CLIP} image layers per clip is supported."
                )));
            }
        }
    }
    Ok(())
}

pub fn validate_audio_track(audio_track: &[AudioTrackClipExport]) -> Result<(), CoreError> {
    if audio_track.len() > MAX_AUDIO_TRACK_CLIPS {
        return Err(CoreError::validation(format!(
            "A maximum of {MAX_AUDIO_TRACK_CLIPS} audio track clips is supported per export."
        )));
    }
    for (index, clip) in audio_track.iter().enumerate() {
        let (Some(source_start), Some(source_end)) = (clip.source_start, clip.source_end) else {
            return Err(CoreError::validation(format!(
                "Audio track clip {index}: sourceStart and sourceEnd must be finite numbers."
            )));
        };
        if !source_start.is_finite()
            || !source_end.is_finite()
            || source_start < 0.0
            || source_end <= source_start
        {
            return Err(CoreError::validation(format!(
                "Audio track clip {index}: sourceEnd must be greater than sourceStart."
            )));
        }
        let timeline_start = clip.timeline_start.unwrap_or(0.0);
        if !timeline_start.is_finite() || timeline_start < 0.0 {
            return Err(CoreError::validation(format!(
                "Audio track clip {index}: timelineStart must be >= 0."
            )));
        }
    }
    Ok(())
}

pub fn validate_file_references(
    clips: &[ClipExport],
    audio_track: &[AudioTrackClipExport],
    file_count: usize,
    rating_overlay_count: usize,
    image_overlay_count: usize,
    text_overlay_count: usize,
) -> Result<(), CoreError> {
    for clip in clips {
        let clip_id = clip.id.as_deref().unwrap_or("undefined");
        if !is_valid_index(clip.file_index, file_count) {
            return Err(CoreError::validation(format!(
                "Invalid fileIndex {} for clip {}.",
                js_number_display(clip.file_index),
                clip_id
            )));
        }
        if let Some(pip) = &clip.pip {
            if pip.enabled && !is_valid_index(pip.file_index, file_count) {
                return Err(CoreError::validation(format!(
                    "Invalid PIP fileIndex {} for clip {}.",
                    js_number_display(pip.file_index),
                    clip_id
                )));
            }
        }
        if clip.rating_overlay_file_index.is_some()
            && !is_valid_index(clip.rating_overlay_file_index, rating_overlay_count)
        {
            return Err(CoreError::validation(format!(
                "Invalid rating overlay fileIndex {} for clip {}.",
                js_number_display(clip.rating_overlay_file_index),
                clip_id
            )));
        }
        for image in clip.image_layers_slice() {
            if image.overlay_file_index.is_some()
                && !is_valid_index(image.overlay_file_index, image_overlay_count)
            {
                return Err(CoreError::validation(format!(
                    "Invalid image overlay fileIndex {} for clip {}.",
                    js_number_display(image.overlay_file_index),
                    clip_id
                )));
            }
        }
        for text in clip.texts_slice() {
            if text.overlay_file_index.is_some()
                && !is_valid_index(text.overlay_file_index, text_overlay_count)
            {
                return Err(CoreError::validation(format!(
                    "Invalid text overlay fileIndex {} for clip {}.",
                    js_number_display(text.overlay_file_index),
                    clip_id
                )));
            }
        }
    }
    for (index, audio_clip) in audio_track.iter().enumerate() {
        let audio_id = audio_clip.id.as_deref().unwrap_or("undefined");
        if !is_valid_index(audio_clip.file_index, file_count) {
            return Err(CoreError::validation(format!(
                "Invalid fileIndex {} for audio clip {} ({audio_id}).",
                js_number_display(audio_clip.file_index),
                index + 1,
            )));
        }
    }
    Ok(())
}

pub fn validate_export_request(
    request: &ExportRequestRaw,
    file_count: usize,
    rating_overlay_count: usize,
    image_overlay_count: usize,
    text_overlay_count: usize,
) -> Result<ValidatedExportRequest, CoreError> {
    validate_clips(&request.clips)?;
    validate_audio_track(&request.audio_track)?;
    validate_file_references(
        &request.clips,
        &request.audio_track,
        file_count,
        rating_overlay_count,
        image_overlay_count,
        text_overlay_count,
    )?;
    Ok(ValidatedExportRequest {
        clips: request.clips.clone(),
        audio_track: request.audio_track.clone(),
        transitions: request.transitions.clone(),
        meta: request.meta.with_defaults(),
        export_config: request.export_config.clone(),
    })
}

#[derive(Debug, Clone, Default)]
pub struct ProbeValidation {
    pub info_by_file_index: HashMap<usize, MediaProbeInfo>,
}

fn file_at(files: &[PathBuf], file_index: Option<f64>) -> Option<(usize, &PathBuf)> {
    match file_index {
        Some(value)
            if value.is_finite()
                && value.fract() == 0.0
                && value >= 0.0
                && (value as usize) < files.len()
                && (value as usize) as f64 == value =>
        {
            let index = value as usize;
            files.get(index).map(|file| (index, file))
        }
        _ => None,
    }
}

pub fn validate_clips_against_probes(
    clips: &[ClipExport],
    audio_track: &[AudioTrackClipExport],
    files: &[PathBuf],
    probes: &HashMap<PathBuf, Result<MediaProbeInfo, String>>,
) -> Result<ProbeValidation, Vec<String>> {
    let mut errors: Vec<String> = Vec::new();
    let mut info_by_file_index: HashMap<usize, MediaProbeInfo> = HashMap::new();

    for (i, clip) in clips.iter().enumerate() {
        let Some((file_index, file_path)) = file_at(files, clip.file_index) else {
            errors.push(format!(
                "Clip {}: Invalid fileIndex {}",
                i + 1,
                js_number_display(clip.file_index)
            ));
            continue;
        };

        let info_result: Result<&MediaProbeInfo, String> = match probes.get(file_path) {
            Some(Ok(info)) => {
                info_by_file_index.insert(file_index, info.clone());
                Ok(info)
            }
            Some(Err(message)) => Err(message.clone()),
            None => Err("Missing probe result".to_string()),
        };

        let mut skip_pip = false;
        match info_result {
            Ok(info) => {
                if info.duration <= 0.0 {
                    errors.push(format!(
                        "Video {}: Duration is 0 or invalid",
                        file_index + 1
                    ));
                    skip_pip = true;
                } else if info.width == 0 || info.height == 0 {
                    errors.push(format!(
                        "Video {}: Invalid dimensions ({}x{})",
                        file_index + 1,
                        info.width,
                        info.height
                    ));
                    skip_pip = true;
                } else {
                    let source_end = clip.source_end.unwrap_or(0.0);
                    let source_start = clip.source_start.unwrap_or(0.0);
                    if source_end > info.duration + 0.05 {
                        errors.push(format!(
                            "Clip {}: sourceEnd ({source_end}s) exceeds duration ({:.2}s)",
                            i + 1,
                            info.duration
                        ));
                    }
                    if source_start >= source_end {
                        errors.push(format!(
                            "Clip {}: sourceStart ({source_start}s) must be less than sourceEnd ({source_end}s)",
                            i + 1
                        ));
                    }
                }
            }
            Err(message) => {
                errors.push(format!(
                    "Video {}: Failed to probe - {}",
                    file_index + 1,
                    message
                ));
            }
        }
        if skip_pip {
            continue;
        }

        if let Some(pip) = &clip.pip {
            if pip.enabled && pip.file_index.is_some() {
                match file_at(files, pip.file_index) {
                    None => errors.push(format!(
                        "Clip {}: Invalid PIP fileIndex {}",
                        i + 1,
                        js_number_display(pip.file_index)
                    )),
                    Some((pip_index, pip_path)) => match probes.get(pip_path) {
                        Some(Ok(pip_info)) => {
                            info_by_file_index.insert(pip_index, pip_info.clone());
                            if pip_info.duration <= 0.0 || pip_info.width == 0 {
                                errors.push(format!(
                                    "Clip {}: PIP source is not a valid video",
                                    i + 1
                                ));
                            }
                        }
                        Some(Err(message)) => {
                            errors.push(format!("Clip {}: PIP probe failed - {}", i + 1, message))
                        }
                        None => errors.push(format!(
                            "Clip {}: PIP probe failed - Missing probe result",
                            i + 1
                        )),
                    },
                }
            }
        }
    }

    for (i, audio_clip) in audio_track.iter().enumerate() {
        let Some((file_index, file_path)) = file_at(files, audio_clip.file_index) else {
            errors.push(format!(
                "Audio clip {}: Invalid fileIndex {}",
                i + 1,
                js_number_display(audio_clip.file_index)
            ));
            continue;
        };
        match probes.get(file_path) {
            Some(Ok(info)) => {
                info_by_file_index.insert(file_index, info.clone());
                if info.duration <= 0.0 {
                    errors.push(format!(
                        "Audio clip {}: Source duration is 0 or invalid",
                        i + 1
                    ));
                } else {
                    let source_start = audio_clip.source_start.unwrap_or(0.0);
                    let source_end = audio_clip.source_end.unwrap_or(0.0);
                    if source_end > info.duration + 0.05 {
                        errors.push(format!(
                            "Audio clip {}: sourceEnd ({source_end}s) exceeds duration ({:.2}s)",
                            i + 1,
                            info.duration
                        ));
                    }
                    if source_start >= source_end {
                        errors.push(format!(
                            "Audio clip {}: sourceStart ({source_start}s) must be less than sourceEnd ({source_end}s)",
                            i + 1
                        ));
                    }
                }
            }
            Some(Err(message)) => {
                errors.push(format!(
                    "Audio clip {}: Failed to probe - {}",
                    i + 1,
                    message
                ));
            }
            None => {
                errors.push(format!("Audio clip {}: Missing probe result", i + 1));
            }
        }
    }

    if errors.is_empty() {
        Ok(ProbeValidation { info_by_file_index })
    } else {
        Err(errors)
    }
}
