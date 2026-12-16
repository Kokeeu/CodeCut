//! Caché en disco de clips base pre-renderizados (`[c{i}pre]` + `[a{i}]`) por hash SHA-256.
//!
//! Acelera re-exportaciones cuando solo cambian textos, badges, karaoke, transiciones,
//! degradados, barra de progreso, PIP o rating. Vive confinada dentro de
//! `temp_root/clip-cache/` y jamás toca `UserMediaPath` (Invariante #1).

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::CoreError;
use crate::model::clip::{normalize_clip_color, normalize_crop, normalize_transform, ClipExport};
use crate::model::export::{EncodingSettings, MetaExport};
use crate::pipeline::text_graph::color_to_hex;
use crate::temp::strip_windows_verbatim_prefix;

pub const CLIP_CACHE_DIR_NAME: &str = "clip-cache";
pub const DEFAULT_CLIP_CACHE_MAX_BYTES: u64 = 1024 * 1024 * 1024;
pub const MAX_NEW_CACHED_CLIPS_PER_EXPORT: usize = 4;
const CLIP_CACHE_SCHEMA_VERSION: &str = "clip-base-v3";

pub fn sha256_hex(input: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a_2f98,
        0x7137_4491,
        0xb5c0_fbcf,
        0xe9b5_dba5,
        0x3956_c25b,
        0x59f1_11f1,
        0x923f_82a4,
        0xab1c_5ed5,
        0xd807_aa98,
        0x1283_5b01,
        0x2431_85be,
        0x550c_7dc3,
        0x72be_5d74,
        0x80de_b1fe,
        0x9bdc_06a7,
        0xc19b_f174,
        0xe49b_69c1,
        0xefbe_4786,
        0x0fc1_9dc6,
        0x240c_a1cc,
        0x2de9_2c6f,
        0x4a74_84aa,
        0x5cb0_a9dc,
        0x76f9_88da,
        0x983e_5152,
        0xa831_c66d,
        0xb003_27c8,
        0xbf59_7fc7,
        0xc6e0_0bf3,
        0xd5a7_9147,
        0x06ca_6351,
        0x1429_2967,
        0x27b7_0a85,
        0x2e1b_2138,
        0x4d2c_6dfc,
        0x5338_0d13,
        0x650a_7354,
        0x766a_0abb,
        0x81c2_c92e,
        0x9272_2c85,
        0xa2bf_e8a1,
        0xa81a_664b,
        0xc24b_8b70,
        0xc76c_51a3,
        0xd192_e819,
        0xd699_0624,
        0xf40e_3585,
        0x106a_a070,
        0x19a4_c116,
        0x1e37_6c08,
        0x2748_774c,
        0x34b0_bcb5,
        0x391c_0cb3,
        0x4ed8_aa4a,
        0x5b9c_ca4f,
        0x682e_6ff3,
        0x748f_82ee,
        0x78a5_636f,
        0x84c8_7814,
        0x8cc7_0208,
        0x90be_fffa,
        0xa450_6ceb,
        0xbef9_a3f7,
        0xc671_78f2,
    ];
    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity((input.len() + 9).div_ceil(64) * 64);
    msg.extend_from_slice(input);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut state: [u32; 8] = [
        0x6a09_e667,
        0xbb67_ae85,
        0x3c6e_f372,
        0xa54f_f53a,
        0x510e_527f,
        0x9b05_688c,
        0x1f83_d9ab,
        0x5be0_cd19,
    ];
    for block in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (slot, word_bytes) in w.iter_mut().take(16).zip(block.chunks_exact(4)) {
            *slot =
                u32::from_be_bytes([word_bytes[0], word_bytes[1], word_bytes[2], word_bytes[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for (word, k_val) in w.iter().zip(K.iter()) {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(*k_val)
                .wrapping_add(*word);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }
    format!(
        "{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}",
        state[0], state[1], state[2], state[3], state[4], state[5], state[6], state[7]
    )
}

fn is_valid_hash(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn is_safe_nonce(nonce: &str) -> bool {
    !nonce.is_empty()
        && nonce.len() <= 64
        && nonce
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn is_tmp_cache_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(".tmp.mkv"))
}

fn is_committed_cache_file(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?;
    if name.ends_with(".tmp.mkv") {
        return None;
    }
    let stem = name.strip_suffix(".mkv")?;
    if is_valid_hash(stem) {
        Some(stem.to_string())
    } else {
        None
    }
}

pub fn compute_clip_base_hash(
    clip: &ClipExport,
    source_path: &Path,
    meta: &MetaExport,
    encoding: &EncodingSettings,
    normalized_gain_db: Option<f64>,
) -> Option<String> {
    let metadata = fs::metadata(source_path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let canonical_source = fs::canonicalize(source_path)
        .map(|path| strip_windows_verbatim_prefix(&path))
        .unwrap_or_else(|_| source_path.to_path_buf());
    let mtime_ms = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis())
        .unwrap_or(0);

    let crop = normalize_crop(clip.crop.as_ref());
    let transform = normalize_transform(clip.transform.as_ref());
    let color = normalize_clip_color(clip.color.as_ref());
    let background = meta.resolved_background();
    let audio = clip.audio.unwrap_or_default();
    let safe_volume = match audio.volume {
        Some(value) if value.is_finite() => value.clamp(0.0, 2.0),
        _ => 1.0,
    };
    let fade_in = audio
        .fade_in
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(0.0);
    let fade_out = audio
        .fade_out
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(0.0);
    let blur_sigma = match meta.blur {
        Some(value) if value.is_finite() && value != 0.0 => value.clamp(0.0, 200.0),
        _ => 0.0,
    };
    let frame_border_color = match meta.frame_border_color.as_deref() {
        Some(color) if !color.is_empty() => {
            format!("{}@0.6", color_to_hex(Some(color), "0xFFFFFF"))
        }
        _ => "white@0.28".to_string(),
    };
    let intro_end = clip
        .intro_end
        .filter(|value| value.is_finite())
        .map(|value| format!("{value:.6}"))
        .unwrap_or_default();
    let layout = clip.video_layout.as_deref().unwrap_or("");
    let source_start = clip.source_start.unwrap_or(0.0).max(0.0);
    let source_end = clip.source_end.unwrap_or(source_start).max(source_start);
    let speed = clip.speed_value();
    let has_audio = clip.has_audio.unwrap_or(true);

    let safe_gain_db = normalized_gain_db
        .filter(|value| value.is_finite())
        .unwrap_or(0.0);
    let payload = format!(
        "{CLIP_CACHE_SCHEMA_VERSION}\0{}\0{}\0{mtime_ms}\0{}x{}@{}\0{source_start:.6}:{source_end:.6}:{speed:.6}\0{:.6},{:.6},{:.6},{:.6}\0{:.6},{:.6},{:.6}\0{:.3},{:.3},{:.3},{:.3}\0{layout}\0{intro_end}\0{has_audio}:{}:{}:{safe_gain_db:.3}:{safe_volume:.6}:{fade_in:.6}:{fade_out:.6}\0{}:{blur_sigma:.6}:{}:{}:{}:{:.1}:{}:{frame_border_color}",
        canonical_source.to_string_lossy(),
        metadata.len(),
        encoding.width,
        encoding.height,
        encoding.fps.value(),
        crop.top,
        crop.bottom,
        crop.left,
        crop.right,
        transform.x,
        transform.y,
        transform.scale,
        color.brightness,
        color.contrast,
        color.saturation,
        color.vignette,
        audio.mute,
        audio.normalize,
        background.mode.key(),
        background.color,
        background.gradient_from,
        background.gradient_to,
        background.gradient_angle,
        meta.frame_border,
    );
    Some(sha256_hex(payload.as_bytes()))
}

#[derive(Debug, Clone)]
pub struct ClipBaseCache {
    root: PathBuf,
}

impl ClipBaseCache {
    pub fn new(temp_root: &Path) -> Result<Self, CoreError> {
        fs::create_dir_all(temp_root)?;
        let canonical_temp_root = strip_windows_verbatim_prefix(&fs::canonicalize(temp_root)?);
        let raw_cache_root = canonical_temp_root.join(CLIP_CACHE_DIR_NAME);
        fs::create_dir_all(&raw_cache_root)?;
        let canonical_cache = strip_windows_verbatim_prefix(&fs::canonicalize(&raw_cache_root)?);
        if !canonical_cache.starts_with(&canonical_temp_root)
            || canonical_cache == canonical_temp_root
        {
            return Err(CoreError::internal("Clip cache root escaped temp root."));
        }
        Ok(Self {
            root: canonical_cache,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn get(&self, hash: &str) -> Option<PathBuf> {
        if !is_valid_hash(hash) {
            return None;
        }
        let candidate = self.root.join(format!("{hash}.mkv"));
        let confined = self.confined_path(&candidate)?;
        let metadata = fs::metadata(&confined).ok()?;
        if metadata.is_file() && metadata.len() > 0 {
            Some(confined)
        } else {
            None
        }
    }

    pub fn stage_path(&self, hash: &str, nonce: &str) -> Result<PathBuf, CoreError> {
        if !is_valid_hash(hash) || !is_safe_nonce(nonce) {
            return Err(CoreError::validation("Invalid clip cache staging key."));
        }
        let candidate = self.root.join(format!("{hash}.{nonce}.tmp.mkv"));
        if !candidate.starts_with(&self.root) {
            return Err(CoreError::internal("Clip cache staging path escaped root."));
        }
        Ok(candidate)
    }

    pub fn commit(&self, staged_path: &Path, hash: &str) -> Result<PathBuf, CoreError> {
        if !is_valid_hash(hash) || !is_tmp_cache_file(staged_path) {
            return Err(CoreError::validation("Invalid clip cache commit target."));
        }
        let Some(confined_staged) = self.confined_path(staged_path) else {
            return Err(CoreError::internal(
                "Clip cache staged file escaped cache root.",
            ));
        };
        let staged_meta = fs::metadata(&confined_staged)?;
        if !staged_meta.is_file() || staged_meta.len() == 0 {
            let _ = fs::remove_file(&confined_staged);
            return Err(CoreError::internal("Clip cache staged file is empty."));
        }
        let target = self.root.join(format!("{hash}.mkv"));
        if let Some(existing) = self.confined_path(&target) {
            if fs::metadata(&existing)
                .map(|meta| meta.is_file() && meta.len() > 0)
                .unwrap_or(false)
            {
                let _ = fs::remove_file(&confined_staged);
                return Ok(existing);
            }
            let _ = fs::remove_file(&existing);
        }
        match fs::rename(&confined_staged, &target) {
            Ok(()) => self
                .confined_path(&target)
                .ok_or_else(|| CoreError::internal("Committed clip cache escaped root.")),
            Err(error) => {
                let _ = fs::remove_file(&confined_staged);
                Err(CoreError::Io(error))
            }
        }
    }

    pub fn remove(&self, hash: &str) {
        if !is_valid_hash(hash) {
            return;
        }
        let candidate = self.root.join(format!("{hash}.mkv"));
        if let Some(confined) = self.confined_path(&candidate) {
            let _ = fs::remove_file(&confined);
        }
    }

    pub fn remove_staged(&self, staged_path: &Path) {
        if !is_tmp_cache_file(staged_path) {
            return;
        }
        if let Some(confined) = self.confined_path(staged_path) {
            let _ = fs::remove_file(&confined);
        }
    }

    pub fn cleanup_stale_temps(&self) {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_file() {
                continue;
            }
            if is_tmp_cache_file(&path) {
                if let Some(confined) = self.confined_path(&path) {
                    let _ = fs::remove_file(&confined);
                }
            }
        }
    }

    pub fn evict_if_over_budget(
        &self,
        max_bytes: u64,
        protected_hashes: &BTreeSet<String>,
    ) -> Result<usize, CoreError> {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return Ok(0);
        };
        let mut total_bytes: u64 = 0;
        let mut evictable: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_file() {
                continue;
            }
            let Some(confined) = self.confined_path(&path) else {
                continue;
            };
            let Ok(meta) = fs::metadata(&confined) else {
                continue;
            };
            let size = meta.len();
            total_bytes = total_bytes.saturating_add(size);
            if is_tmp_cache_file(&confined) {
                continue;
            }
            let Some(hash) = is_committed_cache_file(&confined) else {
                continue;
            };
            if protected_hashes.contains(&hash) {
                continue;
            }
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            evictable.push((confined, size, modified));
        }

        if total_bytes <= max_bytes {
            return Ok(0);
        }

        evictable.sort_by_key(|(_, _, modified)| *modified);
        let mut removed = 0usize;
        for (path, size, _) in evictable {
            if total_bytes <= max_bytes {
                break;
            }
            let Some(confined) = self.confined_path(&path) else {
                continue;
            };
            if fs::remove_file(&confined).is_ok() {
                total_bytes = total_bytes.saturating_sub(size);
                removed += 1;
            }
        }
        Ok(removed)
    }

    fn confined_path(&self, candidate: &Path) -> Option<PathBuf> {
        let canonical = fs::canonicalize(candidate).ok()?;
        let normalized = strip_windows_verbatim_prefix(&canonical);
        if normalized.starts_with(&self.root) && normalized != self.root {
            Some(normalized)
        } else {
            None
        }
    }
}
