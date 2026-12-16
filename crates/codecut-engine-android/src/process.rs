use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::time::{Duration, Instant};

use codecut_core::error::CoreError;
use codecut_core::traits::CancellationFlag;
use tokio::io::AsyncReadExt;
use tokio::process::{Child, Command};

pub fn build_command(binary: &Path, args: &[String]) -> Command {
    let mut std_command = std::process::Command::new(binary);
    std_command.args(args).stdin(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        std_command.process_group(0);
        if let Some(lib_dir) = binary.parent().filter(|dir| !dir.as_os_str().is_empty()) {
            let mut paths = vec![lib_dir.to_path_buf()];
            if let Some(existing) = std::env::var_os("LD_LIBRARY_PATH") {
                paths.extend(std::env::split_paths(&existing));
            }
            if let Ok(joined) = std::env::join_paths(paths) {
                std_command.env("LD_LIBRARY_PATH", joined);
            }
        }
    }
    let mut command = Command::from(std_command);
    command.kill_on_drop(true);
    command
}

pub struct ProcessGuard {
    #[cfg(unix)]
    pid: Option<u32>,
    #[cfg(unix)]
    armed: bool,
}

impl ProcessGuard {
    pub fn attach(child: &Child) -> Self {
        #[cfg(unix)]
        {
            Self {
                pid: child.id(),
                armed: true,
            }
        }
        #[cfg(not(unix))]
        {
            let _ = child;
            Self {}
        }
    }

    pub fn disarm(&mut self) {
        #[cfg(unix)]
        {
            self.armed = false;
        }
    }

    pub fn terminate_tree(&self) {
        #[cfg(unix)]
        if let Some(pid) = self.pid {
            if let Ok(pid_i32) = i32::try_from(pid) {
                if pid_i32 > 0 {
                    unsafe {
                        libc::killpg(pid_i32, libc::SIGTERM);
                    }
                }
            }
        }
    }

    #[cfg(unix)]
    fn escalate(&self) {
        if let Some(pid) = self.pid {
            if let Ok(pid_i32) = i32::try_from(pid) {
                if pid_i32 > 0 {
                    unsafe {
                        libc::killpg(pid_i32, libc::SIGKILL);
                    }
                }
            }
        }
    }
}

impl Drop for ProcessGuard {
    fn drop(&mut self) {
        #[cfg(unix)]
        if self.armed {
            self.terminate_tree();
            self.escalate();
        }
    }
}

pub async fn kill_child_tree(child: &mut Child, guard: &mut ProcessGuard) {
    #[cfg(unix)]
    {
        guard.terminate_tree();
        let waited = tokio::time::timeout(Duration::from_millis(1500), child.wait()).await;
        if waited.is_err() {
            guard.escalate();
            let _ = child.start_kill();
            let _ = tokio::time::timeout(Duration::from_millis(500), child.wait()).await;
        }
    }
    #[cfg(not(unix))]
    {
        guard.terminate_tree();
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_millis(1500), child.wait()).await;
    }
    guard.disarm();
}

pub async fn wait_child_with_cancel(
    child: &mut Child,
    guard: &mut ProcessGuard,
    cancel: &CancellationFlag,
    timeout: Duration,
) -> Result<ExitStatus, CoreError> {
    let started_at = Instant::now();
    loop {
        if cancel.is_cancelled() {
            kill_child_tree(child, guard).await;
            return Err(CoreError::Cancelled);
        }
        if started_at.elapsed() > timeout {
            kill_child_tree(child, guard).await;
            return Err(CoreError::internal(
                "External process timed out while shutting down.",
            ));
        }
        match tokio::time::timeout(Duration::from_millis(250), child.wait()).await {
            Ok(Ok(status)) => {
                guard.disarm();
                return Ok(status);
            }
            Ok(Err(error)) => {
                guard.disarm();
                return Err(CoreError::Io(error));
            }
            Err(_) => continue,
        }
    }
}

#[derive(Debug, Clone)]
pub struct CaptureOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

pub async fn run_capture(
    binary: &Path,
    args: &[String],
    timeout: Duration,
) -> Result<CaptureOutput, CoreError> {
    let mut command = build_command(binary, args);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(CoreError::Io)?;
    let mut guard = ProcessGuard::attach(&child);
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let result = tokio::time::timeout(timeout, async {
        let read_out = async {
            let mut buf = Vec::new();
            if let Some(mut stream) = stdout {
                stream.read_to_end(&mut buf).await?;
            }
            Ok::<Vec<u8>, std::io::Error>(buf)
        };
        let read_err = async {
            let mut buf = Vec::new();
            if let Some(mut stream) = stderr {
                stream.read_to_end(&mut buf).await?;
            }
            Ok::<Vec<u8>, std::io::Error>(buf)
        };
        let (out_res, err_res) = tokio::join!(read_out, read_err);
        let out_bytes = out_res?;
        let err_bytes = err_res?;
        let status = child.wait().await?;
        Ok::<(ExitStatus, Vec<u8>, Vec<u8>), std::io::Error>((status, out_bytes, err_bytes))
    })
    .await;

    match result {
        Ok(Ok((status, out_bytes, err_bytes))) => {
            guard.disarm();
            Ok(CaptureOutput {
                success: status.success(),
                stdout: String::from_utf8_lossy(&out_bytes).into_owned(),
                stderr: String::from_utf8_lossy(&err_bytes).into_owned(),
            })
        }
        Ok(Err(error)) => {
            kill_child_tree(&mut child, &mut guard).await;
            Err(CoreError::Io(error))
        }
        Err(_) => {
            kill_child_tree(&mut child, &mut guard).await;
            Err(CoreError::internal("External process timed out."))
        }
    }
}
