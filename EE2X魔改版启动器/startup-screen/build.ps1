param(
    [string]$SplashSvg,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($SplashSvg)) {
    $SplashSvg = Join-Path $PSScriptRoot '魔改版启动界面-竖版.svg'
}
$backgrounds = Join-Path $PSScriptRoot 'backgrounds'
$sdk = Join-Path $env:USERPROFILE '.nuget/packages/microsoft.web.webview2/1.0.1210.39'
$reference = Join-Path $sdk 'lib/net45'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$core = Join-Path $reference 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $reference 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $sdk 'runtimes/win-x64/native/WebView2Loader.dll'
$required = @($SplashSvg, $compiler, $core, $forms, $loader)
foreach ($file in $required) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "找不到构建文件 $file" }
}

New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$target = Join-Path $OutputDirectory '启动地球帝国魔改版.exe'
$cscArguments = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
    "/out:$target", '/reference:System.dll', '/reference:System.Windows.Forms.dll',
    '/reference:System.Drawing.dll', '/reference:System.Xml.dll', "/reference:$core", "/reference:$forms",
    (Join-Path $PSScriptRoot 'StartupWindow.cs'), (Join-Path $PSScriptRoot 'NativeWindows.cs'),
    (Join-Path $PSScriptRoot 'DailyBackground.cs')
)
$arguments = ($cscArguments | ForEach-Object { '"' + $_ + '"' }) -join ' '
$compile = Start-Process -FilePath $compiler -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
if ($compile.ExitCode -ne 0) { throw "启动程序编译失败，退出码 $($compile.ExitCode)" }

Copy-Item -LiteralPath $core,$forms,$loader -Destination $OutputDirectory
Copy-Item -LiteralPath $SplashSvg -Destination (Join-Path $OutputDirectory '魔改版启动界面.svg')
$backgroundTarget = Join-Path $OutputDirectory 'backgrounds'
New-Item -ItemType Directory -Path $backgroundTarget -Force | Out-Null
Get-ChildItem -LiteralPath $backgrounds -File | ForEach-Object {
    $targetFile = Join-Path $backgroundTarget $_.Name
    if (-not (Test-Path -LiteralPath $targetFile)) {
        Copy-Item -LiteralPath $_.FullName -Destination $targetFile
    }
}

# 标记此构建支持启动器通过标准输出接收游戏 PID。
[IO.File]::WriteAllText((Join-Path $OutputDirectory "launcher-pid-v1"), "1")
