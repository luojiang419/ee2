$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$source=Join-Path $root 'src-tauri\resources\presence\Read-LobbyRooms.ps1'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($source,[ref]$tokens,[ref]$errors)
if($errors.Count){throw '采集器语法错误'}
foreach($name in @('Parse-RoomTitle','Read-Snapshot')){
 $node=$ast.Find({param($n) $n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-eq$name},$true)
 Invoke-Expression $node.Extent.Text
}
. (Join-Path $root 'src-tauri\resources\presence\Read-EpochRange.ps1')
Add-Type -TypeDefinition @'
using System.Collections.Generic;
public class LobbyReaderFixture {
 public Dictionary<long,uint> Values=new Dictionary<long,uint>();
 public Dictionary<long,string> Names=new Dictionary<long,string>();
 public uint U32(long address) { uint value; return Values.TryGetValue(address,out value)?value:0; }
 public byte U8(long address) { return (byte)U32(address); }
 public string Utf8Z(long address,int length) { string value; return Names.TryGetValue(address,out value)?value:""; }
}
'@
$compatible=@(@{processId=123})
$script:checks=0
function Check($name,$passed){if(!$passed){throw $name};$script:checks++}
function Fixture([uint32]$screenType){
 $script:reader=[LobbyReaderFixture]::new()
 $r=$script:reader;$r.Values[0xDD4BCC]=0x1000;$r.Values[0x1000]=$screenType
 $info=0x1000+$(if($screenType-eq0xBD575C){0x58}else{0xA0})
 $r.Values[$info]=0xBD50F4;$r.Values[0xD4C9FC]=0x6000
 $r.Names[0x6000]='房主的游戏 sid=6AF0749745557D3B'
 $r.Values[$info+0x48]=0x3000;$r.Values[0x3000]=0xBD78C4;$r.Values[0x3030]=3
 $r.Values[0x3040]=200;$r.Values[0x3044]=400
 $r.Values[$info+0x54]=0x4000;$r.Values[0x4008]=0x5000;$r.Values[0x5000]=0xBD7B6C
 $r.Values[$info+0x44]=0x9000;$r.Values[0x9000]=0xBD5E9C;$r.Values[0x9030]=14;$r.Values[0x9034]=15
 for($slot=1;$slot-le10;$slot++){
  $p=0x10000+$slot*0x100;$r.Values[$info+4+4*$slot]=$p;$r.Values[$p]=0xBD5A48
  $r.Values[$p+0x1C]=$(if($slot-eq1){0}else{1})
  $r.Values[$p+0x24]=0x7000+$slot*0x100;$r.Names[0x7000+$slot*0x100]="玩家$slot"
 }
}
foreach($vt in @(0xBD575C,0xBD59D4)){
 Fixture $vt;$s=Read-Snapshot;$room=$s.rooms[0]
 Check '单人房间包含实际房主' ($room.details-and$room.members.Count-eq1-and$room.members[0].name-eq'玩家1')
 Check '单人房间模式地图尺寸和纪元完整' ($room.gameType-eq'征服'-and$room.mapType-eq'平原'-and$room.mapWidth-eq200-and$room.mapHeight-eq400-and$room.epochStart-eq14-and$room.epochEnd-eq15)
 Check '主客机角色分别识别' ($room.role-eq$(if($vt-eq0xBD575C){'host'}else{'guest'}))
 $reader.Values[0x1021C]=0;$reader.Values[0x10238]=1;$s=Read-Snapshot
 Check '电脑不影响单个房主采集' ($s.rooms[0].members.Count-eq2-and$s.rooms[0].members[1].kind-eq'computer')
 $reader.Values[0x1011C]=1;$rejected=$false
 try{$null=Read-Snapshot}catch{$rejected=$_.Exception.Message-eq'Room roster has no human participant'}
 Check '切换中的空人类阵容被拒绝而非发布0人' $rejected
}
@{passed=$true;checks=$checks;scope='真实采集函数与主客机内存夹具，不修改游戏进程'}|ConvertTo-Json -Compress
