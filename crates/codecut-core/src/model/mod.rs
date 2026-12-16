pub mod animation;
pub mod audio;
pub mod clip;
pub mod export;
pub mod speed;
pub mod transition;
pub mod youtube;

pub use animation::{AnimationSpec, InAnimation, OutAnimation};
pub use audio::AudioTrackClipExport;
pub use clip::{
    ClipAudio, ClipColor, ClipExport, ClipImageLayer, ClipText, Crop, PipConfig, Transform,
};
pub use export::{
    BackgroundMode, BackgroundSpec, EncodingSettings, ExportConfig, ExportConfigRaw, Fps,
    MetaExport, Quality, Resolution, ResolvedBackground, VideoEncoder,
};
pub use speed::Speed;
pub use transition::{TransitionLink, TransitionSpec, TransitionType};
pub use youtube::YoutubeMaxHeight;

/// JS `Math.round`: redondea la mitad hacia +infinito, no lejos de cero.
pub(crate) fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

pub(crate) fn clamp_finite(value: Option<f64>, min: f64, max: f64, fallback: f64) -> f64 {
    match value {
        Some(number) if number.is_finite() => number.clamp(min, max),
        _ => fallback,
    }
}
