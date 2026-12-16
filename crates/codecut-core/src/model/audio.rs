use serde::{Deserialize, Serialize};

use super::clamp_finite;

pub const DEFAULT_DUCKING_AMOUNT: f64 = 0.25;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct AudioTrackClipExport {
    pub id: Option<String>,
    pub file_index: Option<f64>,
    pub timeline_start: Option<f64>,
    pub source_start: Option<f64>,
    pub source_end: Option<f64>,
    pub volume: Option<f64>,
    pub mute: bool,
    pub fade_in: Option<f64>,
    pub fade_out: Option<f64>,
    pub loop_enabled: bool,
    pub ducking_enabled: bool,
    pub ducking_amount: Option<f64>,
    pub has_audio: Option<bool>,
}

impl AudioTrackClipExport {
    pub fn safe_timeline_start(&self) -> f64 {
        clamp_finite(self.timeline_start, 0.0, 86_400.0, 0.0)
    }

    pub fn safe_source_start(&self) -> f64 {
        clamp_finite(self.source_start, 0.0, 86_400.0, 0.0)
    }

    pub fn safe_source_end(&self) -> f64 {
        let start = self.safe_source_start();
        clamp_finite(self.source_end, start, 86_400.0, start)
    }

    pub fn source_duration(&self) -> f64 {
        (self.safe_source_end() - self.safe_source_start()).max(0.0)
    }

    pub fn safe_volume(&self) -> f64 {
        clamp_finite(self.volume, 0.0, 2.0, 1.0)
    }

    pub fn safe_fade_in(&self) -> f64 {
        clamp_finite(self.fade_in, 0.0, 30.0, 0.0)
    }

    pub fn safe_fade_out(&self) -> f64 {
        clamp_finite(self.fade_out, 0.0, 30.0, 0.0)
    }

    pub fn safe_ducking_factor(&self) -> f64 {
        clamp_finite(self.ducking_amount, 0.05, 1.0, DEFAULT_DUCKING_AMOUNT)
    }
}
