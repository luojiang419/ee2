$ErrorActionPreference='Stop'
Set-Location C:\qa
$listener=New-Object Net.HttpListener
$listener.Prefixes.Add('https://www.modelscope.cn:443/')
$listener.Prefixes.Add('http://127.0.0.1:3001/')
$listener.Start()
$store='https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo'
$signature=[convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([IO.File]::ReadAllText('C:\qa\update.sig').Trim()))
$latest=@{version='2.0.12';notes='VM update verification';pub_date='2026-12-26T00:00:00Z';url="$store`?Source=SDK&Revision=master&FilePath=releases%2F2.0.12%2Fupdater.nsis.zip&View=False";signature=$signature;sha256=(Get-FileHash .\update.zip).Hash.ToLower();size=(Get-Item .\update.zip).Length}
$plugins=Get-Content .\plugin-manifest.json -Raw -Encoding UTF8|ConvertFrom-Json
$files=@{'releases/2.0.12/updater.nsis.zip'='update.zip';'updates/stable/catalog.json'='catalog.json'}
foreach($id in 'models','recording','sandbox'){$files[$plugins.$id.remotePath]=Split-Path $plugins.$id.remotePath -Leaf}
'ready' | Out-File .\server2.log -Append
while($listener.IsListening){
 $c=$listener.GetContext();$q=$c.Request;$r=$c.Response;$r.ContentType='application/json';$key=$q.Url.AbsolutePath;$json=@{success=$true;players=@();rooms=@();data=@()};$file=$null
 try{
 if($q.IsSecureConnection){
 if($key -ne '/api/v1/datasets/wanglili157/ee2x-mod-updates/repo' -or $q.QueryString['Revision'] -ne 'master'){$r.StatusCode=404}
 else{$key=$q.QueryString['FilePath'];if($key -eq 'latest.json'){$json=$latest;$n++;Copy-Item "$env:APPDATA\com.ee2x.modlauncher\config.json" "C:\qa\config$n.json"}elseif($files.ContainsKey($key)){$file=$files[$key]}else{$r.StatusCode=404}}
 }elseif($key -eq '/api/login'){
  $data=(New-Object IO.StreamReader($q.InputStream)).ReadToEnd()|ConvertFrom-Json
  if($data.username -eq 'ModLab' -and $data.password -eq [IO.File]::ReadAllText('C:\qa\lab-only') -and $data.loginMethod -eq 'auto'){
   $json=@{success=$true;user=@{id=2012;username='ModLab';avatar=''};token=[guid]::NewGuid().ToString();sessionId=[guid]::NewGuid().ToString()};$key='login-auto-ok'
  }else{$json=@{success=$false};$key='login-rejected'}
 }
 if($file){$bytes=[IO.File]::ReadAllBytes("C:\qa\$file");if($file -like '*.zip'){$r.ContentType='application/octet-stream'}}
 else{$bytes=[Text.Encoding]::UTF8.GetBytes(($json|ConvertTo-Json -Compress -Depth 6))}
 $r.ContentLength64=$bytes.Length;$r.OutputStream.Write($bytes,0,$bytes.Length)
 if($q.IsSecureConnection -or $key -like 'login-*'){"$(Get-Date -Format o) $key $($r.StatusCode) $($bytes.Length)"|Out-File .\server2.log -Append}
 }catch{"failure $($_.Exception.Message)"|Out-File .\server2.log -Append}finally{$r.Close()}
}
