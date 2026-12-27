param([switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$crateRoot = Join-Path $projectRoot 'src-tauri'
Push-Location $crateRoot
try {
    if (-not $NoBuild) {
        $buildOutput = & cargo test --lib native_lobby_bridge --locked --no-run --message-format=json
        if ($LASTEXITCODE -ne 0) { throw '桥接测试编译失败' }
        $testArtifact = $buildOutput | ForEach-Object {
            try { $_ | ConvertFrom-Json } catch { }
        } | Where-Object { $_.reason -eq 'compiler-artifact' -and $_.profile.test -and $_.executable } | Select-Object -Last 1
        $testExe = $testArtifact.executable
    } else {
        $testExe = Get-ChildItem -LiteralPath 'target/debug/deps' -Filter 'ee2x_yuanhang_launcher_lib-*.exe' |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $testExe -or -not (Test-Path -LiteralPath $testExe)) { throw '未找到Rust测试可执行文件' }
    $sdkRoots = @('C:\Program Files (x86)\Windows Kits\10\bin', 'C:\Program Files\Windows Kits\10\bin')
    $manifestTool = foreach ($sdkRoot in $sdkRoots) {
        if (Test-Path -LiteralPath $sdkRoot) {
            Get-ChildItem -LiteralPath $sdkRoot -Directory | Sort-Object Name -Descending | ForEach-Object {
                $candidate = Join-Path $_.FullName 'x64\mt.exe'
                if (Test-Path -LiteralPath $candidate) { $candidate }
            }
        }
    }
    $manifestTool = $manifestTool | Select-Object -First 1
    if (-not $manifestTool) { throw '缺少Windows SDK mt.exe，无法补齐测试宿主的Common-Controls v6清单' }
    $runnerDir = Join-Path $crateRoot 'target/native-lobby-test-runner'
    New-Item -ItemType Directory -Path $runnerDir -Force | Out-Null
    $runner = Join-Path $runnerDir 'native-lobby-tests.exe'
    Copy-Item -LiteralPath $testExe -Destination $runner -Force
    $manifest = Join-Path $runnerDir 'test.manifest'
    @'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="EE2X.NativeLobby.Tests" type="win32"/>
  <dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>
</assembly>
'@ | Set-Content -LiteralPath $manifest -Encoding utf8
    & $manifestTool -nologo -manifest $manifest "-outputresource:$runner;#1"
    if ($LASTEXITCODE -ne 0) { throw '测试宿主清单生成失败' }
    & $runner native_lobby_bridge --nocapture
    if ($LASTEXITCODE -ne 0) { throw "桥接测试失败：$LASTEXITCODE" }
} finally { Pop-Location }
