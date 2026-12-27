$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../src-tauri/resources/presence/Read-EpochRange.ps1')
Add-Type @'
using System;
using System.Collections.Generic;
public class EpochMemoryFixture {
 public Dictionary<long,uint> Values = new Dictionary<long,uint>();
 public long ChangeAddress = -1;
 public long FailAddress = -1;
 private Dictionary<long,int> reads = new Dictionary<long,int>();
 public uint U32(long address) {
  if(address == FailAddress) throw new InvalidOperationException("unreadable");
  int n; reads.TryGetValue(address,out n); reads[address]=n+1;
  return Values[address] + (address == ChangeAddress && n > 0 ? 1u : 0u);
 }
}
'@
function Fixture([uint32]$Start,[uint32]$End) {
 $memory=[EpochMemoryFixture]::new()
 $memory.Values[0x1000]=0xBD50F4;$memory.Values[0x1044]=0x2000
 $memory.Values[0x2000]=0xBD5E9C;$memory.Values[0x2030]=$Start;$memory.Values[0x2034]=$End
 return $memory
}
$checks=0
foreach($pair in @(@(1,15),@(14,14),@(13,15))){
 $value=Read-MatchEpochRange (Fixture $pair[0] $pair[1]) 0x1000
 if(!$value-or$value.epochStart-ne$pair[0]-or$value.epochEnd-ne$pair[1]){throw 'Valid range rejected'}
 $checks++
}
foreach($pair in @(@(0,15),@(1,16),@(15,14),@(0,0),@(4294967295,15))){
 if($null-ne(Read-MatchEpochRange (Fixture $pair[0] $pair[1]) 0x1000)){throw 'Invalid range accepted'}
 $checks++
}
foreach($address in @(0x1000,0x1044,0x2000,0x2030,0x2034)){
 $memory=Fixture 13 15;$memory.ChangeAddress=$address
 if($null-ne(Read-MatchEpochRange $memory 0x1000)){throw 'Changed snapshot accepted'}
 $checks++
}
$memory=Fixture 13 15;$memory.FailAddress=0x2034
if($null-ne(Read-MatchEpochRange $memory 0x1000)){throw 'Unreadable snapshot accepted'}
$checks++
$memory=Fixture 13 15;$memory.Values[0x2000]=0
if($null-ne(Read-MatchEpochRange $memory 0x1000)){throw 'Wrong settings layout accepted'}
$checks++
@{passed=$checks;scope='range-bounds-layout-read-races'}|ConvertTo-Json -Compress
