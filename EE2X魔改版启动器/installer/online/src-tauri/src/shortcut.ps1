$ErrorActionPreference='Stop'
$w=New-Object -ComObject WScript.Shell
$s=$w.CreateShortcut($env:EE_LINK)
$s.TargetPath=$env:EE_TARGET
$s.WorkingDirectory=Split-Path $env:EE_TARGET
$s.IconLocation=$env:EE_TARGET+',0'
$s.Save()
if($w.CreateShortcut($env:EE_LINK).TargetPath -ne $env:EE_TARGET){exit 1}
