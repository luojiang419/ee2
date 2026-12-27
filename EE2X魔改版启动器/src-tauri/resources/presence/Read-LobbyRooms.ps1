param([string]$GameRoot,[switch]$Watch)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$resourceRoot=[IO.Path]::GetDirectoryName($PSScriptRoot)
. ([IO.Path]::Combine($resourceRoot,'presence','Read-EpochRange.ps1'))
$processes=@(Get-Process EE2X -ErrorAction SilentlyContinue)
if(!$processes.Count){ @{phase='offline';rooms=@();complete=$true}|ConvertTo-Json -Compress; exit 0 }
$identity=& ([IO.Path]::Combine($resourceRoot,'endgame','Get-GameExeCompatibility.ps1')) -GameRoot $GameRoot -IncludeCompatibleProcesses | ConvertFrom-Json
$compatible=@($identity.compatibleProcesses)
if($compatible.Count-ne1){throw 'No unique compatible game process'}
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
    public void Dispose() { if(handle != IntPtr.Zero) { CloseHandle(handle); handle=IntPtr.Zero; } }
}
'@
$gameProcess=Get-Process -Id $compatible[0].processId
$parentProcess = Get-Process -Id (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
$reader=[GameMemoryReader]::new([int]$compatible[0].processId)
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
function Parse-RoomTitle([string]$Title){
 if($Title -notmatch '^(?<name>.+) sid=(?<sid>[A-Fa-f0-9]{16})$'){throw 'Room title has no validated session id'}
 @{id=$Matches.sid.ToUpperInvariant();name=$Matches.name}
}
function Read-Snapshot {
 $screen=$reader.U32(0xDD4BCC);$vt=if($screen){$reader.U32($screen)}else{0}
 $rooms=@();$phase='unknown';$complete=$true
 switch($vt){
  0xBD575C {$phase='room';$offset=0x58}
  0xBD59D4 {$phase='room';$offset=0xA0}
  0xBD5928 {$phase='lobby'}
  0xBD6524 {$phase='menu'}
  0xBD7268 {$phase='menu'}
  0xBE4724 {$phase='playing'}
  0xBE46F0 {$phase='endgame'}
  default {$complete=$false}
 }
 if($phase-eq'room'){
  $info=$screen+$offset
  if($reader.U32($info)-ne0xBD50F4){throw 'GameInfo layout mismatch'}
  $titlePointer=$reader.U32(0xD4C9FC)
  $title=$reader.Utf8Z($titlePointer,160)
  $room=Parse-RoomTitle $title
  $map=$reader.U32($info+0x48)
  if($reader.U32($map)-ne0xBD78C4){throw 'Map layout mismatch'}
  $rules=$reader.U32($info+0x54);$mode=$reader.U32($rules+8);$modeType=$reader.U32($mode)
  $terrain=$reader.U32($map+0x30)
  $randomGeography=if($terrain-eq 4294967294){$reader.U32($map+0x34)}else{$null}
  $width=$reader.U32($map+0x40);$height=$reader.U32($map+0x44)
  $validSize=$width-ge1-and$width-le4096-and$height-ge1-and$height-le4096
  $members=@(for($slot=1;$slot-le10;$slot++){
   $p=$reader.U32($info+4+4*$slot)
   if(!$p-or$reader.U32($p)-ne0xBD5A48){throw 'Player layout mismatch'}
   $empty=$reader.U8($p+0x1C)
   if($empty-gt1){throw 'Invalid slot flag'}
   if($empty){continue}
   $type=$reader.U32($p+0x38);$np=$reader.U32($p+0x24)
   $name=if($np){$reader.Utf8Z($np,128)}else{''}
   if(!$name-and$type-ne1){throw 'Occupied player missing name'}
   $difficulty=$null
   if($type-eq1){
    $rawDifficulty=$reader.U32($p+0x3C)
    if($rawDifficulty-le255-and$reader.U32($p+0x3C)-eq$rawDifficulty-and$reader.U32($p+0x38)-eq1){
     $difficulty=@{raw=[int]$rawDifficulty;schemaVersion='ee2x-playerinfo-difficulty-v1'}
    }
   }
   @{slot=$slot;name=$(if($name){$name}else{"玩家$slot"});kind=$(switch($type){0{'human'}1{'computer'}2{'observer'}default{'unknown'}});aiDifficulty=$difficulty}
  })
  if(!@($members|Where-Object {$_.kind-eq'human'-or$_.kind-eq'observer'}).Count){throw 'Room roster has no human participant'}
  if($reader.U32(0xD4C9FC)-ne$titlePointer-or$reader.Utf8Z($titlePointer,160)-ne$title){throw 'Room title changed'}
  $room.gameType=Get-VictoryTypeName $modeType
  $room.mapType=if($terrain-eq 4294967294){switch($randomGeography){0{'随机'}1{'非岛屿'}default{'未知类型'}}}else{switch($terrain){0{'小岛'}1{'大岛'}2{'大陆块'}3{'平原'}4{'地中海'}5{'大陆'}default{'未知类型'}}}
  if($validSize-and$reader.U32($info+0x48)-eq$map-and$reader.U32($map+0x40)-eq$width-and$reader.U32($map+0x44)-eq$height){
   $room.mapWidth=$width;$room.mapHeight=$height
  }
  $epochRange=Read-MatchEpochRange $reader $info
  if($epochRange){$room.epochStart=$epochRange.epochStart;$room.epochEnd=$epochRange.epochEnd}
  $room.members=$members;$room.details=$true;$room.role=if($vt-eq0xBD575C){'host'}else{'guest'}
  $room.modeRaw=('0x{0:X8}'-f$modeType);$room.mapRaw=$terrain
  $room.randomGeographyRaw=if($null-ne$randomGeography){[long]$randomGeography}else{$null}
  $customMap=Get-CustomMapInfo $map
  if($customMap){foreach($k in 'mapRaw','randomGeographyRaw','mapWidth','mapHeight'){$room.Remove($k)};$room.mapType=$customMap.name;$room.mapSource='custom';if($customMap.width){$room.mapWidth=$customMap.width;$room.mapHeight=$customMap.height}}
  $rooms=@($room)
 }elseif($phase-eq'lobby'){
  $list=$reader.U32($screen+0xA0)
  if($reader.U32($list)-ne0xBFA64C){throw 'Lobby list layout mismatch'}
  $array=$reader.U32($list+0x140);$count=$reader.U32($list+0x144)
  if($count-gt64){throw 'Lobby count out of bounds'}
  $rooms=@(for($i=0;$i-lt$count;$i++){
   $row=$reader.U32($array+4*$i);$textObject=$reader.U32($row);$ptr=$reader.U32($textObject+8)
   $room=Parse-RoomTitle ($reader.Utf8Z($ptr,160))
   $room.details=$false;$room.members=@();$room.role='observer';$room
  })
  if($reader.U32($list+0x140)-ne$array-or$reader.U32($list+0x144)-ne$count){throw 'Lobby changed during read'}
 }
 if($reader.U32(0xDD4BCC)-ne$screen-or($screen-and$reader.U32($screen)-ne$vt)){throw 'Screen changed'}
 @{phase=$phase;rooms=$rooms;complete=$complete;processId=$compatible[0].processId}
}
try{
 do{
  if($Watch -and $parentProcess.HasExited){break}
  if($gameProcess.HasExited){@{phase='offline';rooms=@();complete=$true}|ConvertTo-Json -Compress;break}
  try{$first=Read-Snapshot|ConvertTo-Json -Depth 8 -Compress; $second=Read-Snapshot|ConvertTo-Json -Depth 8 -Compress; if($first-ne$second){throw 'Room changed during double read'}; $emitted=$second|ConvertFrom-Json; $emitted|Add-Member -NotePropertyName sampledAt -NotePropertyValue ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()); $emitted|ConvertTo-Json -Depth 8 -Compress}catch{@{phase='unknown';rooms=@();complete=$false;error=$_.Exception.Message}|ConvertTo-Json -Compress}
  if($Watch){Start-Sleep -Milliseconds 1000}
 }while($Watch)
}finally{$reader.Dispose();$gameProcess.Dispose();$parentProcess.Dispose()}
