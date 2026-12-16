use serde::{de::Visitor, Deserialize, Deserializer, Serialize, Serializer};

use super::js_round;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub enum Resolution {
    #[serde(rename = "720")]
    Res720,
    #[default]
    #[serde(rename = "1080")]
    Res1080,
    #[serde(rename = "1440")]
    Res1440,
    #[serde(rename = "2160")]
    Res2160,
    #[serde(rename = "2304")]
    Res2304,
}

impl Resolution {
    pub fn from_value(value: Option<&serde_json::Value>) -> Self {
        let key = match value {
            Some(serde_json::Value::String(text)) => text.clone(),
            Some(serde_json::Value::Number(number)) => number.to_string(),
            _ => return Self::Res1080,
        };
        Self::from_key(&key).unwrap_or(Self::Res1080)
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Some(match key {
            "720" => Self::Res720,
            "1080" => Self::Res1080,
            "1440" => Self::Res1440,
            "2160" => Self::Res2160,
            "2304" => Self::Res2304,
            _ => return None,
        })
    }

    pub const fn key(self) -> &'static str {
        match self {
            Self::Res720 => "720",
            Self::Res1080 => "1080",
            Self::Res1440 => "1440",
            Self::Res2160 => "2160",
            Self::Res2304 => "2304",
        }
    }

    pub const fn dimensions(self) -> (u32, u32) {
        match self {
            Self::Res720 => (720, 1280),
            Self::Res1080 => (1080, 1920),
            Self::Res1440 => (1440, 2560),
            Self::Res2160 => (2160, 3840),
            Self::Res2304 => (2304, 4096),
        }
    }

    pub const fn width(self) -> u32 {
        self.dimensions().0
    }

    pub const fn height(self) -> u32 {
        self.dimensions().1
    }

    pub const fn bitrate_ceiling_kbps(self, quality: Quality) -> u32 {
        match (self, quality) {
            (Self::Res720, Quality::Medium) => 4000,
            (Self::Res720, Quality::High) => 7000,
            (Self::Res720, Quality::Ultra) => 12000,
            (Self::Res1080, Quality::Medium) => 8000,
            (Self::Res1080, Quality::High) => 12000,
            (Self::Res1080, Quality::Ultra) => 20000,
            (Self::Res1440, Quality::Medium) => 14000,
            (Self::Res1440, Quality::High) => 22000,
            (Self::Res1440, Quality::Ultra) => 35000,
            (Self::Res2160, Quality::Medium) => 28000,
            (Self::Res2160, Quality::High) => 45000,
            (Self::Res2160, Quality::Ultra) => 68000,
            (Self::Res2304, Quality::Medium) => 30000,
            (Self::Res2304, Quality::High) => 48000,
            (Self::Res2304, Quality::Ultra) => 72000,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, specta::Type)]
pub enum Fps {
    F24,
    #[default]
    F30,
    F60,
}

impl Fps {
    pub fn from_number(value: Option<f64>) -> Self {
        if value == Some(24.0) {
            Self::F24
        } else if value == Some(60.0) {
            Self::F60
        } else {
            Self::F30
        }
    }

    pub const fn value(self) -> u32 {
        match self {
            Self::F24 => 24,
            Self::F30 => 30,
            Self::F60 => 60,
        }
    }

    pub const fn bitrate_multiplier(self) -> f64 {
        match self {
            Self::F24 => 0.9,
            Self::F30 => 1.0,
            Self::F60 => 1.35,
        }
    }
}

impl Serialize for Fps {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(self.value())
    }
}

impl<'de> Deserialize<'de> for Fps {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct FpsVisitor;

        impl<'de> Visitor<'de> for FpsVisitor {
            type Value = Fps;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("24, 30 or 60")
            }

            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Fps, E> {
                match value {
                    24 => Ok(Fps::F24),
                    30 => Ok(Fps::F30),
                    60 => Ok(Fps::F60),
                    _ => Err(E::custom("unsupported fps")),
                }
            }

            fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<Fps, E> {
                match value {
                    24 => Ok(Fps::F24),
                    30 => Ok(Fps::F30),
                    60 => Ok(Fps::F60),
                    _ => Err(E::custom("unsupported fps")),
                }
            }

            fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<Fps, E> {
                if value == 24.0 {
                    Ok(Fps::F24)
                } else if value == 30.0 {
                    Ok(Fps::F30)
                } else if value == 60.0 {
                    Ok(Fps::F60)
                } else {
                    Err(E::custom("unsupported fps"))
                }
            }
        }

        deserializer.deserialize_any(FpsVisitor)
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    Medium,
    #[default]
    High,
    Ultra,
}

