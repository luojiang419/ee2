$ErrorActionPreference='Stop'
$resources=Join-Path $PSScriptRoot '../src-tauri/resources'
$checks=0
foreach($relative in @('presence/Read-CurrentMatch.ps1','endgame/Read-EndgameScore.ps1','live/Read-EndgameScore.ps1')) {
 $errors=$null;$tokens=$null
 $ast=[Management.Automation.Language.Parser]::ParseFile((Join-Path $resources $relative),[ref]$tokens,[ref]$errors)
 if($errors.Count){throw "Parse failed: $relative"}
 # Execute the actual early screen gate without attaching to a process or running roster capture.
 $gates=@($ast.FindAll({param($node)
  $node -is [Management.Automation.Language.IfStatementAst] -and $node.Extent.Text.StartsWith('if ($screen -eq 0 -or ($screenVtable -ne 0xBE46F0')
 },$true))
 if($gates.Count-ne1){throw 'Expected one match screen gate'}
 $gate=[scriptblock]::Create($gates[0].Extent.Text)
 foreach($vtable in @(0xBD6524,0xBD5928,0xBD575C,0xBD59D4,0xBD7268,0xBE4724,0xBE46F0,0xBD6604,0)) {
  $LiveSample=$true;$screen=0x1000;$screenVtable=$vtable;$gameProcess=[pscustomobject]@{ProcessId=123}
  $reader=[pscustomobject]@{Pointer=$screen;Vtable=$vtable}
  $reader|Add-Member ScriptMethod U32 {param($address) if($address-eq0xDD4BCC){return $this.Pointer};return $this.Vtable}
  $result=$null;$failed=$false
  try{$result=& $gate;if($null-ne$result){$result=$result|ConvertFrom-Json}}catch{$failed=$true}
  if($vtable-in@(0xBD6604,0)) {if(!$failed){throw 'Unknown/loading screen treated as a finished match'}}
  elseif($vtable-in@(0xBE4724,0xBE46F0)) {if($failed-or$null-ne$result){throw 'Playing/endgame incorrectly retired'}}
  elseif($failed-or$result.phase-ne'between_matches'-or$result.processId-ne123){throw "Known exit screen rejected: $relative"}
  $checks++
 }
 foreach($change in @('pointer','vtable')) {
  $screen=0x1000;$screenVtable=0xBD7268;$LiveSample=$true
  $reader=[pscustomobject]@{Pointer=$(if($change-eq'pointer'){0x2000}else{0x1000});Vtable=$(if($change-eq'vtable'){0xBD6604}else{0xBD7268})}
  $reader|Add-Member ScriptMethod U32 {param($address) if($address-eq0xDD4BCC){return $this.Pointer};return $this.Vtable}
  $failed=$false;try{& $gate|Out-Null}catch{$failed=$true}
  if(!$failed){throw 'Mixed screen snapshot accepted'}
  $checks++
 }
}
@{passed=$checks;scope='actual-screen-gates-exit-loading-playing-endgame-races'}|ConvertTo-Json -Compress
