param([ValidateSet('observe','open','ready')][string]$Mode='observe')
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class TwoColumnQA{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int cmd);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);}'
$evidence='G:/EE2XYH/临时验收/20261025-武备库两栏布局'
$session=Get-Content -LiteralPath "$evidence/native-session.json" -Raw | ConvertFrom-Json
$condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$session.pid)
$windows=[System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)
$candidates=@(foreach($w in $windows){if($w.Current.Name -like '地球帝国远航版启动器V2.1.0*'){$w}})
if($candidates.Count -ne 1){throw "预期唯一原生验收窗口，实际 $($candidates.Count)"}
$window=$candidates[0];$hwnd=$window.Current.NativeWindowHandle
if($Mode -eq 'observe'){[TwoColumnQA]::ShowWindow([IntPtr]$hwnd,4)|Out-Null;[TwoColumnQA]::SetForegroundWindow([IntPtr]$hwnd)|Out-Null}
if($Mode -eq 'open'){
 $buttonCondition=[System.Windows.Automation.AndCondition]::new([System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,'帝国武备库'),[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button))
 $button=$window.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$buttonCondition)
 if($null -eq $button){throw '本轮窗口内未找到武备库按钮'}
 ([System.Windows.Automation.InvokePattern]$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}
$items=$window.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
$rows=@(foreach($el in $items){if($el.Current.Name -and $el.Current.Name -match '帝国武备库|单位基础|单位介绍|时代升级|弓箭手|原生动作|预览框|基础属性|生命值|模型样式|烽火|原生模型') {[pscustomobject]@{Name=$el.Current.Name;Type=$el.Current.ControlType.ProgrammaticName;Enabled=$el.Current.IsEnabled;Bounds=$el.Current.BoundingRectangle.ToString()}}})
[pscustomobject]@{Pid=$session.pid;Handle=$hwnd;Window=$window.Current.Name;Items=$rows} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$evidence/native-uia-final.json" -Encoding utf8
[pscustomobject]@{Pid=$session.pid;Handle=$hwnd;Window=$window.Current.Name;Items=$rows} | ConvertTo-Json -Depth 5
