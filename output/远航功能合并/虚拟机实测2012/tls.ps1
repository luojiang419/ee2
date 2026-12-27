$ErrorActionPreference='Stop'
if((Get-CimInstance Win32_ComputerSystem).Model -ne 'Virtual Machine' -or (Get-NetAdapter -Physical)){throw 'VM only'}
$ca=New-SelfSignedCertificate -Type Custom -Subject 'CN=ModTestRoot' -KeyUsage CertSign,CRLSign,DigitalSignature -TextExtension '2.5.29.19={critical}{text}ca=1' -KeyExportPolicy NonExportable -CertStoreLocation Cert:\LocalMachine\My
Export-Certificate -Cert $ca -FilePath C:\qa\ca.cer|Out-Null
Import-Certificate -FilePath C:\qa\ca.cer -CertStoreLocation Cert:\LocalMachine\Root|Out-Null
$leaf=New-SelfSignedCertificate -DnsName 'www.modelscope.cn' -Signer $ca -CertStoreLocation Cert:\LocalMachine\My -KeyExportPolicy NonExportable
netsh.exe http add sslcert ipport=127.0.0.1:443 certhash=$($leaf.Thumbprint) appid='{a78efbf1-7f29-431d-9288-a1f2a67abe74}' certstorename=MY
Add-Content -LiteralPath "$env:SystemRoot\System32\drivers\etc\hosts" -Encoding Ascii -Value "`r`n127.0.0.1 www.modelscope.cn"
(Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File C:\qa\server.ps1' -WorkingDirectory C:\qa -WindowStyle Hidden -RedirectStandardError C:\qa\server.err -PassThru).Id
