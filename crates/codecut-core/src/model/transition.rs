use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::ClipExport;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum TransitionType {
    Fade,
    FadeBlack,
    FadeWhite,
    WipeLeft,
    WipeRight,
    SlideLeft,
    SlideRight,
    CircleOpen,
    CircleClose,
}

impl TransitionType {
    pub const ALL: [Self; 9] = [
        Self::Fade,
        Self::FadeBlack,
        Self::FadeWhite,
        Self::WipeLeft,
        Self::WipeRight,
        Self::SlideLeft,
        Self::SlideRight,
        Self::CircleOpen,
        Self::CircleClose,
    ];

    pub fn from_raw(raw: &str) -> Self {
        match raw {
            "fadeblack" => Self::FadeBlack,
            "fadewhite" => Self::FadeWhite,
            "wipeleft" => Self::WipeLeft,
            "wiperight" => Self::WipeRight,
            "slideleft" => Self::SlideLeft,
            "slideright" => Self::SlideRight,
            "circleopen" => Self::CircleOpen,
            "circleclose" => Self::CircleClose,
            _ => Self::Fade,
        }
    }

    pub const fn ffmpeg_name(self) -> &'static str {
        match self {
            Self::Fade => "fade",
            Self::FadeBlack => "fadeblack",
            Self::FadeWhite => "fadewhite",
            Self::WipeLeft => "wipeleft",
            Self::WipeRight => "wiperight",
            Self::SlideLeft => "slideleft",
            Self::SlideRight => "slideright",
            Self::CircleOpen => "circleopen",
            Self::CircleClose => "circleclose",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TransitionSpec {
    #[serde(rename = "type", default)]
    pub transition_type: Option<String>,
    #[serde(default)]
    pub duration_sec: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TransitionLink {
    pub transition_type: Option<TransitionType>,
    pub duration: f64,
}

impl TransitionLink {
    pub const NONE: Self = Self {
        transition_type: None,
        duration: 0.0,
    };
}

pub fn resolve_xfade(spec: Option<&TransitionSpec>, dur_a: f64, dur_b: f64) -> TransitionLink {
    let max_dur = (dur_a.min(dur_b) - 0.02).max(0.0);
    let raw_type = spec.and_then(|s| {
        s.transition_type
            .as_deref()
            .filter(|t| !t.is_empty() && *t != "none")
    });
    let Some(raw_type) = raw_type else {
        return TransitionLink::NONE;
    };
    let transition_type = TransitionType::from_raw(raw_type);
    let req_dur = spec
        .and_then(|s| s.duration_sec)
        .filter(|v| v.is_finite() && *v != 0.0)
        .unwrap_or(0.0);
    let duration = req_dur.clamp(0.0, max_dur);
    if duration <= 0.0 {
        return TransitionLink::NONE;
    }
    TransitionLink {
        transition_type: Some(transition_type),
        duration,
    }
}

pub(crate) fn transition_key(a: &ClipExport, b: &ClipExport) -> String {
    format!(
        "{}|{}",
        a.id.as_deref().unwrap_or("undefined"),
        b.id.as_deref().unwrap_or("undefined")
    )
}

pub fn resolve_all_xfades(
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    clip_durations: &[f64],
) -> Vec<TransitionLink> {
    let count = clips.len().saturating_sub(1);
    let mut links: Vec<TransitionLink> = Vec::with_capacity(count);
    for i in 0..count {
        let key = transition_key(&clips[i], &clips[i + 1]);
        links.push(resolve_xfade(
            transitions.get(&key),
            clip_durations.get(i).copied().unwrap_or(0.0),
            clip_durations.get(i + 1).copied().unwrap_or(0.0),
        ));
    }
    if clips.len() >= 2 {
        for _pass in 0..2 {
            for c in 1..clips.len() - 1 {
                let sum = links[c - 1].duration + links[c].duration;
                let budget = (clip_durations.get(c).copied().unwrap_or(0.0) - 0.04).max(0.0);
                if sum > budget && sum > 0.0 {
                    let factor = budget / sum;
                    links[c - 1].duration *= factor;
                    links[c].duration *= factor;
                }
            }
        }
    }
    for link in &mut links {
        if link.duration < 0.04 {
            *link = TransitionLink::NONE;
        }
    }
    links
}
