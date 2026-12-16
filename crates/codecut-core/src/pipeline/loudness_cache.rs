//! Medición y caché persistente en disco para normalización `loudnorm`.
//!
//! Construye los argumentos compartidos de medición (`-f null -`) y cachea
//! el ajuste `gain_db` en `temp_root/loudness-cache/` por huella de archivo y rango.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::constants::{LOUDNORM_TARGET_LRA, LOUDNORM_TARGET_LUFS, LOUDNORM_TARGET_TP};
use crate::error::CoreError;
use crate::model::speed::atempo_chain;
use crate::pipeline::clip_cache::sha256_hex;
use crate::temp::strip_windows_verbatim_prefix;
use crate::traits::LoudnessMeasurement;

const LOUDNESS_CACHE_DIR_NAME: &str = "loudness-cache";
const LOUDNESS_CACHE_VERSION: &str = "loudnorm-v1";
const MIN_GAIN_DB: f64 = -24.0;
const MAX_GAIN_DB: f64 = 24.0;
const SILENCE_THRESHOLD_LUFS: f64 = -70.0;

pub fn build_loudness_ffmpeg_args(
    path: &Path,
    source_start: f64,
    source_end: f64,
    speed: f64,
) -> Vec<String> {
    let mut args = vec![
        "-hide_banner".to_string(),
        "-nostats".to_string(),
        "-v".to_string(),
        "info".to_string(),
    ];
    let safe_start = if source_start.is_finite() {
        source_start.max(0.0)
    } else {
        0.0
    };
    let safe_end = if source_end.is_finite() {
        source_end.max(safe_start)
    } else {
        safe_start
    };
    let dur = safe_end - safe_start;
    if safe_start > 0.0 {
        args.push("-ss".to_string());
        args.push(format!("{safe_start:.3}"));
    }
    if dur > 0.0 {
        args.push("-t".to_string());
        args.push(format!("{dur:.3}"));
    }
    args.push("-i".to_string());
    args.push(path.to_string_lossy().into_owned());
    args.push("-vn".to_string());

    let mut chain_parts: Vec<String> = Vec::new();
    let safe_speed = if speed.is_finite() && speed > 0.0 {
        speed
    } else {
        1.0
    };
    if (safe_speed - 1.0).abs() > 0.001 {
        chain_parts.extend(atempo_chain(safe_speed));
    }
    chain_parts.push(format!(
        "loudnorm=I={LOUDNORM_TARGET_LUFS}:TP={LOUDNORM_TARGET_TP}:LRA={LOUDNORM_TARGET_LRA}:print_format=json"
    ));

    args.push("-af".to_string());
    args.push(chain_parts.join(","));
    args.push("-f".to_string());
    args.push("null".to_string());
    args.push("-".to_string());
    args
}

fn parse_loudnorm_number(value: Option<&serde_json::Value>) -> f64 {
    match value {
        Some(serde_json::Value::Number(num)) => num.as_f64().unwrap_or(f64::NAN),
        Some(serde_json::Value::String(text)) => {
            let trimmed = text.trim();
            if trimmed.eq_ignore_ascii_case("-inf") {
                f64::NEG_INFINITY
            } else {
                trimmed.parse::<f64>().unwrap_or(f64::NAN)
            }
        }
        _ => f64::NAN,
    }
}

