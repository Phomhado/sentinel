param(
  [Parameter(Mandatory = $true)]
  [string]$Installer,
  [ValidateRange(0, 240)]
  [int]$SoakMinutes = 0,
  [string]$SoakReport = '',
  [string]$Screenshot = '',
  [switch]$Native
)

$ErrorActionPreference = 'Stop'
$installerPath = (Resolve-Path -LiteralPath $Installer).Path
$root = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$installPath = Join-Path ([IO.Path]::GetTempPath()) "Sentinel-smoke-$([Guid]::NewGuid().ToString('N'))"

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

  & (Join-Path $PSScriptRoot 'test-dashboard.ps1') -Executable $exe -SoakMinutes $SoakMinutes -SoakReport $SoakReport -Screenshot $Screenshot -Native:$Native
  Write-Output 'Installed dashboard loaded and displayed live metrics.'
} finally {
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
