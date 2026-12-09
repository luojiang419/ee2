param(
    [Parameter(Mandatory = $true)][int]$GamePid,
    [Parameter(Mandatory = $true)][string]$OutputDirectory,
    [int]$IntervalSeconds = 30
)

$ErrorActionPreference = 'Stop'
if ($GamePid -le 0 -or $IntervalSeconds -lt 10) { throw 'Invalid game PID or capture interval' }
$workspace = Split-Path -Parent $PSScriptRoot
$sampleProbe = Join-Path $workspace 'EE2X远航版独立项目\01-启动器源码\EE2X远航版启动器\src-tauri\resources\live\Read-EndgameScore.ps1'
$unitProbe = Join-Path $workspace '临时验收\赛后统计探针\Read-LiveUnitObjectEvidence.ps1'
$techProbe = Join-Path $workspace '临时验收\赛后统计探针\Read-ResearchedTechNodes.ps1'
$fullDirectory = Join-Path $OutputDirectory 'rich-evidence'
New-Item -ItemType Directory -Path $fullDirectory -Force | Out-Null
try { (Get-Process -Id $PID).PriorityClass = 'BelowNormal' } catch { }
$index = 0

while ($true) {
    $started = Get-Date
    $index++
    $prefix = '{0:000000}-{1}' -f $index, $started.ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ')
    try {
        $sampleJson = & $sampleProbe -LiveSample -GamePid $GamePid
        $sample = $sampleJson | ConvertFrom-Json
        if ($sample.phase -notin @('playing', 'endgame')) { throw "Game is not active: $($sample.phase)" }
        $samplePath = Join-Path $fullDirectory "$prefix-players.json"
        $sampleJson | Set-Content -LiteralPath $samplePath -Encoding utf8
        if ($sample.phase -eq 'playing') {
            try {
                $unitPath = Join-Path $fullDirectory "$prefix-all-units.json"
                for ($attempt = 1; $attempt -le 4; $attempt++) {
                    try {
                        & $unitProbe -SampleJson $sampleJson -OutputPath $unitPath
                        break
                    }
                    catch {
                        if ($attempt -eq 4 -or $_.Exception.Message -notmatch 'changed during capture') { throw }
                        Start-Sleep -Milliseconds (100 * $attempt)
                    }
                }
            }
            catch {
                [ordered]@{ capturedAt = (Get-Date).ToUniversalTime().ToString('o');
                    gameSeconds = $sample.durationSeconds; error = $_.Exception.Message } |
                    ConvertTo-Json -Compress | Add-Content -LiteralPath (Join-Path $fullDirectory 'errors.jsonl') -Encoding utf8
            }
        }
        if ($index % 2 -eq 0 -or $sample.phase -eq 'endgame') {
            try { & $techProbe -LiveSample -GamePid $GamePid -OutputPath (Join-Path $fullDirectory "$prefix-tech-nodes.json") }
            catch {
                [ordered]@{ capturedAt = (Get-Date).ToUniversalTime().ToString('o');
                    gameSeconds = $sample.durationSeconds; error = "Tech nodes: $($_.Exception.Message)" } |
                    ConvertTo-Json -Compress | Add-Content -LiteralPath (Join-Path $fullDirectory 'errors.jsonl') -Encoding utf8
            }
        }
        if ($sample.phase -eq 'endgame') { break }
    }
    catch {
        [ordered]@{ capturedAt = (Get-Date).ToUniversalTime().ToString('o'); error = $_.Exception.Message } |
            ConvertTo-Json -Compress | Add-Content -LiteralPath (Join-Path $fullDirectory 'errors.jsonl') -Encoding utf8
        if (-not (Get-Process -Id $GamePid -ErrorAction SilentlyContinue)) { break }
    }
    $elapsed = ((Get-Date) - $started).TotalSeconds
    Start-Sleep -Seconds ([math]::Max(1, [math]::Ceiling($IntervalSeconds - $elapsed)))
}
