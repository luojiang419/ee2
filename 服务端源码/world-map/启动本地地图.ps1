param([string]$WorkspaceRoot = $env:EE2X_WORKSPACE_ROOT, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
if (-not $WorkspaceRoot) {
    $candidate = Get-Item -LiteralPath $PSScriptRoot
    while ($candidate -and -not ((Test-Path -LiteralPath (Join-Path $candidate.FullName '.git') -PathType Container) -and (Test-Path -LiteralPath (Join-Path $candidate.FullName 'DOC\服务器.md')))) {
        $candidate = $candidate.Parent
    }
    if (-not $candidate) { throw '请用 -WorkspaceRoot 指定含 DOC\服务器.md 的原开发工作区。' }
    $WorkspaceRoot = $candidate.FullName
}
$stateDirectory = Join-Path $WorkspaceRoot '临时验收\20261113-在线世界地图\local-state'
New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
$url = 'http://127.0.0.1:4013/world-map/'
$running = $false
try {
    $health = Invoke-RestMethod -Uri ($url + 'api/health') -TimeoutSec 4
    $running = $health.ok -eq $true
} catch {}
if (-not $running) {
    if (Get-NetTCPConnection -LocalPort 4013 -State Listen -ErrorAction SilentlyContinue) { throw '4013端口已被占用，请先检查现有进程。' }
    $env:EE2X_WORKSPACE_ROOT = $WorkspaceRoot
    $env:WORLD_MAP_STATE = $stateDirectory
    $env:PYTHONIOENCODING = 'utf-8'
    $pythonPath = (Get-Command python.exe -ErrorAction Stop).Source
    $process = Start-Process -FilePath $pythonPath -ArgumentList @('-u', ('"' + (Join-Path $PSScriptRoot 'local_preview.py') + '"')) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $stateDirectory 'preview.log') -RedirectStandardError (Join-Path $stateDirectory 'preview-error.log')
    Set-Content -LiteralPath (Join-Path $stateDirectory 'preview.pid') -Value $process.Id
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 600
        try { $health = Invoke-RestMethod -Uri ($url + 'api/health') -TimeoutSec 3; $running = $health.ok -eq $true } catch {}
    } while (-not $running -and [DateTime]::UtcNow -lt $deadline -and -not $process.HasExited)
    if (-not $running) { throw ('本地地图未能就绪，请检查：' + (Join-Path $stateDirectory 'preview-error.log')) }
}
Write-Host ('本地地图已运行：' + $url)
if (-not $NoBrowser) { Start-Process $url }
