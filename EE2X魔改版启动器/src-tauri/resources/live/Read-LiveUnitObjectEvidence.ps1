param(
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [Parameter(Mandatory=$true)][string]$GameRoot
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $OutputPath){throw 'Refusing to overwrite evidence'}

# 先执行已验证的活动局探针，以加载只读 GameMemoryReader 并确认目标 EXE 哈希。
$baseProbePath = $env:EE2_LIVE_BASE_PROBE
if ([string]::IsNullOrWhiteSpace($baseProbePath)) { throw 'EE2_LIVE_BASE_PROBE is required for the independent live probe.' }
$baseCommand = "& '$baseProbePath' -GameRoot '$GameRoot' -LiveSample"
$encodedBaseCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($baseCommand))
$sampleJson = ((& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedBaseCommand) -join [Environment]::NewLine)
$null = & $baseProbePath -GameRoot $GameRoot -LiveSample
$sample = $sampleJson | ConvertFrom-Json
if($sample.phase -notin @('playing','playing_candidate')){throw "Live unit evidence requires an active match, got $($sample.phase)"}
$r=[GameMemoryReader]::new([int]$sample.processId)
try {
    if($r.U32(0xDB3480) -ne 0xBE8560){throw 'Unit manager version mismatch'}
    $map=$r.U32(0xDB3494)
    if($r.U32($map) -ne 0xBE8304){throw 'Unit map version mismatch'}
    $expected=$r.U32($map+4); $hash=$r.U32($map+0x14)
    $buckets=$r.U32($hash); $capacity=$r.U32($hash+4); $hashCount=$r.U32($hash+0x10)
    if($capacity -lt 1 -or $capacity -gt 1048576 -or ($capacity -band ($capacity-1)) -ne 0 -or $expected -gt 100000){throw 'Invalid unit map bounds'}
    $heads=$r.Bytes($buckets,4*$capacity)
    $seen=[Collections.Generic.HashSet[uint32]]::new(); $ids=[Collections.Generic.HashSet[uint32]]::new()
    $rawUnits=@(for($bucket=0;$bucket -lt $capacity;$bucket++){
        $node=[BitConverter]::ToUInt32($heads,4*$bucket)
        while($node){
            if(-not $seen.Add($node) -or $seen.Count -gt 100000){throw 'Unit chain cycle or overflow'}
            $u=$r.U32($node+4); $raw=$r.Bytes($u,0x98)
            $id=[BitConverter]::ToUInt32($raw,0x3C); $type=[BitConverter]::ToUInt32($raw,0x40)
            if(-not $ids.Add($id)){throw 'Duplicate unit ID in object map'}
            if($r.U32($type) -ne 0xBE85BC){throw 'UnitType mismatch'}
            $healthCandidate=[BitConverter]::ToSingle($raw,0x58)
            $healthFraction=if([float]::IsFinite($healthCandidate) -and $healthCandidate -ge 0 -and $healthCandidate -le 1){$healthCandidate}else{$null}
            [ordered]@{unitId=$id;ownerSlotFromId=($id -shr 27);typePointer=$type;
                worldX=[BitConverter]::ToSingle($raw,0x2C);worldY=[BitConverter]::ToSingle($raw,0x30);worldZ=[BitConverter]::ToSingle($raw,0x34);
                healthFraction=$healthFraction}
            $node=$r.U32($node)
        }
    })
    if($rawUnits.Count -ne $expected -or $expected -ne $hashCount){throw 'Unit map count mismatch'}
    if($map -ne $r.U32(0xDB3494) -or $expected -ne $r.U32($map+4) -or $buckets -ne $r.U32($hash) -or
        [Convert]::ToBase64String($heads) -ne [Convert]::ToBase64String($r.Bytes($buckets,4*$capacity))){throw 'Unit map changed during capture'}
    $units=@($rawUnits | ForEach-Object {
        $typeName=$r.Utf8Z($r.U32($_.typePointer+8),128)
        $displayHealth=if($typeName -match '(?i)(Bullet|Ball|Projectile|Missile)'){$null}else{$_.healthFraction}
        [ordered]@{unitId=$_.unitId;ownerSlotFromId=$_.ownerSlotFromId;typeName=$typeName;
            worldX=$_.worldX;worldY=$_.worldY;worldZ=$_.worldZ;healthFraction=$displayHealth}
    })
    [ordered]@{schemaVersion='live-unit-object-evidence-1';capturedAt=(Get-Date).ToUniversalTime().ToString('o');
        processId=$sample.processId;executableHash=$sample.executableHash;durationSeconds=$sample.durationSeconds;
        source='UnitManager 0xDB3480 -> +0x14 map -> +0x14 hash; fixed object bytes only';
        validation='unit_identity_and_owner_slot_verified; world_coordinates_and_health_fraction_verified_for_executable_hash';count=$expected;bucketCount=$capacity;units=$units} |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputPath -Encoding utf8
}finally{$r.Dispose()}
