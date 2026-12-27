param([string]$OutputPath, [string]$SampleJson, [switch]$PassThru)
$ErrorActionPreference='Stop'
if (-not $PassThru -and [string]::IsNullOrWhiteSpace($OutputPath)) { throw 'OutputPath is required unless PassThru is set' }
if ($OutputPath -and (Test-Path -LiteralPath $OutputPath)) { throw 'Refusing to overwrite evidence' }

# 先执行已验证的活动局探针，以加载只读 GameMemoryReader 并确认目标 EXE 哈希。
if (-not $SampleJson) { $SampleJson = & (Join-Path $PSScriptRoot 'Read-EndgameScore.ps1') -LiveSample }
$sample = $SampleJson | ConvertFrom-Json
if($sample.phase -notin @('playing_candidate', 'playing')){throw "Live unit evidence requires an active match, got $($sample.phase)"}
$r=[GameMemoryReader]::new([int]$sample.processId)
try {
    if($r.U32(0xDB3480) -ne 0xBE8560){throw 'Unit manager version mismatch'}
    $map=$r.U32(0xDB3494)
    if($r.U32($map) -ne 0xBE8304){throw 'Unit map version mismatch'}
    $expected=$r.U32($map+4); $hash=$r.U32($map+0x14)
    $buckets=$r.U32($hash); $capacity=$r.U32($hash+4); $hashCount=$r.U32($hash+0x10)
    if($capacity -lt 1 -or $capacity -gt 1048576 -or ($capacity -band ($capacity-1)) -ne 0 -or $expected -gt 100000 -or $hashCount -gt 100000){throw 'Invalid unit map bounds'}
    $heads=$r.Bytes($buckets,4*$capacity)
    $seen=[Collections.Generic.HashSet[uint32]]::new(); $ids=[Collections.Generic.HashSet[uint32]]::new()
    # 对局中投射物会频繁增删。只接收首尾链头、节点、对象身份均稳定的桶。
    $rows=[Collections.Generic.List[object]]::new()
    $names=@{}
    for($bucket=0;$bucket -lt $capacity;$bucket++){
        $node=[BitConverter]::ToUInt32($heads,4*$bucket)
        if(-not $node){continue}
        $start=$rows.Count
        try {
            while($node){
                if(-not $seen.Add($node) -or $seen.Count -gt 100000){throw 'Unit chain cycle or overflow'}
                $next=$r.U32($node)
                $u=$r.U32($node+4); $raw=$r.Bytes($u,0x98)
                $id=[BitConverter]::ToUInt32($raw,0x3C); $type=[BitConverter]::ToUInt32($raw,0x40)
                if($r.U32($type) -ne 0xBE85BC){throw 'UnitType mismatch'}
                if(-not $names.ContainsKey($type)){$names[$type]=$r.Utf8Z($r.U32($type+8),128)}
                $typeName=$names[$type]
                if($r.U32($node) -ne $next -or $r.U32($node+4) -ne $u -or
                   $r.U32($u+0x3C) -ne $id -or $r.U32($u+0x40) -ne $type){throw 'Unit changed'}
                $health=[BitConverter]::ToSingle($raw,0x58)
                if(-not [float]::IsFinite($health) -or $health -lt 0 -or $health -gt 1 -or
                    $typeName -match '(?i)Bullet|Ball|Projectile|Missile'){$health=$null}
                # CityCenter 的变换矩阵平移量为零，建筑驻地在对象 +44/+48。
                $xy=if($typeName -eq 'CityCenter'){0x44}else{0x2C}
                $rows.Add([ordered]@{bucket=$bucket;unitId=$id;ownerSlotFromId=($id -shr 27);typeName=$typeName;
                    worldX=[BitConverter]::ToSingle($raw,$xy);worldY=[BitConverter]::ToSingle($raw,($xy+4));
                    worldZ=[BitConverter]::ToSingle($raw,0x34);healthFraction=$health})
                $node=$next
            }
        } catch {
            $rows.RemoveRange($start,$rows.Count-$start)
            if($seen.Count -gt 100000){throw}
        }
    }
    $after=$r.Bytes($buckets,4*$capacity)
    if($map -ne $r.U32(0xDB3494) -or $hash -ne $r.U32($map+0x14) -or
       $buckets -ne $r.U32($hash) -or $capacity -ne $r.U32($hash+4)){throw 'Unit map replaced during capture'}
    $units=@(foreach($row in $rows){
        $offset=4*$row.bucket
        if([BitConverter]::ToUInt32($heads,$offset) -ne [BitConverter]::ToUInt32($after,$offset)){continue}
        if(-not $ids.Add($row.unitId)){throw 'Duplicate unit ID in stable buckets'}
        $row.Remove('bucket')
        $row
    })
    $result = [ordered]@{schemaVersion='live-unit-object-evidence-1';capturedAt=(Get-Date).ToUniversalTime().ToString('o');
        processId=$sample.processId;executableHash=$sample.executableHash;durationSeconds=$sample.durationSeconds;
        source='UnitManager 0xDB3480 -> +0x14 map -> +0x14 hash; fixed object bytes only';
        validation='unit_identity_and_owner_slot_verified; world_coordinates_and_health_fraction_verified_for_executable_hash';count=$units.Count;expectedCount=$expected;bucketCount=$capacity;units=$units} |
        ConvertTo-Json -Depth 5
    if ($PassThru) { $result } else { $result | Set-Content -LiteralPath $OutputPath -Encoding utf8 }
}finally{$r.Dispose()}
