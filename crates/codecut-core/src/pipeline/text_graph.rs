use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::fonts::resolve_font_path;
use crate::model::animation::{get_karaoke_segments, get_typewriter_segments, AnimationSpec};
use crate::model::clip::{ClipExport, ClipText};
use crate::model::{clamp_finite, js_round};

use super::escape::{escape_drawtext_expr, escape_filter_path, escape_filter_path_quoted};
use super::resolve_clip_text_window;

pub fn color_to_hex(color: Option<&str>, fallback: &str) -> String {
    let Some(color) = color else {
        return fallback.to_string();
    };
    let trimmed = color.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }
    let value = trimmed.strip_prefix('#').unwrap_or(trimmed);
    if value.len() == 6 && value.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("0x{}", value.to_uppercase())
    } else {
        fallback.to_string()
    }
}

fn get_drawtext_x(align: &str, tx: i64) -> String {
    if align == "center" {
        format!("{tx}-text_w/2")
    } else if align == "right" {
        format!("{tx}-text_w")
    } else {
        tx.to_string()
    }
}

fn first_present<'a>(a: Option<&'a str>, b: Option<&'a str>) -> Option<&'a str> {
    a.filter(|value| !value.is_empty())
        .or_else(|| b.filter(|value| !value.is_empty()))
}

fn js_or_number(value: Option<f64>, fallback: f64) -> f64 {
    match value {
        Some(number) if number.is_finite() && number != 0.0 => number,
        _ => fallback,
    }
}

fn in_animation_or_default(spec: Option<&AnimationSpec>) -> crate::model::animation::InAnimation {
    match spec {
        Some(spec) => spec.in_animation(),
        None => crate::model::animation::InAnimation::FadeIn,
    }
}

fn js_or_zero(value: Option<f64>) -> f64 {
    match value {
        Some(number) if number.is_finite() && number != 0.0 => number,
        _ => 0.0,
    }
}

