param([string]$OutputDir = "$PSScriptRoot\..\..\output")
$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot 'src-tauri'
if(!(Test-Path -LiteralPath "$root\src\release.rs")){throw '请先完成魔改版整包上传和公网校验'}
$edge=Join-Path $root 'bootstrap.exe'
if(!(Test-Path -LiteralPath $edge)){
    Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $edge
}
$sig=Get-AuthenticodeSignature -LiteralPath $edge
if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike '*Microsoft Corporation*'){throw 'WebView2 引导程序签名无效'}
Push-Location $root
try {
    cargo build --release --locked
    if($LASTEXITCODE){throw '编译失败'}
    $target=if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{"$root\target"}
    New-Item -ItemType Directory -Force $OutputDir | Out-Null
    $out=Join-Path $OutputDir 'EE2X魔改版_在线安装器_1.0.2.exe'
    Copy-Item "$target\release\ee2x_mod_online_setup.exe" $out
    Get-FileHash $out
} finally { Pop-Location }
