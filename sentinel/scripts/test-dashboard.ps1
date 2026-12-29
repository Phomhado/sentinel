param(
  [Parameter(Mandatory = $true)][string]$Executable,
  [ValidateRange(0, 240)][int]$SoakMinutes = 0,
  [string]$SoakReport = '',
  [string]$Screenshot = '',
  [switch]$Native
)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
$app = $null
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$profile = Join-Path $tempRoot "Sentinel-WebView-test-$([Guid]::NewGuid().ToString('N'))"
if (-not $Native) {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  $port = ([Net.IPEndPoint]$listener.LocalEndpoint).Port
  $listener.Stop()
}

try {
  $previousArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
  $previousProfile = $env:WEBVIEW2_USER_DATA_FOLDER
  try {
    if (-not $Native) { $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$port" }
    $env:WEBVIEW2_USER_DATA_FOLDER = $profile
    $app = Start-Process -FilePath $exe.FullName -WorkingDirectory $exe.DirectoryName -PassThru
  } finally {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousArgs
    $env:WEBVIEW2_USER_DATA_FOLDER = $previousProfile
  }

  if ($Native) {
    powershell.exe -NoProfile -STA -File (Join-Path $PSScriptRoot 'check-native-dashboard.ps1') -ProcessId $app.Id
  } else {
    $testOptions = @($app.Id, $SoakMinutes)
    if ($SoakReport -or $Screenshot) {
      $testOptions += if ($SoakReport) { $SoakReport } else { '-' }
    }
    if ($Screenshot) { $testOptions += $Screenshot }
    node (Join-Path $PSScriptRoot 'test-installed-ui.mjs') $port @testOptions
  }
  if ($LASTEXITCODE -ne 0) { throw 'Sentinel dashboard validation failed.' }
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
  $directory = Get-Item -LiteralPath $profile -ErrorAction SilentlyContinue
  if ($directory -and $directory.FullName -eq $profile -and $directory.Parent.FullName -eq $tempRoot.TrimEnd('\') -and
      -not ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
  }
}
