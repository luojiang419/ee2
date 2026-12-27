param(
  [Parameter(Mandatory=$true)][string]$RadEncoder,
  [string]$EvidenceDirectory = (Join-Path $env:TEMP 'ee2x-background-test-evidence')
)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$rustRoot=Join-Path $projectRoot 'src-tauri'
$radPath=(Resolve-Path -LiteralPath $RadEncoder).Path
if ((Get-FileHash -LiteralPath $radPath -Algorithm SHA256).Hash -ne 'B405986B11FDC214033BCF385F4C7C3D126A9899815391B96AF955618139A1CE') {throw 'RAD 编码器摘要不匹配'}
New-Item -ItemType Directory -Force -Path $EvidenceDirectory | Out-Null
$evidence=(Resolve-Path -LiteralPath $EvidenceDirectory).Path
$temporary=Join-Path $env:TEMP "ee2x-media-fixture-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $temporary | Out-Null
if($temporary -match '[^\x00-\x7F]'){throw '测试需要一个 ASCII 临时目录，以兼容 RAD 输入路径'}
$avi=Join-Path $temporary 'original.avi'
$bik=Join-Path $temporary 'original.bik'
& ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'color=c=navy:s=160x90:r=24:d=1' -c:v rawvideo -pix_fmt bgr24 -an $avi
if($LASTEXITCODE -ne 0){throw '测试原件 AVI 生成失败'}
$encoder=Start-Process -FilePath $radPath -ArgumentList "Binkc `"$avi`" `"$bik`" /V100 /D500000 /O /#" -WindowStyle Hidden -PassThru
if(!$encoder.WaitForExit(60000)){ $encoder.Kill(); throw '测试原件编码超时' }
if($encoder.ExitCode -ne 0 -or !(Test-Path -LiteralPath $bik)){throw '测试原件 Bink 生成失败'}
Copy-Item -LiteralPath $bik -Destination (Join-Path $evidence 'original.bik') -Force
Push-Location $rustRoot
try {
  & cargo test --lib game_media::tests --no-run
  if($LASTEXITCODE -ne 0){throw 'Rust 测试编译失败'}
  $testBinary=Get-ChildItem 'target/debug/deps/ee2x_yuanhang_launcher_lib-*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $isolatedExe=Join-Path $evidence 'game-background-tests.exe'
  Copy-Item -LiteralPath $testBinary.FullName -Destination $isolatedExe -Force
  # Tauri 应用自带 Common Controls v6 清单；cargo 的独立测试 EXE 需要相同依赖。
  # 否则某些 Windows 主机启动测试时会报 TaskDialogIndirect / 0xc0000139。
  $manifestPath=Join-Path $evidence 'test.manifest'
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*" /></dependentAssembly></dependency></assembly>' | Set-Content -LiteralPath $manifestPath -Encoding utf8
  $sdkRoot='C:/Program Files (x86)/Windows Kits/10/bin'
  $mt=Get-ChildItem -LiteralPath $sdkRoot -Directory | Sort-Object Name -Descending | ForEach-Object {Join-Path $_.FullName 'x64/mt.exe'} | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1
  if(!$mt){throw '缺少 Windows SDK mt.exe，无法给隔离测试副本添加清单'}
  & $mt -nologo -manifest $manifestPath "-outputresource:$isolatedExe;#1"
  if($LASTEXITCODE -ne 0){throw '隔离测试清单写入失败'}
  $env:EE2X_MEDIA_TEST_RAD=$radPath
  $env:EE2X_MEDIA_TEST_ORIGINAL=$bik
  & $isolatedExe --test-threads=1 --nocapture 2>&1 | Tee-Object -FilePath (Join-Path $evidence 'unit-test.txt')
  if($LASTEXITCODE -ne 0){throw '单元测试失败'}
  & $isolatedExe game_media::tests --ignored --test-threads=1 --nocapture 2>&1 | Tee-Object -FilePath (Join-Path $evidence 'integration-test.txt')
  if($LASTEXITCODE -ne 0){throw '真实编码、故障恢复集成测试失败'}
} finally {
  Remove-Item Env:EE2X_MEDIA_TEST_RAD -ErrorAction SilentlyContinue
  Remove-Item Env:EE2X_MEDIA_TEST_ORIGINAL -ErrorAction SilentlyContinue
  Pop-Location
}