pub struct TextGraphContext<'a> {
    pub scale_factor: f64,
    pub output_fps: u32,
    pub text_files: &'a BTreeMap<String, PathBuf>,
    pub text_overlay_input_index_by_key: &'a BTreeMap<String, usize>,
    pub fonts_dir: &'a Path,
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn append_animated_overlay_filter(
    filters: &mut Vec<String>,
    prev_label: &str,
    overlay_idx: usize,
    ov_prefix: &str,
    out_prefix: &str,
    tx: i64,
    ty: i64,
    anchor_x: f64,
    anchor_y: f64,
    anim_spec: Option<&AnimationSpec>,
    out_spec: Option<&AnimationSpec>,
    ci: usize,
    ti: usize,
    enable_start: f64,
    enable_end: f64,
    scale_factor: f64,
    output_fps: u32,
) -> String {
    let base_x_expr = if anchor_x == 0.0 {
        tx.to_string()
    } else {
        format!("{tx}-overlay_w*{anchor_x}")
    };
    let base_y_expr = if anchor_y == 0.0 {
        ty.to_string()
    } else {
        format!("{ty}-overlay_h*{anchor_y}")
    };

    let anim_type = anim_spec
        .and_then(|spec| spec.animation_type.as_deref())
        .unwrap_or("");
    let out_anim_type = out_spec
        .and_then(|spec| spec.animation_type.as_deref())
        .unwrap_or("");
    let anim_dur = clamp_finite(anim_spec.and_then(|spec| spec.duration), 0.05, 10.0, 0.5);
    let anim_dur_str = format!("{anim_dur:.3}");
    let out_anim_dur = clamp_finite(out_spec.and_then(|spec| spec.duration), 0.05, 5.0, 0.35);
    let start_sec = (js_round(enable_start * 1000.0) / 1000.0).max(0.0);
    let end_sec = (start_sec + 0.02).max(js_round(enable_end * 1000.0) / 1000.0);
    let window_dur = (end_sec - start_sec).max(0.05);
    let safe_out_dur = out_anim_dur.min(window_dur * 0.8);
    let out_start_local = (window_dur - safe_out_dur).max(0.0);
    let out_start_abs = (end_sec - safe_out_dur).max(start_sec);
    let shift_pts = if start_sec > 0.0 {
        format!(",setpts=PTS+{start_sec:.3}/TB")
    } else {
        String::new()
    };
    let ov_label = format!("{ov_prefix}{ci}_{ti}");
    let out_label = format!("{out_prefix}{ci}_{ti}");
    let enable_expr = format!("between(t,{enable_start:.3},{enable_end:.3})");

    let has_out_anim = matches!(out_anim_type, "fade-out" | "slide-down" | "scale-out");
    let has_scale_in = matches!(anim_type, "scale-in" | "bounce" | "pop" | "zoom-out");
    let needs_timed_frames = anim_type == "fade-in" || has_scale_in || has_out_anim;

    let frame_dur = if has_out_anim {
        window_dur + 0.08
    } else {
        anim_dur + 0.08
    };

    let mut x_expr = base_x_expr;
    let mut y_expr = base_y_expr;
    if anim_type == "slide-up" {
        let dist = js_round(80.0 * scale_factor) as i64;
        y_expr =
            format!("{y_expr}+{dist}*pow(1-min(1,max(0,(t-{enable_start:.3})/{anim_dur_str})),3)");
    } else if anim_type == "slide-left" {
        let dist = js_round(120.0 * scale_factor) as i64;
        x_expr =
            format!("{x_expr}+{dist}*pow(1-min(1,max(0,(t-{enable_start:.3})/{anim_dur_str})),3)");
    } else if anim_type == "slide-right" {
        let dist = js_round(120.0 * scale_factor) as i64;
        x_expr =
            format!("{x_expr}-{dist}*pow(1-min(1,max(0,(t-{enable_start:.3})/{anim_dur_str})),3)");
    }
    if out_anim_type == "slide-down" {
        let dist = js_round(80.0 * scale_factor) as i64;
        y_expr = format!(
            "{y_expr}+{dist}*max(0,min(1,(t-{:.3})/{:.3}))",
            out_start_abs, safe_out_dur
        );
    }

    if needs_timed_frames {
        let mut chain = format!(
            "[{overlay_idx}:v]loop=loop=-1:size=1:start=0,fps={output_fps},trim=duration={:.3},setpts=PTS-STARTPTS,format=rgba",
            frame_dur
        );
        if anim_type == "fade-in" {
            chain.push_str(&format!(",fade=t=in:st=0:d={anim_dur_str}:alpha=1"));
        } else if anim_type == "zoom-out" {
            chain.push_str(&format!(
                ",fade=t=in:st=0:d={:.3}:alpha=1",
                (anim_dur * 0.4).max(0.05)
            ));
        }

        let in_scale_expr: Option<String> = match anim_type {
            "bounce" => {
                let p1 = format!("{:.3}", anim_dur * 0.6);
                let p2 = format!("{:.3}", anim_dur * 0.8);
                let p2_span = format!("{:.3}", anim_dur * 0.2);
                Some(format!(
                    "if(lt(t,{p1}),max(0.05,(t/{p1})*1.2),if(lt(t,{p2}),1.2-((t-{p1})/{p2_span})*0.2,1))"
                ))
            }
            "pop" => {
                let p1 = format!("{:.3}", anim_dur * 0.55);
                let p2 = format!("{:.3}", anim_dur * 0.8);
                let p2_span = format!("{:.3}", anim_dur * 0.25);
                let p3_span = format!("{:.3}", anim_dur * 0.2);
                Some(format!(
                    "if(lt(t,{p1}),0.05+(t/{p1})*1.11,if(lt(t,{p2}),1.16-((t-{p1})/{p2_span})*0.2,min(1,0.96+((t-{p2})/{p3_span})*0.04)))"
                ))
            }
            "zoom-out" => Some(format!("(1+0.38*pow(1-min(1,t/{anim_dur_str}),3))")),
            "scale-in" => Some(format!("(0.05+0.95*(1-pow(1-min(1,t/{anim_dur_str}),3)))")),
            _ => None,
        };

        let out_scale_expr: Option<String> = if out_anim_type == "scale-out" {
            Some(format!(
                "(1-0.22*max(0,min(1,(t-{:.3})/{:.3})))",
                out_start_local, safe_out_dur
            ))
        } else {
            None
        };

        if let Some(combined_scale) = match (in_scale_expr, out_scale_expr) {
            (Some(in_expr), Some(out_expr)) => Some(format!("({in_expr}*{out_expr})")),
            (Some(in_expr), None) => Some(in_expr),
            (None, Some(out_expr)) => Some(out_expr),
            (None, None) => None,
        } {
            chain.push_str(&format!(
                ",scale=w='max(2,round(iw*{combined_scale}))':h='max(2,round(ih*{combined_scale}))':eval=frame:flags=bilinear"
            ));
        }
        if has_out_anim {
            chain.push_str(&format!(
                ",fade=t=out:st={:.3}:d={:.3}:alpha=1",
                out_start_local, safe_out_dur
            ));
        }
        chain.push_str(&format!("{shift_pts}[{ov_label}]"));
        filters.push(chain);
    } else {
        filters.push(format!("[{overlay_idx}:v]format=rgba[{ov_label}]"));
    }

    filters.push(format!(
        "[{prev_label}][{ov_label}]overlay=x='{x_expr}':y='{y_expr}':format=auto:eof_action=repeat:enable='{enable_expr}'[{out_label}]"
    ));
    out_label
}

