use std::future::Future;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use tokio::sync::Semaphore;

use crate::constants::{EXPORT_QUEUE_SIZE, MAX_CONCURRENT_JOBS, YOUTUBE_QUEUE_SIZE};
use crate::error::CoreError;

pub const QUEUE_FULL_MESSAGE: &str =
    "La cola está llena. Espera a que termine algún trabajo e inténtalo de nuevo.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QueueStatus {
    pub waiting: usize,
    pub available_permits: usize,
    pub max_concurrent: usize,
}

#[derive(Debug)]
struct WaitingGuard {
    counter: Arc<AtomicUsize>,
}

impl Drop for WaitingGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::SeqCst);
    }
}

#[derive(Debug)]
pub struct JobQueue {
    semaphore: Arc<Semaphore>,
    max_waiting: usize,
    max_concurrent: usize,
    waiting: Arc<AtomicUsize>,
}

impl JobQueue {
    pub fn new(max_concurrent: usize, max_waiting: usize) -> Self {
        let max_concurrent = max_concurrent.max(1);
        Self {
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
            max_waiting: max_waiting.max(1),
            max_concurrent,
            waiting: Arc::new(AtomicUsize::new(0)),
        }
    }

    pub fn export_queue() -> Self {
        Self::new(MAX_CONCURRENT_JOBS, EXPORT_QUEUE_SIZE)
    }

    pub fn youtube_queue() -> Self {
        Self::new(2, YOUTUBE_QUEUE_SIZE)
    }

    pub async fn run<Fut, T>(&self, fut: Fut) -> Result<T, CoreError>
    where
        Fut: Future<Output = Result<T, CoreError>>,
    {
        loop {
            let current = self.waiting.load(Ordering::SeqCst);
            if current >= self.max_waiting {
                return Err(CoreError::QueueFull {
                    message: QUEUE_FULL_MESSAGE.to_string(),
                });
            }
            if self
                .waiting
                .compare_exchange(
                    current,
                    current + 1,
                    Ordering::SeqCst,
                    Ordering::SeqCst,
                )
                .is_ok()
            {
                break;
            }
        }
        let waiting_guard = WaitingGuard {
            counter: Arc::clone(&self.waiting),
        };
        let permit = Arc::clone(&self.semaphore)
            .acquire_owned()
            .await
            .map_err(|_| CoreError::internal("Job queue is closed."))?;
        drop(waiting_guard);
        let result = fut.await;
        drop(permit);
        result
    }

    pub async fn status(&self) -> QueueStatus {
        QueueStatus {
            waiting: self.waiting.load(Ordering::SeqCst),
            available_permits: self.semaphore.available_permits(),
            max_concurrent: self.max_concurrent,
        }
    }
}
