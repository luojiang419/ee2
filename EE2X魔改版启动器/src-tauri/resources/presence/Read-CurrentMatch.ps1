param(
    [string]$GameRoot = 'G:\EE2XYH\Empire Earth II',
    [switch]$LiveSample,
    [int]$GamePid = 0
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$scriptDirectory = [System.IO.Path]::GetDirectoryName($MyInvocation.MyCommand.Path)
if ([string]::IsNullOrWhiteSpace($scriptDirectory)) { throw 'Unable to resolve live probe script directory' }
$resourceDirectory = [System.IO.Path]::GetDirectoryName($scriptDirectory)
if ([string]::IsNullOrWhiteSpace($resourceDirectory)) { throw 'Unable to resolve live probe resource directory' }
$compatibilityScript = [System.IO.Path]::Combine($resourceDirectory, 'endgame', 'Get-GameExeCompatibility.ps1')
. ([System.IO.Path]::Combine($resourceDirectory, 'presence', 'Read-EpochRange.ps1'))
$identity = & $compatibilityScript -GameRoot $GameRoot -IncludeCompatibleProcesses | ConvertFrom-Json
$gameProcess = @($identity.compatibleProcesses)
if ($GamePid -gt 0) {
    $gameProcess = @($gameProcess | Where-Object { $_.processId -eq $GamePid })
    if ($gameProcess.Count -eq 0) {
        $childPids = @(Get-CimInstance Win32_Process -Filter "Name = 'EE2X.exe'" |
            Where-Object { $_.ParentProcessId -eq $GamePid } |
            Select-Object -ExpandProperty ProcessId)
        $gameProcess = @($identity.compatibleProcesses | Where-Object { $childPids -contains $_.processId })
    }
}
if ($gameProcess.Count -ne 1) { throw 'Expected the bound game process with a validated game layout' }
$gameProcess = $gameProcess[0]
$actualHash = $gameProcess.executableHash

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public sealed class GameMemoryReader : IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryRegion {
        public IntPtr BaseAddress;
        public IntPtr AllocationBase;
        public uint AllocationProtect;
        public UIntPtr RegionSize;
        public uint State;
        public uint Protect;
        public uint Type;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr handle, IntPtr address, byte[] buffer, UIntPtr size, out UIntPtr read);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UIntPtr VirtualQueryEx(IntPtr handle, IntPtr address, out MemoryRegion region, UIntPtr size);

    private IntPtr handle;
    public GameMemoryReader(int pid) {
        handle = OpenProcess(0x410, false, pid);
        if (handle == IntPtr.Zero) throw new InvalidOperationException("OpenProcess failed: " + Marshal.GetLastWin32Error());
    }
    public byte[] Bytes(long address, int length) {
        var buffer = new byte[length];
        UIntPtr read;
        if (!ReadProcessMemory(handle, (IntPtr)address, buffer, (UIntPtr)length, out read) || read.ToUInt64() != (ulong)length)
            throw new InvalidOperationException("ReadProcessMemory failed at 0x" + address.ToString("X"));
        return buffer;
    }
    public uint U32(long address) { return BitConverter.ToUInt32(Bytes(address, 4), 0); }
    public float F32(long address) { return BitConverter.ToSingle(Bytes(address, 4), 0); }
    public byte U8(long address) { return Bytes(address, 1)[0]; }
    public string Utf8Z(long address, int maxBytes) {
        var buffer = Bytes(address, maxBytes);
        int length = Array.IndexOf(buffer, (byte)0);
        return Encoding.UTF8.GetString(buffer, 0, length < 0 ? buffer.Length : length);
    }
    public long[] FindU32(uint target) {
        var matches = new System.Collections.Generic.List<long>();
        var buffer = new byte[1024 * 1024];
        var regionSize = (UIntPtr)Marshal.SizeOf(typeof(MemoryRegion));
        MemoryRegion region;
        long address = 0;
        while (address < 0x7fff0000 && VirtualQueryEx(handle, (IntPtr)address, out region, regionSize) != UIntPtr.Zero) {
            long start = region.BaseAddress.ToInt64();
            long length = (long)region.RegionSize.ToUInt64();
            uint protection = region.Protect & 0xff;
            if (region.State == 0x1000 && (region.Protect & 0x100) == 0 &&
                (protection == 2 || protection == 4 || protection == 0x20 || protection == 0x40)) {
                for (long offset = 0; offset < length; offset += buffer.Length) {
                    int size = (int)Math.Min(buffer.Length, length - offset);
                    UIntPtr read;
                    if (!ReadProcessMemory(handle, (IntPtr)(start + offset), buffer, (UIntPtr)size, out read)) continue;
                    int count = (int)read.ToUInt64();
                    for (int i = 0; i + 4 <= count; i += 4) {
                        if (BitConverter.ToUInt32(buffer, i) == target) matches.Add(start + offset + i);
                    }
                }
            }
            if (length <= 0) break;
            address = start + length;
        }
        return matches.ToArray();
    }
    public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
}
'@

