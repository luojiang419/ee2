param(
    [Parameter(Mandatory=$true)][int]$GameProcessId,
    [ValidateRange(5,60)][int]$Seconds=30,
    [ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Label='scene-unconfirmed',
    [switch]$SceneConfirmed
)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$present=Join-Path $projectRoot 'output\性能工具\PresentMon-2.6.0-x64.exe'
if(-not (Test-Path -LiteralPath $present)){throw '请先从Intel PresentMon官方v2.6.0发行页准备x64便携工具。'}
if((Get-FileHash -LiteralPath $present).Hash.ToLowerInvariant() -ne 'b2a706bc6ad475749e3b7e3409263aa1e6906d45bdcf993f6dbc0f660188f1af'){throw 'PresentMon文件与已验证官方发行哈希不符。'}
$gameProcess=Get-Process -Id $GameProcessId -ErrorAction Stop
if($gameProcess.ProcessName -notin @('EE2X','EE2','EE2.EE2X-Windows8-FIX')){throw '目标不是EE2游戏进程。'}
$created=$gameProcess.StartTime.ToFileTimeUtc()
$capture=Join-Path $projectRoot ('output\模型性能验收\游戏帧时\'+(Get-Date -Format yyyyMMdd-HHmmss-fff)+'-'+$Label)
New-Item -ItemType Directory -Path $capture | Out-Null
$csv=Join-Path $capture 'presents.csv'
$session='EE2X_Launcher_'+$GameProcessId+'_'+(Get-Date -Format HHmmssfff)
$manifest=[ordered]@{gamePid=$GameProcessId;gameStartFileTime=$created;gameExe=$gameProcess.Path;gameSha256=(Get-FileHash -LiteralPath $gameProcess.Path).Hash.ToLowerInvariant();label=$Label;sceneConfirmed=[bool]$SceneConfirmed;seconds=$Seconds;startedAt=(Get-Date).ToString('o');session=$session;note='同一存档、镜头、分辨率与速度需由操作者确认；不能把菜单或加载阶段当成实际对局。'}
$manifest|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $capture 'manifest.json') -Encoding utf8
& $present --process_id $GameProcessId --delay 2 --timed $Seconds --terminate_after_timed --session_name $session --output_file $csv --v1_metrics --no_console_stats --no_track_input
if($LASTEXITCODE -ne 0){throw '帧时采样未成功，保留原始记录，不给出FPS结论。'}
$after=Get-Process -Id $GameProcessId -ErrorAction Stop
if($after.StartTime.ToFileTimeUtc() -ne $created){throw '采样期间进程身份改变，不能作为同一对局结果。'}
$repoRoot=Split-Path (Split-Path (Split-Path $projectRoot -Parent) -Parent) -Parent
$summary=Join-Path $repoRoot 'DOC\引擎现代化分析-20261017\试验优化-QuadGrid-SSE2\summarize_presentmon.py'
python -X utf8 $summary --csv $csv --pid $GameProcessId --out (Join-Path $capture 'frame-summary.json')
if($LASTEXITCODE -ne 0){throw '帧时统计失败，原始CSV已保留。'}
Write-Output "采样结果：$capture"
