$ErrorActionPreference='Stop'
Set-Location C:\qa
$exe="$env:LOCALAPPDATA\Programs\EE2X魔改版启动器\ee2x_mod_launcher.exe"
if((Get-Item $exe).VersionInfo.ProductVersion -notlike '2.0.11*'){throw 'version'}
$old=Start-Process $exe -WorkingDirectory (Split-Path $exe) -PassThru
$last='-'
for($i=0;$i -lt 1800;$i++){
 $now=(Get-Process|Where-Object {$_.Name -match 'ee2|setup|updater|nsis'}|ForEach-Object {"$($_.Name) $($_.Id) $($_.ProductVersion)"}) -join ','
 if($last -ne $now){"$(Get-Date -Format o) [$now]"|Out-File .\process.log -Append;$last=$now}
 Start-Sleep -Milliseconds 150
}
