# Windows validation for Sentinel 0.1.0

## CPU accuracy

The controlled test uses five two-second samples at each load level. Sentinel reads the Windows PDH idle-time counter. The reference calculates busy time from changes in idle, kernel and user time reported by Windows `GetSystemTimes` over the same interval. The test allows a maximum difference of five percentage points per sample and verifies that the load reaches the intended range. This reference measures occupied CPU time. Task Manager can display a different metric or sampling window.

| Load | Windows mean | Largest absolute difference |
| --- | ---: | ---: |
| Idle | 2.91% | 0.94 percentage points |
| Moderate | 48.31% | 0.32 percentage points |
| High | 87.78% | 0.81 percentage points |

These results came from Windows 11 Home x64, build 26300, with 16 logical processors. The reference test targets hosts with up to 64 logical processors in one processor group. Run it on a quiet validation host from the `sentinel/` app directory:

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib compares_cpu_with_windows_on_equal_sampling_windows -- --ignored --nocapture
```

## Resource use and stability

Build the release and run the dashboard test with a temporary WebView2 profile. The report records CPU as a percentage of total machine capacity, private memory and working sets for Sentinel and its WebView2 descendants. Working sets can count shared pages more than once. The test also checks that metrics remain present, the dashboard responds and uptime advances.

```powershell
npm run tauri -- build --bundles nsis -- --locked
.\scripts\test-dashboard.ps1 -Executable .\src-tauri\target\release\sentinel.exe -SoakMinutes 30 -SoakReport .\src-tauri\target\soak-v0.1.0.jsonl
```

## Process permissions

The bundled main window is granted only the three Sentinel commands. To end a process, Sentinel first reads its creation time with a query-only handle and displays a confirmation. The termination request opens a handle with query and termination permissions, verifies the exact creation timestamp on that handle, checks whether Windows marks the process as critical, and uses that same handle to end it. Sentinel refuses its own main process and PID 0, runs with the user's permissions and reports access denied when Windows refuses the operation.

The automated tests cover a stale creation timestamp, self-protection and termination of a disposable child process. The local dashboard test confirms the same action through the release executable. GitHub Actions checks the installed window's rendered CPU, memory and disk gauges using Windows UI Automation. Elevated WebView2 hosts can ignore the debugging-port environment override used by the local test. [Microsoft WebView2 issue](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645)

## Clean Windows installation

Use a fresh Windows 10 x64 guest and a fresh Windows 11 x64 guest with a standard user and no development toolchain. For each environment, record the OS build, WebView2 availability, installer SHA-256 and results:

1. Retrieve the candidate installer and checksum from the distribution artifact. Calculate the SHA-256 with Windows PowerShell's `Get-FileHash` and compare it to the checksum file.
2. Run the installer interactively as that user. Record any SmartScreen prompt and confirm that setup completes, including WebView2 setup if it was missing.
3. Start Sentinel from the Start menu. Confirm that CPU, memory, system disk and processes update. Check the network readings when the guest has an active network interface.
4. Close Sentinel and uninstall it from **Settings → Apps**. Confirm that the entry, Start menu shortcut and installed executable are removed.

The developer host and GitHub's Windows Server runners do not satisfy these two clean-client checks. Keep the public release pending until both checks pass. If the draft contains a rebuild with a different checksum, repeat the two checks with the draft's installer before publishing. Once the release is public, download both assets while signed out of GitHub and verify the downloaded installer against its published checksum.
