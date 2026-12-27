# 仅迁移指定桌面上的两个精确名称；绝不删除启动器目录或其他用户文件。
function Repair-LauncherDesktopShortcuts {
    param(
        [Parameter(Mandatory = $true)][string]$LauncherPath,
        [Parameter(Mandatory = $true)][string[]]$DesktopDirectories
    )
    $ErrorActionPreference = 'Stop'
    $report = @{ removedItems = @(); repairedItems = @(); warnings = @() }
    try {
        if (-not (Test-Path -LiteralPath $LauncherPath -PathType Leaf)) {
            throw "启动器不存在：$LauncherPath"
        }
        $shell = New-Object -ComObject WScript.Shell
        $directories = @($DesktopDirectories | Where-Object { $_ } | Select-Object -Unique)
        $oldLinks = @($directories | ForEach-Object { Join-Path $_ 'EE2魔改启动器.lnk' })
        $newLinks = @($directories | ForEach-Object { Join-Path $_ 'EE2X魔改版启动器.lnk' })
        $existingOld = @($oldLinks | Where-Object {
            (Test-Path -LiteralPath $_ -PathType Leaf) -and
            ([IO.Path]::GetFileName($shell.CreateShortcut($_).TargetPath) -eq 'ee2x_mod_launcher.exe')
        })
        $existingNew = @($newLinks | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
        if ($existingOld.Count -eq 0 -and $existingNew.Count -eq 0) { return $report }

        # 优先使用已有的新名称入口；公共桌面只读但入口正确时也无需重写。
        $ready = $false
        foreach ($candidate in @($existingNew + $newLinks | Select-Object -Unique)) {
            try {
                $link = $shell.CreateShortcut($candidate)
                if ($link.TargetPath -ne $LauncherPath) {
                    $link.TargetPath = $LauncherPath
                    $link.Arguments = ''
                    $link.WorkingDirectory = [IO.Path]::GetDirectoryName($LauncherPath)
                    $link.IconLocation = "$LauncherPath,0"
                    $link.Save()
                    $report.repairedItems += $candidate
                }
                if (-not (Test-Path -LiteralPath $candidate -PathType Leaf) -or
                    $shell.CreateShortcut($candidate).TargetPath -ne $LauncherPath) {
                    throw "新入口校验失败：$candidate"
                }
                $ready = $true
                break
            } catch {
                $report.warnings += "修复桌面入口失败：$candidate；$($_.Exception.Message)"
            }
        }
        if ($ready) {
            foreach ($oldLink in $existingOld) {
                try {
                    Remove-Item -LiteralPath $oldLink -Force
                    $report.removedItems += $oldLink
                } catch {
                    $report.warnings += "清理旧桌面入口失败：$oldLink；$($_.Exception.Message)"
                }
            }
        }
    } catch {
        $report.warnings += $_.Exception.Message
    }
    return $report
}
