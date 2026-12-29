param([Parameter(Mandatory = $true)][int]$ProcessId)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$process = Get-Process -Id $ProcessId
$timeout = [Diagnostics.Stopwatch]::StartNew()
$expected = @('CPU', 'Memory', 'System disk')
$role = [Windows.Automation.PropertyCondition]::new(
  [Windows.Automation.AutomationElement]::ControlTypeProperty,
  [Windows.Automation.ControlType]::ProgressBar
)
while ($timeout.Elapsed.TotalSeconds -lt 45) {
  $process.Refresh()
  if ($process.HasExited) { throw "Sentinel exited before rendering (code $($process.ExitCode))." }
  if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
    try {
      $window = [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
      $names = @($window.FindAll([Windows.Automation.TreeScope]::Descendants, $role) |
        ForEach-Object { $_.Current.Name })
      $missing = @($expected | Where-Object { $_ -notin $names })
      if (-not $missing.Count) {
        Write-Output 'Sentinel rendered the CPU, memory and system disk metrics in its desktop window.'
        exit 0
      }
    } catch [Windows.Automation.ElementNotAvailableException] {
      # WebView2 can replace its accessibility tree while loading the first snapshot.
    }
  }
  Start-Sleep -Milliseconds 500
}

throw "The desktop window did not expose the expected metrics. Progress bars seen: $($names -join ', ')."
