param(
  [Parameter(Mandatory=$true)][string]$Encoder,
  [Parameter(Mandatory=$true)][string]$InputVideo,
  [Parameter(Mandatory=$true)][string]$OutputVideo
)
$ErrorActionPreference='Stop'
$encoderProcess=$null
try {
  # 仅传递启动器创建的 ASCII 临时路径；不接收命令或用户脚本文本。
  $arguments=@('Binkc', ('"{0}"' -f $InputVideo), ('"{0}"' -f $OutputVideo), '/V100', '/D2000000', '/O', '/#', '/U4')
  $encoderProcess=Start-Process -FilePath $Encoder -ArgumentList $arguments -WindowStyle Hidden -PassThru
  if(!$encoderProcess.WaitForExit(900000)) {
    $encoderProcess.Kill()
    throw 'Bink 1 编码超时'
  }
  $encoderProcess.Refresh()
  if($encoderProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath $OutputVideo -PathType Leaf)) {
    throw "Bink 1 编码失败，退出码 $($encoderProcess.ExitCode)"
  }
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if($encoderProcess -and !$encoderProcess.HasExited) {$encoderProcess.Kill()}
}

