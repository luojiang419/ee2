param(
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [Parameter(Mandatory=$true)][string]$GameRoot,
    [switch]$LiveSample
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $OutputPath){throw 'Refusing to overwrite evidence'}
$liveArgument = if ($LiveSample) { ' -LiveSample' } else { '' }
$baseProbePath = $env:EE2_LIVE_BASE_PROBE
if ([string]::IsNullOrWhiteSpace($baseProbePath)) { throw 'EE2_LIVE_BASE_PROBE is required for the independent live probe.' }
$baseCommand = "& '$baseProbePath' -GameRoot '$GameRoot'$liveArgument"
$encodedBaseCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($baseCommand))
$sampleJson = ((& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedBaseCommand) -join [Environment]::NewLine)
$null = & $baseProbePath -GameRoot $GameRoot -LiveSample:$LiveSample
$sample = $sampleJson | ConvertFrom-Json
if($sample.phase -ne 'endgame' -and -not ($LiveSample -and $sample.phase -in @('playing','playing_candidate'))){throw 'Active match or endgame required'}
$r=[GameMemoryReader]::new($sample.processId)
try {
    $game=$r.U32(0xD8F31C);$players=$r.U32($game+0x18)
    $out=@(foreach($p in $sample.players){
        $player=$r.U32($players+4*$p.playerId)
        if($r.U32($player+0x44) -ne $p.playerId){throw 'Player slot mismatch'}
        $tree=$r.U32($player+0x94)
        if($r.U32($tree) -ne 0xBDF2D8){throw 'TechTree vtable mismatch'}
        $nodes=$r.U32($tree+0x48);$count=$r.U32($tree+0x4C)
        if($count -gt 20000 -or ($count -gt 0 -and $nodes -eq 0)){throw 'Invalid researched-node array'}
        $bytes=if($count){$r.Bytes($nodes,4*$count)}else{[byte[]]@()}
        $defs=$r.U32($tree+4)
        if($r.U32($defs) -ne 0xBD4BF8){throw 'TechTree definition vtable mismatch'}
        $definitionTable=$r.U32($defs+0x1C);$definitionCount=$r.U32($defs+0x20)
        if($definitionCount -gt 100000 -or ($definitionCount -gt 0 -and $definitionTable -eq 0)){throw 'Invalid TechTree definition table'}
        $indices=@(for($i=0;$i -lt $count;$i++){
            $index=[BitConverter]::ToUInt32($bytes,4*$i)
            if($index -ge $definitionCount){throw 'Node index outside definition table'}
            $pair=$r.U32($definitionTable+8*$index);$definition=$r.U32($pair)
            if($definition -eq 0){throw 'Null node definition'}
            $definitionBytes=$r.Bytes($definition,0x20)
            [ordered]@{index=[int]$index;epochRaw=[BitConverter]::ToUInt16($definitionBytes,8);slotRaw=[BitConverter]::ToUInt16($definitionBytes,0xA);definitionRawBase64=[Convert]::ToBase64String($definitionBytes)}
        })
        $taskArrays=@(foreach($taskOffset in @(0x18,0x28)){
            $taskPointer=$r.U32($tree+$taskOffset);$taskCount=$r.U32($tree+$taskOffset+4)
            if($taskCount -gt 4096 -or ($taskCount -gt 0 -and $taskPointer -eq 0)){throw 'Invalid TechTree task array'}
            [byte[]]$taskBytes=@()
            if($taskCount){$taskBytes=$r.Bytes($taskPointer,60*$taskCount)}
            if($taskPointer -ne $r.U32($tree+$taskOffset) -or $taskCount -ne $r.U32($tree+$taskOffset+4)){throw 'TechTree task array changed'}
            [ordered]@{offset=('0x{0:X}' -f $taskOffset);count=$taskCount;stride=60;
                elapsedSeconds=@(for($taskIndex=0;$taskIndex -lt $taskCount;$taskIndex++){[BitConverter]::ToSingle($taskBytes,60*$taskIndex+8)});
                rawBase64=[Convert]::ToBase64String($taskBytes)}
        })
        if($nodes -ne $r.U32($tree+0x48) -or $count -ne $r.U32($tree+0x4C) -or
            [Convert]::ToBase64String($bytes) -ne [Convert]::ToBase64String($r.Bytes($nodes,4*$count))){throw 'Researched-node array changed'}
        [ordered]@{slot=$p.playerId;name=$p.name;techTreeVtable='0xBDF2D8';nodeCount=$count;definitionCount=$definitionCount;nodes=$indices;taskArrays=$taskArrays;rawNodeIndicesBase64=[Convert]::ToBase64String($bytes);rawTechTreeHeaderBase64=[Convert]::ToBase64String($r.Bytes($tree,0x50))}
    })
    [ordered]@{schemaVersion='tech-tree-nodes-1';capturedAt=(Get-Date).ToUniversalTime().ToString('o');processId=$sample.processId;executableHash=$sample.executableHash;durationSeconds=$sample.durationSeconds;source='Player+0x94 TechTree; +0x48 m_ResearchedNodes/+0x4C count; serialization 0x736CE0';players=$out}|ConvertTo-Json -Depth 7|Set-Content -LiteralPath $OutputPath -Encoding utf8
}finally{$r.Dispose()}
