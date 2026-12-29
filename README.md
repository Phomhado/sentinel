# Sentinel

Sentinel is a desktop system monitor for Windows 10 and 11, x64. It shows CPU, memory, free space on the Windows system volume, network activity and running processes.

![Sentinel dashboard with CPU, memory, disk and network cards and a searchable process list](docs/sentinel-dashboard.png)

## Install on Windows

1. Open [GitHub Releases](https://github.com/Phomhado/sentinel/releases) and download the Windows x64 file ending in `-setup.exe`.
2. Run the installer and open **Sentinel** from the Start menu. The installer uses the current Windows account. If needed, it downloads Microsoft's WebView2 runtime.
3. To remove Sentinel, open **Settings → Apps → Installed apps**, select **Sentinel**, and choose **Uninstall**.

End users only need Windows and the installer. Download the accompanying `.sha256` file. Compare its hash with the output of `Get-FileHash .\Sentinel_0.1.0_x64-setup.exe -Algorithm SHA256` before running the installer.

The installer is unsigned and Windows SmartScreen may display a warning. See the [Windows validation report](docs/windows-validation.md) for test results, clean Windows installation status and known limits.

## Using Sentinel

- **CPU** shows total utilization across logical processors. It needs two samples. Windows Task Manager can show a different value because it uses a different sampling window and may account for CPU frequency.
- **Memory** is total physical memory minus the memory Windows reports as available.
- **System disk** is capacity minus free space on the volume in `SystemDrive`. It updates at most once every five seconds.
- **Network** totals receive and transmit bytes per second across the interfaces returned by sysinfo. It needs two samples. Windows may exclude disconnected or software interfaces from those counters.
- **Processes** supports a case-insensitive name or PID search and sortable columns. **End** force-closes the selected process after confirmation. Windows can deny access to protected processes. Sentinel also blocks termination of its own main process.
- **Refresh interval** offers 1, 2, 5 and 10 seconds, defaults to 2 seconds and is saved for the current user.

![Confirmation dialog for ending a disposable ping process](docs/sentinel-termination.png)

## Build and test

Install Node.js 22.12 or newer, Rust 1.95 or newer, MSVC C++ Build Tools and the Windows SDK. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the Windows setup.

From the repository root:

```powershell
cd sentinel
npm ci
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri dev
```

Build the Windows installer:

```powershell
npm run tauri -- build --bundles nsis -- --locked
```

The setup executable is written to `sentinel/src-tauri/target/release/bundle/nsis/` relative to the repository root. On a clean Windows account, run the smoke test against that executable:

```powershell
.\scripts\test-installer.ps1 -Installer .\src-tauri\target\release\bundle\nsis\Sentinel_0.1.0_x64-setup.exe
```

The smoke test checks installation and Windows app registration, opens the installed dashboard, waits for live CPU, memory and disk measurements, checks search, sorting, saved settings and termination of a disposable process, and verifies removal of the executable and registration. For manual validation, compare CPU over several samples with Task Manager, compare memory total and available memory with Windows, compare disk capacity and free space with the system volume's properties, and observe network rates during a download.

## Architecture

React sends one Tauri IPC request per refresh. The Rust monitor reuses sysinfo collectors for CPU, memory, disks, network interfaces and processes. The UI schedules the next poll after the current one finishes and retains the last successful snapshot if a poll fails. Process filtering and sorting run locally. Windows process termination checks the creation time using the same native process handle that receives the termination request.

## Release

The first public version is `0.1.0`. Update the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json` for each release. A matching Git tag such as `v0.1.0` triggers the Windows build, smoke test and GitHub release draft with the installer and checksum. Review the draft before publishing it.

## License

[MIT](LICENSE)