#[allow(clippy::too_many_arguments)]
fn append_badge_overlay_filter(
    filters: &mut Vec<String>,
    prev_label: &str,
    overlay_idx: usize,
    text: &ClipText,
    ci: usize,
    ti: usize,
    tx: i64,
    ty: i64,
    align: &str,
    enable_start: f64,
    enable_end: f64,
    scale_factor: f64,
    output_fps: u32,
) -> String {
    let default_anchor_x = if align == "center" {
        0.5
    } else if align == "right" {
        1.0
    } else {
        0.0
    };
    let anchor_x = match text.overlay_anchor_x {
        Some(value) if value.is_finite() => value.clamp(0.0, 1.0),
        _ => default_anchor_x,
    };
    let anchor_y = match text.overlay_anchor_y {
        Some(value) if value.is_finite() => value.clamp(0.0, 1.0),
        _ => 0.0,
    };
    append_animated_overlay_filter(
        filters,
        prev_label,
        overlay_idx,
        "tb",
        "vt",
        tx,
        ty,
        anchor_x,
        anchor_y,
        text.animation.as_ref(),
        text.out_animation.as_ref(),
        ci,
        ti,
        enable_start,
        enable_end,
        scale_factor,
        output_fps,
    )
}

fn append_drawtext_style(
    mut opts: String,
    text: &ClipText,
    scale_factor: f64,
    bg_padding_scaled: i64,
    include_box: bool,
) -> String {
    let stroke_width = text.stroke_width;
    if text.stroke_enabled && stroke_width.is_some_and(|value| value > 0.0) {
        let border_w = js_round(clamp_finite(stroke_width, 1.0, 40.0, 2.0) * scale_factor) as i64;
        opts.push_str(&format!(
            ":borderw={}:bordercolor={}",
            border_w,
            color_to_hex(text.stroke_color.as_deref(), "0xFFFFFF")
        ));
    } else if !text.bg_enabled {
        let shadow = js_round(3.0 * scale_factor) as i64;
        opts.push_str(&format!(
            ":shadowcolor=black@0.75:shadowx={shadow}:shadowy={shadow}"
        ));
    }
    if include_box && text.bg_enabled {
        let bg_opacity = clamp_finite(text.bg_opacity, 0.0, 1.0, 0.7);
        let bg_hex_full = color_to_hex(text.bg_color.as_deref(), "0xFFFFFF");
        let bg_hex = bg_hex_full.strip_prefix("0x").unwrap_or(&bg_hex_full);
        let bg_alpha = format!("{:02x}", js_round(bg_opacity * 255.0) as i64);
        opts.push_str(&format!(
            ":y_align=font:box=1:boxborderw={bg_padding_scaled}:boxcolor=0x{bg_hex}{bg_alpha}"
        ));
    }
    opts
}

fn text_file_path(ctx: &TextGraphContext<'_>, key: &str) -> Option<String> {
    ctx.text_files
        .get(key)
        .map(|path| escape_filter_path(&path.to_string_lossy()))
}