$reader = [GameMemoryReader]::new([int]$gameProcess.ProcessId)
# 游戏类型按胜利条件对象的类名识别，不依赖版本地址；与服务端 GAME_TYPES 保持一致。
function Get-VictoryTypeName([long]$vtable) {
    $names = @{ VCConquest = '征服'; VCCrowns = '桂冠（数量）'; VCCrownsTime = '桂冠（时间）'; VCKingOfTheHill = '山丘之王'; VCCapitols = '首都'; VCAlliedCapitols = '盟国首都'
        VCRegicide = '弑君'; VCHotSpots = '据点占领'; VCTerritoryControl = '地区占领'; VCHotSpotsTerr = '据点占领(地区)'; VCTugOfWar = '拉锯战'; VCSoleSurvivor = '唯一生还者'; VCScriptSaySo = '剧本流程' }
    try { $class = $reader.Utf8Z($reader.U32($reader.U32($vtable - 4) + 12) + 8, 64) } catch { return '未知类型' }
    if ($class -match '^\.\?AV(\w+)@@$' -and $names.ContainsKey($Matches[1])) { return $names[$Matches[1]] }
    '未知类型'
}
# 自订地图：地图对象 +0x08 为文件名、+0x10 为目录；随机地图时为 0。名称取地图文件 MpSt 段，与游戏地图列表一致。
$script:customMaps = @{}
$script:mapTextNames = @{ tx_mpnm_bnile = '尼罗河之战'; tx_mpnm_bside = '湾岸─附加地图'; tx_mpnm_dworld = '沙漠世界－附加地图'; tx_mpnm_doughnut = '甜甜圈'
    tx_mpnm_esteven = '势均力敌－附加地图'; tx_mpnm_eurokeg = '欧洲火药库'; tx_mpnm_fmount = '火焰山'; tx_mpnm_gtriad = '金三角'; tx_mpnm_honeycombs = '蜂巢'
    tx_mpnm_indo = '印度'; tx_mpnm_inkblot = '墨迹'; tx_mpnm_icross = '铁十字－附加地图'; tx_mpnm_oldie = '欧帝岛－附加地图'; tx_mpnm_spokes = '轮辐'
    tx_mpnm_threecs = '三桂冠'; tx_mpnm_tdunda = '纽澳地区'; tx_mpnm_ttussle = '三雄相争'; tx_mpnm_usagrab = '美国强占土地'; tx_mpnm_junglekings = '森林之王'
    tx_mpnm_wasteland = '荒地'; tx_mpnm_yucatan = '犹加敦' }
