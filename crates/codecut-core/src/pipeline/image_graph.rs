use std::collections::BTreeMap;

use crate::model::clip::ClipExport;
use crate::model::js_round;

use super::resolve_clip_offset_window;
use super::text_graph::append_animated_overlay_filter;

pub struct ImageGraphContext<'a> {
    pub scale_factor: f64,
    pub output_fps: u32,
    pub image_overlay_input_index_by_key: &'a BTreeMap<String, usize>,
}

pub fn append_clip_image_filters(
    filters: &mut Vec<String>,
    start_label: &str,
    clip: &ClipExport,
    ci: usize,
    ctx: &ImageGraphContext<'_>,
) -> String {
    let mut prev_label = start_label.to_string();
    let scale_factor = ctx.scale_factor;

    for (ii, layer) in clip.image_layers_slice().iter().enumerate() {
        if layer.hidden {
            continue;
        }
        let Some(&overlay_idx) = ctx
            .image_overlay_input_index_by_key
            .get(&format!("{ci}:{ii}"))
        else {
            continue;
        };
        let window = resolve_clip_offset_window(clip, layer.start_offset, layer.end_offset);
        if window.total_dur <= 0.0 {
            continue;
        }
        let tx = js_round(layer.x.filter(|v| v.is_finite()).unwrap_or(540.0) * scale_factor) as i64;
        let ty = js_round(layer.y.filter(|v| v.is_finite()).unwrap_or(960.0) * scale_factor) as i64;
        let anchor_x = match layer.overlay_anchor_x {
            Some(v) if v.is_finite() => v.clamp(0.0, 1.0),
            _ => 0.5,
        };
        let anchor_y = match layer.overlay_anchor_y {
            Some(v) if v.is_finite() => v.clamp(0.0, 1.0),
            _ => 0.5,
        };
        prev_label = append_animated_overlay_filter(
            filters,
            &prev_label,
            overlay_idx,
            "imb",
            "vim",
            tx,
            ty,
            anchor_x,
            anchor_y,
            layer.animation.as_ref(),
            layer.out_animation.as_ref(),
            ci,
            ii,
            window.start_off,
            window.end_off,
            scale_factor,
            ctx.output_fps,
        );
    }

    prev_label
}
