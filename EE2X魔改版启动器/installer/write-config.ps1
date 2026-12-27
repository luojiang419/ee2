param(
    [Parameter(Mandatory=$true)]
    [string]$GameDir
)

$ErrorActionPreference = "Stop"
$logPath = Join-Path $env:TEMP "ee2x_mod_config_writer.log"

try {
    "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] === Mod config writer started ===" | Out-File -FilePath $logPath -Encoding utf8
    "GameDir param: [$GameDir]" | Out-File -FilePath $logPath -Encoding utf8 -Append

    $configDir = Join-Path $env:APPDATA "com.ee2x.modlauncher"
    "ConfigDir: [$configDir]" | Out-File -FilePath $logPath -Encoding utf8 -Append

    if (-not (Test-Path $configDir)) {
        New-Item -ItemType Directory -Force -Path $configDir | Out-Null
        "Created config dir" | Out-File -FilePath $logPath -Encoding utf8 -Append
    }

    $gameExe = "EE2X.exe"
    $gameExePath = Join-Path $GameDir $gameExe
    "GameExePath: [$gameExePath]" | Out-File -FilePath $logPath -Encoding utf8 -Append

    $escapedGameDir = $GameDir -replace '\\', '\\'
    $escapedGameExePath = $gameExePath -replace '\\', '\\'

    $json = @"
{
  "gameDir": "$escapedGameDir",
  "gameExePath": "$escapedGameExePath",
  "gameExe": "$gameExe",
  "setupCompleted": true,
  "setupPendingAuth": false,
  "preferredResolution": "1280x800",
  "backgroundType": "default",
  "backgroundImagePath": "",
  "backgroundVideoPath": "",
  "backgroundBlur": 0.0,
  "updateChannel": "stable",
  "closeAction": "minimize",
  "networkServer": "129.204.32.182:1666",
  "autoConnect": true,
  "userServerUrl": "http://115.231.35.105:3001",
  "updateServerHttp": "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo",
  "updateServerWs": "",
  "matchmakingUrl": "http://115.231.35.105:4002/matchmaking"
}
"@

    $configPath = Join-Path $configDir "config.json"
    "Writing config to: [$configPath]" | Out-File -FilePath $logPath -Encoding utf8 -Append
    "JSON content:" | Out-File -FilePath $logPath -Encoding utf8 -Append
    $json | Out-File -FilePath $logPath -Encoding utf8 -Append

    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($configPath, $json, $utf8NoBom)

    $verifyContent = [System.IO.File]::ReadAllText($configPath, $utf8NoBom)
    "Verify - file size: $($verifyContent.Length) bytes" | Out-File -FilePath $logPath -Encoding utf8 -Append
    "Config written successfully!" | Out-File -FilePath $logPath -Encoding utf8 -Append

    Write-Host "Config OK: $configPath ($($verifyContent.Length) bytes)"
}
catch {
    "ERROR: $($_.Exception.Message)" | Out-File -FilePath $logPath -Encoding utf8 -Append
    "ERROR at: $($_.InvocationInfo.PositionMessage)" | Out-File -FilePath $logPath -Encoding utf8 -Append
    Write-Host "Config FAILED: $($_.Exception.Message)"
    exit 1
}
