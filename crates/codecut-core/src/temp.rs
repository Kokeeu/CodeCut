use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::constants::CLEANUP_RETRY_DELAYS_MS;
use crate::error::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct UserMediaPath {
    path: PathBuf,
}

impl UserMediaPath {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn as_path_buf(&self) -> PathBuf {
        self.path.clone()
    }

    pub fn into_path_buf(self) -> PathBuf {
        self.path
    }
}

pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    let Some(rest) = text.strip_prefix(r"\\?\") else {
        return path.to_path_buf();
    };
    if let Some(unc_rest) = rest.strip_prefix(r"UNC\") {
        return PathBuf::from(format!(r"\\{unc_rest}"));
    }
    let mut chars = rest.chars();
    let is_drive = matches!(chars.next(), Some(letter) if letter.is_ascii_alphabetic())
        && chars.next() == Some(':');
    if is_drive {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

#[derive(Debug)]
pub struct ManagedTempDir {
    root: PathBuf,
    dir: PathBuf,
}

impl ManagedTempDir {
    pub fn create(temp_root: &Path, job_id: &str) -> Result<Self, CoreError> {
        if job_id.is_empty()
            || !job_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Err(CoreError::validation(
                "Invalid job id for managed temp directory.",
            ));
        }
        fs::create_dir_all(temp_root)?;
        let root = fs::canonicalize(temp_root)?;
        let dir = root.join(format!("job-{job_id}"));
        fs::create_dir_all(&dir)?;
        let canonical_dir = fs::canonicalize(&dir)?;
        if !canonical_dir.starts_with(&root) || canonical_dir == root {
            return Err(CoreError::internal(
                "Managed temp directory escaped temp root.",
            ));
        }
        Ok(Self {
            root: strip_windows_verbatim_prefix(&root),
            dir: strip_windows_verbatim_prefix(&canonical_dir),
        })
    }

    pub fn path(&self) -> &Path {
        &self.dir
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn confined_path(&self, relative: &str) -> Result<PathBuf, CoreError> {
        let relative_path = Path::new(relative);
        let mut candidate = self.dir.clone();
        for component in relative_path.components() {
            match component {
                Component::Normal(part) => candidate.push(part),
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(CoreError::validation(
                        "Path escapes managed temp directory.",
                    ));
                }
            }
        }
        if !candidate.starts_with(&self.dir) {
            return Err(CoreError::validation(
                "Path escapes managed temp directory.",
            ));
        }
        Ok(candidate)
    }

    pub fn write_file(&self, relative: &str, bytes: &[u8]) -> Result<PathBuf, CoreError> {
        let target = self.confined_path(relative)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&target, bytes)?;
        Ok(target)
    }

    pub fn remove_file(&self, relative: &str) -> Result<(), CoreError> {
        let target = self.confined_path(relative)?;
        match fs::remove_file(&target) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(CoreError::Io(error)),
        }
    }

    pub fn cleanup(&self) -> Result<(), CoreError> {
        let canonical_raw = match fs::canonicalize(&self.dir) {
            Ok(path) => path,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(CoreError::Io(error)),
        };
        let canonical = strip_windows_verbatim_prefix(&canonical_raw);
        if !canonical.starts_with(&self.root) || canonical == self.root {
            return Err(CoreError::internal(
                "Managed temp directory escaped temp root.",
            ));
        }
        match fs::remove_dir_all(&canonical) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(CoreError::Io(error)),
        }
    }

    pub async fn cleanup_with_retry(&self) -> Result<(), CoreError> {
        let mut last_error = match self.cleanup() {
            Ok(()) => return Ok(()),
            Err(error) => error,
        };
        for delay_ms in CLEANUP_RETRY_DELAYS_MS {
            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            match self.cleanup() {
                Ok(()) => return Ok(()),
                Err(error) => last_error = error,
            }
        }
        Err(last_error)
    }
}

impl Drop for ManagedTempDir {
    fn drop(&mut self) {
        let _ = self.cleanup();
    }
}

pub fn is_within(root: &Path, candidate: &Path) -> bool {
    let Ok(canonical_root) = fs::canonicalize(root) else {
        return false;
    };
    let Ok(canonical_candidate) = fs::canonicalize(candidate) else {
        return false;
    };
    canonical_candidate.starts_with(&canonical_root)
}
