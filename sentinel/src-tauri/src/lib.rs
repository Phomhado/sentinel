mod monitor;
#[cfg(windows)]
mod windows_process;

use monitor::{Monitor, Snapshot};
use std::sync::Mutex;
use tauri::State;

type MonitorState = Mutex<Monitor>;

#[tauri::command]
async fn sample(state: State<'_, MonitorState>) -> Result<Snapshot, String> {
    let mut monitor = state
        .lock()
        .map_err(|_| "System monitoring is unavailable.")?;
    Ok(monitor.sample())
}

#[tauri::command]
async fn identify_process(pid: u32, start_time: u64) -> Result<String, String> {
    #[cfg(windows)]
    return windows_process::identify(pid, start_time);

    #[cfg(not(windows))]
    {
        let _ = (pid, start_time);
        Err("Process termination is available on Windows.".into())
    }
}

#[tauri::command]
async fn terminate_process(pid: u32, identity: String) -> Result<(), String> {
    #[cfg(windows)]
    return windows_process::terminate(pid, &identity);

    #[cfg(not(windows))]
    {
        let _ = (pid, identity);
        Err("Process termination is available on Windows.".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(Monitor::new()))
        .invoke_handler(tauri::generate_handler![
            sample,
            identify_process,
            terminate_process
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sentinel");
}
