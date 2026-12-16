use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, RwLock};

use crate::constants::JOB_TTL_SECS;
use crate::temp::ManagedTempDir;
use crate::traits::CancellationFlag;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(transparent)]
pub struct JobId(pub String);

impl fmt::Display for JobId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

pub fn new_job_id() -> JobId {
    JobId(format!("job-{}", uuid::Uuid::new_v4()))
}

pub fn now_ms() -> i64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    i64::try_from(millis).unwrap_or(i64::MAX)
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum JobKind {
    #[default]
    Export,
    Youtube,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum JobStatus {
    Queued,
    Processing,
    Downloading,
    Ready,
    Error,
    Cancelled,
}

impl JobStatus {
    pub const fn is_terminal(self) -> bool {
        matches!(self, Self::Ready | Self::Error | Self::Cancelled)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRecord {
    pub id: JobId,
    #[serde(default)]
    pub kind: JobKind,
    pub status: JobStatus,
    #[serde(default)]
    pub progress: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_height: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_path: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_name: Option<String>,
    #[serde(default)]
    pub input_paths: Vec<PathBuf>,
    #[serde(default)]
    pub cleanup_paths: Vec<PathBuf>,
    pub created_at_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl JobRecord {
    pub fn new(kind: JobKind) -> Self {
        Self {
            id: new_job_id(),
            kind,
            status: JobStatus::Queued,
            progress: 0.0,
            stage: None,
            title: None,
            mime_type: None,
            size: None,
            max_height: None,
            source_url: None,
            media_id: None,
            output_path: None,
            output_name: None,
            input_paths: Vec::new(),
            cleanup_paths: Vec::new(),
            created_at_ms: now_ms(),
            completed_at_ms: None,
            error: None,
        }
    }

    pub fn age_base_ms(&self) -> i64 {
        self.completed_at_ms.unwrap_or(self.created_at_ms)
    }

    pub fn is_expired(&self, now_ms: i64) -> bool {
        match self.completed_at_ms {
            Some(completed) => now_ms - completed >= JOB_TTL_SECS * 1000,
            None => false,
        }
    }

    pub fn to_public(&self) -> PublicJobRecord {
        PublicJobRecord {
            id: self.id.clone(),
            kind: self.kind,
            status: self.status,
            progress: self.progress,
            output_name: self.output_name.clone(),
            stage: self.stage.clone(),
            title: self.title.clone(),
            mime_type: self.mime_type.clone(),
            size: self.size,
            max_height: self.max_height,
            media_id: self.media_id.clone(),
            created_at_ms: self.created_at_ms,
            completed_at_ms: self.completed_at_ms,
            error: self.error.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PublicJobRecord {
    pub id: JobId,
    pub kind: JobKind,
    pub status: JobStatus,
    pub progress: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_id: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at_ms: i64,
    #[serde(rename = "completedAt", skip_serializing_if = "Option::is_none")]
    pub completed_at_ms: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum RestartAction {
    Keep,
    Expire,
    MarkError(String),
}

pub fn restart_reconcile(record: &JobRecord, output_exists: bool, now_ms: i64) -> RestartAction {
    let age_base = record.age_base_ms();
    if now_ms - age_base > JOB_TTL_SECS * 1000 {
        return RestartAction::Expire;
    }
    if matches!(
        record.status,
        JobStatus::Queued | JobStatus::Processing | JobStatus::Downloading
    ) {
        let noun = if record.kind == JobKind::Youtube {
            "import"
        } else {
            "export"
        };
        return RestartAction::MarkError(format!(
            "Server restarted while this {noun} was running. Please try again."
        ));
    }
    if record.status == JobStatus::Ready && record.output_path.is_some() && !output_exists {
        let noun = if record.kind == JobKind::Youtube {
            "Imported"
        } else {
            "Exported"
        };
        return RestartAction::MarkError(format!(
            "{noun} file is no longer available. Please try again."
        ));
    }
    RestartAction::Keep
}

#[derive(Debug, Clone)]
pub struct JobEvent {
    pub id: JobId,
    pub record: Option<PublicJobRecord>,
}

pub struct JobManager {
    jobs: RwLock<HashMap<JobId, JobRecord>>,
    cancelers: RwLock<HashMap<JobId, CancellationFlag>>,
    temp_dirs: RwLock<HashMap<JobId, Arc<ManagedTempDir>>>,
    events: broadcast::Sender<JobEvent>,
}

impl Default for JobManager {
    fn default() -> Self {
        Self::new()
    }
}

impl JobManager {
    pub fn new() -> Self {
        let (events, _) = broadcast::channel(64);
        Self {
            jobs: RwLock::new(HashMap::new()),
            cancelers: RwLock::new(HashMap::new()),
            temp_dirs: RwLock::new(HashMap::new()),
            events,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<JobEvent> {
        self.events.subscribe()
    }

    fn emit(&self, id: JobId, record: Option<JobRecord>) {
        let public = record.as_ref().map(JobRecord::to_public);
        let _ = self.events.send(JobEvent {
            id,
            record: public,
        });
    }

    pub async fn set_job(&self, record: JobRecord) {
        let id = record.id.clone();
        self.jobs.write().await.insert(id.clone(), record.clone());
        self.emit(id, Some(record));
    }

    pub async fn get_job(&self, id: &JobId) -> Option<JobRecord> {
        self.jobs.read().await.get(id).cloned()
    }

    pub async fn update_job_progress(&self, id: &JobId, progress: f64) {
        let clamped = progress.clamp(0.0, 1.0);
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return;
        };
        if record.status.is_terminal() {
            return;
        }
        record.progress = record.progress.max(clamped);
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
    }

    pub async fn reset_progress(&self, id: &JobId) {
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return;
        };
        if record.status.is_terminal() {
            return;
        }
        record.progress = 0.0;
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
    }

    pub async fn register_temp_dir(&self, id: JobId, temp_dir: Arc<ManagedTempDir>) {
        self.temp_dirs.write().await.insert(id, temp_dir);
    }

    pub async fn get_temp_dir(&self, id: &JobId) -> Option<Arc<ManagedTempDir>> {
        self.temp_dirs.read().await.get(id).cloned()
    }

    pub async fn remove_temp_dir(&self, id: &JobId) -> Option<Arc<ManagedTempDir>> {
        self.temp_dirs.write().await.remove(id)
    }

    pub async fn set_status(&self, id: &JobId, status: JobStatus) {
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return;
        };
        if record.status == JobStatus::Cancelled {
            return;
        }
        record.status = status;
        if status.is_terminal() && record.completed_at_ms.is_none() {
            record.completed_at_ms = Some(now_ms());
        }
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
    }

    pub async fn set_error(&self, id: &JobId, message: String) {
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return;
        };
        if record.status == JobStatus::Cancelled {
            return;
        }
        record.status = JobStatus::Error;
        record.error = Some(message);
        if record.completed_at_ms.is_none() {
            record.completed_at_ms = Some(now_ms());
        }
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
    }

    pub async fn complete_ready(
        &self,
        id: &JobId,
        output_path: PathBuf,
        output_name: String,
        cleanup_paths: Vec<PathBuf>,
    ) {
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return;
        };
        if record.status == JobStatus::Cancelled {
            return;
        }
        record.status = JobStatus::Ready;
        record.progress = 1.0;
        record.error = None;
        record.output_path = Some(output_path);
        record.output_name = Some(output_name);
        record.cleanup_paths = cleanup_paths;
        if record.completed_at_ms.is_none() {
            record.completed_at_ms = Some(now_ms());
        }
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
    }

    pub async fn register_canceler(&self, id: JobId, flag: CancellationFlag) {
        self.cancelers.write().await.insert(id, flag);
    }

    pub async fn get_canceler(&self, id: &JobId) -> Option<CancellationFlag> {
        self.cancelers.read().await.get(id).cloned()
    }

    pub async fn remove_canceler(&self, id: &JobId) {
        self.cancelers.write().await.remove(id);
    }

    pub async fn cancel_job(&self, id: &JobId) -> bool {
        let flag = self.get_canceler(id).await;
        if let Some(flag) = flag {
            flag.cancel();
        }
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return false;
        };
        if record.status.is_terminal() {
            return false;
        }
        record.status = JobStatus::Cancelled;
        if record.completed_at_ms.is_none() {
            record.completed_at_ms = Some(now_ms());
        }
        let snapshot = record.clone();
        drop(jobs);
        self.emit(id.clone(), Some(snapshot));
        true
    }

    pub async fn set_youtube_metadata(
        &self,
        id: &JobId,
        title: String,
        mime_type: String,
        size: u64,
        media_id: String,
    ) -> bool {
        let mut jobs = self.jobs.write().await;
        let Some(record) = jobs.get_mut(id) else {
            return false;
        };
        if record.status == JobStatus::Cancelled {
            return false;
        }
        record.title = Some(title);
        record.mime_type = Some(mime_type);
        record.size = Some(size);
        record.media_id = Some(media_id);
        true
    }

    pub async fn active_task_count(&self) -> usize {
        self.cancelers.read().await.len()
    }

    pub async fn wait_for_no_active_tasks(&self, timeout: std::time::Duration) -> bool {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            if self.active_task_count().await == 0 {
                return true;
            }
            if tokio::time::Instant::now() >= deadline {
                return false;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    }

    pub async fn cancel_all_active(&self) -> usize {
        let ids: Vec<JobId> = {
            let jobs = self.jobs.read().await;
            jobs.values()
                .filter(|record| !record.status.is_terminal())
                .map(|record| record.id.clone())
                .collect()
        };
        let mut count = 0;
        for id in ids {
            if self.cancel_job(&id).await {
                count += 1;
            }
        }
        let remaining_cancelers: Vec<CancellationFlag> =
            self.cancelers.read().await.values().cloned().collect();
        for flag in remaining_cancelers {
            flag.cancel();
        }
        count
    }

    pub async fn delete_job(&self, id: &JobId) {
        self.jobs.write().await.remove(id);
        self.cancelers.write().await.remove(id);
        self.temp_dirs.write().await.remove(id);
        self.emit(id.clone(), None);
    }

    pub async fn purge_expired(&self, now_ms: i64) -> Vec<JobRecord> {
        let expired_ids: Vec<JobId> = {
            let jobs = self.jobs.read().await;
            jobs.values()
                .filter(|record| record.is_expired(now_ms))
                .map(|record| record.id.clone())
                .collect()
        };
        let mut removed = Vec::new();
        for id in expired_ids {
            if let Some(record) = self.jobs.write().await.remove(&id) {
                removed.push(record);
            }
            self.cancelers.write().await.remove(&id);
            self.temp_dirs.write().await.remove(&id);
            self.emit(id, None);
        }
        removed
    }

    pub async fn apply_restart_reconcile(
        &self,
        record: &JobRecord,
        output_exists: bool,
        now_ms: i64,
    ) -> RestartAction {
        let action = restart_reconcile(record, output_exists, now_ms);
        match &action {
            RestartAction::Keep => {}
            RestartAction::Expire => {
                self.delete_job(&record.id).await;
            }
            RestartAction::MarkError(message) => {
                self.set_error(&record.id, message.clone()).await;
            }
        }
        action
    }
}
