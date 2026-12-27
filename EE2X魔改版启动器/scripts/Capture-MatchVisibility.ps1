param([string]$OutputDirectory = '', [string]$GameRoot = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $env:TEMP ('EE2X-MatchVisibility-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')) }
if (Test-Path -LiteralPath $OutputDirectory) { throw '请指定尚不存在的输出目录，避免覆盖已有诊断。' }
New-Item -ItemType Directory -Path $OutputDirectory | Out-Null
# 只读游戏路径，不拷贝配置文件、user.json、设备凭据或完整启动器日志。
if (-not $GameRoot) {
    $configPath = Join-Path $env:APPDATA 'com.ee2x.yuanhanglauncher\config.json'
    if (Test-Path -LiteralPath $configPath) { $GameRoot = (Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).gameDir }
}
$resources = Join-Path $PSScriptRoot 'resources'
if (-not (Test-Path -LiteralPath $resources)) { $resources = Join-Path (Split-Path $PSScriptRoot -Parent) 'src-tauri\resources' }
if (-not $GameRoot -or -not (Test-Path -LiteralPath $GameRoot)) { throw '未找到已配置游戏目录，可通过-GameRoot指定。' }
function Invoke-Probe([string]$Relative, [string]$Name, [string[]]$Extra = @()) {
    $script = Join-Path $resources $Relative
    if (-not (Test-Path -LiteralPath $script)) { throw "采集包缺少脚本：$Relative" }
    $parts = @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$script,'-GameRoot',$GameRoot) + $Extra
    foreach ($part in $parts) { if ($part -match '["\r\n]') { throw '参数包含无效字符。' } }
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $info.Arguments = ($parts | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8; $info.StandardErrorEncoding = [Text.Encoding]::UTF8
    $process = New-Object Diagnostics.Process
    $process.StartInfo = $info
    $watch = [Diagnostics.Stopwatch]::StartNew()
    try {
        [void]$process.Start(); $stdout = $process.StandardOutput.ReadToEndAsync(); $stderr = $process.StandardError.ReadToEndAsync()
        $timedOut = -not $process.WaitForExit(20000)
        if ($timedOut) { $process.Kill(); $process.WaitForExit() }
        $text = $stdout.GetAwaiter().GetResult(); $errorText = $stderr.GetAwaiter().GetResult()
        $value = $null; $parseError = $null
        if ($text.Trim()) { try { $value = $text | ConvertFrom-Json } catch { $parseError = '采集输出不是完整JSON' } }
        $result = [ordered]@{ name=$Name; capturedAt=[DateTime]::UtcNow.ToString('o'); elapsedMs=$watch.ElapsedMilliseconds; exitCode=$process.ExitCode; timedOut=$timedOut; sample=$value; parseError=$parseError; error=$errorText.Trim() }
        $result | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $OutputDirectory ($Name+'.json')) -Encoding UTF8
    } finally { $process.Dispose() }
}
$games = @(Get-CimInstance Win32_Process -Filter "Name = 'EE2X.exe'" | Select-Object ProcessId,ParentProcessId,ExecutablePath)
$launcher = @(Get-Process -Name 'ee2x_yuanhang_launcher' -ErrorAction SilentlyContinue | ForEach-Object {
    [pscustomobject]@{ processId=$_.Id; path=$_.Path; version=if($_.Path){[Diagnostics.FileVersionInfo]::GetVersionInfo($_.Path).FileVersion}else{$null} }
})
[ordered]@{ schema='ee2x-match-visibility-v1'; capturedAt=[DateTime]::UtcNow.ToString('o'); launcher=$launcher; games=$games; includesCredentials=$false; uploadsData=$false } |
    ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'processes.json') -Encoding UTF8
Invoke-Probe 'endgame\Get-GameExeCompatibility.ps1' 'compatibility' @('-IncludeCompatibleProcesses')
Invoke-Probe 'presence\Read-GamePresence.ps1' 'presence'
Invoke-Probe 'presence\Read-CurrentMatch.ps1' 'live' @('-LiveSample')
Invoke-Probe 'endgame\Read-CompatibleLocalCandidate.ps1' 'identity-candidate'
Write-Output "只读诊断完成：$OutputDirectory"
Write-Output '包含游戏进程、界面、玩家名单及槽位诊断，不含账号密码或登录令牌；不会自动上传。'