pub fn parse_loudnorm_stderr(stderr: &str) -> Option<LoudnessMeasurement> {
    let key_pos = stderr.rfind("\"input_i\"")?;
    let json_start = stderr[..key_pos].rfind('{')?;
    let tail = &stderr[json_start..];
    let json_end_rel = tail.find('}')?;
    let block = &tail[..=json_end_rel];
    let parsed: serde_json::Value = serde_json::from_str(block).ok()?;

    let input_i = parse_loudnorm_number(parsed.get("input_i"));
    let input_tp = parse_loudnorm_number(parsed.get("input_tp"));
    let input_lra = parse_loudnorm_number(parsed.get("input_lra"));

    let safe_tp = if input_tp.is_finite() {
        input_tp
    } else {
        -99.0
    };
    let safe_lra = if input_lra.is_finite() {
        input_lra
    } else {
        0.0
    };

    let gain_db = if !input_i.is_finite() || input_i <= SILENCE_THRESHOLD_LUFS {
        0.0
    } else {
        let raw_gain = (LOUDNORM_TARGET_LUFS - input_i).clamp(MIN_GAIN_DB, MAX_GAIN_DB);
        if input_tp.is_finite() {
            raw_gain
                .min(LOUDNORM_TARGET_TP - input_tp)
                .clamp(MIN_GAIN_DB, MAX_GAIN_DB)
        } else {
            raw_gain
        }
    };

    Some(LoudnessMeasurement {
        input_i: if input_i.is_finite() {
            input_i
        } else {
            SILENCE_THRESHOLD_LUFS
        },
        input_tp: safe_tp,
        input_lra: safe_lra,
        gain_db,
    })
}

pub fn compute_loudness_cache_key(
    source_path: &Path,
    source_start: f64,
    source_end: f64,
    speed: f64,
) -> Option<String> {
    let metadata = fs::metadata(source_path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let canonical = fs::canonicalize(source_path)
        .map(|p| strip_windows_verbatim_prefix(&p))
        .unwrap_or_else(|_| source_path.to_path_buf());
    let mtime_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let safe_start = source_start.max(0.0);
    let safe_end = source_end.max(safe_start);
    let safe_speed = if speed.is_finite() && speed > 0.0 {
        speed
    } else {
        1.0
    };
    let payload = format!(
        "{LOUDNESS_CACHE_VERSION}\0{}\0{}\0{mtime_ms}\0{safe_start:.6}:{safe_end:.6}:{safe_speed:.6}",
        canonical.to_string_lossy(),
        metadata.len()
    );
    Some(sha256_hex(payload.as_bytes()))
}

fn is_valid_hash(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

pub struct LoudnessDiskCache {
    root: PathBuf,
}

impl LoudnessDiskCache {
    pub fn new(temp_root: &Path) -> Result<Self, CoreError> {
        fs::create_dir_all(temp_root)?;
        let canonical_temp_root = strip_windows_verbatim_prefix(&fs::canonicalize(temp_root)?);
        let raw_root = canonical_temp_root.join(LOUDNESS_CACHE_DIR_NAME);
        fs::create_dir_all(&raw_root)?;
        let canonical_root = strip_windows_verbatim_prefix(&fs::canonicalize(&raw_root)?);
        if !canonical_root.starts_with(&canonical_temp_root)
            || canonical_root == canonical_temp_root
        {
            return Err(CoreError::internal(
                "Resolved loudness cache directory escapes temp root.",
            ));
        }
        Ok(Self {
            root: canonical_root,
        })
    }

    fn entry_path(&self, key: &str) -> Option<PathBuf> {
        if !is_valid_hash(key) {
            return None;
        }
        let target = self.root.join(format!("{key}.json"));
        if target.starts_with(&self.root) && target != self.root {
            Some(target)
        } else {
            None
        }
    }

    pub fn get(&self, key: &str) -> Option<LoudnessMeasurement> {
        let path = self.entry_path(key)?;
        let raw = fs::read_to_string(path).ok()?;
        let parsed: LoudnessMeasurement = serde_json::from_str(&raw).ok()?;
        if parsed.gain_db.is_finite() {
            Some(parsed)
        } else {
            None
        }
    }

    pub fn put(&self, key: &str, value: LoudnessMeasurement) {
        let Some(target) = self.entry_path(key) else {
            return;
        };
        let Ok(json) = serde_json::to_string(&value) else {
            return;
        };
        let tmp_name = format!("{key}.tmp.{}", uuid::Uuid::new_v4());
        let tmp_path = self.root.join(tmp_name);
        if fs::write(&tmp_path, json.as_bytes()).is_ok() {
            if fs::rename(&tmp_path, &target).is_err() {
                let _ = fs::remove_file(&tmp_path);
            }
        } else {
            let _ = fs::remove_file(&tmp_path);
        }
    }
}
