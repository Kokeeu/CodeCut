//! Contrato puro y caché confinada para URIs SAF (`content://`) y exportación
//! a `MediaStore` (`Movies/Codecut/`) en Android.
//!
//! La copia en caché dentro de `app_cache_dir/codecut-saf-cache/` existe solo
//! para ofrecer lectura aleatoria y streaming `Range` a `ffmpeg`/`codecut-media-server`.
//! El archivo original en la galería del usuario jamás se modifica ni se borra.

use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use async_trait::async_trait;
use codecut_core::error::CoreError;
use codecut_core::temp::strip_windows_verbatim_prefix;
use serde::{Deserialize, Serialize};

pub const MEDIASTORE_RELATIVE_DIR: &str = "Movies/Codecut";
pub const DEFAULT_SAF_CACHE_MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_URI_LEN: usize = 2048;
const MAX_FILENAME_BYTES: usize = 180;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ContentUri(String);

impl ContentUri {
    pub fn parse(raw: &str) -> Result<Self, CoreError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_URI_LEN {
            return Err(CoreError::validation("Invalid Android content URI."));
        }
        let Some(rest) = trimmed.strip_prefix("content://") else {
            return Err(CoreError::validation(
                "Android media URI must start with content://.",
            ));
        };
        let authority = rest.split('/').next().unwrap_or("");
        if authority.is_empty()
            || authority
                .chars()
                .any(|ch| ch.is_whitespace() || matches!(ch, '?' | '#'))
        {
            return Err(CoreError::validation(
                "Android content URI is missing its authority.",
            ));
        }
        if trimmed.chars().any(char::is_control) {
            return Err(CoreError::validation(
                "Android content URI contains invalid characters.",
            ));
        }
        Ok(Self(trimmed.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for ContentUri {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

pub fn is_content_uri(raw: &str) -> bool {
    raw.trim_start().starts_with("content://")
}

fn truncate_utf8_bytes(text: &str, max_bytes: usize) -> &str {
    if text.len() <= max_bytes {
        return text;
    }
    let mut end = 0usize;
    for (idx, ch) in text.char_indices() {
        let next = idx + ch.len_utf8();
        if next > max_bytes {
            break;
        }
        end = next;
    }
    &text[..end]
}

fn split_safe_extension(name: &str) -> (&str, &str) {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return (name, "");
    };
    if !stem.is_empty()
        && !ext.is_empty()
        && ext.len() <= 8
        && ext.bytes().all(|byte| byte.is_ascii_alphanumeric())
    {
        (stem, &name[stem.len()..])
    } else {
        (name, "")
    }
}

pub fn sanitize_display_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = base
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(['.', ' ']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "video.mp4".to_string();
    }
    let (stem, ext) = split_safe_extension(trimmed);
    let stem_budget = MAX_FILENAME_BYTES.saturating_sub(ext.len());
    let truncated_stem = truncate_utf8_bytes(stem, stem_budget).trim_matches(['.', ' ']);
    if truncated_stem.is_empty() {
        if ext.is_empty() {
            "video.mp4".to_string()
        } else {
            format!("video{ext}")
        }
    } else {
        format!("{truncated_stem}{ext}")
    }
}

pub fn sanitize_export_filename(raw: &str) -> String {
    let safe = sanitize_display_name(raw);
    if safe.to_ascii_lowercase().ends_with(".mp4") {
        safe
    } else {
        let stem = truncate_utf8_bytes(&safe, MAX_FILENAME_BYTES.saturating_sub(4))
            .trim_matches(['.', ' ']);
        if stem.is_empty() {
            "video.mp4".to_string()
        } else {
            format!("{stem}.mp4")
        }
    }
}

// Coincide bit a bit con sha256Prefix() en CodecutAndroidPlugin.kt (primeros 16 bytes de SHA-256).
pub fn uri_cache_key(uri: &ContentUri) -> String {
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
    let input = uri.as_str().as_bytes();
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
        "{:08x}{:08x}{:08x}{:08x}",
        state[0], state[1], state[2], state[3]
    )
}

fn is_tmp_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("tmp"))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedContentMedia {
    pub local_path: PathBuf,
    pub display_name: String,
    pub source_uri: ContentUri,
    pub size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mtime_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaStoreExportResult {
    pub content_uri: String,
    pub display_path: String,
}

#[async_trait]
pub trait AndroidSafBridge: Send + Sync {
    async fn resolve_content_uri(
        &self,
        uri: &ContentUri,
        cache_dir: &Path,
        max_bytes: u64,
    ) -> Result<ResolvedContentMedia, CoreError>;

    async fn can_read_content_uri(&self, uri: &ContentUri) -> Result<bool, CoreError>;

    async fn save_video_to_mediastore(
        &self,
        source_path: &Path,
        file_name: &str,
        relative_dir: &str,
    ) -> Result<MediaStoreExportResult, CoreError>;
}

#[derive(Debug, Clone)]
pub struct ContentUriCache {
    root: PathBuf,
}

impl ContentUriCache {
    pub fn new(cache_root: impl Into<PathBuf>) -> Result<Self, CoreError> {
        let raw_root = cache_root.into();
        fs::create_dir_all(&raw_root)?;
        let canonical = strip_windows_verbatim_prefix(&fs::canonicalize(&raw_root)?);
        Ok(Self { root: canonical })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn entry_path(&self, uri: &ContentUri, display_name: &str) -> Result<PathBuf, CoreError> {
        let key = uri_cache_key(uri);
        let safe_name = sanitize_display_name(display_name);
        let candidate = self.root.join(&key).join(&safe_name);
        for component in Path::new(&safe_name).components() {
            if !matches!(component, Component::Normal(_)) {
                return Err(CoreError::validation(
                    "SAF cache file name escaped cache root.",
                ));
            }
        }
        if !candidate.starts_with(&self.root) {
            return Err(CoreError::internal("SAF cache target escaped cache root."));
        }
        Ok(candidate)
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
            if file_type.is_symlink() {
                continue;
            }
            if file_type.is_file() {
                if is_tmp_path(&path) {
                    if let Some(confined) = self.confined_path(&path) {
                        let _ = fs::remove_file(&confined);
                    }
                }
            } else if file_type.is_dir() {
                let Some(confined_dir) = self.confined_path(&path) else {
                    continue;
                };
                let Ok(sub_entries) = fs::read_dir(&confined_dir) else {
                    continue;
                };
                for sub in sub_entries.flatten() {
                    let sub_path = sub.path();
                    let Ok(sub_type) = sub.file_type() else {
                        continue;
                    };
                    if sub_type.is_symlink() || !sub_type.is_file() {
                        continue;
                    }
                    if is_tmp_path(&sub_path) {
                        if let Some(confined_sub) = self.confined_path(&sub_path) {
                            let _ = fs::remove_file(&confined_sub);
                        }
                    }
                }
            }
        }
    }

    pub fn evict_if_over_budget(
        &self,
        max_bytes: u64,
        protected_paths: &[PathBuf],
    ) -> Result<usize, CoreError> {
        let protected: HashSet<PathBuf> = protected_paths
            .iter()
            .filter_map(|path| fs::canonicalize(path).ok())
            .map(|path| strip_windows_verbatim_prefix(&path))
            .collect();

        let mut items: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total_bytes: u64 = 0;

        let Ok(entries) = fs::read_dir(&self.root) else {
            return Ok(0);
        };
        for entry in entries.flatten() {
            let dir_path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() || !file_type.is_dir() {
                continue;
            }
            let Some(confined_dir) = self.confined_path(&dir_path) else {
                continue;
            };
            // Usar mtime del directorio (actualizado al copiar o reutilizar en caché),
            // no el mtime original del archivo en galería.
            let dir_modified = fs::metadata(&confined_dir)
                .and_then(|meta| meta.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            let Ok(children) = fs::read_dir(&confined_dir) else {
                continue;
            };
            let mut dir_bytes: u64 = 0;
            let mut is_protected = false;
            for child in children.flatten() {
                let child_path = child.path();
                if is_tmp_path(&child_path) {
                    is_protected = true;
                }
                if let Ok(canonical) = fs::canonicalize(&child_path) {
                    let normalized = strip_windows_verbatim_prefix(&canonical);
                    if protected.contains(&normalized) {
                        is_protected = true;
                    }
                }
                if let Ok(meta) = child.metadata() {
                    dir_bytes = dir_bytes.saturating_add(meta.len());
                }
            }
            total_bytes = total_bytes.saturating_add(dir_bytes);
            if !is_protected {
                items.push((confined_dir, dir_bytes, dir_modified));
            }
        }

        if total_bytes <= max_bytes {
            return Ok(0);
        }

        items.sort_by_key(|(_, _, modified)| *modified);
        let mut removed = 0usize;
        for (dir_path, bytes, _) in items {
            if total_bytes <= max_bytes {
                break;
            }
            let Some(confined) = self.confined_path(&dir_path) else {
                continue;
            };
            if fs::remove_dir_all(&confined).is_ok() {
                total_bytes = total_bytes.saturating_sub(bytes);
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
