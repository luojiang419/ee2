param([Parameter(Mandatory = $true)][string]$GameRoot)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = $PSScriptRoot
function Invoke-ProbeJson {
    param([Parameter(Mandatory = $true)][string]$ScriptPath, [Parameter(Mandatory = $true)][string[]]$Arguments)
    $command = "& '$($ScriptPath.Replace("'", "''"))'"
    foreach ($argument in $Arguments) {
        $command += if ($argument.StartsWith('-')) { " $argument" } else { " '$($argument.Replace("'", "''"))'" }
    }
    $encodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
    $output = (& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedCommand) -join [Environment]::NewLine
    if ($LASTEXITCODE -ne 0) { throw "Probe failed: $(Split-Path -Leaf $ScriptPath)" }
    $start = $output.IndexOf('{')
    if ($start -lt 0) { throw "Probe returned no JSON: $(Split-Path -Leaf $ScriptPath)" }
    return ($output.Substring($start) | ConvertFrom-Json)
}

function Invoke-ProbeFile {
    param([Parameter(Mandatory = $true)][string]$ScriptPath, [Parameter(Mandatory = $true)][string[]]$Arguments)
    $command = "& '$($ScriptPath.Replace("'", "''"))'"
    foreach ($argument in $Arguments) {
        $command += if ($argument.StartsWith('-')) { " $argument" } else { " '$($argument.Replace("'", "''"))'" }
    }
    $encodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
    $null = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedCommand
    if ($LASTEXITCODE -ne 0) { throw "Probe failed: $(Split-Path -Leaf $ScriptPath)" }
}

$sample = Invoke-ProbeJson -ScriptPath (Join-Path $root 'Read-EndgameScore.ps1') -Arguments @('-GameRoot', $GameRoot, '-LiveSample')
if ($sample.phase -notin @('playing', 'playing_candidate')) { throw "Active match required, got $($sample.phase)" }

$temporaryRoot = Join-Path ([IO.Path]::GetTempPath()) ("ee2x-live-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporaryRoot | Out-Null
try {
    $objectsPath = Join-Path $temporaryRoot 'objects.json'
    $techPath = Join-Path $temporaryRoot 'tech.json'
    $env:EE2_LIVE_BASE_PROBE = Join-Path $root 'Read-EndgameScore.ps1'
    Invoke-ProbeFile -ScriptPath (Join-Path $root 'Read-LiveUnitObjectEvidence.ps1') -Arguments @('-GameRoot', $GameRoot, '-OutputPath', $objectsPath)
    Invoke-ProbeFile -ScriptPath (Join-Path $root 'Read-ResearchedTechNodes.ps1') -Arguments @('-GameRoot', $GameRoot, '-LiveSample', '-OutputPath', $techPath)
    $objects = Get-Content -Raw -LiteralPath $objectsPath | ConvertFrom-Json
    $tech = Get-Content -Raw -LiteralPath $techPath | ConvertFrom-Json
    if ($objects.executableHash -ne $sample.executableHash -or $tech.executableHash -ne $sample.executableHash) { throw 'Probe executable hashes disagree' }
    if ($objects.processId -ne $sample.processId -or $tech.processId -ne $sample.processId) { throw 'Probe process IDs disagree' }
    [ordered]@{
        schemaVersion = 'launcher-live-sandbox-snapshot-1'
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        sourceKind = 'read_only_game_memory'
        executableHash = $sample.executableHash
        processId = $sample.processId
        gameSeconds = $sample.durationSeconds
        match = $sample
        objects = [ordered]@{ validation = $objects.validation; count = $objects.count; units = $objects.units }
        technology = [ordered]@{ players = $tech.players }
    } | ConvertTo-Json -Depth 9
}
finally {
    if ([IO.Directory]::Exists($temporaryRoot)) { [IO.Directory]::Delete($temporaryRoot, $true) }
}