function Get-CustomMapInfo([long]$map) {
    $filePointer = $reader.U32($map + 8)
    if (-not $filePointer) { return $null }
    $file = $reader.Utf8Z($filePointer, 260)
    if (-not $file) { return $null }
    $folderPointer = $reader.U32($map + 0x10)
    $folder = if ($folderPointer) { $reader.Utf8Z($folderPointer, 260) } else { 'maps/' }
    $key = "$folder|$file"
    if ($script:customMaps.ContainsKey($key)) { return $script:customMaps[$key] }
    $info = @{ name = [IO.Path]::GetFileNameWithoutExtension($file); width = 0; height = 0 }
    try {
        $bytes = [IO.File]::ReadAllBytes([IO.Path]::Combine($GameRoot, $folder, $file))
        $at = [Text.Encoding]::GetEncoding(28591).GetString($bytes).IndexOf('MpSt', [StringComparison]::Ordinal)
        if ($at -lt 0) { throw 'Map header missing' }
        $p = $at + 20
        $length = [BitConverter]::ToUInt16($bytes, $p)
        $name = [Text.Encoding]::UTF8.GetString($bytes, $p + 2, $length).Trim()
        $p += 2 + $length + 4
        # 新格式字符串带结尾零字节，并多一个字符串；旧格式（官方地图）没有。
        $newFormat = $bytes[$p] -eq 0
        if ($newFormat) { $p++ }
        $count = if ($newFormat) { 3 } else { 2 }
        for ($i = 0; $i -lt $count; $i++) { $p += 2 + [BitConverter]::ToUInt16($bytes, $p); if ($newFormat -and $i -ne 1) { $p++ } }
        $width = [BitConverter]::ToUInt32($bytes, $p); $height = [BitConverter]::ToUInt32($bytes, $p + 4)
        if ($name -match '^tx_mpnm_\w+$') { $name = $script:mapTextNames[$name] }
        if ($name) { $info.name = $name }
        if ($width -ge 64 -and $width -le 4096 -and $height -ge 64 -and $height -le 4096) { $info.width = [int]$width; $info.height = [int]$height }
    } catch { }
    $script:customMaps[$key] = $info
    $info
}
# 对局中的实际地图尺寸（领土管理器边界），自订地图以它为准。
function Get-LiveMapSize {
    try {
        $manager = $reader.U32(0xDAB9BC)
        if ($manager -and $reader.U32($manager) -eq 0xBDF830) {
            $width = $reader.U32($manager + 0x130); $height = $reader.U32($manager + 0x134)
            if ($width -ge 1 -and $width -le 4096 -and $height -ge 1 -and $height -le 4096) { return @([int]$width, [int]$height) }
        }
    } catch { }
    $null
}
function Read-MatchDetails([long]$info) {
    $map = $reader.U32($info + 0x48)
    if (-not $map -or $reader.U32($map) -ne 0xBD78C4) { throw 'Map layout mismatch' }
    $rules = $reader.U32($info + 0x54)
    $mode = $reader.U32($rules + 8)
    $modeType = $reader.U32($mode)
    $terrain = $reader.U32($map + 0x30)
    $randomGeography = if ($terrain -eq 4294967294) { $reader.U32($map + 0x34) } else { $null }
    $width = $reader.U32($map + 0x40)
    $height = $reader.U32($map + 0x44)
    $customMap = Get-CustomMapInfo $map
    if ($customMap) {
        # 自订地图的地形值和房间尺寸是随机地图设置的残留，不采用。
        $size = Get-LiveMapSize
        if ($size) { $width = $size[0]; $height = $size[1] } elseif ($customMap.width) { $width = $customMap.width; $height = $customMap.height }
        else { throw 'Custom map size unknown' }
        return [ordered]@{
            gameType = Get-VictoryTypeName $modeType
            mapType = $customMap.name; mapSource = 'custom'
            mapWidth = [int]$width; mapHeight = [int]$height
            modeRaw = ('0x{0:X8}' -f $modeType)
        } | ConvertTo-Json -Compress
    }
    if ($width -lt 1 -or $width -gt 4096 -or $height -lt 1 -or $height -gt 4096) { throw 'Map dimensions invalid' }
    [ordered]@{
        gameType = Get-VictoryTypeName $modeType
        mapType = if ($terrain -eq 4294967294) { switch ($randomGeography) { 0 { '随机' } 1 { '非岛屿' } default { '未知类型' } } } else { switch ($terrain) { 0 { '小岛' } 1 { '大岛' } 2 { '大陆块' } 3 { '平原' } 4 { '地中海' } 5 { '大陆' } default { '未知类型' } } }
        mapWidth = [int]$width; mapHeight = [int]$height
        modeRaw = ('0x{0:X8}' -f $modeType); mapRaw = [long]$terrain
        randomGeographyRaw = if ($null -ne $randomGeography) { [long]$randomGeography } else { $null }
    } | ConvertTo-Json -Compress
}
try {
    $screen = $reader.U32(0xDD4BCC)
    $screenVtable = if ($screen -eq 0) { 0 } else { $reader.U32($screen) }
    if ($screen -eq 0 -or ($screenVtable -ne 0xBE46F0 -and (-not $LiveSample -or $screenVtable -ne 0xBE4724))) {
        if ($LiveSample -and $screenVtable -in @(0xBD6524, 0xBD5928, 0xBD575C, 0xBD59D4, 0xBD7268)) {
            if ($reader.U32(0xDD4BCC) -ne $screen -or $reader.U32($screen) -ne $screenVtable) {
                throw 'Screen changed during between-match verification'
            }
            @{ phase = 'between_matches'; processId = [int]$gameProcess.ProcessId } | ConvertTo-Json -Compress
            return
        }
        throw 'The game is not on the endgame statistics screen.'
    }
    $game = $reader.U32(0xD8F31C)
    $playerArray = $reader.U32($game + 0x18)
    $crownManager = $reader.U32(0xD49180)
    $players = @()
    for ($slot = 1; $slot -le 10; $slot++) {
        $player = $reader.U32($playerArray + 4 * $slot)
        if ($player -eq 0) { continue }
        $id = $reader.U32($player + 0x44)
        if ($id -ne $slot) { throw "Player slot/ID mismatch: $slot/$id" }
        $namePointer = $reader.U32($player + 0x18)
        $name = if ($namePointer -eq 0) { $null } else { $reader.Utf8Z($namePointer, 128) }
        $stats = $reader.U32(0xD8F3A0 + 4 * $id)
        if ($stats -eq 0) { throw "PlayerStats missing for player $id" }
        $raw = for ($crown = 0; $crown -lt 3; $crown++) {
            $reader.F32($crownManager + 0x24 + 16 * ($id + 11 * $crown))
        }
        # 与已有实局 PlayerStats 原始快照一致；双读只保留稳定值，失败不猜时间。
        $lost = $reader.F32($stats + 0x7C4)
        $resigned = $reader.F32($stats + 0x7C8)
        $eliminationEvidence = if ($lost -eq $reader.F32($stats + 0x7C4) -and
            $resigned -eq $reader.F32($stats + 0x7C8) -and
            -not [float]::IsNaN($lost) -and -not [float]::IsInfinity($lost) -and $lost -ge 0 -and
            -not [float]::IsNaN($resigned) -and -not [float]::IsInfinity($resigned) -and $resigned -ge 0) {
            @{ schemaVersion = 'ee2x-playerstats-defeat-time-v1'; gameTimeLost = [double]$lost; gameTimeResigned = [double]$resigned }
        } else { $null }
        $players += [pscustomobject]@{
            playerId = $id
            name = $name
            civilizationRaw = $reader.U32($player + 0x50)
            isComputer = ($namePointer -eq 0)
            gameScore = [int]$reader.U32($stats + 0x7C0)
            defeated = ($reader.U8($player + 0x90) -ne 0)
            eliminationEvidence = $eliminationEvidence
            rawCrownScores = @($raw)
            detailedStats = [ordered]@{
                totalDeadUnits = [int]$reader.U32($stats + 0x010)
                goldFromTrade = [math]::Round($reader.F32($stats + 0x08C), 3)
                techResourceCollected = [math]::Round($reader.F32($stats + 0x060), 3)
                techResourceStolen = [math]::Round($reader.F32($stats + 0x7FC), 3)
                regionPowerUsed = [int]$reader.U32($stats + 0x798)
                veteranUpgradesBought = [int]$reader.U32($stats + 0x79C)
                eliteUpgradesBought = [int]$reader.U32($stats + 0x7A0)
                territoriesConquered = [int]$reader.U32($stats + 0x7A4)
                territoriesClaimed = [int]$reader.U32($stats + 0x7A8)
                mouseClicks = [int]$reader.U32($stats + 0x7B8)
                hotkeysPressed = [int]$reader.U32($stats + 0x7BC)
                collected = @(for ($i = 0; $i -lt 9; $i++) { $reader.F32($stats + 0x03C + 4 * $i) })
                spent = @(for ($i = 0; $i -lt 9; $i++) { $reader.F32($stats + 0x068 + 4 * $i) })
                bought = @(for ($i = 0; $i -lt 9; $i++) { $reader.F32($stats + 0x150 + 4 * $i) })
                sold = @(for ($i = 0; $i -lt 9; $i++) { $reader.F32($stats + 0x174 + 4 * $i) })
            }
        }
    }
    if ($players.Count -eq 0) { throw 'No player data is available.' }
    $teamCandidates = @()
    $typeCandidates = @()
    $difficultyCandidates = @()
    $networkCandidates = @()
    $networkNodeCountCandidates = @()
    $detailCandidates = @()
    $epochCandidates = @()
    foreach ($gameInfo in $reader.FindU32(0xBD50F4)) {
        if ($gameInfo -lt 0x1000000) { continue }
        try {
            $settings = $reader.U32($gameInfo + 0x44)
            if ($settings -eq 0 -or $reader.U32($settings) -ne 0xBD5E9C) { continue }
            $candidate = @{}
            $typeCandidate = @{}
            $difficultyCandidate = @{}
            $networkNodes = $reader.U32($gameInfo + 0x50)
            $networkNodeCount = if ($networkNodes -eq 0) { 0 } else { [int]$reader.U32($networkNodes + 0x10) }
            if ($networkNodeCount -lt 0 -or $networkNodeCount -gt 64) { throw 'Network node count invalid' }
            foreach ($player in $players) {
                $info = $reader.U32($gameInfo + 4 + 4 * $player.playerId)
                if ($info -eq 0 -or $reader.U32($info) -ne 0xBD5A48) { throw 'PlayerInfo missing' }
                $namePointer = $reader.U32($info + 0x24)
                if ($player.name) {
                    if ($namePointer -eq 0 -or $reader.Utf8Z($namePointer, 128) -ne $player.name) {
                        throw 'PlayerInfo name differs'
                    }
                }
                $team = $reader.U32($info + 0x40)
                if ($team -gt 15) { throw 'PlayerInfo team invalid' }
                $playerType = $reader.U32($info + 0x38)
                if ($playerType -gt 15) { throw 'PlayerInfo type invalid' }
                $candidate[[string]$player.playerId] = [int]$team
                $typeCandidate[[string]$player.playerId] = [int]$playerType
                if ($playerType -eq 1) {
                    $difficulty = $reader.U32($info + 0x3C)
                    if ($difficulty -le 255 -and $reader.U32($info + 0x3C) -eq $difficulty -and $reader.U32($info + 0x38) -eq 1) {
                        $difficultyCandidate[[string]$player.playerId] = [int]$difficulty
                    }
                }
            }
            $teamCandidates += ,$candidate
            $typeCandidates += ,$typeCandidate
            $difficultyCandidates += ,$difficultyCandidate
            $networkCandidates += ,($networkNodeCount -gt 0)
            $networkNodeCountCandidates += ,$networkNodeCount
            $range = Read-MatchEpochRange $reader $gameInfo
            $epochCandidates += $(if ($range) { $range | ConvertTo-Json -Compress } else { '' })
            # Optional details must not stop the existing identity/team heartbeat.
            try {
                $firstDetails = Read-MatchDetails $gameInfo
                $secondDetails = Read-MatchDetails $gameInfo
                if ($firstDetails -ne $secondDetails) { throw 'Match settings changed during read' }
                $detailCandidates += $firstDetails
            } catch { $detailCandidates += '' }
        }
        catch {
            continue
        }
    }
    $durationSeconds = $reader.F32(0xD4D18C)
    if ([float]::IsNaN($durationSeconds) -or [float]::IsInfinity($durationSeconds) -or $durationSeconds -lt 0) {
        throw 'Game duration is invalid.'
    }
    $maxima = for ($crown = 0; $crown -lt 3; $crown++) {
        ($players | ForEach-Object { $_.rawCrownScores[$crown] } | Measure-Object -Maximum).Maximum
    }
    $result = foreach ($player in $players) {
        $normalized = for ($crown = 0; $crown -lt 3; $crown++) {
            if ($maxima[$crown] -gt 0) { 100.0 * $player.rawCrownScores[$crown] / $maxima[$crown] } else { 0.0 }
        }
        $playerTypeRaw = if ($typeCandidates.Count -gt 0 -and
            @($typeCandidates | Where-Object { $_[[string]$player.playerId] -ne $typeCandidates[0][[string]$player.playerId] }).Count -eq 0) {
            $typeCandidates[0][[string]$player.playerId]
        } else { $null }
        [pscustomobject]@{
            statsSchemaVersion = 'playerstats-2'
            civilizationRaw = $player.civilizationRaw
            civilizationSchemaVersion = 'ee2x-civilizations-1'
            playerId = $player.playerId
            name = if ($player.name) { $player.name } else { "Computer $($player.playerId)" }
            playerTypeRaw = $playerTypeRaw
            playerType = switch ($playerTypeRaw) { 0 { 'human' } 1 { 'computer' } 2 { 'observer' } default { 'unknown' } }
            isComputer = ($playerTypeRaw -eq 1)
            isObserver = ($playerTypeRaw -eq 2)
            aiDifficulty = if ($playerTypeRaw -eq 1 -and $difficultyCandidates.Count -gt 0 -and
                $difficultyCandidates[0].ContainsKey([string]$player.playerId) -and
                @($difficultyCandidates | Where-Object { -not $_.ContainsKey([string]$player.playerId) -or $_[[string]$player.playerId] -ne $difficultyCandidates[0][[string]$player.playerId] }).Count -eq 0) {
                @{ raw = $difficultyCandidates[0][[string]$player.playerId]; schemaVersion = 'ee2x-playerinfo-difficulty-v1' }
            } else { $null }
            teamCandidate = if ($teamCandidates.Count -gt 0 -and
                @($teamCandidates | Where-Object { $_[[string]$player.playerId] -ne $teamCandidates[0][[string]$player.playerId] }).Count -eq 0) {
                $teamCandidates[0][[string]$player.playerId]
            } else { $null }
            defeated = $player.defeated
            eliminationEvidence = if ($player.eliminationEvidence -and
                $player.eliminationEvidence.gameTimeLost -le $durationSeconds + 0.5 -and
                $player.eliminationEvidence.gameTimeResigned -le $durationSeconds + 0.5) { $player.eliminationEvidence } else { $null }
            gameScore = $player.gameScore
            militaryScore = [math]::Round($normalized[0], 1)
            economyScore = [math]::Round($normalized[1], 1)
            imperialScore = [math]::Round($normalized[2], 1)
            totalScore = [math]::Round($player.gameScore + $normalized[0] + $normalized[1] + $normalized[2], 1)
            rawCrownScores = $player.rawCrownScores
            detailedStats = $player.detailedStats
        }
    }
    # 旁观者保留在归档玩家列表中，但不能作为赛果的一支队伍。
    $competitivePlayers = @($result | Where-Object { -not $_.isObserver })
    $teams = @()
    if ($teamCandidates.Count -gt 0) {
        foreach ($teamId in @($competitivePlayers | Where-Object { $_.teamCandidate -ne $null } |
            Select-Object -ExpandProperty teamCandidate -Unique | Sort-Object)) {
            $members = @($competitivePlayers | Where-Object { $_.teamCandidate -eq $teamId })
            $defeatedCount = @($members | Where-Object { $_.defeated }).Count
            $teams += [pscustomobject]@{
                teamId = $teamId
                playerIds = @($members | Select-Object -ExpandProperty playerId)
                playerNames = @($members | ForEach-Object { if ($_.name) { $_.name } else { "Player $($_.playerId)" } })
                defeatedPlayers = $defeatedCount
                state = if ($defeatedCount -eq $members.Count) { 'defeated' }
                    elseif ($defeatedCount -eq 0) { 'standing' }
                    else { 'mixed-unverified' }
            }
        }
    }
    $standingTeams = @($teams | Where-Object { $_.state -eq 'standing' })
    $defeatedTeams = @($teams | Where-Object { $_.state -eq 'defeated' })
    $teamOutcomeResolved = $teams.Count -ge 2 -and $standingTeams.Count -eq 1 -and
        $defeatedTeams.Count -eq ($teams.Count - 1)
    foreach ($team in $teams) {
        $team | Add-Member -NotePropertyName outcome -NotePropertyValue $(
            if (-not $teamOutcomeResolved) { 'unresolved' }
            elseif ($team.state -eq 'standing') { 'victory' }
            else { 'defeat' }
        )
    }
    $humanCount = @($result | Where-Object { $_.playerType -eq 'human' }).Count
    $computerCount = @($result | Where-Object { $_.playerType -eq 'computer' }).Count
    $observerCount = @($result | Where-Object { $_.playerType -eq 'observer' }).Count
    $networkSession = if ($networkCandidates.Count -gt 0 -and
        @($networkCandidates | Where-Object { $_ -ne $networkCandidates[0] }).Count -eq 0) {
        [bool]$networkCandidates[0]
    } else { $null }
    $networkNodeCount = if ($networkNodeCountCandidates.Count -gt 0 -and
        @($networkNodeCountCandidates | Where-Object { $_ -ne $networkNodeCountCandidates[0] }).Count -eq 0) {
        [int]$networkNodeCountCandidates[0]
    } else { $null }
    $matchComposition = if ($humanCount -ge 2 -and $computerCount -eq 0) { 'pure_pvp' }
        elseif ($humanCount -ge 2 -and $computerCount -gt 0) { 'multiplayer_with_ai' }
        elseif ($humanCount -eq 1 -and $computerCount -gt 0) { 'singleplayer_vs_ai' }
        elseif ($humanCount -eq 1) { 'singleplayer_scenario' }
        else { 'unknown' }
    # 地图选“随机”时，房间设置副本仍记“随机”，开局后的副本已是实际地形；有实际地形时以它为准，其余字段仍须一致。
    $resolvedDetails = @($detailCandidates | Where-Object { $_ -and $_ -notmatch '"mapRaw":4294967294\b' })
    if ($resolvedDetails.Count -gt 0 -and @($detailCandidates | Where-Object { -not $_ }).Count -eq 0) { $detailCandidates = $resolvedDetails }
    $details = if ($detailCandidates.Count -gt 0 -and $detailCandidates[0] -and
        @($detailCandidates | Where-Object { $_ -ne $detailCandidates[0] }).Count -eq 0) {
        $detailCandidates[0] | ConvertFrom-Json
    } else { $null }
    if ($details) {
        # 所有匹配本局阵容的副本都须给出同一有效范围，缺失/冲突只隐藏纪元。
        if ($epochCandidates.Count -eq $teamCandidates.Count -and $epochCandidates.Count -gt 0 -and
            $epochCandidates[0] -and @($epochCandidates | Where-Object { $_ -ne $epochCandidates[0] }).Count -eq 0) {
            $range = $epochCandidates[0] | ConvertFrom-Json
            $details | Add-Member -NotePropertyName epochStart -NotePropertyValue $range.epochStart
            $details | Add-Member -NotePropertyName epochEnd -NotePropertyValue $range.epochEnd
        }
        $details | Add-Member -NotePropertyName sessionMode -NotePropertyValue $(
            if ($networkSession -eq $true) { 'multiplayer' } elseif ($networkSession -eq $false) { 'singleplayer' } else { 'unknown' })
    }
    $localCaptures = @(for ($pass = 0; $pass -lt 2; $pass++) {
        $controller = $reader.U32(0xD005D4)
        if (-not $controller -or $reader.U32($controller) -ne 0xBE2EE4 -or
            $reader.U32(0xBE2EE4 + 0x14) -ne 0x7FE310) { throw 'Local controller mismatch' }
        $slot = $reader.U32($controller + 8)
        if ($slot -lt 1 -or $slot -gt 10) { throw 'Local slot invalid' }
        $localPlayer = $reader.U32($playerArray + 4 * $slot)
        if (-not $localPlayer -or $localPlayer -ne $reader.U32(0xD8EC38) -or
            $reader.U32($localPlayer + 0x44) -ne $slot) { throw 'Local player pointers disagree' }
        $namePointer = $reader.U32($localPlayer + 0x18)
        if (-not $namePointer) { throw 'Local player name missing' }
        [pscustomobject]@{ slot = [int]$slot; player = $localPlayer; name = $reader.Utf8Z($namePointer, 128) }
    })
    if ($localCaptures[0].slot -ne $localCaptures[1].slot -or
        $localCaptures[0].player -ne $localCaptures[1].player -or
        $localCaptures[0].name -ne $localCaptures[1].name) {
        throw 'Local player disagrees with match player list'
    }
    $localEntry = @($result | Where-Object { $_.playerId -eq $localCaptures[0].slot -and $_.name -eq $localCaptures[0].name })
    if ($localEntry.Count -ne 1) { throw 'Local player is missing from match player list' }
    # The controller proves local identity, not whether this client is spectating.
    # Preserve a stable observer type from the GameInfo copies.
    if ($localEntry[0].playerTypeRaw -ne 2) {
        $localEntry[0].playerTypeRaw = 0
        $localEntry[0].playerType = 'human'
        $localEntry[0].isComputer = $false
        $localEntry[0].isObserver = $false
    }
    [pscustomobject]@{
        phase = if ($screenVtable -eq 0xBE4724) { 'playing' } else { 'endgame' }
        processId = [int]$gameProcess.ProcessId
        processStartedAt = (Get-Process -Id $gameProcess.ProcessId).StartTime.ToUniversalTime().ToString('o')
        gameInstance = ('{0:X8}:{1:X8}' -f $game, $playerArray)
        executableHash = $actualHash
        localSlot = $localCaptures[0].slot
        localGameName = $localCaptures[0].name
        localIdentityValidation = 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
        durationSeconds = [math]::Round($durationSeconds, 3)
        matchingGameInfoCopies = $teamCandidates.Count
        details = $details
        networkSession = $networkSession
        networkNodeCount = $networkNodeCount
        sessionMode = if ($networkSession -eq $true) { 'multiplayer' } elseif ($networkSession -eq $false) { 'singleplayer' } else { 'unknown' }
        matchComposition = $matchComposition
        humanPlayerCount = $humanCount
        computerPlayerCount = $computerCount
        observerCount = $observerCount
        teamSource = 'GameInfo.PlayerInfo.m_iTeam'
        teamOutcomeResolved = $teamOutcomeResolved
        teams = $teams
        players = @($result)
    } | ConvertTo-Json -Depth 5
}
catch {
    if (-not $LiveSample -or $screenVtable -ne 0xBE4724) { throw }
    # 对局统计尚未就绪时，独立双读同一进程的本机槽位，先让账号入局。
    $candidateScript = Join-Path $resourceDirectory 'endgame/Read-CompatibleLocalCandidate.ps1'
    $candidate = & $candidateScript -GameRoot $GameRoot -GamePid $gameProcess.ProcessId | ConvertFrom-Json
    if ($candidate.screenVtable -ne '0xBE4724') { throw 'Game screen changed during local identity read' }
    [ordered]@{
        phase = 'local_identity'; processId = $candidate.processId; executableHash = $candidate.executableHash
        localSlot = $candidate.candidateSlot; localGameName = $candidate.candidateGameName
        localIdentityValidation = $candidate.validation
    } | ConvertTo-Json -Compress
}
finally {
    $reader.Dispose()
}


