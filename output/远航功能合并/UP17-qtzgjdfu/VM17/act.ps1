$ErrorActionPreference='Stop'
cd C:\EE2
Get-Process EE2X -ErrorAction SilentlyContinue | Where-Object {$_.Path -like 'C:\EE2\*'} | Stop-Process -Force
Start-Sleep 1
Copy-Item C:\clean17.zip zips_ee2x\EE2X_db.zip -Force
$h=(Get-FileHash zips_ee2x\EE2X_db.zip).Hash
if($h -ne 'eb756df4e9e87a5f94136ab20de8ccf98b7b09cb129b6025add8ca9e248989e0'){throw 'db mismatch'}
Write-Output $h
Start-Sleep 3
Start-Process C:\EE2\EE2X.exe -WorkingDirectory C:\EE2
