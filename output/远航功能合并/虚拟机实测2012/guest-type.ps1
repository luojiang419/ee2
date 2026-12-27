param([string[]]$Names,[string]$Text,[int]$Wait=4)
$Names=$Names -split ","
$ns='root\virtualization\v2'
foreach($n in $Names){
 $vm=Get-CimInstance -Namespace $ns Msvm_ComputerSystem -Filter "ElementName='$n'"; $kb=Get-CimAssociatedInstance $vm -ResultClassName Msvm_Keyboard
 function K($m,$c){ [void](Invoke-CimMethod -InputObject $kb -MethodName $m -Arguments @{keyCode=[uint32]$c}) }
 K TypeKey 27; K PressKey 91; K TypeKey 82; K ReleaseKey 91; Start-Sleep -Milliseconds 900
 [void](Invoke-CimMethod -InputObject $kb -MethodName TypeText -Arguments @{asciiText=$Text}); K TypeKey 13 }

