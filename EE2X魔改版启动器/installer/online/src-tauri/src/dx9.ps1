$ErrorActionPreference = 'Stop'
$system = Join-Path $env:SystemRoot 'SysWOW64'
function Test-DirectXFiles {
    foreach ($name in 'd3dx9_31.dll','d3dx9_43.dll','D3DCompiler_43.dll') {
        if (!(Test-Path -LiteralPath (Join-Path $system $name) -PathType Leaf)) { return $false }
    }
    return $true
}
if (!(Test-Path -LiteralPath (Join-Path $system 'd3d9.dll') -PathType Leaf)) {
    throw 'Windows d3d9.dll is missing. Repair Windows system files.'
}
if ((Test-DirectXFiles) -and $env:EE_DX_CHECK -ne 'verify') {
    Write-Output 'DirectX 9 x86 already installed'
    exit 0
}
$files = 'DXSETUP.exe','DSETUP.dll','dsetup32.dll','dxupdate.cab','dxdllreg_x86.cab',
         'Jun2010_D3DCompiler_43_x86.cab','Jun2010_d3dx9_43_x86.cab','OCT2006_d3dx9_31_x86.cab'
$dir = (New-Item -ItemType Directory -Path (Join-Path $env:EE_DX_WORK 'dx9-redist')).FullName
foreach ($file in $files) {
    $dest = Join-Path $dir $file
    Copy-Item -LiteralPath (Join-Path $env:EE_DX_SOURCE $file) -Destination $dest
    $sig = Get-AuthenticodeSignature -LiteralPath $dest
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
        throw "Invalid Microsoft signature: $file"
    }
}
if ($env:EE_DX_CHECK -eq 'verify') { Write-Output 'Verified Microsoft DirectX redistributables'; exit 0 }
$proc = Start-Process -FilePath (Join-Path $dir 'DXSETUP.exe') -WorkingDirectory $dir -ArgumentList '/silent' -Verb RunAs -WindowStyle Hidden -Wait -PassThru
if ($proc.ExitCode -ne 0 -or !(Test-DirectXFiles)) { throw "DXSETUP failed: $($proc.ExitCode)" }
Write-Output 'DirectX 9 x86 installed'
