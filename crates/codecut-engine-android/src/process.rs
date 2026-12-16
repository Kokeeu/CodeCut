use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use codecut_core::error::CoreError;
use tokio::process::{Child, Command};

pub fn build_command(binary: &Path, args: &[String]) -> Command {
    let mut std_command = std::process::Command::new(binary);
    std_command.args(args).stdin(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        std_command.process_group(0);
        if let Some(lib_dir) = binary.parent() {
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
}

impl ProcessGuard {
    pub fn attach(child: &Child) -> Self {
        #[cfg(unix)]
        {
            Self { pid: child.id() }
        }
        #[cfg(not(unix))]
        {
            let _ = child;
            Self {}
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

    fn escalate(&self) {
        #[cfg(unix)]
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

pub async fn kill_child_tree(child: &mut Child, guard: &ProcessGuard) {
    guard.terminate_tree();
    let _ = child.start_kill();
    let waited = tokio::time::timeout(Duration::from_millis(1500), child.wait()).await;
    if waited.is_err() {
        guard.escalate();
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_millis(500), child.wait()).await;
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
    let child = command.spawn().map_err(CoreError::Io)?;
    let guard = ProcessGuard::attach(&child);
    match tokio::time::timeout(timeout, child.wait_with_output()).await {
        Ok(Ok(output)) => Ok(CaptureOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        }),
        Ok(Err(error)) => Err(CoreError::Io(error)),
        Err(_) => {
            guard.terminate_tree();
            guard.escalate();
            Err(CoreError::internal("External process timed out."))
        }
    }
}
