# GameInfo -> GameSettings 中的建局纪元上下限；不是玩家的当前时代。
# 只读且失败时忽略可选字段，不中断原有房间/战况采集。
function Read-MatchEpochRange($MemoryReader, [long]$GameInfo) {
 try {
  if(!$GameInfo-or$MemoryReader.U32($GameInfo)-ne0xBD50F4){return $null}
  $settings=$MemoryReader.U32($GameInfo+0x44)
  if(!$settings-or$MemoryReader.U32($settings)-ne0xBD5E9C){return $null}
  $start=$MemoryReader.U32($settings+0x30);$end=$MemoryReader.U32($settings+0x34)
  if($start-lt1-or$end-gt15-or$start-gt$end){return $null}
  if($MemoryReader.U32($GameInfo)-ne0xBD50F4-or$MemoryReader.U32($GameInfo+0x44)-ne$settings-or
     $MemoryReader.U32($settings)-ne0xBD5E9C-or$MemoryReader.U32($settings+0x30)-ne$start-or$MemoryReader.U32($settings+0x34)-ne$end){return $null}
  return [ordered]@{epochStart=[int]$start;epochEnd=[int]$end}
 } catch {return $null}
}
