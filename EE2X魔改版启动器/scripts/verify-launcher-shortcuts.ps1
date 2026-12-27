param([Parameter(Mandatory = $true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$source = Join-Path $project 'src-tauri/windows/repair-launcher-shortcuts.ps1'
$fixtureRoot = Join-Path $OutputDirectory 'runtime-fixtures'
if (Test-Path -LiteralPath $fixtureRoot) { throw "请使用新的验证目录：$fixtureRoot" }
New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
$shell = New-Object -ComObject WScript.Shell
$results = @()

function Assert([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
function New-Link([string]$Path, [string]$Target) {
    $link = $shell.CreateShortcut($Path)
    $link.TargetPath = $Target
    $link.Save()
}
function Invoke-Repair($Launcher, $Directories) {
    # 与Rust实际启动方式一致：UTF16LE EncodedCommand、独立Windows PowerShell 5.1进程、UTF8 JSON。
    $quoted = "'" + $Launcher.Replace("'", "''") + "'"
    $dirs = ($Directories | ForEach-Object { "'" + $_.Replace("'", "''") + "'" }) -join ','
    $code = "`$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new(`$false);`n" +
        [IO.File]::ReadAllText($source) + "`nRepair-LauncherDesktopShortcuts -LauncherPath $quoted -DesktopDirectories @($dirs) | ConvertTo-Json -Compress"
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code))
    $output = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded
    Assert ($LASTEXITCODE -eq 0) '迁移进程失败'
    return ($output | ConvertFrom-Json)
}

foreach ($case in @('old-only', 'both-names', 'new-only-stale', 'new-only-correct', 'no-shortcuts', 'public-old', 'blocked-replacement', 'missing-exe', 'readonly-old')) {
    $root = Join-Path $fixtureRoot $case
    $userDesktop = Join-Path $root "重定向 OneDrive 用户'桌面"
    $publicDesktop = Join-Path $root '公共桌面'
    $install = Join-Path $root "新版'安装目录"
    New-Item -ItemType Directory -Path $userDesktop,$publicDesktop,$install -Force | Out-Null
    $launcher = Join-Path $install 'ee2x_mod_launcher.exe'
    Copy-Item -LiteralPath "$env:SystemRoot/System32/where.exe" -Destination $launcher
    $sentinel = Join-Path $install '游戏与账号不应删除.txt'
    [IO.File]::WriteAllText($sentinel, '保留')
    $old = Join-Path $userDesktop 'EE2魔改启动器.lnk'
    $new = Join-Path $userDesktop 'EE2X魔改版启动器.lnk'
    $other = Join-Path $userDesktop 'EE2X远航版启动器.lnk'
    New-Link $other "$env:SystemRoot/System32/notepad.exe"
    $otherHash = (Get-FileHash -LiteralPath $other).Hash
    switch ($case) {
        'old-only' { New-Link $old $launcher }
        'both-names' {
            New-Link $old $launcher
            New-Link $new "$env:SystemRoot/System32/notepad.exe"
        }
        'new-only-stale' { New-Link $new "$env:SystemRoot/System32/notepad.exe" }
        'new-only-correct' { New-Link $new $launcher }
        'public-old' {
            $old = Join-Path $publicDesktop 'EE2魔改启动器.lnk'
            New-Link $old $launcher
        }
        'blocked-replacement' {
            New-Link $old $launcher
            New-Item -ItemType Directory -Path $new,(Join-Path $publicDesktop 'EE2X魔改版启动器.lnk') | Out-Null
        }
        'missing-exe' {
            New-Link $old $launcher
            Remove-Item -LiteralPath $launcher
        }
        'readonly-old' {
            New-Link $old $launcher
            (Get-Item -LiteralPath $old).IsReadOnly = $true
        }
    }
    $before = if ($case -eq 'new-only-correct') { (Get-FileHash -LiteralPath $new).Hash } else { '' }
    $report = Invoke-Repair $launcher @($userDesktop,$publicDesktop)
    if ($case -in @('blocked-replacement','missing-exe')) {
        Assert (Test-Path -LiteralPath $old -PathType Leaf) "$case 不应删除旧入口"
        Assert ($report.warnings.Count -gt 0) "$case 应报告失败"
    } elseif ($case -eq 'no-shortcuts') {
        Assert (-not (Test-Path -LiteralPath $new)) '未选择桌面入口时不应擅自创建'
        Assert ($report.warnings.Count -eq 0) '空桌面不应警告'
    } else {
        Assert (-not (Test-Path -LiteralPath $old)) "$case 旧入口应移除"
        Assert ($shell.CreateShortcut($new).TargetPath -eq $launcher) "$case 新目标不正确"
        Assert ($report.warnings.Count -eq 0) "$case 不应警告：$($report.warnings)"
        if ($before) { Assert ((Get-FileHash -LiteralPath $new).Hash -eq $before) '正确新入口应原样保留' }
        $again = Invoke-Repair $launcher @($userDesktop,$publicDesktop)
        Assert ($again.removedItems.Count -eq 0 -and $again.repairedItems.Count -eq 0 -and $again.warnings.Count -eq 0) "$case 重复启动应幂等"
    }
    Assert ((Get-FileHash -LiteralPath $other).Hash -eq $otherHash) '不应修改其他快捷方式'
    Assert ([IO.File]::ReadAllText($sentinel) -eq '保留') '不应删除安装目录或数据'
    $results += @{ case = $case; passed = $true; report = $report }
}
$results | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'runtime-verification.json') -Encoding utf8
Write-Output "桌面快捷方式隔离回归：$($results.Count)项通过，重复运行幂等与非目标文件保护通过。"
