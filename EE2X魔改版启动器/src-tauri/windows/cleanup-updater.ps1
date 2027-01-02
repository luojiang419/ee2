param([Parameter(Mandatory)][version]$InstalledVersion)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'ee2x_mod_launcher.exe'
if ([version](Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $InstalledVersion) { return }

# Tauri ZIP 更新包只在内存中下载，落盘的是随机临时目录内的同版本 NSIS 程序。
$root = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$pattern = '^(?:EE2X魔改版启动器|ee2x_mod_launcher)-([0-9]+\.[0-9]+\.[0-9]+)-updater-[a-zA-Z0-9]{6}$'
$pending = foreach ($dir in Get-ChildItem -LiteralPath $root -Directory -Filter '*-updater-*') {
    if ($dir.Name -notmatch $pattern) { continue }
    $v = $Matches[1]
    try {
        if ([version]$v -gt $InstalledVersion) { continue }
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        $name = "EE2X魔改版启动器_${v}_x64-setup.exe"
        $path = Join-Path $dir.FullName $name
        if ([IO.File]::Exists($path)) { $path }
    } catch { continue }
}
for ($i = 0; $pending -and $i -lt 60; $i++) {
    $pending = foreach ($path in $pending) {
        try {
            $dir = [IO.Path]::GetDirectoryName($path)
            if ([IO.Path]::GetDirectoryName($dir) -ne $root) { continue }
            if ([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint) { continue }
            if (-not [IO.File]::Exists($path)) { continue }
            if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { continue }
            [IO.File]::Delete($path)
            # 仅删除空目录，保留其中任何其他文件。
            try { [IO.Directory]::Delete($dir, $false) } catch {}
        } catch { $path }
    }
    if ($pending) { Start-Sleep -Seconds 1 }
}
