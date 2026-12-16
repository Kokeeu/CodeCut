use serde::{Deserialize, Serialize};

use super::animation::AnimationSpec;
use super::js_round;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Crop {
    #[serde(default)]
    pub top: f64,
    #[serde(default)]
    pub bottom: f64,
    #[serde(default)]
    pub left: f64,
    #[serde(default)]
    pub right: f64,
}

pub const CROP_MAX_SIDE: f64 = 45.0;
pub const CROP_MAX_AXIS: f64 = 80.0;

fn round_tenths(value: f64) -> f64 {
    js_round(value * 10.0) / 10.0
}

fn clamp_side(value: Option<f64>) -> f64 {
    match value {
        Some(num) if num.is_finite() && num > 0.0 => round_tenths(num.min(CROP_MAX_SIDE)),
        _ => 0.0,
    }
}

fn clamp_axis(a: f64, b: f64) -> (f64, f64) {
    let sum = a + b;
    if sum <= CROP_MAX_AXIS {
        return (a, b);
    }
    let ratio = CROP_MAX_AXIS / sum;
    (round_tenths(a * ratio), round_tenths(b * ratio))
}

pub fn normalize_crop(raw: Option<&Crop>) -> Crop {
    match raw {
        None => Crop::default(),
        Some(crop) => {
            let (top, bottom) =
                clamp_axis(clamp_side(Some(crop.top)), clamp_side(Some(crop.bottom)));
            let (left, right) =
                clamp_axis(clamp_side(Some(crop.left)), clamp_side(Some(crop.right)));
            Crop {
                top,
                bottom,
                left,
                right,
            }
        }
    }
}

pub fn has_crop(raw: Option<&Crop>) -> bool {
    let crop = normalize_crop(raw);
    crop.top > 0.0 || crop.bottom > 0.0 || crop.left > 0.0 || crop.right > 0.0
}

pub fn build_ffmpeg_crop_filter(raw: Option<&Crop>) -> String {
    let crop = normalize_crop(raw);
    if !has_crop(Some(&crop)) {
        return String::new();
    }
    let vis_w = (1.0 - (crop.left + crop.right) / 100.0).max(0.2);
    let vis_h = (1.0 - (crop.top + crop.bottom) / 100.0).max(0.2);
    let left = crop.left / 100.0;
    let top = crop.top / 100.0;
    format!(
        "crop=w='max(2,trunc(iw*{vis_w:.6}/2)*2)':h='max(2,trunc(ih*{vis_h:.6}/2)*2)':x='trunc(iw*{left:.6})':y='trunc(ih*{top:.6})'"
    )
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Transform {
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default)]
    pub scale: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NormalizedTransform {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
}

fn clamp_or(value: Option<f64>, min: f64, max: f64, fallback: f64) -> f64 {
    match value {
        Some(num) if num.is_finite() => num.clamp(min, max),
        _ => fallback,
    }
}

