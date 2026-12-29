use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
use windows::Win32::System::Threading::{
    GetProcessTimes, IsProcessCritical, OpenProcess, PROCESS_ACCESS_RIGHTS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, TerminateProcess,
};
use windows::core::{BOOL, Error};

const WINDOWS_EPOCH_SECONDS: u64 = 11_644_473_600;
const TICKS_PER_SECOND: u64 = 10_000_000;

struct ProcessHandle(HANDLE);

impl Drop for ProcessHandle {
    fn drop(&mut self) {
        // SAFETY: This handle is owned by the wrapper and is closed exactly once.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

impl ProcessHandle {
    fn open(pid: u32, access: PROCESS_ACCESS_RIGHTS) -> Result<Self, String> {
        // SAFETY: The arguments request a non-inheritable handle from Windows.
        unsafe { OpenProcess(access, false, pid) }
            .map(Self)
            .map_err(process_error)
    }

    fn creation_time(&self) -> Result<u64, String> {
        let mut creation = FILETIME::default();
        let mut exit = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        // SAFETY: The owned process handle stays open and each output pointer is valid.
        unsafe { GetProcessTimes(self.0, &mut creation, &mut exit, &mut kernel, &mut user) }
            .map_err(process_error)?;
        Ok((u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime))
    }
}

fn process_error(error: Error) -> String {
    match error.code().0 as u32 {
        0x8007_0005 => {
            "Access denied. Windows protects this process or your account lacks permission.".into()
        }
        0x8007_0057 | 0x8007_0490 => "The process is no longer available.".into(),
        _ => format!(
            "Windows could not complete the process operation ({:#010x}).",
            error.code().0 as u32
        ),
    }
}

pub fn identify(pid: u32, start_time: u64) -> Result<String, String> {
    if pid == 0 || pid == std::process::id() || start_time == 0 {
        return Err("This process cannot be terminated from Sentinel.".into());
    }
    let process = ProcessHandle::open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
    let creation = process.creation_time()?;
    if (creation / TICKS_PER_SECOND).saturating_sub(WINDOWS_EPOCH_SECONDS) != start_time {
        return Err("The process has changed. Review the updated list before trying again.".into());
    }
    Ok(creation.to_string())
}

pub fn terminate(pid: u32, identity: &str) -> Result<(), String> {
    if pid == 0 || pid == std::process::id() {
        return Err("This process cannot be terminated from Sentinel.".into());
    }
    let process = ProcessHandle::open(pid, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE)?;
    if identity.parse::<u64>().ok() != Some(process.creation_time()?) {
        return Err("The process has changed. Review the updated list before trying again.".into());
    }
    let mut critical = BOOL::default();
    // SAFETY: The handle is alive and critical is a writable output parameter.
    unsafe { IsProcessCritical(process.0, &mut critical) }.map_err(process_error)?;
    if critical.as_bool() {
        return Err(
            "Windows marks this process as critical. It cannot be ended from Sentinel.".into(),
        );
    }
    // SAFETY: Termination uses the same open handle whose identity and critical status were checked.
    unsafe { TerminateProcess(process.0, 1) }.map_err(process_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn rejects_stale_identity_and_terminates_owned_child() {
        let mut child = Command::new("ping.exe")
            .args(["-n", "30", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let result = (|| {
            let handle = ProcessHandle::open(child.id(), PROCESS_QUERY_LIMITED_INFORMATION)?;
            let creation = handle.creation_time()?;
            let start_time = creation / TICKS_PER_SECOND - WINDOWS_EPOCH_SECONDS;
            let identity = identify(child.id(), start_time)?;
            if terminate(child.id(), &(creation - 1).to_string()).is_ok() {
                return Err("Stale identity was accepted".into());
            }
            if child
                .try_wait()
                .map_err(|error| error.to_string())?
                .is_some()
            {
                return Err("Child exited before matching termination".into());
            }
            terminate(child.id(), &identity)
        })();
        let _ = child.kill();
        child.wait().unwrap();
        result.unwrap();
    }

    #[test]
    fn protects_current_process() {
        assert!(identify(std::process::id(), 1).is_err());
        assert!(terminate(std::process::id(), "1").is_err());
    }
}
