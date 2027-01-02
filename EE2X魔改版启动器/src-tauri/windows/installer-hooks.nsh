; Tauri 的 WebView2 区段会跳过 /UPDATE；更新时也要补装缺失的依赖。
!macro EE2X_ENSURE_UPDATE_WEBVIEW2
  !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
    !define EE2X_REPAIR_WEBVIEW2
  !endif
  !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
    !define EE2X_REPAIR_WEBVIEW2
  !endif
  !ifdef EE2X_REPAIR_WEBVIEW2
    ${If} $UpdateMode == 1
      Push $R6
      Push $R7
      ${If} ${RunningX64}
        ReadRegStr $R6 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
      ${Else}
        ReadRegStr $R6 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
      ${EndIf}
      ${If} $R6 == ""
      ${OrIf} $R6 == "0.0.0.0"
        ReadRegStr $R6 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
      ${EndIf}
      ${If} $R6 == ""
      ${OrIf} $R6 == "0.0.0.0"
        InitPluginsDir
        !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
          File "/oname=$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe" "${WEBVIEW2INSTALLERPATH}"
        !else
          DetailPrint "正在下载 Microsoft Edge WebView2 安装引导程序..."
          NSISdl::download "https://go.microsoft.com/fwlink/p/?LinkId=2124703" "$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe"
          Pop $R7
          ${If} $R7 != "success"
            SetErrorLevel 1
            Abort "WebView2 下载失败，请联网后重新运行安装包。"
          ${EndIf}
        !endif
        DetailPrint "正在补装启动器所需的 Microsoft Edge WebView2 Runtime..."
        ClearErrors
        ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe" ${WEBVIEW2INSTALLERARGS} /install' $R7
        ${If} ${Errors}
          SetErrorLevel 1
          Abort "无法启动 WebView2 安装程序，请重新运行安装包。"
        ${EndIf}
        ${If} $R7 != 0
          SetErrorLevel 1
          Abort "WebView2 安装失败（代码 $R7），请从微软官方网站安装 x64 运行时后重试。"
        ${EndIf}
      ${EndIf}
      Pop $R7
      Pop $R6
    ${EndIf}
  !endif
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro EE2X_ENSURE_UPDATE_WEBVIEW2
  ; 在线安装器将启动器和 edition-paths.json 放在原目录，覆盖升级时保留该位置。
  ${If} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
  ${AndIfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
  ${AndIfNot} ${FileExists} "$INSTDIR\edition-paths.json"
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${PRODUCTNAME}"
    SetOutPath $INSTDIR
    RMDir "$LOCALAPPDATA\${PRODUCTNAME}"
  ${EndIf}
  !insertmacro CheckIfAppIsRunning "Segra.exe" "${PRODUCTNAME} 的 Segra 录像引擎"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "Segra.exe" "${PRODUCTNAME} 的 Segra 录像引擎"
!macroend

; 先修复旧版留下的游戏模式，再清理检测记录。
!define EE2X_GRAPHICS_REPAIR_SCRIPT "${__FILEDIR__}\repair-graphics-2.1.20.ps1"
!macro EE2X_REPAIR_GRAPHICS_SETUP ProfileRoot InstallRoot
  InitPluginsDir
  File "/oname=$PLUGINSDIR\repair-graphics-2.1.20.ps1" "${EE2X_GRAPHICS_REPAIR_SCRIPT}"
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\repair-graphics-2.1.20.ps1" -ProfileRoot "${ProfileRoot}" -InstallRoot "${InstallRoot}"'
  Pop $R7
  Pop $R6
  ${If} $R7 != 0
    SetErrorLevel 1
    Abort "旧版游戏显示模式修复失败，请保留检测记录并重新运行安装包。"
  ${EndIf}
!macroend

!macro EE2X_CLEANUP_GRAPHICS_SETUP ProfileRoot InstallRoot
  Delete "${ProfileRoot}\com.ee2x.modlauncher\graphics-setup-v1.json"
  Delete "${ProfileRoot}\com.ee2x.modlauncher.modelpreview\graphics-setup-v1.json"
  Delete "${ProfileRoot}\com.ee2x.modlauncher.modelcandidate.modelpreview\graphics-setup-v1.json"
  Delete "${InstallRoot}\isolated-profile\graphics-setup-v1.json"
!macroend

!define EE2X_UPDATER_CLEANUP_SCRIPT "${__FILEDIR__}\cleanup-updater.ps1"
!macro NSIS_HOOK_POSTINSTALL
  !insertmacro EE2X_REPAIR_GRAPHICS_SETUP "$APPDATA" "$INSTDIR"
  !insertmacro EE2X_CLEANUP_GRAPHICS_SETUP "$APPDATA" "$INSTDIR"
  RMDir "$LOCALAPPDATA\${PRODUCTNAME}"
  ; 产品名即桌面入口名，更新时直接覆盖，不清理同名入口。
  SetOutPath "$INSTDIR"
  CreateShortCut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  CreateShortCut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  StrCpy $NoShortcutMode 1
  ; 当前安装器退出前文件被占用，清理进程只处理本产品的 Tauri 临时目录。
  File "/oname=$INSTDIR\cleanup-updater.ps1" "${EE2X_UPDATER_CLEANUP_SCRIPT}"
  Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\cleanup-updater.ps1" -InstalledVersion "${VERSION}"'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\cleanup-updater.ps1"
  Delete "$DESKTOP\EE2X魔改版启动器.lnk"
  Delete "$SMPROGRAMS\EE2X魔改版启动器.lnk"
  RMDir "$LOCALAPPDATA\${PRODUCTNAME}"
!macroend
