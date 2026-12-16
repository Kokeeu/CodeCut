#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RangeResolution {
    Full,
    Partial { start: u64, end: u64 },
    Unsatisfiable,
}

pub fn resolve_range(header: Option<&str>, len: u64) -> RangeResolution {
    let Some(header) = header else {
        return RangeResolution::Full;
    };
    let Some(spec) = header.trim().strip_prefix("bytes=") else {
        return RangeResolution::Unsatisfiable;
    };
    if spec.contains(',') {
        return RangeResolution::Unsatisfiable;
    }
    let Some((start_text, end_text)) = spec.split_once('-') else {
        return RangeResolution::Unsatisfiable;
    };
    let start_text = start_text.trim();
    let end_text = end_text.trim();
    if len == 0 {
        return RangeResolution::Unsatisfiable;
    }
    if start_text.is_empty() {
        let Ok(suffix) = end_text.parse::<u64>() else {
            return RangeResolution::Unsatisfiable;
        };
        if suffix == 0 {
            return RangeResolution::Unsatisfiable;
        }
        let start = len.saturating_sub(suffix);
        return RangeResolution::Partial {
            start,
            end: len - 1,
        };
    }
    let Ok(start) = start_text.parse::<u64>() else {
        return RangeResolution::Unsatisfiable;
    };
    if start >= len {
        return RangeResolution::Unsatisfiable;
    }
    if end_text.is_empty() {
        return RangeResolution::Partial {
            start,
            end: len - 1,
        };
    }
    let Ok(requested_end) = end_text.parse::<u64>() else {
        return RangeResolution::Unsatisfiable;
    };
    if requested_end < start {
        return RangeResolution::Unsatisfiable;
    }
    RangeResolution::Partial {
        start,
        end: requested_end.min(len - 1),
    }
}

pub fn range_len(resolution: &RangeResolution, full_len: u64) -> u64 {
    match resolution {
        RangeResolution::Full => full_len,
        RangeResolution::Partial { start, end } => end.saturating_sub(*start).saturating_add(1),
        RangeResolution::Unsatisfiable => 0,
    }
}

pub fn mime_for_path(path: &std::path::Path) -> &'static str {
    let extension = path
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .map(str::to_ascii_lowercase);
    match extension.as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mkv") => "video/x-matroska",
        Some("avi") => "video/x-msvideo",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("ogg") => "audio/ogg",
        Some("flac") => "audio/flac",
        Some("opus") => "audio/opus",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}
