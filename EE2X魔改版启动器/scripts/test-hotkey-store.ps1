param([string]$Filter = "hotkeys::tests::", [string]$OutputDirectory = "")
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskOutput = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $taskRoot 'output\新增对象快捷键验收' }
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
Push-Location $taskRoot
try {
    $taskMessages = Join-Path $taskOutput 'cargo-test-build.jsonl'
    $taskArgs = @('test', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', '--locked', '--no-run', '--message-format=json')
    if ($env:EE2X_OFFLINE -eq '1') { $taskArgs += '--offline' }
    & cargo @taskArgs | Set-Content -LiteralPath $taskMessages -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw '原生测试编译失败' }
    $taskArtifacts = @(Get-Content -LiteralPath $taskMessages | ForEach-Object {
        $taskMessage = $_ | ConvertFrom-Json
        if ($taskMessage.reason -eq 'compiler-artifact' -and $taskMessage.profile.test -and $taskMessage.executable) { $taskMessage.executable }
    })
    if ($taskArtifacts.Count -ne 1) { throw '未找到唯一单元测试程序' }
    # Tauri的窗口组件导入TaskDialogIndirect；lib单元测试未自动嵌入正式EXE的v6公共控件清单。
    # 仅为测试产物嵌入清单，不修改游戏、应用权限或正式程序。
    $taskMtCommand = Get-Command mt.exe -ErrorAction SilentlyContinue
    $taskMt = if ($taskMtCommand) { $taskMtCommand.Source } else {
        Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Directory |
            Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'x64\mt.exe' } |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
    if (-not $taskMt) { throw '未找到现有Windows SDK的mt.exe' }
    $taskManifest = Join-Path $taskOutput 'CommonControls.manifest'
    @'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency></assembly>
'@ | Set-Content -LiteralPath $taskManifest -Encoding utf8
    & $taskMt -nologo -manifest $taskManifest ("-outputresource:" + $taskArtifacts[0] + ';#1')
    if ($LASTEXITCODE -ne 0) { throw '测试程序清单嵌入失败' }
    & $taskArtifacts[0] $Filter '--test-threads=1' '--nocapture' | Tee-Object -FilePath (Join-Path $taskOutput '原生存储测试.txt')
    if ($LASTEXITCODE -ne 0) { throw '原生存储测试未通过' }
} finally { Pop-Location }