pub fn normalize_transform(raw: Option<&Transform>) -> NormalizedTransform {
    let transform = raw.copied().unwrap_or_default();
    NormalizedTransform {
        x: clamp_or(transform.x, -4000.0, 4000.0, 0.0),
        y: clamp_or(transform.y, -4000.0, 4000.0, 0.0),
        scale: clamp_or(transform.scale, 0.05, 5.0, 1.0),
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ClipAudio {
    pub volume: Option<f64>,
    pub mute: bool,
    pub fade_in: Option<f64>,
    pub fade_out: Option<f64>,
    pub normalize: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct PipConfig {
    pub enabled: bool,
    pub file_index: Option<f64>,
    pub size: Option<f64>,
    pub position: Option<String>,
    pub opacity: Option<f64>,
    pub border: bool,
    pub border_width: Option<f64>,
    pub border_radius: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ClipColor {
    pub brightness: Option<f64>,
    pub contrast: Option<f64>,
    pub saturation: Option<f64>,
    pub vignette: Option<f64>,
    pub preset: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NormalizedClipColor {
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub vignette: f64,
}

impl Default for NormalizedClipColor {
    fn default() -> Self {
        Self {
            brightness: 0.0,
            contrast: 1.0,
            saturation: 1.0,
            vignette: 0.0,
        }
    }
}

pub fn normalize_clip_color(raw: Option<&ClipColor>) -> NormalizedClipColor {
    let Some(color) = raw else {
        return NormalizedClipColor::default();
    };
    NormalizedClipColor {
        brightness: clamp_or(color.brightness, -0.5, 0.5, 0.0),
        contrast: clamp_or(color.contrast, 0.5, 1.5, 1.0),
        saturation: clamp_or(color.saturation, 0.0, 2.0, 1.0),
        vignette: clamp_or(color.vignette, 0.0, 1.0, 0.0),
    }
}

pub fn has_clip_color_eq(color: NormalizedClipColor) -> bool {
    color.brightness.abs() > 0.001
        || (color.contrast - 1.0).abs() > 0.001
        || (color.saturation - 1.0).abs() > 0.001
}

pub fn has_clip_color(color: NormalizedClipColor) -> bool {
    has_clip_color_eq(color) || color.vignette > 0.001
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ClipText {
    pub text: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub size: Option<f64>,
    pub font: Option<String>,
    pub color: Option<String>,
    pub align: Option<String>,
    pub start_offset: Option<f64>,
    pub end_offset: Option<f64>,
    pub animation: Option<AnimationSpec>,
    pub out_animation: Option<AnimationSpec>,
    pub uppercase: bool,
    pub bg_enabled: bool,
    pub bg_padding: Option<f64>,
    pub bg_opacity: Option<f64>,
    pub bg_color: Option<String>,
    pub stroke_enabled: bool,
    pub stroke_width: Option<f64>,
    pub stroke_color: Option<String>,
    pub karaoke_base_width: Option<f64>,
    pub karaoke_color: Option<String>,
    pub karaoke_bg_enabled: bool,
    pub karaoke_bg_color: Option<String>,
    pub overlay_file_index: Option<f64>,
    pub overlay_anchor_x: Option<f64>,
    pub overlay_anchor_y: Option<f64>,
}

impl ClipText {
    pub fn content(&self) -> &str {
        self.text.as_deref().unwrap_or("")
    }

    pub fn is_blank(&self) -> bool {
        self.content().trim().is_empty()
    }

    pub fn rendered_content(&self) -> String {
        let content = self.content();
        if self.uppercase {
            content.to_uppercase()
        } else {
            content.to_string()
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ClipImageLayer {
    pub id: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub rotation: Option<f64>,
    pub opacity: Option<f64>,
    pub border_radius: Option<f64>,
    pub border_width: Option<f64>,
    pub border_color: Option<String>,
    pub shadow_enabled: bool,
    pub shadow_blur: Option<f64>,
    pub shadow_color: Option<String>,
    pub start_offset: Option<f64>,
    pub end_offset: Option<f64>,
    pub animation: Option<AnimationSpec>,
    pub out_animation: Option<AnimationSpec>,
    pub hidden: bool,
    pub overlay_file_index: Option<f64>,
    pub overlay_anchor_x: Option<f64>,
    pub overlay_anchor_y: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ClipExport {
    pub id: Option<String>,
    pub file_index: Option<f64>,
    pub source_start: Option<f64>,
    pub source_end: Option<f64>,
    pub speed: Option<f64>,
    pub transform: Option<Transform>,
    pub crop: Option<Crop>,
    pub audio: Option<ClipAudio>,
    pub color: Option<ClipColor>,
    pub pip: Option<PipConfig>,
    pub image_layers: Option<Vec<ClipImageLayer>>,
    pub texts: Option<Vec<ClipText>>,
    pub has_audio: Option<bool>,
    pub video_layout: Option<String>,
    pub intro_end: Option<f64>,
    pub rating_overlay_file_index: Option<f64>,
}

impl ClipExport {
    pub fn speed_value(&self) -> f64 {
        match self.speed {
            Some(value) if value.is_finite() && value != 0.0 => value,
            _ => 1.0,
        }
    }

    pub fn source_duration(&self) -> f64 {
        (self.source_end.unwrap_or(0.0) - self.source_start.unwrap_or(0.0)) / self.speed_value()
    }

    pub fn texts_slice(&self) -> &[ClipText] {
        self.texts.as_deref().unwrap_or(&[])
    }

    pub fn image_layers_slice(&self) -> &[ClipImageLayer] {
        self.image_layers.as_deref().unwrap_or(&[])
    }
}
