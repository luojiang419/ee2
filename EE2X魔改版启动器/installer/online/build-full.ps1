param([string]$WebView,[string]$OutputDir = "$PSScriptRoot\..\..\output")
$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot 'src-tauri'
$payload=Join-Path $PSScriptRoot '../../output/online'
$info=Get-Content -LiteralPath "$payload/payload.json" -Raw|ConvertFrom-Json
$zip=Join-Path $payload $info.file
$release=Get-Content "$root/src/release.rs" -Raw
if(!$release.Contains($info.sha256) -or (Get-Item $zip).Length -ne $info.size -or (Get-FileHash $zip).Hash -ne $info.sha256){throw '整包与已验证发布版本不一致'}
$lab=New-Item -ItemType Directory -Force "$PSScriptRoot/../../../.local/validation/mod-online"
$solid=Join-Path $lab.FullName "$($info.sha256).7z"
python -X utf8 "$PSScriptRoot/full_archive.py" $solid
if($LASTEXITCODE){throw '7z 整包校验失败'}
$env:EE2X_FULL_SIZE=[string](Get-Item $solid).Length
$env:EE2X_FULL_SHA=(Get-FileHash $solid).Hash.ToLowerInvariant()
if(!$WebView){
    $dir=New-Item -ItemType Directory -Force "$PSScriptRoot/../../../.local/validation/mod-online"
    $WebView=Join-Path $dir.FullName 'webview64.exe'
    if(!(Test-Path $WebView)){Invoke-WebRequest 'https://go.microsoft.com/fwlink/?linkid=2124701' -OutFile $WebView}
}
$WebView=(Resolve-Path $WebView).Path
$sig=Get-AuthenticodeSignature $WebView
if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*'){throw 'WebView2 离线包签名无效'}
$env:EE2X_WEB_SIZE=[string](Get-Item $WebView).Length
$env:EE2X_WEB_SHA=(Get-FileHash $WebView).Hash.ToLowerInvariant()
Push-Location $root
try {
    cargo build --release --locked --features full
    if($LASTEXITCODE){throw '完整安装器编译失败'}
    $target=if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{"$root/target"}
    $dir=New-Item -ItemType Directory -Force $OutputDir
    $out=Join-Path $dir.FullName "EE2X魔改版_完整安装包_$($info.launcher)_x64.exe"
    $work=Join-Path $dir.FullName ("building-"+[guid]::NewGuid().ToString()+'.exe')
    $dest=[IO.File]::Create($work)
    try {
        foreach($item in @("$target/release/ee2x_mod_online_setup.exe",$WebView,$solid)){
            $src=[IO.File]::OpenRead($item)
            try {$src.CopyTo($dest,1048576)} finally {$src.Dispose()}
        }
    } finally {$dest.Dispose()}
    if((Get-Item $work).Length -ge 4GB){throw '单文件安装器超过 Windows 映像大小限制'}
    $p=Start-Process -FilePath $work -ArgumentList '--verify-bundle' -PassThru -Wait -WindowStyle Hidden
    if($p.ExitCode -ne 0){throw "内置安装文件自检失败 $($p.ExitCode)"}
    [IO.File]::Move($work,$out,$true)
    Get-FileHash $out
} finally {Pop-Location}
