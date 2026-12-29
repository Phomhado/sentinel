use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use sysinfo::{Disks, Networks, ProcessRefreshKind, ProcessesToUpdate, System};

#[cfg(all(test, windows))]
mod cpu_validation;

const DISK_REFRESH_INTERVAL: Duration = Duration::from_secs(5);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    cpu_usage: Option<f32>,
    memory: Option<Capacity>,
    disk: Option<Capacity>,
    network: Option<NetworkRate>,
    uptime: u64,
    processes: Vec<ProcessInfo>,
}

#[derive(Serialize)]
struct Capacity {
    total: u64,
    used: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NetworkRate {
    received_per_second: f64,
    transmitted_per_second: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProcessInfo {
    pid: u32,
    name: String,
    start_time: u64,
    cpu_usage: f32,
    can_terminate: bool,
    memory_usage: u64,
}

pub struct Monitor {
    system: System,
    disks: Disks,
    networks: Networks,
    system_volume: PathBuf,
    last_disk_sample: Option<Instant>,
    last_sample: Option<Instant>,
}

fn system_volume() -> PathBuf {
    if cfg!(windows) {
        let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
        PathBuf::from(format!("{drive}\\"))
    } else {
        PathBuf::from("/")
    }
}

fn same_mount(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        left.to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .eq_ignore_ascii_case(right.to_string_lossy().trim_end_matches(['\\', '/']))
    } else {
        left == right
    }
}

fn capacity(total: u64, available: u64) -> Option<Capacity> {
    (total > 0).then(|| Capacity {
        total,
        used: total.saturating_sub(available),
    })
}

fn rate(bytes: u64, elapsed: Duration) -> f64 {
    bytes as f64 / elapsed.as_secs_f64()
}

impl Monitor {
    pub fn new() -> Self {
        Self {
            system: System::new(),
            disks: Disks::new(),
            networks: Networks::new(),
            system_volume: system_volume(),
            last_disk_sample: None,
            last_sample: None,
        }
    }

    pub fn sample(&mut self) -> Snapshot {
        let now = Instant::now();
        let elapsed = self
            .last_sample
            .replace(now)
            .map(|last| now.duration_since(last));

        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_cpu().with_memory(),
        );

        if self
            .last_disk_sample
            .is_none_or(|last| now.duration_since(last) >= DISK_REFRESH_INTERVAL)
        {
            self.disks.refresh(true);
            self.last_disk_sample = Some(now);
        }
        let disk = self
            .disks
            .iter()
            .find(|disk| same_mount(disk.mount_point(), &self.system_volume))
            .and_then(|disk| capacity(disk.total_space(), disk.available_space()));

        self.networks.refresh(true);
        let network = elapsed
            .filter(|time| !time.is_zero() && !self.networks.is_empty())
            .map(|time| {
                let (received, transmitted) =
                    self.networks
                        .values()
                        .fold((0u64, 0u64), |(rx, tx), interface| {
                            (
                                rx.saturating_add(interface.received()),
                                tx.saturating_add(interface.transmitted()),
                            )
                        });
                NetworkRate {
                    received_per_second: rate(received, time),
                    transmitted_per_second: rate(transmitted, time),
                }
            });

        let logical_processors = self.system.cpus().len().max(1) as f32;
        let sentinel_pid = std::process::id();

        Snapshot {
            cpu_usage: elapsed.map(|_| self.system.global_cpu_usage()),
            memory: capacity(self.system.total_memory(), self.system.available_memory()),
            disk,
            network,
            uptime: System::uptime(),
            processes: self
                .system
                .processes()
                .values()
                .map(|process| {
                    let pid = process.pid().as_u32();
                    let start_time = process.start_time();
                    ProcessInfo {
                        pid,
                        name: process.name().to_string_lossy().into_owned(),
                        start_time,
                        cpu_usage: (process.cpu_usage() / logical_processors).clamp(0.0, 100.0),
                        can_terminate: cfg!(windows)
                            && pid != 0
                            && pid != sentinel_pid
                            && start_time != 0,
                        memory_usage: process.memory(),
                    }
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_capacity_is_unavailable() {
        assert!(capacity(0, 0).is_none());
        assert_eq!(capacity(100, 25).unwrap().used, 75);
        assert_eq!(capacity(100, 110).unwrap().used, 0);
    }

    #[test]
    fn network_rate_uses_elapsed_time() {
        assert_eq!(rate(1200, Duration::from_millis(1500)), 800.0);
    }
}
