use crate::constants::{AUDIO_RATE, BG_BRIGHTNESS, BG_SATURATION, OUTPUT_W};
use crate::model::clip::{
    build_ffmpeg_crop_filter, has_clip_color_eq, has_crop, normalize_clip_color, normalize_crop,
    normalize_transform, ClipExport, NormalizedClipColor, PipConfig,
};
use crate::model::export::{BackgroundMode, ResolvedBackground};
use crate::model::speed::atempo_chain;
use crate::model::{clamp_finite, js_round};
use crate::pipeline::text_graph::color_to_hex;

#[derive(Debug, Clone)]
pub struct ClipGraphContext {
    pub output_w_dyn: i64,
    pub output_h_dyn: i64,
    pub output_fps: u32,
    pub scale_factor: f64,
    pub main_y_dyn: i64,
    pub main_slot_h_dyn: i64,
    pub blur_sigma: f64,
    pub background: ResolvedBackground,
    pub scrim_top: f64,
    pub scrim_bottom: f64,
    pub show_progress_bar: bool,
    pub progress_bar_color: String,
    pub show_frame_border: bool,
    pub frame_border_color: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PipRect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

pub fn get_pip_rect(pip: &PipConfig, output_w: i64, output_h: i64) -> PipRect {
    let size_percent = clamp_finite(pip.size, 5.0, 100.0, 30.0);
    let width = (js_round(output_w as f64 * (size_percent / 100.0)) as i64).max(2);
    let height = (js_round(width as f64 * 9.0 / 16.0) as i64).max(2);
    let margin = js_round(20.0 * (output_w as f64 / f64::from(OUTPUT_W))) as i64;
    let (mut x, mut y) = (margin, margin);
    match pip.position.as_deref() {
        Some("top-right") => {
            x = output_w - width - margin;
            y = margin;
        }
        Some("bottom-left") => {
            x = margin;
            y = output_h - height - margin;
        }
        Some("bottom-right") => {
            x = output_w - width - margin;
            y = output_h - height - margin;
        }
        _ => {}
    }
    PipRect {
        x: x.max(0),
        y: y.max(0),
        width,
        height,
    }
}

fn fmt_signed(value: f64) -> String {
    let rounded = js_round(value) as i64;
    if rounded >= 0 {
        format!("+{rounded}")
    } else {
        format!("{rounded}")
    }
}

fn parse_hex_rgb(hex: &str, fallback: (u8, u8, u8)) -> (u8, u8, u8) {
    let clean = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if clean.len() != 6 || !clean.bytes().all(|b| b.is_ascii_hexdigit()) {
        return fallback;
    }
    let Ok(r) = u8::from_str_radix(&clean[0..2], 16) else {
        return fallback;
    };
    let Ok(g) = u8::from_str_radix(&clean[2..4], 16) else {
        return fallback;
    };
    let Ok(b) = u8::from_str_radix(&clean[4..6], 16) else {
        return fallback;
    };
    (r, g, b)
}

fn build_color_filter_tail(color: NormalizedClipColor) -> String {
    let mut tail = String::new();
    if has_clip_color_eq(color) {
        tail.push_str(&format!(
            ",eq=brightness={:.3}:contrast={:.3}:saturation={:.3}",
            color.brightness, color.contrast, color.saturation
        ));
    }
    if color.vignette > 0.001 {
        let angle = (color.vignette * 1.15).clamp(0.05, 1.35);
        tail.push_str(&format!(",vignette=angle={angle:.3}:eval=init"));
    }
    tail
}

fn append_gradient_background(
    filters: &mut Vec<String>,
    i: usize,
    bg: &ResolvedBackground,
    output_w: i64,
    output_h: i64,
    output_fps: u32,
    duration: f64,
) {
    let gw: i64 = 36;
    let gh: i64 = 64;
    let (r1, g1, b1) = parse_hex_rgb(&bg.gradient_from, (15, 23, 42));
    let (r2, g2, b2) = parse_hex_rgb(&bg.gradient_to, (30, 41, 59));
    let theta = bg.gradient_angle.to_radians();
    let sin_t = theta.sin();
    let cos_t = theta.cos();
    let half_len = (gw as f64 / 2.0) * sin_t.abs() + (gh as f64 / 2.0) * cos_t.abs();
    let denom = (2.0 * half_len).max(1e-6);
    let kx = sin_t / denom;
    let ky = -cos_t / denom;
    let cx = gw as f64 / 2.0;
    let cy = gh as f64 / 2.0;
    let p_expr = format!("clip(0.5+(X-{cx:.1})*({kx:.6})+(Y-{cy:.1})*({ky:.6}),0,1)");
    let dr = i32::from(r2) - i32::from(r1);
    let dg = i32::from(g2) - i32::from(g1);
    let db = i32::from(b2) - i32::from(b1);
    filters.push(format!(
        "color=c=black:s={gw}x{gh}:r=1:d=1,format=rgb24,geq=r='{r1}+({dr})*{p_expr}':g='{g1}+({dg})*{p_expr}':b='{b1}+({db})*{p_expr}',scale={output_w}:{output_h}:flags=bilinear,tpad=stop_mode=clone:stop_duration={duration:.3},fps={output_fps},trim=duration={duration:.3},setpts=PTS-STARTPTS,setsar=1[bg{i}]"
    ));
}

#[allow(clippy::too_many_arguments)]
fn append_cover_branch(
    filters: &mut Vec<String>,
    i: usize,
    ctx: &ClipGraphContext,
    clip: &ClipExport,
    input_label: &str,
    output_label: &str,
    duration: f64,
    with_transform: bool,
) {
    let output_w = ctx.output_w_dyn;
    let output_h = ctx.output_h_dyn;
    let color_tail = build_color_filter_tail(normalize_clip_color(clip.color.as_ref()));
    let transform = normalize_transform(clip.transform.as_ref());
    let has_custom_transform = with_transform
        && (transform.x.abs() >= 0.5
            || transform.y.abs() >= 0.5
            || (transform.scale - 1.0).abs() >= 0.001);

    if has_custom_transform {
        let target_w = ((js_round((output_w as f64 * transform.scale) / 2.0) * 2.0) as i64).max(2);
        let target_h = ((js_round((output_h as f64 * transform.scale) / 2.0) * 2.0) as i64).max(2);
        let x_expr = format!("(W-w)/2{}", fmt_signed(transform.x * ctx.scale_factor));
        let y_expr = format!("(H-h)/2{}", fmt_signed(transform.y * ctx.scale_factor));
        filters.push(format!(
            "[{input_label}]scale={target_w}:{target_h}:force_original_aspect_ratio=increase:flags=lanczos,setsar=1[m{i}cov]"
        ));
        filters.push(format!(
            "color=c=black:s={output_w}x{output_h}:r={}:d={duration:.3}[bg{i}cov]",
            ctx.output_fps
        ));
        filters.push(format!(
            "[bg{i}cov][m{i}cov]overlay=x={x_expr}:y={y_expr}:format=auto{color_tail},setsar=1[{output_label}]"
        ));
    } else {
        filters.push(format!(
            "[{input_label}]scale={output_w}:{output_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={output_w}:{output_h}{color_tail},setsar=1[{output_label}]"
        ));
    }
}

#[allow(clippy::too_many_arguments)]
fn append_card_branch(
    filters: &mut Vec<String>,
    i: usize,
    ctx: &ClipGraphContext,
    clip: &ClipExport,
    crop_active: bool,
    card_input: &str,
    card_output: &str,
    card_duration: f64,
) {
    let transform = normalize_transform(clip.transform.as_ref());
    let color_tail = build_color_filter_tail(normalize_clip_color(clip.color.as_ref()));
    let output_w = ctx.output_w_dyn;
    let output_h = ctx.output_h_dyn;
    let scale_factor = ctx.scale_factor;
    let main_w = ((js_round((output_w as f64 * transform.scale) / 2.0) * 2.0) as i64).max(2);
    let fb = if ctx.show_frame_border {
        (js_round(3.0 * scale_factor) as i64).max(1)
    } else {
        0
    };
    let x_expr = format!("(W-w)/2{}", fmt_signed(transform.x * scale_factor));
    let y_expr = if crop_active {
        format!(
            "{}+max(0,({}-h+{})/2){}",
            ctx.main_y_dyn - fb,
            ctx.main_slot_h_dyn,
            fb * 2,
            fmt_signed(transform.y * scale_factor)
        )
    } else {
        format!(
            "{}{}",
            ctx.main_y_dyn - fb,
            fmt_signed(transform.y * scale_factor)
        )
    };
    let main_filter_tail = if fb > 0 {
        format!(
            "{color_tail},format=rgba,pad=iw+{}:ih+{}:{}:{}:color={},setsar=1",
            fb * 2,
            fb * 2,
            fb,
            fb,
            ctx.frame_border_color
        )
    } else {
        format!("{color_tail},setsar=1")
    };

    match ctx.background.mode {
        BackgroundMode::Blur | BackgroundMode::Cover => {
            filters.push(format!("[{card_input}]split=2[m{i}][bgr{i}]"));
            filters.push(format!(
                "[m{i}]scale={main_w}:-2:flags=lanczos{main_filter_tail}[m{i}f]"
            ));
            if ctx.blur_sigma > 0.0 {
                let bg_w = (js_round(output_w as f64 / 4.0) as i64).max(2);
                let bg_h = (js_round(output_h as f64 / 4.0) as i64).max(2);
                let bg_sigma = ctx.blur_sigma * (bg_w as f64 / f64::from(OUTPUT_W));
                filters.push(format!(
                    "[bgr{i}]scale={bg_w}:{bg_h}:force_original_aspect_ratio=increase:flags=bilinear,crop={bg_w}:{bg_h},gblur=sigma={bg_sigma:.2},eq=brightness={BG_BRIGHTNESS}:saturation={BG_SATURATION},scale={output_w}:{output_h}:flags=bilinear[bg{i}]"
                ));
            } else {
                filters.push(format!(
                    "[bgr{i}]scale={output_w}:{output_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={output_w}:{output_h},eq=brightness={BG_BRIGHTNESS}:saturation={BG_SATURATION},setsar=1[bg{i}]"
                ));
            }
        }
        BackgroundMode::Solid => {
            filters.push(format!(
                "[{card_input}]scale={main_w}:-2:flags=lanczos{main_filter_tail}[m{i}f]"
            ));
            let bg_hex = color_to_hex(Some(ctx.background.color.as_str()), "0x000000");
            filters.push(format!(
                "color=c={bg_hex}:s={output_w}x{output_h}:r={}:d={card_duration:.3}[bg{i}]",
                ctx.output_fps
            ));
        }
        BackgroundMode::Gradient => {
            filters.push(format!(
                "[{card_input}]scale={main_w}:-2:flags=lanczos{main_filter_tail}[m{i}f]"
            ));
            append_gradient_background(
                filters,
                i,
                &ctx.background,
                output_w,
                output_h,
                ctx.output_fps,
                card_duration,
            );
        }
    }
    let y_overlay_opt = if crop_active {
        format!("'{y_expr}'")
    } else {
        y_expr
    };
    filters.push(format!(
        "[bg{i}][m{i}f]overlay=x={x_expr}:y={y_overlay_opt}:format=auto,setsar=1[{card_output}]"
    ));
}

#[allow(clippy::too_many_arguments)]
pub fn append_clip_video_audio(
    filters: &mut Vec<String>,
    ctx: &ClipGraphContext,
    clip: &ClipExport,
    i: usize,
    seek_offset: f64,
    pip_input_index: Option<usize>,
    rating_overlay_input_index: Option<usize>,
    normalized_gain_db: Option<f64>,
    capture_cache: bool,
) -> String {
    let output_fps = ctx.output_fps;
    let s = (clip.source_start.unwrap_or(0.0) - seek_offset).max(0.0);
    let e = (clip.source_end.unwrap_or(0.0) - seek_offset).max(0.0);
    let speed = clip.speed_value();
    let crop = normalize_crop(clip.crop.as_ref());
    let crop_active = has_crop(Some(&crop));

    let setpts = if speed != 1.0 {
        format!("(PTS-STARTPTS)/{speed}")
    } else {
        "PTS-STARTPTS".to_string()
    };
    let mut video_filter = format!("[{i}:v]trim=start={s:.3}:end={e:.3},setpts={setpts}");
    if crop_active {
        video_filter.push(',');
        video_filter.push_str(&build_ffmpeg_crop_filter(Some(&crop)));
    }
    video_filter.push_str(&format!(",format=yuv420p,setsar=1[s{i}raw]"));
    filters.push(video_filter);

    let clip_dur = clip.source_duration();
    let exact_dur = clip_dur.max(1.0 / f64::from(output_fps));
    let audio = clip.audio.unwrap_or_default();
    let mut audio_filter = if clip.has_audio == Some(false) || audio.mute {
        format!(
            "anullsrc=channel_layout=stereo:sample_rate={AUDIO_RATE},atrim=duration={exact_dur:.3},asetpts=PTS-STARTPTS"
        )
    } else {
        let mut chain = format!(
            "[{i}:a]atrim=start={s:.3}:end={e:.3},asetpts=PTS-STARTPTS,aresample={AUDIO_RATE}"
        );
        if speed != 1.0 {
            let chain_parts = atempo_chain(speed);
            if !chain_parts.is_empty() {
                chain.push(',');
                chain.push_str(&chain_parts.join(","));
            }
        }
        if audio.normalize {
            if let Some(gain_db) = normalized_gain_db {
                if gain_db.is_finite() && gain_db.abs() > 0.01 {
                    chain.push_str(&format!(",volume={gain_db:.3}dB"));
                }
            }
        }
        let safe_volume = match audio.volume {
            Some(value) if value.is_finite() => value.clamp(0.0, 2.0),
            _ => 1.0,
        };
        if safe_volume != 1.0 {
            chain.push_str(&format!(",volume={safe_volume}"));
        }
        let fade_in = audio.fade_in.unwrap_or(0.0);
        if fade_in > 0.0 {
            let safe_fade_in = fade_in.min(clip_dur / 2.0);
            chain.push_str(&format!(",afade=t=in:st=0:d={safe_fade_in:.3}"));
        }
        let fade_out = audio.fade_out.unwrap_or(0.0);
        if fade_out > 0.0 {
            let safe_fade_out = fade_out.min(clip_dur / 2.0);
            let fade_start = (clip_dur - safe_fade_out).max(0.0);
            chain.push_str(&format!(
                ",afade=t=out:st={fade_start:.3}:d={safe_fade_out:.3}"
            ));
        }
        // Align audio length exactly to clip video duration so concat never stalls the last frame.
        chain.push_str(&format!(
            ",apad,atrim=duration={exact_dur:.3},asetpts=PTS-STARTPTS"
        ));
        chain
    };
    let audio_out_label = if capture_cache {
        format!("a{i}raw")
    } else {
        format!("a{i}")
    };
    audio_filter.push_str(&format!(
        ",aformat=sample_fmts=fltp:sample_rates={AUDIO_RATE}:channel_layouts=stereo[{audio_out_label}]"
    ));
    filters.push(audio_filter);
    if capture_cache {
        filters.push(format!("[a{i}raw]asplit=2[a{i}][a{i}cache]"));
    }

    let is_cover = clip.video_layout.as_deref() == Some("cover")
        || ctx.background.mode == BackgroundMode::Cover;
    let intro_duration = if is_cover {
        clip_dur
    } else {
        match clip.intro_end {
            Some(intro_end) if intro_end.is_finite() => {
                ((intro_end - clip.source_start.unwrap_or(0.0)) / speed)
                    .clamp(0.0, clip_dur.max(0.0))
            }
            _ => 0.0,
        }
    };

    if is_cover || intro_duration >= clip_dur - 0.02 {
        append_cover_branch(
            filters,
            i,
            ctx,
            clip,
            &format!("s{i}raw"),
            &format!("c{i}base"),
            exact_dur,
            ctx.background.mode == BackgroundMode::Cover,
        );
    } else if intro_duration > 0.0 {
        filters.push(format!("[s{i}raw]split=2[s{i}introRaw][s{i}cardRaw]"));
        filters.push(format!(
            "[s{i}introRaw]trim=start=0:end={intro_duration:.3},setpts=PTS-STARTPTS[s{i}introTrim]"
        ));
        append_cover_branch(
            filters,
            i,
            ctx,
            clip,
            &format!("s{i}introTrim"),
            &format!("intro{i}raw"),
            intro_duration.max(0.02),
            false,
        );
        filters.push(format!("[intro{i}raw]settb=AVTB,setsar=1[intro{i}]"));
        filters.push(format!(
            "[s{i}cardRaw]trim=start={intro_duration:.3},setpts=PTS-STARTPTS[s{i}cardTrim]"
        ));
        append_card_branch(
            filters,
            i,
            ctx,
            clip,
            crop_active,
            &format!("s{i}cardTrim"),
            &format!("c{i}cardRaw"),
            (exact_dur - intro_duration).max(0.02),
        );
        filters.push(format!("[c{i}cardRaw]settb=AVTB,setsar=1[c{i}card]"));
        filters.push(format!(
            "[intro{i}][c{i}card]concat=n=2:v=1:a=0,setsar=1[c{i}base]"
        ));
    } else {
        append_card_branch(
            filters,
            i,
            ctx,
            clip,
            crop_active,
            &format!("s{i}raw"),
            &format!("c{i}base"),
            exact_dur,
        );
    }

    let video_pre_label = if capture_cache {
        format!("c{i}pre_raw")
    } else {
        format!("c{i}pre")
    };
    filters.push(format!(
        "[c{i}base]fps={output_fps},trim=duration={exact_dur:.3},setpts=PTS-STARTPTS,format=yuv420p,setsar=1[{video_pre_label}]"
    ));
    if capture_cache {
        filters.push(format!("[c{i}pre_raw]split=2[c{i}pre][c{i}cache]"));
    }

    append_clip_overlays(
        filters,
        ctx,
        clip,
        i,
        format!("c{i}pre"),
        pip_input_index,
        rating_overlay_input_index,
    )
}

pub fn append_cached_clip_video_audio(
    filters: &mut Vec<String>,
    ctx: &ClipGraphContext,
    clip: &ClipExport,
    i: usize,
    pip_input_index: Option<usize>,
    rating_overlay_input_index: Option<usize>,
) -> String {
    let exact_dur = clip.source_duration().max(1.0 / f64::from(ctx.output_fps));
    filters.push(format!(
        "[{i}:v]trim=duration={exact_dur:.3},setpts=PTS-STARTPTS,format=yuv420p,setsar=1[c{i}pre]"
    ));
    filters.push(format!(
        "[{i}:a]atrim=duration={exact_dur:.3},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates={AUDIO_RATE}:channel_layouts=stereo[a{i}]"
    ));
    append_clip_overlays(
        filters,
        ctx,
        clip,
        i,
        format!("c{i}pre"),
        pip_input_index,
        rating_overlay_input_index,
    )
}

fn append_clip_overlays(
    filters: &mut Vec<String>,
    ctx: &ClipGraphContext,
    clip: &ClipExport,
    i: usize,
    mut composed_label: String,
    pip_input_index: Option<usize>,
    rating_overlay_input_index: Option<usize>,
) -> String {
    let output_w = ctx.output_w_dyn;
    let output_h = ctx.output_h_dyn;
    let output_fps = ctx.output_fps;
    let scale_factor = ctx.scale_factor;
    let speed = clip.speed_value();
    let clip_dur = clip.source_duration();

    if let (Some(pip), Some(pip_idx)) = (&clip.pip, pip_input_index) {
        if pip.enabled {
            let rect = get_pip_rect(pip, output_w, output_h);
            let opacity = match pip.opacity {
                Some(value) if value.is_finite() => value.clamp(0.05, 1.0),
                _ => 1.0,
            };
            let bw = if pip.border {
                (js_round(clamp_finite(pip.border_width, 1.0, 40.0, 4.0) * scale_factor) as i64)
                    .max(1)
            } else {
                0
            };
            let tot_w = rect.width + bw * 2;
            let tot_h = rect.height + bw * 2;
            let br = (tot_w.min(tot_h) / 2).min(js_round(
                clamp_finite(pip.border_radius, 0.0, 100.0, 0.0) * scale_factor,
            ) as i64);
            let pip_setpts = if speed != 1.0 {
                format!("(PTS-STARTPTS)/{speed}")
            } else {
                "PTS-STARTPTS".to_string()
            };
            let rect_w = rect.width;
            let rect_h = rect.height;
            let mut pip_chain = format!(
                "[{pip_idx}:v]setpts={pip_setpts},fps={output_fps},scale={rect_w}:{rect_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={rect_w}:{rect_h},format=rgba"
            );
            if bw > 0 {
                pip_chain.push_str(&format!(",pad={tot_w}:{tot_h}:{bw}:{bw}:white"));
            }
            if br > 0 {
                filters.push(format!("{pip_chain}[pipbox{i}]"));
                let mask_expr = format!(
                    "255*clip({br}+0.5-hypot(max(0,max({br}-X,X-(W-1-{br}))),max(0,max({br}-Y,Y-(H-1-{br})))),0,1)"
                );
                filters.push(format!(
                    "color=c=black:s={tot_w}x{tot_h}:r=1:d=1,format=gray,geq=lum='{mask_expr}'[pipmask{i}]"
                ));
                let mut merged_chain =
                    format!("[pipbox{i}][pipmask{i}]alphamerge=eof_action=repeat");
                if opacity < 0.999 {
                    merged_chain.push_str(&format!(",colorchannelmixer=aa={opacity:.3}"));
                }
                filters.push(format!("{merged_chain}[pip{i}]"));
            } else {
                if opacity < 0.999 {
                    pip_chain.push_str(&format!(",colorchannelmixer=aa={opacity:.3}"));
                }
                filters.push(format!("{pip_chain}[pip{i}]"));
            }
            let ox = (rect.x - bw).clamp(0, (output_w - tot_w).max(0));
            let oy = (rect.y - bw).clamp(0, (output_h - tot_h).max(0));
            filters.push(format!(
                "[{composed_label}][pip{i}]overlay=x={ox}:y={oy}:format=auto:eof_action=repeat,setsar=1[c{i}pip]"
            ));
            composed_label = format!("c{i}pip");
        }
    }

    if ctx.scrim_top > 0.0 || ctx.scrim_bottom > 0.0 {
        let top_h = (js_round(output_h as f64 * 0.26) as i64).max(1);
        let bot_h = (js_round(output_h as f64 * 0.32) as i64).max(1);
        let bot_start = output_h - bot_h;
        let top_alpha = js_round(ctx.scrim_top * 255.0) as i64;
        let bot_alpha = js_round(ctx.scrim_bottom * 255.0) as i64;
        let scrim_expr = format!(
            "clip(if(lt(Y,{top_h}),{top_alpha}*(1-Y/{top_h}),0)+if(gt(Y,{bot_start}),{bot_alpha}*((Y-{bot_start})/{bot_h}),0),0,255)"
        );
        filters.push(format!(
            "color=c=black:s=2x{output_h}:r=1:d=1,format=rgba,geq=r=0:g=0:b=0:a='{scrim_expr}',scale={output_w}:{output_h}:flags=fast_bilinear[scrim{i}]"
        ));
        filters.push(format!(
            "[{composed_label}][scrim{i}]overlay=x=0:y=0:format=auto:eof_action=repeat,setsar=1[c{i}scr]"
        ));
        composed_label = format!("c{i}scr");
    }

    if ctx.show_progress_bar {
        let bar_h = (js_round(6.0 * scale_factor) as i64).max(2);
        let safe_clip_dur = clip_dur.max(0.05);
        filters.push(format!(
            "color=c={}@0.92:s={output_w}x{bar_h}:r=1:d=1,format=rgba[pbar{i}]",
            ctx.progress_bar_color
        ));
        filters.push(format!(
            "[{composed_label}][pbar{i}]overlay=x='round(-W+W*min(1,t/{safe_clip_dur:.3}))':y=0:format=auto:eof_action=repeat,setsar=1[c{i}pb]"
        ));
        composed_label = format!("c{i}pb");
    }

    if let Some(rating_idx) = rating_overlay_input_index {
        if output_w == i64::from(OUTPUT_W) && output_h == i64::from(crate::constants::OUTPUT_H) {
            filters.push(format!("[{rating_idx}:v]format=rgba[rating{i}]"));
        } else {
            filters.push(format!(
                "[{rating_idx}:v]scale={output_w}:{output_h}:flags=lanczos,format=rgba[rating{i}]"
            ));
        }
        filters.push(format!(
            "[{composed_label}][rating{i}]overlay=x=0:y=0:format=auto:eof_action=repeat,setsar=1[c{i}ov]"
        ));
        composed_label = format!("c{i}ov");
    }

    composed_label
}
