use serde::{Deserialize, Serialize};

use super::js_round;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "kebab-case")]
pub enum InAnimation {
    FadeIn,
    SlideUp,
    SlideLeft,
    SlideRight,
    Typewriter,
    Bounce,
    ScaleIn,
    Pop,
    ZoomOut,
    Karaoke,
}

impl InAnimation {
    pub fn from_raw(raw: &str) -> Option<Self> {
        Some(match raw {
            "fade-in" => Self::FadeIn,
            "slide-up" => Self::SlideUp,
            "slide-left" => Self::SlideLeft,
            "slide-right" => Self::SlideRight,
            "typewriter" => Self::Typewriter,
            "bounce" => Self::Bounce,
            "scale-in" => Self::ScaleIn,
            "pop" => Self::Pop,
            "zoom-out" => Self::ZoomOut,
            "karaoke" => Self::Karaoke,
            _ => return None,
        })
    }

    pub fn from_raw_or_default(raw: &str) -> Self {
        Self::from_raw(raw).unwrap_or(Self::FadeIn)
    }

    pub const fn ffmpeg_name(self) -> &'static str {
        match self {
            Self::FadeIn => "fade-in",
            Self::SlideUp => "slide-up",
            Self::SlideLeft => "slide-left",
            Self::SlideRight => "slide-right",
            Self::Typewriter => "typewriter",
            Self::Bounce => "bounce",
            Self::ScaleIn => "scale-in",
            Self::Pop => "pop",
            Self::ZoomOut => "zoom-out",
            Self::Karaoke => "karaoke",
        }
    }

    pub const fn is_typewriter(self) -> bool {
        matches!(self, Self::Typewriter)
    }

    pub const fn is_karaoke(self) -> bool {
        matches!(self, Self::Karaoke)
    }

    pub fn ffmpeg_y(
        self,
        target_y: f64,
        anim_dur: f64,
        start_expr: &str,
        scale_factor: f64,
    ) -> Option<String> {
        match self {
            Self::SlideUp => {
                let dist = js_round(80.0 * scale_factor) as i64;
                Some(format!(
                    "{target_y}+{dist}*pow(1-min(1,max(0,(t-{start_expr})/{anim_dur})),3)"
                ))
            }
            _ => None,
        }
    }

    pub fn ffmpeg_x(
        self,
        base_x_expr: &str,
        anim_dur: f64,
        start_expr: &str,
        scale_factor: f64,
    ) -> Option<String> {
        match self {
            Self::SlideLeft => {
                let dist = js_round(120.0 * scale_factor) as i64;
                Some(format!(
                    "{base_x_expr}+{dist}*pow(1-min(1,max(0,(t-{start_expr})/{anim_dur})),3)"
                ))
            }
            Self::SlideRight => {
                let dist = js_round(120.0 * scale_factor) as i64;
                Some(format!(
                    "{base_x_expr}-{dist}*pow(1-min(1,max(0,(t-{start_expr})/{anim_dur})),3)"
                ))
            }
            _ => None,
        }
    }

    pub fn ffmpeg_font_size(
        self,
        size: f64,
        anim_dur: f64,
        start_expr: &str,
    ) -> Option<String> {
        let s = start_expr;
        let d = anim_dur;
        Some(match self {
            Self::Bounce => format!(
                "{size}*if(lt(t-{s},{d}*0.6),max(0.01,((t-{s})/({d}*0.6))*1.2),if(lt(t-{s},{d}*0.8),1.2-((t-{s}-{d}*0.6)/({d}*0.2))*0.2,1))"
            ),
            Self::ScaleIn => format!(
                "{size}*(0.05+0.95*(1-pow(1-min(1,max(0,(t-{s})/{d})),3)))"
            ),
            Self::Pop => format!(
                "{size}*if(lt(t-{s},{d}*0.55),0.05+((t-{s})/({d}*0.55))*1.11,if(lt(t-{s},{d}*0.8),1.16-((t-{s}-{d}*0.55)/({d}*0.25))*0.2,min(1,0.96+((t-{s}-{d}*0.8)/({d}*0.2))*0.04)))"
            ),
            Self::ZoomOut => format!(
                "{size}*(1+0.38*pow(1-min(1,max(0,(t-{s})/{d})),3))"
            ),
            _ => return None,
        })
    }

    pub fn ffmpeg_enable(self, anim_dur: f64, start_expr: &str) -> Option<String> {
        let s = start_expr;
        let d = anim_dur;
        Some(match self {
            Self::FadeIn => format!("if(lt(t-{s},{d}),max(0,(t-{s})/{d}),1)"),
            Self::ZoomOut => format!("min(1,max(0,(t-{s})/({d}*0.4)))"),
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "kebab-case")]
pub enum OutAnimation {
    FadeOut,
    SlideDown,
    ScaleOut,
}

impl OutAnimation {
    pub fn from_raw(raw: &str) -> Option<Self> {
        Some(match raw {
            "fade-out" => Self::FadeOut,
            "slide-down" => Self::SlideDown,
            "scale-out" => Self::ScaleOut,
            _ => return None,
        })
    }

    pub const fn ffmpeg_name(self) -> &'static str {
        match self {
            Self::FadeOut => "fade-out",
            Self::SlideDown => "slide-down",
            Self::ScaleOut => "scale-out",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct AnimationSpec {
    #[serde(rename = "type", default)]
    pub animation_type: Option<String>,
    #[serde(default)]
    pub duration: Option<f64>,
}

impl AnimationSpec {
    pub fn in_animation(&self) -> InAnimation {
        match self.animation_type.as_deref() {
            Some(raw) => InAnimation::from_raw_or_default(raw),
            None => InAnimation::FadeIn,
        }
    }

    pub fn in_animation_opt(&self) -> Option<InAnimation> {
        self.animation_type.as_deref().and_then(InAnimation::from_raw)
    }

    pub fn out_animation(&self) -> Option<OutAnimation> {
        self.animation_type
            .as_deref()
            .and_then(OutAnimation::from_raw)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct TextSegment {
    pub text: String,
    pub start_time: f64,
    pub end_time: f64,
}

fn js_total_duration(total_duration: f64, anim_duration: f64) -> f64 {
    let raw = if total_duration.is_finite() && total_duration != 0.0 {
        total_duration
    } else if anim_duration.is_finite() && anim_duration != 0.0 {
        anim_duration
    } else {
        0.5
    };
    raw.max(0.01)
}

fn js_safe_anim_duration(anim_duration: f64, total: f64) -> f64 {
    let anim = if anim_duration.is_finite() && anim_duration != 0.0 {
        anim_duration
    } else {
        0.5
    };
    anim.clamp(0.01, total.max(0.01))
}

pub fn get_typewriter_segments(
    text: &str,
    start_time: f64,
    anim_duration: f64,
    total_duration: f64,
) -> Vec<TextSegment> {
    if text.is_empty() {
        return Vec::new();
    }
    let chars: Vec<char> = text.chars().collect();
    let total = js_total_duration(total_duration, anim_duration);
    let safe_anim = js_safe_anim_duration(anim_duration, total);
    let segment_duration = safe_anim / chars.len() as f64;
    let final_end = start_time + total;
    let mut segments = Vec::with_capacity(chars.len());
    let mut prefix = String::new();
    for (i, ch) in chars.iter().enumerate() {
        prefix.push(*ch);
        let segment_start = start_time + i as f64 * segment_duration;
        let segment_end = if i == chars.len() - 1 {
            final_end
        } else {
            (start_time + (i + 1) as f64 * segment_duration).min(final_end)
        };
        segments.push(TextSegment {
            text: prefix.clone(),
            start_time: segment_start,
            end_time: segment_end,
        });
    }
    segments
}

pub fn karaoke_tokens(text: &str) -> (Vec<String>, Vec<usize>) {
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut current_is_space: Option<bool> = None;
    for ch in text.chars() {
        let is_space = ch.is_whitespace();
        match current_is_space {
            None => {
                current_is_space = Some(is_space);
                current.push(ch);
            }
            Some(space) if space == is_space => current.push(ch),
            Some(_) => {
                parts.push(std::mem::take(&mut current));
                current_is_space = Some(is_space);
                current.push(ch);
            }
        }
    }
    if !current.is_empty() {
        parts.push(current);
    }
    let word_indexes: Vec<usize> = parts
        .iter()
        .enumerate()
        .filter(|(_, part)| part.chars().any(|c| !c.is_whitespace()))
        .map(|(index, _)| index)
        .collect();
    (parts, word_indexes)
}

pub fn get_karaoke_segments(
    text: &str,
    start_time: f64,
    anim_duration: f64,
    total_duration: f64,
) -> Vec<TextSegment> {
    let (parts, word_indexes) = karaoke_tokens(text);
    if word_indexes.is_empty() {
        return Vec::new();
    }
    let n = word_indexes.len();
    let total = js_total_duration(total_duration, anim_duration);
    let safe_anim = js_safe_anim_duration(anim_duration, total);
    let word_dur = safe_anim / n as f64;
    let final_end = start_time + total;
    let mut segments = Vec::with_capacity(n);
    let mut prefix = String::new();
    let mut part_cursor = 0usize;
    for (k, part_index) in word_indexes.iter().enumerate() {
        while part_cursor <= *part_index {
            prefix.push_str(&parts[part_cursor]);
            part_cursor += 1;
        }
        let segment_start = start_time + k as f64 * word_dur;
        let segment_end = if k == n - 1 {
            final_end
        } else {
            (start_time + (k + 1) as f64 * word_dur).min(final_end)
        };
        segments.push(TextSegment {
            text: prefix.clone(),
            start_time: segment_start,
            end_time: segment_end,
        });
    }
    segments
}
