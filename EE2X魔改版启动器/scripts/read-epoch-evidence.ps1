param(
 [string]$GameRoot = 'D:\GAME\Empire Earth II',
 [Parameter(Mandatory=$true)][string]$OutPath
)
# 只读采集已验证 GameInfo 及直属设置对象，供逐项修改纪元上下限后比较。
$ErrorActionPreference='Stop'
$resources=Join-Path $PSScriptRoot '../src-tauri/resources'
$identity=& (Join-Path $resources 'endgame/Get-GameExeCompatibility.ps1') -GameRoot $GameRoot -IncludeCompatibleProcesses | ConvertFrom-Json
$processes=@($identity.compatibleProcesses)
if($processes.Count-ne1){throw 'Expected one compatible game process'}
$source=Get-Content (Join-Path $resources 'endgame/Read-EndgameScore.ps1') -Raw
$definition=[regex]::Match($source,"(?s)Add-Type -TypeDefinition @'\r?\n(.*?)\r?\n'@").Groups[1].Value
if(!$definition){throw 'Memory reader source missing'}
Add-Type -TypeDefinition $definition
$reader=[GameMemoryReader]::new([int]$processes[0].processId)
try {
 $screen=$reader.U32(0xDD4BCC)
 $objects=@(foreach($info in $reader.FindU32(0xBD50F4)){
  if($info-lt0x1000000){continue}
  try {
   $settings=$reader.U32($info+0x44);$map=$reader.U32($info+0x48);$rules=$reader.U32($info+0x54)
   if(!$settings-or$reader.U32($settings)-ne0xBD5E9C-or!$map-or$reader.U32($map)-ne0xBD78C4){continue}
   $values=[ordered]@{info=$info;settings=$settings;map=$map;rules=$rules}
   $blocks=[ordered]@{}
   foreach($name in @('info','settings','map','rules')){
    $pointer=[long]$values[$name]
    $bytes=$reader.Bytes($pointer,256)
    if([Convert]::ToBase64String($bytes)-ne[Convert]::ToBase64String($reader.Bytes($pointer,256))){throw 'Changed during read'}
    $blocks[$name]=@(for($i=0;$i-lt256;$i+=4){[BitConverter]::ToUInt32($bytes,$i)})
   }
   @{pointers=$values;blocks=$blocks}
  }catch{}
 })
 $snapshot=[ordered]@{sampledAt=[DateTimeOffset]::UtcNow.ToString('o');processId=$processes[0].processId;executableHash=$processes[0].executableHash;screen=$screen;screenVtable=$reader.U32($screen);objects=$objects}
 $absolute=[IO.Path]::GetFullPath($OutPath)
 [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($absolute))|Out-Null
 $snapshot|ConvertTo-Json -Depth 10|Set-Content -LiteralPath $absolute -Encoding UTF8
 @{path=$absolute;processId=$snapshot.processId;screenVtable=('0x{0:X}'-f$snapshot.screenVtable);copies=$objects.Count}|ConvertTo-Json -Compress
} finally {$reader.Dispose()}
