use std::collections::BTreeMap;

use crate::model::clip::ClipExport;
use crate::model::transition::{resolve_all_xfades, TransitionSpec};

pub fn append_transition_graph(
    filters: &mut Vec<String>,
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    clip_durations: &[f64],
    output_fps: u32,
) {
    if clips.len() == 1 {
        filters.push("[c0]null[vc]".to_string());
        filters.push("[a0]anull[ac]".to_string());
        return;
    }

    let links = resolve_all_xfades(clips, transitions, clip_durations);

    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut current_group: Vec<usize> = vec![0];
    for (i, link) in links.iter().enumerate() {
        if link.transition_type.is_some() {
            groups.push(std::mem::take(&mut current_group));
            current_group = vec![i + 1];
        } else {
            current_group.push(i + 1);
        }
    }
    groups.push(current_group);

    let mut group_labels: Vec<(String, String)> = Vec::with_capacity(groups.len());
    for (g, indices) in groups.iter().enumerate() {
        if indices.len() == 1 {
            group_labels.push((
                format!("c{}", indices[0]),
                format!("a{}", indices[0]),
            ));
        } else {
            let v = format!("g{g}v");
            let a = format!("g{g}a");
            let inputs: String = indices
                .iter()
                .map(|idx| format!("[c{idx}][a{idx}]"))
                .collect::<Vec<_>>()
                .join("");
            filters.push(format!(
                "{inputs}concat=n={}:v=1:a=1[{v}][{a}]",
                indices.len()
            ));
            group_labels.push((v, a));
        }
    }

    let mut cur_v = group_labels[0].0.clone();
    let mut cur_a = group_labels[0].1.clone();
    let mut cum_duration = 0.0f64;

    for g in 0..groups.len().saturating_sub(1) {
        let indices = &groups[g];
        let link = &links[indices[indices.len() - 1]];
        let group_duration: f64 = indices
            .iter()
            .map(|idx| clip_durations.get(*idx).copied().unwrap_or(0.0))
            .sum();
        let next_v = group_labels[g + 1].0.clone();
        let next_a = group_labels[g + 1].1.clone();
        let is_last = g == groups.len() - 2;
        let v_label = if is_last {
            "vc".to_string()
        } else {
            format!("gv{g}")
        };
        let a_label = if is_last {
            "ac".to_string()
        } else {
            format!("ga{g}")
        };
        let dur = link.duration;
        let offset = (cum_duration + group_duration - dur).max(0.0);
        let xf_a = format!("xf{g}a");
        let xf_b = format!("xf{g}b");
        filters.push(format!(
            "[{cur_v}]settb=AVTB,fps={output_fps},format=yuv420p,setsar=1[{xf_a}]"
        ));
        filters.push(format!(
            "[{next_v}]settb=AVTB,fps={output_fps},format=yuv420p,setsar=1[{xf_b}]"
        ));
        if let Some(transition_type) = link.transition_type {
            filters.push(format!(
                "[{xf_a}][{xf_b}]xfade=transition={}:duration={dur:.3}:offset={offset:.3}[{v_label}]",
                transition_type.ffmpeg_name()
            ));
        }
        filters.push(format!(
            "[{cur_a}][{next_a}]acrossfade=d={dur:.3}:c1=tri:c2=tri[{a_label}]"
        ));
        cur_v = v_label;
        cur_a = a_label;
        cum_duration += group_duration - dur;
    }

    if groups.len() == 1 {
        filters.push(format!("[{cur_v}]null[vc]"));
        filters.push(format!("[{cur_a}]anull[ac]"));
    }
}
