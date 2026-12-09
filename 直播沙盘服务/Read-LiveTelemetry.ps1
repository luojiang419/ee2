param(
    [string]$GameRoot = 'G:\EE2XYH\Empire Earth II',
    [int]$GamePid = 0,
    [switch]$IncludeUnits
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$workspace = Split-Path -Parent $PSScriptRoot
$liveProbe = Join-Path $workspace 'EE2X远航版独立项目\01-启动器源码\EE2X远航版启动器\src-tauri\resources\live\Read-EndgameScore.ps1'
$unitProbe = Join-Path $workspace '临时验收\赛后统计探针\Read-LiveUnitObjectEvidence.ps1'
$sampleJson = & $liveProbe -GameRoot $GameRoot -LiveSample -GamePid $GamePid
$sample = $sampleJson | ConvertFrom-Json
if ($sample.phase -notin @('playing', 'endgame')) { throw "Game is not in a live match: $($sample.phase)" }
if (@($sample.players).Count -lt 2 -or -not $sample.gameInstance -or -not $sample.processStartedAt) { throw 'Incomplete match identity' }
if (@($sample.players | Where-Object { $null -eq $_.teamCandidate }).Count -gt 0) { throw 'Unverified team identity' }

$identityBytes = [System.Text.Encoding]::UTF8.GetBytes("$($sample.processStartedAt)|$($sample.gameInstance)|$($sample.executableHash)")
$matchId = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($identityBytes)).ToLowerInvariant()
$liveCounts = @{}
$liveExtras = @{}
$liveUnitTypes = @{}
$liveUnitTotals = @{}
# PlayerStatsLog is the game's own per-player event stream. These full-file hashes
# share the validated PE layout/code sections used by the offsets below.
if ($sample.executableHash -in @(
    '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9',
    '3908DB6B2C230464713DB52FAE72411FA023DB2F7DFCAAF1071585D3E38B4DDB',
    'CFCC4AA5A6A619C32F0D22F25DC32297ED8A3B7289A07B98107C8096D639354D'
)) {
    $reader = [GameMemoryReader]::new([int]$sample.processId)
    try {
        foreach ($sourcePlayer in $sample.players) {
            $flagEvents = $null
            try {
                $stats = $reader.U32(0xD8F3A0 + 4 * $sourcePlayer.playerId)
                $log = $reader.U32($stats + 0x8C4)
                if (-not $log -or $reader.U32($log) -ne 0xBD88A8) { throw 'PlayerStatsLog layout mismatch' }
                $pointer = $reader.U32($log + 4)
                $count = $reader.U32($log + 8)
                if ($count -lt 1 -or $count -gt 100000 -or -not $pointer) { throw 'PlayerStatsLog event array invalid' }
                $bytes = $reader.Bytes($pointer, 12 * $count)
                if ($pointer -ne $reader.U32($log + 4) -or $count -ne $reader.U32($log + 8) -or
                    $log -ne $reader.U32($stats + 0x8C4) -or
                    [Convert]::ToBase64String($bytes) -ne [Convert]::ToBase64String($reader.Bytes($pointer, 12 * $count))) {
                    throw 'PlayerStatsLog changed during capture'
                }
                $military = 0; $civilian = 0; $buildings = 0; $routes = 0; $flagEvents = 0; $lastTime = 0.0
                $history = [System.Collections.Generic.List[object]]::new()
                $nextHistoryIndex = 0
                for ($i = 0; $i -lt $count; $i++) {
                    $offset = 12 * $i
                    $time = [BitConverter]::ToSingle($bytes, $offset)
                    $type = [BitConverter]::ToInt32($bytes, $offset + 4)
                    $payload = [BitConverter]::ToInt32($bytes, $offset + 8)
                    if (-not [float]::IsFinite($time) -or $time -lt $lastTime -or
                        $time -gt $sample.durationSeconds + 10) { throw 'PlayerStatsLog event time invalid' }
                    $lastTime = $time
                    while ($nextHistoryIndex -lt 96 -and $time -gt $sample.durationSeconds * $nextHistoryIndex / 95.0) {
                        $pointTime = [math]::Round($sample.durationSeconds * $nextHistoryIndex / 95.0, 3)
                        $history.Add(@($pointTime, $civilian, $military, ($civilian + $military), $buildings, $routes))
                        $nextHistoryIndex++
                    }
                    if ($time -gt $sample.durationSeconds) { break }
                    if ($type -eq 3 -or $type -eq 4) {
                        $delta = if ($type -eq 3) { 1 } else { -1 }
                        switch ($payload) {
                            0 { $military += $delta }
                            1 { $civilian += $delta }
                            3 { $buildings += $delta }
                        }
                    } elseif ($type -eq 10) { $routes++ }
                    elseif ($type -eq 11) { $routes-- }
                    elseif ($type -eq 12) { $flagEvents++ }
                    if ($military -lt 0 -or $civilian -lt 0 -or $buildings -lt 0 -or $routes -lt 0 -or
                        $military -gt 100000 -or $civilian -gt 100000 -or $buildings -gt 100000 -or $routes -gt 100000) {
                        throw 'PlayerStatsLog count invalid'
                    }
                }
                while ($nextHistoryIndex -lt 96) {
                    $pointTime = [math]::Round($sample.durationSeconds * $nextHistoryIndex / 95.0, 3)
                    $history.Add(@($pointTime, $civilian, $military, ($civilian + $military), $buildings, $routes))
                    $nextHistoryIndex++
                }
                $liveCounts[[int]$sourcePlayer.playerId] = @{
                    militaryCount = $military; civilianCount = $civilian;
                    populationCount = $military + $civilian; buildingCount = $buildings;
                    tradeRouteCount = $routes; historyCounts = $history.ToArray()
                }
            } catch {
                [Console]::Error.WriteLine("Live count scan withheld for slot $($sourcePlayer.playerId): $($_.Exception.Message)")
            }
            try {
                $slot = [int]$sourcePlayer.playerId
                $stats = $reader.U32(0xD8F3A0 + 4 * $slot)
                $game = $reader.U32(0xD8F31C)
                $playerArray = $reader.U32($game + 0x18)
                $player = $reader.U32($playerArray + 4 * $slot)
                if (-not $player -or $reader.U32($player + 0x44) -ne $slot) { throw 'Player identity changed' }
                $inventoryBytes = $reader.Bytes($player + 0xA8, 36)
                $remaining = @(for ($i = 0; $i -lt 9; $i++) {
                    $value = [BitConverter]::ToSingle($inventoryBytes, 4 * $i)
                    if (-not [float]::IsFinite($value) -or $value -lt 0 -or $value -gt 1e10) { throw 'Invalid resource inventory' }
                    [math]::Round([double]$value, 2)
                })
                $tree = $reader.U32($player + 0x94)
                if (-not $tree -or $reader.U32($tree) -ne 0xBDF2D8) { throw 'TechTree layout mismatch' }
                $researched = $reader.U32($tree + 0x4C)
                $nodes = $reader.U32($tree + 0x48)
                if ($researched -gt 20000 -or ($researched -gt 0 -and -not $nodes)) { throw 'Invalid researched-node array' }
                $land = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0xD0 + 4*$i) })
                $sea = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x110 + 4*$i) })
                $tradeTimes = @(for ($i = 0; $i -lt 16; $i++) { $reader.F32($stats + 0x90 + 4*$i) })
                $tradeTime = -1.0
                foreach ($value in $tradeTimes) {
                    if ($value -eq -1) { continue }
                    if (-not [float]::IsFinite($value) -or $value -lt 0 -or $value -gt $sample.durationSeconds + 10) { throw 'Invalid trade time' }
                    $tradeTime = [math]::Max($tradeTime, [double]$value)
                }
                $crownTimes = @(for ($i = 0; $i -lt 3; $i++) { $reader.F32($stats + 0x848 + 4*$i) })
                $flagTimes = @(for ($i = 0; $i -lt 8; $i++) { $reader.F32($stats + 0x854 + 4*$i) })
                $flagTechs = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x874 + 4*$i) })
                $flagsEarned = $reader.U32($stats + 0x8AC)
                $fealty = $reader.F32($stats + 0x8A4)
                if ($fealty -ne -1 -and (-not [float]::IsFinite($fealty) -or $fealty -lt 0 -or $fealty -gt $sample.durationSeconds + 10)) {
                    throw 'Invalid fealty time'
                }
                $made = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x718 + 4*$i) })
                $broken = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x758 + 4*$i) })
                $unitTributeGiven = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x618 + 4*$i) })
                $unitTributeReceived = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x658 + 4*$i) })
                $resourceTributeGiven = @(for ($i = 0; $i -lt 9*16; $i++) { $reader.U32($stats + 0x198 + 4*$i) })
                $resourceTributeReceived = @(for ($i = 0; $i -lt 9*16; $i++) { $reader.U32($stats + 0x3D8 + 4*$i) })
                $extra = [ordered]@{
                    currentEpochRaw = $reader.U32($tree + 0xC)
                    populationUsed = $reader.U32($player + 0x948)
                    militaryCrownSeconds = $crownTimes[0]; economyCrownSeconds = $crownTimes[1]; imperialCrownSeconds = $crownTimes[2]
                    flagsEarned = $flagsEarned
                    flagPossessionSeconds = (@($flagTimes | Measure-Object -Sum).Sum)
                    flagTechsResearched = (@($flagTechs | Measure-Object -Sum).Sum)
                    landTradeUnits = (@($land | Measure-Object -Sum).Sum)
                    seaTradeUnits = (@($sea | Measure-Object -Sum).Sum)
                    lastTradeTime = $tradeTime
                    numHeroes = $reader.U32($stats + 0x898)
                    numArmiesFormed = $reader.U32($stats + 0x89C)
                    numVassals = $reader.U32($stats + 0x8A0)
                    fealtySwornAt = $fealty
                    alliancesMade = (@($made | Measure-Object -Sum).Sum)
                    alliancesBroken = (@($broken | Measure-Object -Sum).Sum)
                    warplansSent = $reader.U32($stats + 0x7AC)
                    warplansReceived = $reader.U32($stats + 0x7B0)
                    unitTributeGiven = (@($unitTributeGiven | Measure-Object -Sum).Sum)
                    unitTributeReceived = (@($unitTributeReceived | Measure-Object -Sum).Sum)
                    resourceTributeGiven = (@($resourceTributeGiven | Measure-Object -Sum).Sum)
                    resourceTributeReceived = (@($resourceTributeReceived | Measure-Object -Sum).Sum)
                    researchedTechs = $researched
                    startingMilitaryTechs = $reader.U32($stats + 0x7CC)
                    startingEconomyTechs = $reader.U32($stats + 0x7D0)
                    startingImperialTechs = $reader.U32($stats + 0x7D4)
                    timeSpentInFullmap = $reader.F32($stats + 0x7B4)
                }
                if ($null -eq $flagEvents -or $flagsEarned -ne $flagEvents -or $flagsEarned -gt 1000) { $extra.Remove('flagsEarned') }
                foreach ($value in $crownTimes + $flagTimes) {
                    if (-not [float]::IsFinite($value) -or $value -lt 0 -or $value -gt $sample.durationSeconds + 10) {
                        throw 'Invalid possession time'
                    }
                }
                foreach ($key in @($extra.Keys)) {
                    $value = [double]$extra[$key]
                    if (-not [double]::IsFinite($value) -or ($value -lt 0 -and -not ($value -eq -1 -and $key -in @('lastTradeTime','fealtySwornAt'))) -or
                        $value -gt 1e9) { $extra.Remove($key) }
                }
                if ($reader.U32($player + 0x44) -ne $slot -or $nodes -ne $reader.U32($tree + 0x48) -or
                    $researched -ne $reader.U32($tree + 0x4C)) { throw 'Extended source changed during capture' }
                $liveExtras[$slot] = @{ statistics = $extra; remaining = $remaining }
            } catch {
                [Console]::Error.WriteLine("Extended scan withheld for slot $($sourcePlayer.playerId): $($_.Exception.Message)")
            }
            try {
                $slot = [int]$sourcePlayer.playerId
                $stats = $reader.U32(0xD8F3A0 + 4 * $slot)
                $base = $reader.U32($stats + 0x14)
                $count = $reader.U32($stats + 0x18)
                if ($count -gt 128 -or ($count -gt 0 -and -not $base)) { throw 'Unit type array invalid' }
                $typeManager = $reader.U32(0xD4ACA4)
                $typeNames = $reader.U32($typeManager + 0xC)
                $types = @(for ($index = 0; $index -lt $count; $index++) {
                    $bytes = $reader.Bytes($base + 0x1110 * $index, 0xDC)
                    $typeId = [BitConverter]::ToUInt32($bytes, 0)
                    if ($typeId -gt 100000) { throw 'Unit type ID invalid' }
                    $name = $reader.Utf8Z($typeNames + 32 * $typeId, 32)
                    if ($name -notmatch '^[A-Za-z0-9_ .-]{1,31}$') { throw 'Unit type name invalid' }
                    $dead = [BitConverter]::ToUInt32($bytes, 4)
                    $lostCost = [BitConverter]::ToSingle($bytes, 8)
                    $killedCost = [BitConverter]::ToSingle($bytes, 0xC)
                    $produced = [BitConverter]::ToUInt32($bytes, 0x10)
                    $initial = [BitConverter]::ToUInt32($bytes, 0x14)
                    if ($produced -lt $initial -or $produced -gt 1000000 -or $dead -gt 1000000 -or
                        -not [float]::IsFinite($lostCost) -or -not [float]::IsFinite($killedCost) -or
                        $lostCost -lt 0 -or $killedCost -lt 0 -or $lostCost -gt 1e10 -or $killedCost -gt 1e10) {
                        throw 'Unit type counters invalid'
                    }
                    $killed = 0; $converted = 0
                    for ($other = 0; $other -lt 16; $other++) {
                        $converted += [BitConverter]::ToUInt32($bytes, 0x1C + 4*$other)
                        $killed += [BitConverter]::ToUInt32($bytes, 0x5C + 4*$other)
                    }
                    [ordered]@{ type = $name; produced = [int]($produced - $initial); lost = [int]$dead;
                        killed = [int]$killed; converted = [int]$converted;
                        killedCost = [math]::Round([double]$killedCost, 2); lostCost = [math]::Round([double]$lostCost, 2) }
                })
                if ($base -ne $reader.U32($stats + 0x14) -or $count -ne $reader.U32($stats + 0x18)) {
                    throw 'Unit type array changed during capture'
                }
                $producedTotal=0; $killedTotal=0; $convertedTotal=0; $killedCostTotal=0.0; $lostCostTotal=0.0
                foreach ($typeRow in $types) {
                    $producedTotal += [int]$typeRow['produced']
                    $killedTotal += [int]$typeRow['killed']
                    $convertedTotal += [int]$typeRow['converted']
                    $killedCostTotal += [double]$typeRow['killedCost']
                    $lostCostTotal += [double]$typeRow['lostCost']
                }
                $liveUnitTotals[$slot] = [ordered]@{
                    unitsProduced = $producedTotal; unitsKilled = $killedTotal; unitsConverted = $convertedTotal
                    killedCost = [math]::Round($killedCostTotal, 2); lostCost = [math]::Round($lostCostTotal, 2)
                }
                $liveUnitTypes[$slot] = $types
            } catch {
                [Console]::Error.WriteLine("Unit type scan withheld for slot $($sourcePlayer.playerId): $($_.Exception.Message)")
            }
        }
    } finally { $reader.Dispose() }
}
$resourceNames = @('Food','Wood','Stone','Gold','Tin','Iron','Saltpeter','Oil','Uranium')
$players = @($sample.players | ForEach-Object {
    $counts = $liveCounts[[int]$_.playerId]
    $extended = $liveExtras[[int]$_.playerId]
    $unitTypes = $liveUnitTypes[[int]$_.playerId]
    $unitTotals = $liveUnitTotals[[int]$_.playerId]
    $collected = [double](@($_.detailedStats.collected | Measure-Object -Sum).Sum)
    $spent = [double](@($_.detailedStats.spent | Measure-Object -Sum).Sum)
    $resourceRows = @(for ($i = 0; $i -lt $resourceNames.Count; $i++) {
        [ordered]@{
            name = $resourceNames[$i]
            collected = [math]::Round([double]$_.detailedStats.collected[$i], 2)
            spent = [math]::Round([double]$_.detailedStats.spent[$i], 2)
            bought = [math]::Round([double]$_.detailedStats.bought[$i], 2)
            sold = [math]::Round([double]$_.detailedStats.sold[$i], 2)
            remaining = if ($extended) { [double]$extended.remaining[$i] } else { $null }
        }
    })
    $row = [ordered]@{
        slot = [int]$_.playerId
        name = [string]$_.name
        team = [int]$_.teamCandidate
        isObserver = [bool]$_.isObserver
        civilizationRaw = [int]$_.civilizationRaw
        score = [double]$_.totalScore
        deadUnits = [int]$_.detailedStats.totalDeadUnits
        territoriesClaimed = [int]$_.detailedStats.territoriesClaimed
        collected = [math]::Round($collected, 2)
        spent = [math]::Round($spent, 2)
        defeated = [bool]$_.defeated
        resources = $resourceRows
        statistics = [ordered]@{
            gameScore = [double]$_.gameScore
            militaryScore = [double]$_.militaryScore
            economyScore = [double]$_.economyScore
            imperialScore = [double]$_.imperialScore
            totalScore = [double]$_.totalScore
            goldFromTrade = [double]$_.detailedStats.goldFromTrade
            techResourceCollected = [double]$_.detailedStats.techResourceCollected
            techResourceStolen = [double]$_.detailedStats.techResourceStolen
            territoriesConquered = [int]$_.detailedStats.territoriesConquered
            regionPowerUsed = [int]$_.detailedStats.regionPowerUsed
            veteranUpgradesBought = [int]$_.detailedStats.veteranUpgradesBought
            eliteUpgradesBought = [int]$_.detailedStats.eliteUpgradesBought
            mouseClicks = [int]$_.detailedStats.mouseClicks
            hotkeysPressed = [int]$_.detailedStats.hotkeysPressed
        }
    }
    if ($counts) {
        foreach ($key in $counts.Keys) {
            if ($key -ne 'historyCounts') { $row.statistics[$key] = [int]$counts[$key] }
        }
        $row.historyCounts = $counts.historyCounts
    }
    if ($extended) {
        foreach ($key in $extended.statistics.Keys) { $row.statistics[$key] = $extended.statistics[$key] }
    }
    if ($unitTotals) {
        foreach ($key in $unitTotals.Keys) { $row.statistics[$key] = $unitTotals[$key] }
    }
    if ($unitTypes) { $row.unitTypes = $unitTypes }
    $row
})
$units = @()
if ($IncludeUnits -and $sample.phase -eq 'playing') {
    try {
        $evidenceJson = & $unitProbe -SampleJson $sampleJson -PassThru
        $evidence = $evidenceJson | ConvertFrom-Json
        $candidates = @($evidence.units | Where-Object {
            $_.ownerSlotFromId -ge 1 -and $_.ownerSlotFromId -le 10 -and
            [float]::IsFinite([float]$_.worldX) -and [float]::IsFinite([float]$_.worldY) -and
            ($_.worldX -ne 0 -or $_.worldY -ne 0) -and
            $_.typeName -notmatch '(?i)Bullet|Ball|Projectile|Missile'
        })
        # Rotate through players and map cells before applying the wire limit. A global ID sort
        # lets a large computer army consume all 120 places and makes the other base disappear.
        $groups = @($candidates | Group-Object ownerSlotFromId | Sort-Object Name)
        $queues = @($groups | ForEach-Object {
            $cells = @($_.Group | Group-Object { '{0}:{1}' -f [math]::Floor([double]$_.worldX / 24), [math]::Floor([double]$_.worldY / 24) } | Sort-Object Name)
            $ordered = [System.Collections.Generic.List[object]]::new()
            $offset = 0
            do {
                $added = $false
                foreach ($cell in $cells) {
                    $row = @($cell.Group | Sort-Object unitId)
                    if ($offset -lt $row.Count) { $ordered.Add($row[$offset]); $added = $true }
                }
                $offset++
            } while ($added)
            ,$ordered.ToArray()
        })
        $selected = [System.Collections.Generic.List[object]]::new()
        $offset = 0
        do {
            $added = $false
            foreach ($queue in $queues) {
                if ($offset -lt $queue.Count -and $selected.Count -lt 120) {
                    $selected.Add($queue[$offset]); $added = $true
                }
            }
            $offset++
        } while ($added -and $selected.Count -lt 120)
        $units = @($selected | ForEach-Object {
                [ordered]@{ id = [int64]$_.unitId; ownerSlot = [int]$_.ownerSlotFromId; type = [string]$_.typeName;
                    x = [math]::Round([double]$_.worldX, 3); y = [math]::Round([double]$_.worldY, 3);
                    health = if ($null -eq $_.healthFraction) { $null } else { [math]::Round([double]$_.healthFraction, 3) } }
            })
    }
    catch {
        [Console]::Error.WriteLine("Unit scan withheld: $($_.Exception.Message)")
    }
}

[ordered]@{
    schemaVersion = 1
    matchId = $matchId
    capturedAt = (Get-Date).ToUniversalTime().ToString('o')
    gameSeconds = [double]$sample.durationSeconds
    mapWidth = [int]$sample.details.mapWidth
    mapHeight = [int]$sample.details.mapHeight
    phase = [string]$sample.phase
    executableHash = [string]$sample.executableHash
    players = $players
    units = $units
} | ConvertTo-Json -Depth 8 -Compress
