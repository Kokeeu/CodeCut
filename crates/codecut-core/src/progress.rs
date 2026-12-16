pub fn parse_timestamp(value: &str) -> f64 {
    let parts: Vec<&str> = value.split(':').collect();
    if parts.len() != 3 {
        return 0.0;
    }
    let hours: f64 = parts[0].parse().unwrap_or(0.0);
    let minutes: f64 = parts[1].parse().unwrap_or(0.0);
    let seconds: f64 = parts[2].parse().unwrap_or(0.0);
    hours * 3600.0 + minutes * 60.0 + seconds
}

fn parse_time_token(line: &str) -> Option<f64> {
    let start = line.find("time=")? + "time=".len();
    let rest = &line[start..];
    let rest = rest.trim_start();
    let token_end = rest
        .find(|c: char| !(c.is_ascii_digit() || c == ':' || c == '.'))
        .unwrap_or(rest.len());
    let token = &rest[..token_end];
    let parts: Vec<&str> = token.split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let seconds_ok = match parts[2].split_once('.') {
        Some((int_part, frac_part)) => {
            !int_part.is_empty()
                && int_part.chars().all(|c| c.is_ascii_digit())
                && !frac_part.is_empty()
                && frac_part.chars().all(|c| c.is_ascii_digit())
        }
        None => {
            !parts[2].is_empty() && parts[2].chars().all(|c| c.is_ascii_digit())
        }
    };
    let head_ok = parts[..2]
        .iter()
        .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()));
    if !head_ok || !seconds_ok {
        return None;
    }
    Some(parse_timestamp(token))
}

fn parse_frame_token(line: &str) -> Option<f64> {
    let start = line.find("frame=")? + "frame=".len();
    let rest = line[start..].trim_start();
    let token_end = rest
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(rest.len());
    if token_end == 0 {
        return None;
    }
    rest[..token_end].parse::<f64>().ok()
}

pub fn parse_ffmpeg_progress(
    line: &str,
    total_duration: f64,
    total_frames: i64,
) -> Option<f64> {
    let time_match = parse_time_token(line);
    let frame_match = parse_frame_token(line);
    if time_match.is_none() && frame_match.is_none() {
        return None;
    }
    let time_progress = match (time_match, total_duration > 0.0) {
        (Some(timestamp), true) => timestamp / total_duration,
        _ => 0.0,
    };
    let frame_progress = match (frame_match, total_frames > 0) {
        (Some(frame), true) => frame / total_frames as f64,
        _ => 0.0,
    };
    Some(time_progress.max(frame_progress))
}

#[derive(Debug, Clone)]
pub struct ProgressTracker {
    last: f64,
}

impl Default for ProgressTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl ProgressTracker {
    pub fn new() -> Self {
        Self { last: 0.005 }
    }

    pub fn current(&self) -> f64 {
        self.last
    }

    pub fn observe(&mut self, progress: f64) -> f64 {
        self.last = self.last.max(progress.min(1.0));
        self.last
    }

    pub fn feed_line(
        &mut self,
        line: &str,
        total_duration: f64,
        total_frames: i64,
    ) -> Option<f64> {
        let progress = parse_ffmpeg_progress(line, total_duration, total_frames)?;
        Some(self.observe(progress))
    }
}

pub fn parse_youtube_progress_line(line: &str) -> Option<f64> {
    let start = line.find("CODECUT_PROGRESS:")? + "CODECUT_PROGRESS:".len();
    let rest = line[start..].trim_start();
    let token_end = rest
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(rest.len());
    if token_end == 0 || !rest[token_end..].starts_with('%') {
        return None;
    }
    let value: f64 = rest[..token_end].parse().ok()?;
    if !value.is_finite() {
        return None;
    }
    Some((value / 100.0).clamp(0.0, 1.0))
}

pub fn parse_tagged_json(line: &str, tag: &str) -> Option<serde_json::Value> {
    let prefix = format!("{tag}:");
    let index = line.find(&prefix)?;
    serde_json::from_str(&line[index + prefix.len()..]).ok()
}