impl Quality {
    pub fn from_key(value: Option<&str>) -> Self {
        match value {
            Some("medium") => Self::Medium,
            Some("ultra") => Self::Ultra,
            _ => Self::High,
        }
    }

    pub const fn key(self) -> &'static str {
        match self {
            Self::Medium => "medium",
            Self::High => "high",
            Self::Ultra => "ultra",
        }
    }

    pub const fn crf(self) -> u8 {
        match self {
            Self::Medium => 23,
            Self::High => 19,
            Self::Ultra => 16,
        }
    }

    pub const fn audio_bitrate_kbps(self) -> u32 {
        match self {
            Self::Medium => 128,
            Self::High => 192,
            Self::Ultra => 256,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub enum VideoEncoder {
    #[default]
    #[serde(rename = "libx264")]
    Libx264,
    #[serde(rename = "h264_nvenc")]
    Nvenc,
    #[serde(rename = "h264_videotoolbox")]
    VideoToolbox,
    #[serde(rename = "h264_qsv")]
    Qsv,
    #[serde(rename = "h264_amf")]
    Amf,
    #[serde(rename = "h264_vaapi")]
    Vaapi,
    #[serde(rename = "h264_mediacodec")]
    MediaCodec,
}

impl VideoEncoder {
    pub fn from_ffmpeg_name(name: &str) -> Option<Self> {
        Some(match name {
            "libx264" => Self::Libx264,
            "h264_nvenc" => Self::Nvenc,
            "h264_videotoolbox" => Self::VideoToolbox,
            "h264_qsv" => Self::Qsv,
            "h264_amf" => Self::Amf,
            "h264_vaapi" => Self::Vaapi,
            "h264_mediacodec" => Self::MediaCodec,
            _ => return None,
        })
    }

    pub const fn ffmpeg_name(self) -> &'static str {
        match self {
            Self::Libx264 => "libx264",
            Self::Nvenc => "h264_nvenc",
            Self::VideoToolbox => "h264_videotoolbox",
            Self::Qsv => "h264_qsv",
            Self::Amf => "h264_amf",
            Self::Vaapi => "h264_vaapi",
            Self::MediaCodec => "h264_mediacodec",
        }
    }

    pub const fn is_supported_gpu(self) -> bool {
        matches!(
            self,
            Self::Nvenc
                | Self::VideoToolbox
                | Self::Qsv
                | Self::Amf
                | Self::Vaapi
                | Self::MediaCodec
        )
    }

    pub const fn gpu_candidates() -> [(Self, &'static str); 4] {
        [
            (Self::Nvenc, "NVIDIA NVENC"),
            (Self::VideoToolbox, "Apple VideoToolbox"),
            (Self::Qsv, "Intel Quick Sync"),
            (Self::Amf, "AMD AMF"),
        ]
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct ExportConfigRaw {
    pub resolution: Option<serde_json::Value>,
    pub fps: Option<f64>,
    pub quality: Option<String>,
    pub hardware_acceleration: bool,
    pub video_encoder: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ExportConfig {
    pub resolution: Resolution,
    #[specta(type = u32)]
    pub fps: Fps,
    pub quality: Quality,
    pub hardware_acceleration: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_encoder: Option<String>,
}

pub fn normalize_export_config(raw: &ExportConfigRaw) -> ExportConfig {
    ExportConfig {
        resolution: Resolution::from_value(raw.resolution.as_ref()),
        fps: Fps::from_number(raw.fps),
        quality: Quality::from_key(raw.quality.as_deref()),
        hardware_acceleration: raw.hardware_acceleration,
        video_encoder: raw.video_encoder.clone().filter(|v| !v.is_empty()),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct EncodingSettings {
    pub resolution: Resolution,
    #[specta(type = u32)]
    pub fps: Fps,
    pub quality: Quality,
    pub hardware_acceleration: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_encoder: Option<String>,
    pub width: u32,
    pub height: u32,
    pub crf: u8,
    pub audio_bitrate_kbps: u32,
    pub preset: String,
    pub max_rate_kbps: u32,
    pub buffer_size_kbps: u32,
}

impl EncodingSettings {
    pub fn from_config(raw: &ExportConfigRaw) -> Self {
        let config = normalize_export_config(raw);
        let (width, height) = config.resolution.dimensions();
        let raw_max_rate = f64::from(config.resolution.bitrate_ceiling_kbps(config.quality))
            * config.fps.bitrate_multiplier();
        let max_rate_kbps = (js_round(raw_max_rate / 100.0) * 100.0) as u32;
        let preset = match config.quality {
            Quality::Medium => "fast",
            Quality::High => {
                if width > 1080 {
                    "fast"
                } else {
                    "medium"
                }
            }
            Quality::Ultra => {
                if width >= 2160 {
                    "fast"
                } else if width > 1080 {
                    "medium"
                } else {
                    "slow"
                }
            }
        };
        Self {
            video_encoder: config.video_encoder.clone(),
            resolution: config.resolution,
            fps: config.fps,
            quality: config.quality,
            hardware_acceleration: config.hardware_acceleration,
            width,
            height,
            crf: config.quality.crf(),
            audio_bitrate_kbps: config.quality.audio_bitrate_kbps(),
            preset: preset.to_string(),
            max_rate_kbps,
            buffer_size_kbps: max_rate_kbps * 2,
        }
    }

    pub fn encoder(&self) -> VideoEncoder {
        self.video_encoder
            .as_deref()
            .and_then(VideoEncoder::from_ffmpeg_name)
            .filter(|encoder| encoder.is_supported_gpu())
            .unwrap_or_default()
    }

    pub fn with_encoder(&self, encoder: VideoEncoder) -> Self {
        let mut next = self.clone();
        next.video_encoder = Some(encoder.ffmpeg_name().to_string());
        next
    }

    pub fn with_mobile_preset(&self) -> Self {
        let mut next = self.clone();
        next.preset = match self.quality {
            Quality::Medium | Quality::High => "veryfast".to_string(),
            Quality::Ultra => {
                if self.width > 1080 {
                    "veryfast".to_string()
                } else {
                    "faster".to_string()
                }
            }
        };
        next
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum BackgroundMode {
    #[default]
    Blur,
    Solid,
    Gradient,
    Cover,
}

impl BackgroundMode {
    pub const fn key(self) -> &'static str {
        match self {
            Self::Blur => "blur",
            Self::Solid => "solid",
            Self::Gradient => "gradient",
            Self::Cover => "cover",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct BackgroundSpec {
    pub mode: Option<String>,
    pub color: Option<String>,
    pub gradient_from: Option<String>,
    pub gradient_to: Option<String>,
    pub gradient_angle: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedBackground {
    pub mode: BackgroundMode,
    pub color: String,
    pub gradient_from: String,
    pub gradient_to: String,
    pub gradient_angle: f64,
}

fn sanitize_hex_hash(raw: Option<&str>, fallback: &str) -> String {
    let Some(val) = raw else {
        return fallback.to_string();
    };
    let trimmed = val.trim().strip_prefix('#').unwrap_or(val.trim());
    if trimmed.len() == 6 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("#{}", trimmed.to_ascii_lowercase())
    } else {
        fallback.to_string()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct MetaExport {
    pub blur: Option<f64>,
    pub blur_enabled: Option<bool>,
    pub background: Option<BackgroundSpec>,
    pub scrim_top: Option<f64>,
    pub scrim_bottom: Option<f64>,
    pub progress_bar: bool,
    pub progress_bar_color: Option<String>,
    pub frame_border: bool,
    pub frame_border_color: Option<String>,
}

impl MetaExport {
    pub fn with_defaults(&self) -> Self {
        let mut next = self.clone();
        if next.blur.is_none() {
            next.blur = Some(30.0);
        }
        if next.blur_enabled.is_none() {
            next.blur_enabled = Some(true);
        }
        next
    }

    pub fn blur_enabled_resolved(&self) -> bool {
        self.blur_enabled != Some(false)
    }

    pub fn resolved_background(&self) -> ResolvedBackground {
        let raw = self.background.as_ref();
        let mode = match raw.and_then(|bg| bg.mode.as_deref()) {
            Some("blur") => BackgroundMode::Blur,
            Some("solid") => BackgroundMode::Solid,
            Some("gradient") => BackgroundMode::Gradient,
            Some("cover") => BackgroundMode::Cover,
            _ => {
                if self.blur_enabled == Some(false) {
                    BackgroundMode::Solid
                } else {
                    BackgroundMode::Blur
                }
            }
        };
        let angle = raw
            .and_then(|bg| bg.gradient_angle)
            .filter(|v| v.is_finite())
            .map(|v| ((js_round(v) % 360.0) + 360.0) % 360.0)
            .unwrap_or(180.0);
        ResolvedBackground {
            mode,
            color: sanitize_hex_hash(raw.and_then(|bg| bg.color.as_deref()), "#000000"),
            gradient_from: sanitize_hex_hash(
                raw.and_then(|bg| bg.gradient_from.as_deref()),
                "#0f172a",
            ),
            gradient_to: sanitize_hex_hash(raw.and_then(|bg| bg.gradient_to.as_deref()), "#1e293b"),
            gradient_angle: angle,
        }
    }
}
