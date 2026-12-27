$ErrorActionPreference='Stop'
if((Get-CimInstance Win32_ComputerSystem).Model -ne 'Virtual Machine' -or !(Test-Path C:\qa\ca.cer)){throw 'VM only'}
if((Get-Process ee2x_mod_launcher).Id -eq 5904){Stop-Process -Id 5904}
if((Get-CimInstance Win32_Process -Filter "ProcessId=8572").CommandLine -like '*server2.ps1*'){Stop-Process -Id 8572}
netsh.exe http delete sslcert ipport=127.0.0.1:443
$path="$env:SystemRoot\System32\drivers\etc\hosts"
$lines=Get-Content -LiteralPath $path
$lines|Where-Object {$_ -ne '127.0.0.1 www.modelscope.cn'}|Set-Content -LiteralPath $path -Encoding Ascii
$thumb=(Get-PfxCertificate C:\qa\ca.cer).Thumbprint
Get-ChildItem Cert:\LocalMachine\My|Where-Object {$_.Issuer -eq 'CN=ModTestRoot' -and $_.Subject -eq 'CN=www.modelscope.cn'}|Remove-Item -DeleteKey
Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$thumb"
Remove-Item -LiteralPath "Cert:\LocalMachine\My\$thumb" -DeleteKey
Remove-Item -LiteralPath C:\qa\lab-only
'cleanup completed'
