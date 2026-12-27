param(
    [Parameter(Mandatory=$true)][string]$GameRoot,
    [int]$GamePid = 0,
    [switch]$IncludeUnits
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$liveProbe = Join-Path $PSScriptRoot 'Read-EndgameScore.ps1'
$unitProbe = Join-Path $PSScriptRoot 'Read-LiveUnitTelemetry.ps1'
$sampleJson = & $liveProbe -GameRoot $GameRoot -LiveSample -GamePid $GamePid
# 内置 PowerShell 7.4 没有 -DateKind。保留 UTC 七位小数，避免本局指纹与启动器不一致。
$sample = $sampleJson | ConvertFrom-Json
if ($sample.processStartedAt -is [datetime]) {
    $sample.processStartedAt = $sample.processStartedAt.ToUniversalTime().ToString('o')
}
if ($sample.phase -notin @('playing', 'endgame')) { throw "Game is not in a live match: $($sample.phase)" }
if (@($sample.players).Count -lt 2 -or -not $sample.gameInstance -or -not $sample.processStartedAt) { throw 'Incomplete match identity' }
if (@($sample.players | Where-Object { $null -eq $_.teamCandidate }).Count -gt 0) { throw 'Unverified team identity' }

$identityBytes = [System.Text.Encoding]::UTF8.GetBytes("$($sample.processStartedAt)|$($sample.gameInstance)|$($sample.executableHash)")
$matchId = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($identityBytes)).ToLowerInvariant()
$territories = $null
$territoryGrid = $null
$openingCities = @()
$cityNames = @{}

# 仅查询本局已装载的文本表。地区使用文本序号，城市按建筑 ID 取得本地化键。
function Read-MapText([int]$Index, [string]$Key, [uint32]$Custom=0) {
    if($Key){
        if($Key -notmatch '^tx_[A-Za-z0-9_]{1,28}$'){return}
        $hash=0; $shift=0
        foreach($ch in $Key.ToUpperInvariant().ToCharArray()){
            $hash=$hash -bxor ([int]$ch -shl $shift)
            $shift=($shift+1) % 8
        }
        $capacity=$reader.U32($textDb+0x30)
        if(!$capacity -or $capacity -gt 1048576){return}
        $node=$reader.U32($reader.U32($textDb+0x2C)+4*($hash -band ($capacity-1)))
        for($step=0;$node -and $step -lt 64;$step++){
            if($reader.Utf8Z($node+4,32) -eq $Key){$Index=$reader.U32($node+0x24);break}
            $node=$reader.U32($node)
        }
    }
    if(!$Custom){
        if($Index -lt 1 -or $Index -ge $reader.U32($textDb+0x20)){return}
        $Custom=$reader.U32($reader.U32($reader.U32($textDb+0x1C)+8*$Index))
    }
    if($Custom){
        $label=$reader.Utf8Z($Custom,128)
        if($label -and $label.Length -le 48 -and $label -notmatch '[<>\p{Cc}�]'){return $label}
    }
}

