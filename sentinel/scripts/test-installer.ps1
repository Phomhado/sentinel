param(
  [Parameter(Mandatory = $true)]
  [string]$Installer
)

$ErrorActionPreference = 'Stop'
$installerPath = (Resolve-Path -LiteralPath $Installer).Path
$root = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$installPath = Join-Path ([IO.Path]::GetTempPath()) "Sentinel-smoke-$([Guid]::NewGuid().ToString('N'))"
$app = $null

function Get-SentinelEntry {
  Get-ItemProperty -Path "$root\*" -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -eq 'Sentinel' }
}

if (Get-SentinelEntry) {
  throw 'This Windows account already has Sentinel installed. Use a clean account for the installer test.'
}

try {
  $setup = Start-Process -FilePath $installerPath -ArgumentList "/S /D=$installPath" -Wait -PassThru
  if ($setup.ExitCode -ne 0) { throw "Installer exited with code $($setup.ExitCode)." }

  $exe = Join-Path $installPath 'sentinel.exe'
  if (-not (Test-Path -LiteralPath $exe)) { throw "Installed executable missing at $exe." }
  if (-not (Get-SentinelEntry)) { throw 'Sentinel was not registered in Installed apps.' }

  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  $port = ([Net.IPEndPoint]$listener.LocalEndpoint).Port
  $listener.Stop()
  $previousArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
  try {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$port"
    $app = Start-Process -FilePath $exe -WorkingDirectory $installPath -PassThru
  } finally {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousArgs
  }

  node (Join-Path $PSScriptRoot 'test-installed-ui.mjs') $port
  if ($LASTEXITCODE -ne 0) { throw 'Installed dashboard smoke test failed.' }
  Write-Output 'Installed dashboard loaded, received live metrics, and accepted a process search.'
} finally {
  if ($app) {
    $app.Refresh()
    if (-not $app.HasExited) {
      if (-not $app.CloseMainWindow() -or -not $app.WaitForExit(5000)) {
        Stop-Process -Id $app.Id -Force
        $app.WaitForExit()
      }
    }
  }
  $uninstaller = Join-Path $installPath 'uninstall.exe'
  if (Test-Path -LiteralPath $uninstaller) {
    $remove = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru
    if ($remove.ExitCode -ne 0) { throw "Uninstaller exited with code $($remove.ExitCode)." }
    if ((Test-Path -LiteralPath (Join-Path $installPath 'sentinel.exe')) -or (Get-SentinelEntry)) {
      throw 'The Sentinel executable or Installed apps entry remains after uninstall.'
    }
    Write-Output 'Uninstall removed the executable and Installed apps entry.'
  } elseif (Test-Path -LiteralPath $installPath) {
    throw "The test install has no uninstaller at $uninstaller."
  }
}
