use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use codecut_core::error::CoreError;
use tokio::process::{Child, Command};

pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn build_command(binary: &Path, args: &[String]) -> Command {
    let mut std_command = std::process::Command::new(binary);
    std_command.args(args).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std_command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        std_command.process_group(0);
    }
    let mut command = Command::from(std_command);
    command.kill_on_drop(true);
    command
}

#[cfg(windows)]
mod windows_job {
    use std::ffi::c_void;

    pub type Handle = *mut c_void;

    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;

    #[repr(C)]
    #[derive(Default)]
    struct BasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimitInformation {
        basic_limit_information: BasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(
            job: Handle,
            info_class: u32,
            info: *const c_void,
            info_len: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn TerminateJobObject(job: Handle, exit_code: u32) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }

    pub struct JobObject {
        handle: Handle,
    }

    unsafe impl Send for JobObject {}
    unsafe impl Sync for JobObject {}

    impl JobObject {
        pub fn new() -> Option<Self> {
            let handle = unsafe { CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()) };
            if handle.is_null() {
                return None;
            }
            let mut info = ExtendedLimitInformation::default();
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let size = std::mem::size_of::<ExtendedLimitInformation>() as u32;
            let ok = unsafe {
                SetInformationJobObject(
                    handle,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                    &info as *const ExtendedLimitInformation as *const c_void,
                    size,
                )
            };
            if ok == 0 {
                unsafe { CloseHandle(handle) };
                return None;
            }
            Some(Self { handle })
        }

        pub fn assign(&self, process: Handle) -> bool {
            unsafe { AssignProcessToJobObject(self.handle, process) != 0 }
        }

        pub fn terminate(&self) {
            unsafe { TerminateJobObject(self.handle, 1) };
        }
    }

    impl Drop for JobObject {
        fn drop(&mut self) {
            if !self.handle.is_null() {
                unsafe { CloseHandle(self.handle) };
            }
        }
    }
}

pub struct ProcessGuard {
    #[cfg(windows)]
    job: Option<windows_job::JobObject>,
    #[cfg(unix)]
    pid: Option<u32>,
}

impl ProcessGuard {
    pub fn attach(child: &Child) -> Self {
        #[cfg(windows)]
        {
            let job = child
                .raw_handle()
                .and_then(|handle| windows_job::JobObject::new().filter(|job| job.assign(handle)));
            Self { job }
        }
        #[cfg(unix)]
        {
            Self { pid: child.id() }
        }
        #[cfg(not(any(windows, unix)))]
        {
            let _ = child;
            Self {}
        }
    }

    pub fn terminate_tree(&self) {
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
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
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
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
            drop(guard);
            Err(CoreError::internal("External process timed out."))
        }
    }
}