$liveCounts = @{}
$liveExtras = @{}
$liveTech = @{}
$liveUnitTypes = @{}
$liveUnitTotals = @{}
# Optional statistics are independent of the EXE hash, which changes with every game update.
# Each block below checks object vtables, pointers and value ranges, and withholds itself on mismatch.
if ($sample.processId) {
    # 仅此数据库核对过科技表序号。只发送兵种升级节点，不上传完整研究记录。
    $db = Join-Path $GameRoot 'zips_ee2x\EE2X_db.zip'
    $knownTree = (Get-FileHash -LiteralPath $db -ErrorAction SilentlyContinue).Hash -eq '6B2BB5C944B2D46C476D760E46ED32DA4054482124729773FA42022978BB4973'
    $reader = [GameMemoryReader]::new([int]$sample.processId)
    try {
        # DX9 TerritoryManager 的区域表：64 个桶，编号按 64 取模入桶，桶内节点 +0 指向下一节点、+4 指向区域。
        # 领土数量不设 64 上限；编号须恰为 1..n 且各出现一次。丢弃不稳定快照，不用单位点位推测归属。
        if ($sample.phase -eq 'playing') {
            try {
                $manager = $reader.U32(0xDAB9BC)
                if (-not $manager -or $reader.U32($manager) -ne 0xBDF830) { throw 'Territory manager mismatch' }
                $n = $reader.U32($manager + 0x11C)
                if ($n -lt 1 -or $n -gt 4096 -or $reader.U32($manager + 0x130) -ne $sample.details.mapWidth -or
                    $reader.U32($manager + 0x134) -ne $sample.details.mapHeight) { throw 'Territory bounds mismatch' }
                $zoneObjects = @{}
                for ($bucket = 0; $bucket -lt 64; $bucket++) {
                    $node = $reader.U32($manager + 0x1C + 4*$bucket)
                    for ($guard = 0; $node; $guard++) {
                        if ($guard -gt $n) { throw 'Territory chain unstable' }
                        $zone = $reader.U32($node + 4)
                        $id = [int]$reader.U32($zone + 0x48)
                        if ($id -lt 1 -or $id -gt $n -or $id % 64 -ne $bucket -or $zoneObjects.ContainsKey($id)) { throw 'Unstable territory' }
                        $zoneObjects[$id] = @($node, $zone)
                        $node = $reader.U32($node)
                    }
                }
                if ($zoneObjects.Count -ne $n) { throw 'Territory table incomplete' }
                $zones = @(for ($id=1; $id -le $n; $id++) {
                    $node = $zoneObjects[$id][0]; $zone = $zoneObjects[$id][1]
                    $raw = $reader.Bytes($zone, 0x58)
                    $x = [BitConverter]::ToSingle($raw, 0x4C)
                    $y = [BitConverter]::ToSingle($raw, 0x50)
                    $owner = [BitConverter]::ToUInt32($raw, 0x54)
                    if ([BitConverter]::ToUInt32($raw,0) -ne 0xBDF80C -or [BitConverter]::ToUInt32($raw,0x48) -ne $id -or
                        -not [float]::IsFinite($x) -or -not [float]::IsFinite($y) -or $x -lt 0 -or $y -lt 0 -or
                        $x -gt $sample.details.mapWidth -or $y -gt $sample.details.mapHeight -or
                        ($owner -ne 0 -and $owner -notin $sample.players.playerId) -or
                        $reader.U32($node + 4) -ne $zone -or $reader.U32($zone + 0x54) -ne $owner) { throw 'Unstable territory' }
                    [ordered]@{ id=$id; ownerSlot=$owner; x=$x; y=$y }
                })
                if ($reader.U32(0xDAB9BC) -ne $manager -or $reader.U32($manager+0x11C) -ne $n) { throw 'Territory table changed' }
                $territories = $zones
                try {
                    $textDb=$reader.U32(0xDBFAA4)
                    if($reader.U32($textDb) -ne 0xBF5B74){throw 'Text layout mismatch'}
                    foreach($area in $zones){
                        $obj=$zoneObjects[$area.id][1]
                        if($reader.U32($obj+0x48) -ne $area.id -or $reader.U32($obj+0x54) -ne $area.ownerSlot){continue}
                        $key=$reader.U32($obj+0x6C)
                        $custom=$reader.U32($obj+0x70)
                        $label=if($custom -or ($key -gt 0 -and $key -lt 0x7fffffff)){
                            Read-MapText -Index ([int]($key -band 0x7fffffff)) -Custom $custom
                        }elseif(!$area.ownerSlot){ Read-MapText -Key tx_terr_unclaimed }
                        if($label){$area.name=$label}
                    }
                    if($reader.U32(0xDB30D0) -ne 0xBE84BC){throw 'Unit names mismatch'}
                    $seenNames=[Collections.Generic.HashSet[uint32]]::new()
                    for($bin=0;$bin -lt 64;$bin++){
                        for($entry=$reader.U32(0xDB30D8+4*$bin);$entry;$entry=$reader.U32($entry+12)){
                            if(!$seenNames.Add($entry) -or $seenNames.Count -gt 4096){throw 'Name chain unstable'}
                            $ref=$reader.U32($entry+8)
                            if($reader.U32($ref) -ne 0xBDF864){continue}
                            $uid=$reader.U32($ref+4)
                            $ptr=$reader.U32($entry)
                            $rawName=$reader.Utf8Z($ptr,128)
                            $name=if($rawName -match '^tx_ms_cityname_'){Read-MapText -Key $rawName}
                                elseif($rawName -notmatch '^tx_'){Read-MapText -Custom $ptr}
                            if($name -and $reader.U32($ref+4) -eq $uid -and $reader.U32($entry) -eq $ptr){
                                $cityNames[[long]$uid]=$name
                            }
                        }
                    }
                } catch { [Console]::Error.WriteLine("Map names withheld: $($_.Exception.Message)") }
                # 每格 12 字节，仅发布首字段区域编号。按 y、x 升序编码为线上远航格式：[编号 u8, 长度 u16]，均为小端。
                $width=[int]$sample.details.mapWidth
                $height=[int]$sample.details.mapHeight
                $cells=$width*$height
                $table=$reader.U32($manager+0x160)
                if (-not $table -or $cells -lt 1 -or $cells -gt 1048576) { throw 'Invalid territory grid size' }
                $tiles=$reader.Bytes($table,12*$cells)
                $runs=[IO.MemoryStream]::new()
                $last=-1; $length=0
                for($i=0;$i -lt $tiles.Length;$i+=12){
                    $region=[BitConverter]::ToInt32($tiles,$i)
                    if($region -eq -1){$region=0}
                    if($region -lt 0 -or $region -gt $n -or $region -gt 255){throw 'Unknown territory tile'}
                    if($region -ne $last -or $length -eq 65535){
                        if($length){
                            $runs.WriteByte($last);$runs.WriteByte($length -band 255);$runs.WriteByte($length -shr 8)
                            if($runs.Length -gt 480000){throw 'Territory grid exceeds budget'}
                        }
                        $length=0;$last=$region
                    }
                    $length++
                }
                $runs.WriteByte($last);$runs.WriteByte($length -band 255);$runs.WriteByte($length -shr 8)
                if($reader.U32(0xDAB9BC) -ne $manager -or $reader.U32($manager+0x160) -ne $table){throw 'Territory grid changed'}
                $territoryGrid=[Convert]::ToBase64String($runs.ToArray())
            } catch { [Console]::Error.WriteLine("Territory scan withheld: $($_.Exception.Message)") }
        }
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
                $game = $reader.U32(0xD8F31C)
                $playerArray = $reader.U32($game + 0x18)
                $player = $reader.U32($playerArray + 4 * $slot)
                if (-not $player -or $reader.U32($player + 0x44) -ne $slot) { throw 'Player identity changed' }
                $tree = $reader.U32($player + 0x94)
                if (-not $tree -or $reader.U32($tree) -ne 0xBDF2D8) { throw 'TechTree layout mismatch' }
                $epoch = $reader.U32($tree + 0xC)
                if ($epoch -lt 1 -or $epoch -gt 15 -or $reader.U32($playerArray + 4 * $slot) -ne $player -or
                    $reader.U32($player + 0x94) -ne $tree -or $reader.U32($player + 0x44) -ne $slot) { throw 'Invalid epoch source' }
                # 基础时代独立保留，升级列表变化或经济统计缺失不影响本帧时代。
                $liveTech[$slot] = @{currentEpochRaw = [int]$epoch}
                $researched = $reader.U32($tree + 0x4C)
                $nodes = $reader.U32($tree + 0x48)
                if ($researched -gt 20000 -or ($researched -gt 0 -and -not $nodes)) { throw 'Invalid researched-node array' }
                $unitUpgrades = $null
                if ($knownTree -and $researched -eq 0) { $unitUpgrades = @() }
                if ($knownTree -and $researched -gt 0) {
                    $indices = $reader.Bytes($nodes, 4 * $researched)
                    $unitUpgrades = @($(for ($i = 0; $i -lt $researched; $i++) {
                        $index = [BitConverter]::ToUInt32($indices, 4 * $i)
                        if ($index -ge 33 -and $index -le 91) { $index }
                    }) | Sort-Object -Unique)
                }
                if ($reader.U32($player + 0x94) -ne $tree -or $reader.U32($tree + 0xC) -ne $epoch -or
                    $reader.U32($player + 0x44) -ne $slot -or $nodes -ne $reader.U32($tree + 0x48) -or
                    $researched -ne $reader.U32($tree + 0x4C)) { throw 'Extended source changed during capture' }
                $liveTech[$slot].researchedTechs = $researched
                $liveTech[$slot].unitUpgrades = $unitUpgrades
            } catch {
                [Console]::Error.WriteLine("Tech scan withheld for slot $($sourcePlayer.playerId): $($_.Exception.Message)")
            }
            try {
                $slot = [int]$sourcePlayer.playerId
                $stats = $reader.U32(0xD8F3A0 + 4 * $slot)
                $game = $reader.U32(0xD8F31C)
                $playerArray = $reader.U32($game + 0x18)
                $player = $reader.U32($playerArray + 4 * $slot)
                if (-not $player -or $reader.U32($player + 0x44) -ne $slot) { throw 'Player identity changed' }
                # 库存与战绩独立校验。单项无效只撤回该资源，读取失败不影响其他栏目。
                $remaining = $null
                try {
                    $inventoryBytes = $reader.Bytes($player + 0xA8, 36)
                    $remaining = [object[]]::new(9)
                    for ($i = 0; $i -lt 9; $i++) {
                        $value = [BitConverter]::ToSingle($inventoryBytes, 4 * $i)
                        if ([float]::IsFinite($value) -and $value -ge 0 -and $value -le 1e10) {
                            $remaining[$i] = [math]::Round([double]$value, 2)
                        }
                    }
                } catch {
                    $remaining = $null
                    [Console]::Error.WriteLine("Inventory withheld for slot $slot")
                }
                $land = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0xD0 + 4*$i) })
                $sea = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x110 + 4*$i) })
                $tradeTimes = @(for ($i = 0; $i -lt 16; $i++) { $reader.F32($stats + 0x90 + 4*$i) })
                $tradeTime = -1.0
                foreach ($value in $tradeTimes) {
                    if ($value -eq -1) { continue }
                    if (-not [float]::IsFinite($value) -or $value -lt 0 -or $value -gt $sample.durationSeconds + 10) { $tradeTime = [double]::NaN; break }
                    $tradeTime = [math]::Max($tradeTime, [double]$value)
                }
                $crownTimes = @(for ($i = 0; $i -lt 3; $i++) { $reader.F32($stats + 0x848 + 4*$i) })
                $flagTimes = @(for ($i = 0; $i -lt 8; $i++) { $reader.F32($stats + 0x854 + 4*$i) })
                $flagTechs = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x874 + 4*$i) })
                $flagsEarned = $reader.U32($stats + 0x8AC)
                $fealty = $reader.F32($stats + 0x8A4)
                if ($fealty -ne -1 -and (-not [float]::IsFinite($fealty) -or $fealty -lt 0 -or $fealty -gt $sample.durationSeconds + 10)) {
                    $fealty = [double]::NaN
                }
                $made = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x718 + 4*$i) })
                $broken = @(for ($i = 0; $i -lt 9; $i++) { $reader.U32($stats + 0x758 + 4*$i) })
                $unitTributeGiven = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x618 + 4*$i) })
                $unitTributeReceived = @(for ($i = 0; $i -lt 16; $i++) { $reader.U32($stats + 0x658 + 4*$i) })
                $resourceTributeGiven = @(for ($i = 0; $i -lt 9*16; $i++) { $reader.U32($stats + 0x198 + 4*$i) })
                $resourceTributeReceived = @(for ($i = 0; $i -lt 9*16; $i++) { $reader.U32($stats + 0x3D8 + 4*$i) })
                $extra = [ordered]@{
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
                    startingMilitaryTechs = $reader.U32($stats + 0x7CC)
                    startingEconomyTechs = $reader.U32($stats + 0x7D0)
                    startingImperialTechs = $reader.U32($stats + 0x7D4)
                    timeSpentInFullmap = $reader.F32($stats + 0x7B4)
                }
                if ($null -eq $flagEvents -or $flagsEarned -ne $flagEvents -or $flagsEarned -gt 1000) { $extra.Remove('flagsEarned') }
                foreach ($key in @('militaryCrownSeconds','economyCrownSeconds','imperialCrownSeconds','timeSpentInFullmap')) {
                    if ($extra[$key] -gt $sample.durationSeconds + 10) { $extra.Remove($key) }
                }
                foreach ($value in $flagTimes) {
                    if (-not [float]::IsFinite($value) -or $value -lt 0 -or $value -gt $sample.durationSeconds + 10) {
                        $extra.Remove('flagPossessionSeconds')
                        break
                    }
                }
                foreach ($key in @($extra.Keys)) {
                    $value = [double]$extra[$key]
                    if (-not [double]::IsFinite($value) -or ($value -lt 0 -and -not ($value -eq -1 -and $key -in @('lastTradeTime','fealtySwornAt'))) -or
                        $value -gt 1e9) { $extra.Remove($key) }
                }
                if ($reader.U32($player + 0x44) -ne $slot -or $reader.U32($playerArray + 4 * $slot) -ne $player -or
                    $reader.U32(0xD8F3A0 + 4 * $slot) -ne $stats) { throw 'Player changed during extended scan' }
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
            remaining = if ($null -ne $extended.remaining) { $extended.remaining[$i] } else { $null }
        }
    })
    $row = [ordered]@{
        slot = [int]$_.playerId
        name = [string]$_.name
        team = [int]$_.teamCandidate
        isObserver = [bool]$_.isObserver
        isComputer = [bool]$_.isComputer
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
    if ($_.isComputer -and $null -ne $_.aiDifficulty) { $row.aiDifficulty = $_.aiDifficulty }
    if ($_.eliminationEvidence) {
        $row.statistics['gameTimeLost'] = [double]$_.eliminationEvidence.gameTimeLost
        $row.statistics['gameTimeResigned'] = [double]$_.eliminationEvidence.gameTimeResigned
    }
    if ($counts) {
        foreach ($key in $counts.Keys) {
            if ($key -ne 'historyCounts') { $row.statistics[$key] = [int]$counts[$key] }
        }
        $row.historyCounts = $counts.historyCounts
    }
    $tech = $liveTech[[int]$_.playerId]
    if ($tech) {
        $row.statistics['currentEpochRaw'] = $tech.currentEpochRaw
        if ($null -ne $tech.researchedTechs) { $row.statistics['researchedTechs'] = $tech.researchedTechs }
        if ($null -ne $tech.unitUpgrades) { $row.unitUpgrades = $tech.unitUpgrades }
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
        # 仅发布本局实际参战槽位。弹药和投射物不应占用 120 个单位名额。
        $activeSlots = @($players | Where-Object { -not $_.isObserver } | ForEach-Object { $_.slot })
        $candidates = @($evidence.units | Where-Object {
            $_.ownerSlotFromId -in $activeSlots -and
            [float]::IsFinite([float]$_.worldX) -and [float]::IsFinite([float]$_.worldY) -and
            ($_.worldX -ne 0 -or $_.worldY -ne 0) -and
            [math]::Abs([double]$_.worldX) -le 10000 -and [math]::Abs([double]$_.worldY) -le 10000 -and
            $_.typeName.Length -ge 1 -and $_.typeName.Length -le 80 -and
            $_.typeName -notmatch '(?i)Bullet|Ball|Projectile|Missile|Ammo$|^TankShell|^Bomb[0-9]+$|^Torpedo$|^J7Rocket$|^pl12$'
        })
        # 建筑 ID、实际驻地和地块归属三者一致时才显示城名。开局记录独立于后续城市。
        if($territoryGrid){
            foreach($player in $players){
                if($player.isObserver){continue}
                $cities=@($candidates | Where-Object { $_.typeName -eq 'CityCenter' -and $_.ownerSlotFromId -eq $player.slot })
                foreach($city in $cities){
                    $x=[math]::Round([double]$city.worldX,3);$y=[math]::Round([double]$city.worldY,3)
                    if($x -lt 0 -or $y -lt 0 -or $x -ge $width -or $y -ge $height){continue}
                    $id=[BitConverter]::ToInt32($tiles,12*([math]::Floor($y)*$width+[math]::Floor($x)))
                    if($id -le 0 -or $zones[$id-1].ownerSlot -ne $player.slot){continue}
                    $c=[ordered]@{slot=$player.slot;unitId=$city.unitId;territoryId=$id;x=$x;y=$y}
                    $name=$cityNames[[long]$city.unitId]
                    if($name){$c.name=$name}
                    $zones[$id-1].city=$c
                    if($sample.durationSeconds -le 90 -and $cities.Count -eq 1 -and $player.territoriesClaimed -eq 1){
                        $openingCities+=$c
                    }
                }
            }
        }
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

$frame = [ordered]@{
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
}
if ($territories) { $frame.territories = $territories }
if ($territoryGrid) { $frame.territoryGrid = $territoryGrid }
if ($openingCities.Count) { $frame.openingCities = $openingCities }
$frame | ConvertTo-Json -Depth 8 -Compress
