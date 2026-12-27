Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class ClickLab {
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int i);
}
'@
$end=(Get-Date).AddHours(2)
while((Get-Date) -lt $end){
Start-Sleep -Milliseconds 150
if(Test-Path C:\move.txt){
$items=Get-Content C:\move.txt
Remove-Item -LiteralPath C:\move.txt
foreach($i in $items){
if($i -match '^(-?\d+) (-?\d+) (\d+)$'){
$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds
$x=[int]([int]$Matches[1]*$b.Width/800);$y=[int]([int]$Matches[2]*$b.Height/600)
$f=[int]$Matches[3]
[ClickLab]::mouse_event(1,[int]$Matches[1],[int]$Matches[2],0,0)
Start-Sleep -Milliseconds 200
if($f){[ClickLab]::mouse_event($f,0,0,0,0);Start-Sleep -Milliseconds 100;[ClickLab]::mouse_event($f*2,0,0,0,0)}
Start-Sleep -Milliseconds 300
}elseif($i -match '^wait (\d+)$'){Start-Sleep -Milliseconds $Matches[1]}
}
}
}
