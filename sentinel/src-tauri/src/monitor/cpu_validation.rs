use super::*;
use std::hint::black_box;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use windows::Win32::Foundation::FILETIME;
use windows::Win32::System::Threading::GetSystemTimes;

struct CpuTimes {
    idle: u64,
    kernel: u64,
    user: u64,
}

impl CpuTimes {
    fn read() -> Self {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        // SAFETY: The three output pointers refer to distinct writable FILETIME values.
        unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.unwrap();
        let ticks =
            |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
        Self {
            idle: ticks(idle),
            kernel: ticks(kernel),
            user: ticks(user),
        }
    }

    fn utilization_since(&self, previous: &Self) -> f64 {
        let elapsed = self.kernel - previous.kernel + self.user - previous.user;
        let idle = self.idle - previous.idle;
        100.0 * (1.0 - idle as f64 / elapsed as f64)
    }
}

#[test]
#[ignore = "runs controlled CPU workloads on a Windows machine"]
fn compares_cpu_with_windows_on_equal_sampling_windows() {
    const WINDOW: Duration = Duration::from_secs(2);
    const SAMPLES: usize = 5;
    const PERIOD_MS: u64 = 100;
    const STOP: u64 = u64::MAX;
    let workers = thread::available_parallelism().unwrap().get();
    assert!(
        workers <= 64,
        "GetSystemTimes is scoped to one Windows processor group"
    );

    let duty_ms = AtomicU64::new(0);
    let observations = thread::scope(|scope| {
        for index in 0..workers {
            let duty_ms = &duty_ms;
            scope.spawn(move || {
                thread::sleep(Duration::from_millis(
                    index as u64 * PERIOD_MS / workers as u64,
                ));
                loop {
                    let busy = duty_ms.load(Ordering::Relaxed);
                    if busy == STOP {
                        break;
                    }
                    let start = Instant::now();
                    while start.elapsed() < Duration::from_millis(busy) {
                        black_box(start.elapsed());
                    }
                    thread::sleep(Duration::from_millis(PERIOD_MS).saturating_sub(start.elapsed()));
                }
            });
        }
        // Signal workers to stop even if reading a Windows counter panics.
        struct StopWorkers<'a>(&'a AtomicU64);
        impl Drop for StopWorkers<'_> {
            fn drop(&mut self) {
                self.0.store(STOP, Ordering::Relaxed);
            }
        }
        let _stop = StopWorkers(&duty_ms);
        let mut results = Vec::new();
        let mut monitor = Monitor::new();
        for (label, busy, expected) in [
            ("idle", 0, 0.0..=20.0),
            ("moderate", 40, 25.0..=60.0),
            ("high", 85, 65.0..=100.0),
        ] {
            duty_ms.store(busy, Ordering::Relaxed);
            thread::sleep(WINDOW);
            let _ = monitor.sample();
            let mut previous = CpuTimes::read();
            let mut total = 0.0;
            let mut max_difference: f64 = 0.0;

            for sample in 1..=SAMPLES {
                thread::sleep(WINDOW);
                let before = CpuTimes::read();
                let sentinel = f64::from(monitor.sample().cpu_usage.unwrap());
                let after = CpuTimes::read();
                let reference = before.utilization_since(&previous);
                previous = after;
                let difference = (sentinel - reference).abs();
                println!(
                    "{label} {sample}: Sentinel {sentinel:.2}%, Windows {reference:.2}%, delta {difference:.2} pp"
                );
                total += reference;
                max_difference = max_difference.max(difference);
            }
            results.push((label, expected, total / SAMPLES as f64, max_difference));
        }
        results
    });

    for (label, expected, average, max_difference) in observations {
        println!("{label}: Windows mean {average:.2}%, maximum difference {max_difference:.2} pp");
        assert!(
            expected.contains(&average),
            "{label} workload fell outside its range"
        );
        assert!(
            max_difference <= 5.0,
            "{label} CPU measurement differed by more than 5 percentage points"
        );
    }
}