pub fn append_clip_text_filters(
    filters: &mut Vec<String>,
    start_label: &str,
    clip: &ClipExport,
    ci: usize,
    ctx: &TextGraphContext<'_>,
) -> String {
    let scale_factor = ctx.scale_factor;
    let mut prev_label = start_label.to_string();

    for (ti, text) in clip.texts_slice().iter().enumerate() {
        if text.is_blank() {
            continue;
        }
        let window = resolve_clip_text_window(clip, text);
        if window.total_dur <= 0.0 {
            continue;
        }
        let enable_start = window.start_off;
        let enable_end = window.end_off;
        let enable_start_str = format!("{enable_start:.3}");
        let enable_end_str = format!("{enable_end:.3}");
        let raw_size = js_or_number(text.size, 60.0).clamp(8.0, 400.0);
        let size = raw_size * scale_factor;
        let tx = js_round(js_or_zero(text.x) * scale_factor) as i64;
        let raw_ty = js_round(js_or_zero(text.y) * scale_factor) as i64;
        let align = text
            .align
            .as_deref()
            .filter(|value| !value.is_empty())
            .unwrap_or("left");

        let overlay_key = format!("{ci}:{ti}");
        if let Some(&badge_idx) = ctx.text_overlay_input_index_by_key.get(&overlay_key) {
            prev_label = append_badge_overlay_filter(
                filters,
                &prev_label,
                badge_idx,
                text,
                ci,
                ti,
                tx,
                raw_ty,
                align,
                enable_start,
                enable_end,
                scale_factor,
                ctx.output_fps,
            );
            continue;
        }

        let bg_padding_scaled = if text.bg_enabled {
            js_round(clamp_finite(text.bg_padding, 0.0, 200.0, 12.0) * scale_factor) as i64
        } else {
            0
        };
        let ty = if text.bg_enabled {
            raw_ty + bg_padding_scaled
        } else {
            raw_ty
        };
        let fcolor = color_to_hex(text.color.as_deref(), "0xFFFFFF");
        let font_path = resolve_font_path(ctx.fonts_dir, text.font.as_deref());
        let ffile = escape_filter_path_quoted(&font_path.to_string_lossy());

        let mut x_expr = get_drawtext_x(align, tx);
        let mut y_expr = ty.to_string();
        let mut size_expr = format!("{size}");
        let anim_spec = text.animation.as_ref();
        let anim_type = anim_spec
            .and_then(|spec| spec.animation_type.as_deref())
            .unwrap_or("");

        if !anim_type.is_empty() && anim_type != "typewriter" && anim_type != "karaoke" {
            let anim_dur = clamp_finite(anim_spec.and_then(|spec| spec.duration), 0.05, 10.0, 0.5);
            let anim = in_animation_or_default(anim_spec);
            if let Some(value) = anim.ffmpeg_y(ty as f64, anim_dur, &enable_start_str, scale_factor)
            {
                y_expr = value;
            }
            if let Some(value) = anim.ffmpeg_x(&x_expr, anim_dur, &enable_start_str, scale_factor) {
                x_expr = value;
            }
            if let Some(value) = anim.ffmpeg_font_size(size, anim_dur, &enable_start_str) {
                size_expr = value;
            }
        }

        if anim_type == "typewriter" {
            let anim_dur = js_or_number(anim_spec.and_then(|spec| spec.duration), 0.5);
            let segments =
                get_typewriter_segments(text.content(), enable_start, anim_dur, window.total_dur);
            let segment_count = segments.len();
            for (si, segment) in segments.iter().enumerate() {
                let key = format!("c{ci}-t{ti}-s{si}");
                let Some(fp) = text_file_path(ctx, &key) else {
                    continue;
                };
                let seg_start = format!("{:.3}", segment.start_time);
                let seg_end = format!("{:.3}", segment.end_time);
                let out = format!("vt{ci}_{ti}_{si}");
                let enable_expr = if si == segment_count - 1 {
                    format!("between(t,{seg_start},{seg_end})")
                } else {
                    format!("gte(t,{seg_start})*lt(t,{seg_end})")
                };
                let mut drawtext_opts = format!(
                    "textfile='{fp}':x={}:y={}:fontsize={}:fontcolor={fcolor}:fontfile='{ffile}':enable='{}'",
                    escape_drawtext_expr(&x_expr),
                    escape_drawtext_expr(&y_expr),
                    escape_drawtext_expr(&size_expr),
                    escape_drawtext_expr(&enable_expr),
                );
                drawtext_opts = append_drawtext_style(
                    drawtext_opts,
                    text,
                    scale_factor,
                    bg_padding_scaled,
                    true,
                );
                filters.push(format!("[{prev_label}]drawtext={drawtext_opts}[{out}]"));
                prev_label = out;
            }
        } else if anim_type == "karaoke" {
            let anim_dur = js_or_number(anim_spec.and_then(|spec| spec.duration), 0.5);
            let base_key = format!("c{ci}-t{ti}-base");
            let Some(base_fp) = text_file_path(ctx, &base_key) else {
                continue;
            };
            let karaoke_content = text.rendered_content();
            let mut karaoke_x_expr = x_expr.clone();
            if let Some(measured) = text.karaoke_base_width {
                if measured.is_finite() && measured > 0.0 {
                    let scaled_w = measured * scale_factor;
                    if align == "center" {
                        karaoke_x_expr = (js_round(tx as f64 - scaled_w / 2.0) as i64).to_string();
                    } else if align == "right" {
                        karaoke_x_expr = (js_round(tx as f64 - scaled_w) as i64).to_string();
                    }
                }
            }
            let hl_color = color_to_hex(
                first_present(text.karaoke_color.as_deref(), text.color.as_deref()),
                "0xFFFFFF",
            );
            let enable_expr = format!("between(t,{enable_start_str},{enable_end_str})");
            let base_out = format!("vt{ci}_{ti}_base");
            let mut base_opts = format!(
                "textfile='{base_fp}':x={}:y={}:fontsize={}:fontcolor={fcolor}@0.35:fontfile='{ffile}':enable='{}'",
                escape_drawtext_expr(&karaoke_x_expr),
                escape_drawtext_expr(&y_expr),
                escape_drawtext_expr(&size_expr),
                escape_drawtext_expr(&enable_expr),
            );
            base_opts =
                append_drawtext_style(base_opts, text, scale_factor, bg_padding_scaled, true);
            filters.push(format!("[{prev_label}]drawtext={base_opts}[{base_out}]"));
            prev_label = base_out;

            let segments =
                get_karaoke_segments(&karaoke_content, enable_start, anim_dur, window.total_dur);
            let karaoke_pill_box = if text.karaoke_bg_enabled {
                format!(
                    ":y_align=font:box=1:boxborderw={}:boxcolor={}@0.88",
                    js_round(8.0 * scale_factor) as i64,
                    color_to_hex(
                        first_present(
                            text.karaoke_bg_color.as_deref(),
                            text.karaoke_color.as_deref(),
                        ),
                        "0x22D3EE"
                    )
                )
            } else {
                String::new()
            };
            let hl_font_color = if text.karaoke_bg_enabled {
                color_to_hex(text.color.as_deref(), "0xFFFFFF")
            } else {
                hl_color
            };
            let segment_count = segments.len();
            for (si, segment) in segments.iter().enumerate() {
                let key = format!("c{ci}-t{ti}-k{si}");
                let Some(fp) = text_file_path(ctx, &key) else {
                    continue;
                };
                let seg_start = format!("{:.3}", segment.start_time);
                let seg_end = format!("{:.3}", segment.end_time);
                let out = format!("vt{ci}_{ti}_k{si}");
                let hl_enable = if si == segment_count - 1 {
                    format!("between(t,{seg_start},{seg_end})")
                } else {
                    format!("gte(t,{seg_start})*lt(t,{seg_end})")
                };
                let mut hl_opts = format!(
                    "textfile='{fp}':x={}:y={}:fontsize={}:fontcolor={hl_font_color}:fontfile='{ffile}':enable='{}'{karaoke_pill_box}",
                    escape_drawtext_expr(&karaoke_x_expr),
                    escape_drawtext_expr(&y_expr),
                    escape_drawtext_expr(&size_expr),
                    escape_drawtext_expr(&hl_enable),
                );
                hl_opts =
                    append_drawtext_style(hl_opts, text, scale_factor, bg_padding_scaled, false);
                filters.push(format!("[{prev_label}]drawtext={hl_opts}[{out}]"));
                prev_label = out;
            }
        } else {
            let key = format!("c{ci}-t{ti}");
            let Some(fp) = text_file_path(ctx, &key) else {
                continue;
            };
            let out = format!("vt{ci}_{ti}");
            let mut alpha_expr = "1".to_string();
            if !anim_type.is_empty() {
                let anim_dur =
                    js_or_number(anim_spec.and_then(|spec| spec.duration), 0.5).max(0.05);
                let anim = in_animation_or_default(anim_spec);
                if let Some(value) = anim.ffmpeg_enable(anim_dur, &enable_start_str) {
                    alpha_expr = value;
                }
            }
            let enable_expr = format!("between(t,{enable_start_str},{enable_end_str})");
            let mut drawtext_opts = format!(
                "textfile='{fp}':x={}:y={}:fontsize={}:fontcolor={fcolor}:fontfile='{ffile}':enable='{}'",
                escape_drawtext_expr(&x_expr),
                escape_drawtext_expr(&y_expr),
                escape_drawtext_expr(&size_expr),
                escape_drawtext_expr(&enable_expr),
            );
            if alpha_expr != "1" {
                drawtext_opts.push_str(&format!(":alpha='{}'", escape_drawtext_expr(&alpha_expr)));
            }
            drawtext_opts =
                append_drawtext_style(drawtext_opts, text, scale_factor, bg_padding_scaled, true);
            filters.push(format!("[{prev_label}]drawtext={drawtext_opts}[{out}]"));
            prev_label = out;
        }
    }

    prev_label
}
