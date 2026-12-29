param([Parameter(Mandatory = $true)][int]$RootProcessId)

$ErrorActionPreference = 'Stop'
$processGroups = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId |
  Group-Object ParentProcessId -AsHashTable
$pending = [Collections.Generic.Queue[int]]::new()
$seen = [Collections.Generic.HashSet[int]]::new()
$pending.Enqueue($RootProcessId)

$samples = while ($pending.Count) {
  $processId = $pending.Dequeue()
  if (-not $seen.Add($processId)) { continue }
  $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
  if (-not $process) { continue }
  [ordered]@{
    id = $processId
    started = $process.StartTime.Ticks.ToString()
    cpuMs = $process.TotalProcessorTime.TotalMilliseconds
    privateBytes = $process.PrivateMemorySize64
    workingSetBytes = $process.WorkingSet64
  }
  foreach ($child in $processGroups[[uint32]$processId]) {
    $pending.Enqueue([int]$child.ProcessId)
  }
}

[ordered]@{
  logicalProcessors = [Environment]::ProcessorCount
  processes = @($samples)
} | ConvertTo-Json -Depth 4 -Compress
