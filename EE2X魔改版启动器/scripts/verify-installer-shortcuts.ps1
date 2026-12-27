param([Parameter(Mandatory = $true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$generated = Join-Path $project 'src-tauri/target/release/nsis/x64'
$fixture = Join-Path $OutputDirectory 'installer-fixture'
if (Test-Path -LiteralPath $fixture) { throw "请使用新的验证目录：$fixture" }
New-Item -ItemType Directory -Path $fixture -Force | Out-Null
# 只将系统桌面、开始菜单与旧默认目录映射到隔离目录，钩子本身保持一致。
$hook = [IO.File]::ReadAllText((Join-Path $project 'src-tauri/windows/installer-hooks.nsh'))
Copy-Item -LiteralPath (Join-Path $project 'src-tauri/windows/repair-graphics-2.1.20.ps1') -Destination $fixture
$hook = $hook.Replace('$APPDATA', '$INSTDIR\Profile').Replace('$DESKTOP', '$INSTDIR\Desktop').Replace('$SMPROGRAMS', '$INSTDIR\Menu').Replace('$LOCALAPPDATA\${PRODUCTNAME}', '$INSTDIR\historical-root')
[IO.File]::WriteAllText((Join-Path $fixture 'hooks.nsh'), $hook, [Text.UTF8Encoding]::new($true))
$installer = [IO.File]::ReadAllText((Join-Path $generated 'installer.nsi'))
if (Test-Path -LiteralPath (Join-Path $generated 'shortcuts.nsh')) {
    $installer = [IO.File]::ReadAllText((Join-Path $generated 'shortcuts.nsh'))
}
$finishFunction = [regex]::Match($installer, '(?ms)^Function CreateOrUpdateDesktopShortcut\r?\n.*?^FunctionEnd').Value
if (-not $finishFunction) { throw '找不到Tauri完成页桌面回调，拒绝跳过验证' }
$finishFunction = $finishFunction.Replace('$DESKTOP', '$INSTDIR\Desktop')
$template = @'
Unicode true
!include LogicLib.nsh
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!addincludedir "__GENERATED__"
!include "__GENERATED__\utils.nsh"
!include "hooks.nsh"
!define PRODUCTNAME "EE2X魔改版启动器"
!define MAINBINARYNAME "ee2x_mod_launcher"
!define BUNDLEID "com.ee2x.modlauncher"
Name "EE2X shortcut isolated verification"
OutFile "shortcut-fixture.exe"
RequestExecutionLevel user
SilentInstall silent
SilentUnInstall silent
Var UpdateMode
Var NoShortcutMode
Var WixUninstallKey
Var ShortcutTargetMatches
Var OldMainBinaryName
Section
  StrCpy $UpdateMode "${TEST_UPDATE}"
  StrCpy $WixUninstallKey ""
  StrCpy $NoShortcutMode 0
  SetOutPath "$INSTDIR"
  File /oname=ee2x_mod_launcher.exe "__SYSTEM__\System32\where.exe"
  CreateDirectory "$INSTDIR\Desktop"
  CreateDirectory "$INSTDIR\Menu"
  CreateShortCut "$INSTDIR\Desktop\EE2X远航版启动器.lnk" "$INSTDIR\unrelated.exe"
  CreateShortCut "$INSTDIR\Menu\${PRODUCTNAME}.lnk" "$INSTDIR\ee2x_mod_launcher.exe"
  !insertmacro NSIS_HOOK_POSTINSTALL
  ; 模拟普通安装完成页在POSTINSTALL之后再次调用真实Tauri回调。
  Call CreateOrUpdateDesktopShortcut
  WriteUninstaller "$INSTDIR\uninstall.exe"
SectionEnd
Section Uninstall
  !insertmacro NSIS_HOOK_POSTUNINSTALL
SectionEnd
__FINISH__
'@
$template = $template.Replace('__GENERATED__', $generated).Replace('__SYSTEM__', $env:SystemRoot).Replace('__FINISH__', $finishFunction)
[IO.File]::WriteAllText((Join-Path $fixture 'fixture.nsi'), $template, [Text.UTF8Encoding]::new($true))
$compiler = Join-Path $env:LOCALAPPDATA 'tauri/NSIS/makensis.exe'
$shell = New-Object -ComObject WScript.Shell
$results = @()
foreach ($mode in @(0,1)) {
    & $compiler /V2 "/DTEST_UPDATE=$mode" (Join-Path $fixture 'fixture.nsi')
    if ($LASTEXITCODE -ne 0) { throw 'NSIS钩子隔离编译失败' }
    $install = Join-Path $fixture "install-$mode"
    $process = Start-Process -FilePath (Join-Path $fixture 'shortcut-fixture.exe') -ArgumentList @('/S', "/D=$install") -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "安装模式$mode失败：$($process.ExitCode)" }
    foreach ($folder in @('Desktop','Menu')) {
        $dir = Join-Path $install $folder
        $new = Join-Path $dir 'EE2X魔改版启动器.lnk'
        if (Test-Path -LiteralPath (Join-Path $dir 'EE2魔改启动器.lnk')) { throw "安装模式$mode/$folder残留旧入口" }
        if (-not (Test-Path -LiteralPath $new -PathType Leaf)) { throw "安装模式$mode/$folder缺少新入口" }
        if ($shell.CreateShortcut($new).TargetPath -ne (Join-Path $install 'ee2x_mod_launcher.exe')) { throw '入口目标错误' }
    }
    $process = Start-Process -FilePath (Join-Path $install 'uninstall.exe') -ArgumentList @('/S', "_?=$install") -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw '隔离卸载失败' }
    foreach ($folder in @('Desktop','Menu')) {
        if (Test-Path -LiteralPath (Join-Path $install "$folder\EE2X魔改版启动器.lnk")) { throw '卸载后残留快捷方式' }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $install "Desktop\EE2X远航版启动器.lnk"))) { throw "不可删除远航入口" }
    $results += @{ updateMode = $mode; passed = $true; finishCallback = '真实Tauri函数'; install = $install }
}
$results | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'installer-verification.json') -Encoding utf8
Write-Output 'NSIS普通安装/更新、完成页回调、桌面/开始菜单目标、卸载清理隔离验证通过。'
