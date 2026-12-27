param([string[]]$Names)
Add-Type -AssemblyName System.Drawing
$ns='root\virtualization\v2'; $svc=Get-WmiObject -Namespace $ns -Class Msvm_VirtualSystemManagementService
foreach($n in $Names){
 $vm=Get-WmiObject -Namespace $ns -Class Msvm_ComputerSystem -Filter "ElementName='$n'"
 $st=$vm.GetRelated('Msvm_VirtualSystemSettingData')|select -First 1
 $r=$svc.GetVirtualSystemThumbnailImage($st.__PATH,800,600); if(!$r.ImageData){"$n no image $($r.ReturnValue)";continue}
 $b=New-Object Drawing.Bitmap 800,600,([Drawing.Imaging.PixelFormat]::Format16bppRgb565)
 $d=$b.LockBits((New-Object Drawing.Rectangle 0,0,800,600),'WriteOnly',$b.PixelFormat)
 [Runtime.InteropServices.Marshal]::Copy($r.ImageData,0,$d.Scan0,$r.ImageData.Length); $b.UnlockBits($d)
 $b.Save("$PSScriptRoot\$n.png"); "$n saved" }

