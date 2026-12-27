param(
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [int]$IntervalSeconds = 3,
    [int]$MaxMinutes = 120
)

$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputPath) { throw 'Refusing to append to existing evidence' }
$probe = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'Read-EndgameScore.ps1'
$deadline = (Get-Date).AddMinutes($MaxMinutes)

while ((Get-Date) -lt $deadline) {
    try {
        $baseCommand = "& '$probe' -LiveSample"
        $encodedBaseCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($baseCommand))
        $sampleJson = ((& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedBaseCommand) -join [Environment]::NewLine)
        $null = & $probe -LiveSample
        $sample = $sampleJson | ConvertFrom-Json
        $record = [ordered]@{
            capturedAt = (Get-Date).ToUniversalTime().ToString('o')
            schemaVersion = 'live-queues-1'
            processId = $sample.processId
            executableHash = 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D'
            phase = $sample.phase
            durationSeconds = $sample.durationSeconds
            producers = @()
            techTasks = @()
        }
        if ($sample.phase -in @('playing', 'playing_candidate', 'endgame')) {
            $reader = [GameMemoryReader]::new([int]$sample.processId)
            try {
                $map = $reader.U32(0xDB3494)
                if ($reader.U32($map) -ne 0xBE8304) { throw 'UnitMap vtable mismatch' }
                $hash = $reader.U32($map + 0x14)
                $headsPointer = $reader.U32($hash)
                $bucketCount = $reader.U32($hash + 4)
                $expected = $reader.U32($map + 4)
                if ($bucketCount -lt 1 -or $bucketCount -gt 1048576 -or
                    ($bucketCount -band ($bucketCount - 1)) -ne 0 -or $expected -gt 100000) {
                    throw 'UnitMap bounds invalid'
                }
                $heads = $reader.Bytes($headsPointer, 4 * $bucketCount)
                $seen = [Collections.Generic.HashSet[uint32]]::new()
                $producers = @()
                for ($bucket = 0; $bucket -lt $bucketCount; $bucket++) {
                    $node = [BitConverter]::ToUInt32($heads, 4 * $bucket)
                    while ($node) {
                        if (-not $seen.Add($node) -or $seen.Count -gt 100000) { throw 'UnitMap chain invalid' }
                        $unit = $reader.U32($node + 4)
                        if ($reader.U32($unit) -ne 0xBE7F54) { throw 'Unit vtable mismatch' }
                        $type = $reader.U32($unit + 0x40)
                        if ($reader.U32($type) -ne 0xBE85BC) { throw 'UnitType vtable mismatch' }
                        $abilityTable = $reader.U32($type + 0x180)
                        $produce = $reader.U32($abilityTable + 20)
                        if ($produce) {
                            if ($reader.U32($produce) -ne 0xBE77CC) { throw 'Produce ability vtable mismatch' }
                            $ai = $reader.U32($unit + 0x5C)
                            if ($reader.U32($ai) -ne 0xBE7F90) { throw 'UnitAI vtable mismatch' }
                            $goal = $reader.U32($ai + 4)
                            [byte[]]$raw = @()
                            if ($goal) { $raw = $reader.Bytes($goal, 0x80) }
                            $stable = $goal -eq $reader.U32($ai + 4)
                            if ($goal -and $stable) {
                                $stable = [Convert]::ToBase64String($raw) -eq
                                    [Convert]::ToBase64String($reader.Bytes($goal, 0x80))
                            }
                            $unitId = $reader.U32($unit + 0x3C)
                            $producers += [ordered]@{
                                unitId = $unitId
                                ownerSlotFromId = ($unitId -shr 27)
                                typeName = $reader.Utf8Z($reader.U32($type + 8), 128)
                                currentUpgradeIdRaw = [BitConverter]::ToInt32($reader.Bytes($type + 0x2A4, 4), 0)
                                goalAddress = if ($goal) { '0x{0:X}' -f $goal } else { $null }
                                goalVtable = if ($goal) { '0x{0:X}' -f [BitConverter]::ToUInt32($raw, 0) } else { $null }
                                goalGameTimeSeconds = if ($goal) { [BitConverter]::ToSingle($raw, 0x28) } else { $null }
                                goalElapsedSeconds = if ($goal) { [BitConverter]::ToSingle($raw, 0x5C) } else { $null }
                                goalRawBase64 = if ($goal) { [Convert]::ToBase64String($raw) } else { $null }
                                stableDoubleRead = $stable
                            }
                        }
                        $node = $reader.U32($node)
                    }
                }
                if ($seen.Count -ne $expected -or $map -ne $reader.U32(0xDB3494) -or
                    [Convert]::ToBase64String($heads) -ne [Convert]::ToBase64String($reader.Bytes($headsPointer, 4 * $bucketCount))) {
                    throw 'UnitMap changed during sample'
                }
                $record.producers = $producers

                $game = $reader.U32(0xD8F31C)
                $playerArray = $reader.U32($game + 0x18)
                $tasks = @()
                foreach ($player in $sample.players) {
                    $slot = [int]$player.playerId
                    $playerPointer = $reader.U32($playerArray + 4 * $slot)
                    if ($reader.U32($playerPointer + 0x44) -ne $slot) { throw 'Player slot mismatch' }
                    $tree = $reader.U32($playerPointer + 0x94)
                    if ($reader.U32($tree) -ne 0xBDF2D8) { throw 'TechTree vtable mismatch' }
                    foreach ($offset in @(0x18, 0x28)) {
                        $pointer = $reader.U32($tree + $offset)
                        $count = $reader.U32($tree + $offset + 4)
                        if ($count -gt 256 -or ($count -gt 0 -and $pointer -eq 0)) { throw 'Tech task array bounds invalid' }
                        [byte[]]$raw = @()
                        if ($count) { $raw = $reader.Bytes($pointer, 60 * $count) }
                        $stable = $pointer -eq $reader.U32($tree + $offset) -and $count -eq $reader.U32($tree + $offset + 4)
                        if ($count -and $stable) {
                            $stable = [Convert]::ToBase64String($raw) -eq
                                [Convert]::ToBase64String($reader.Bytes($pointer, 60 * $count))
                        }
                        $tasks += [ordered]@{
                            slot = $slot
                            offset = '0x{0:X}' -f $offset
                            count = $count
                            pointer = if ($pointer) { '0x{0:X}' -f $pointer } else { $null }
                            rawBase64 = [Convert]::ToBase64String($raw)
                            stableDoubleRead = $stable
                        }
                    }
                }
                $record.techTasks = $tasks
            } finally {
                $reader.Dispose()
            }
        }
        Add-Content -LiteralPath $OutputPath -Value ($record | ConvertTo-Json -Depth 7 -Compress) -Encoding utf8
    } catch {
        Add-Content -LiteralPath $OutputPath -Value (([ordered]@{
            capturedAt = (Get-Date).ToUniversalTime().ToString('o')
            error = $_.Exception.Message
        }) | ConvertTo-Json -Compress) -Encoding utf8
    }
    Start-Sleep -Seconds ([Math]::Max(3, $IntervalSeconds))
}
