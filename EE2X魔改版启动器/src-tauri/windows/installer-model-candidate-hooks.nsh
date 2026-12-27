; 模型优化候选使用独立产品名和安装目录，不能触碰稳定版快捷方式。
!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "Segra.exe" "${PRODUCTNAME} 的 Segra 录像引擎"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "Segra.exe" "${PRODUCTNAME} 的 Segra 录像引擎"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; 候选版的模型运行时必须写入其独立资料目录，不能依赖稳定版或网络下载。
  StrCpy $R0 "$APPDATA\com.ee2x.yuanhanglauncher.modelcandidate.modelpreview\plugins\models\89565a95a5d58c1c"
  RMDir /r "$R0"
  CreateDirectory "$R0"
  ExecWait '"$INSTDIR\resources\media-tools\7z.exe" x "$INSTDIR\resources\candidate-model-runtime.zip" -o"$R0" -y' $R1
  ${If} $R1 != 0
    Abort "模型运行时解压失败（错误代码：$R1）。"
  ${EndIf}
  FileOpen $R1 "$R0\installed.json" w
  FileWrite $R1 "{$\"version$\":$\"89565a95a5d58c1c$\",$\"sha256$\":$\"89565a95a5d58c1c013eab03335322ec16f588e98d10bdc60fb74ef87ba58b10$\"}"
  FileClose $R1
!macroend
