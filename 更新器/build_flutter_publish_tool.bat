@echo off
setlocal

set "SCRIPT_DIR=%~dp0"
set "RESOLVED_FLUTTER_BIN="
set "SRC_DIR=%SCRIPT_DIR%flutter_publish_tool"
set "STAGE_DIR=%TEMP%\ee2x_flutter_publish_tool_ascii"
set "OUT_DIR=%SCRIPT_DIR%dist\ee2x-flutter-publisher"
set "ALT_OUT_DIR=%SCRIPT_DIR%dist\ee2x-flutter-publisher-next"
set "BRIDGE_EXE=%SCRIPT_DIR%dist\ee2x-bridge.exe"
set "INSTALLER_SCRIPT=%SCRIPT_DIR%installer\ee2x_flutter_publisher_installer.iss"
set "CONFIG_DIR=%SCRIPT_DIR%config"
set "DOCS_DIR=%SCRIPT_DIR%docs"
set "PUBLISH_EXAMPLE=%CONFIG_DIR%\publish.example.json"
set "TOOL_README=%DOCS_DIR%\standalone-tool-readme.md"
set "ISCC_EXE="

if defined FLUTTER_BIN (
  if exist "%FLUTTER_BIN%" (
    set "RESOLVED_FLUTTER_BIN=%FLUTTER_BIN%"
  ) else (
    echo [WARN] FLUTTER_BIN is set but not found: %FLUTTER_BIN%
  )
)

if not defined RESOLVED_FLUTTER_BIN (
  if exist "G:\data\flutter\bin\flutter.bat" (
    set "RESOLVED_FLUTTER_BIN=G:\data\flutter\bin\flutter.bat"
  )
)

if not defined RESOLVED_FLUTTER_BIN (
  if exist "D:\flutter\bin\flutter.bat" (
    set "RESOLVED_FLUTTER_BIN=D:\flutter\bin\flutter.bat"
  )
)

for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-Date).ToString('yyyyMMdd-HHmmss')"') do set "BUILD_ID=%%i"
for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-Date).ToString('yyyy-MM-dd_HHmmss')"') do set "BUILD_TIME=%%i"
for /f "tokens=2 delims=:" %%i in ('findstr /b /c:"version:" "%SRC_DIR%\pubspec.yaml"') do set "APP_VERSION=%%i"
set "APP_VERSION=%APP_VERSION: =%"
for /f "tokens=1 delims=+" %%i in ("%APP_VERSION%") do set "APP_VERSION=%%i"

for /f "delims=" %%i in ('where iscc 2^>nul') do (
  if not defined ISCC_EXE set "ISCC_EXE=%%i"
)

call "%SCRIPT_DIR%build_bridge.bat"
if errorlevel 1 (
  echo [ERROR] Failed to build bridge sidecar.
  exit /b 1
)

if not exist "%BRIDGE_EXE%" (
  echo [ERROR] Missing bridge sidecar after build: %BRIDGE_EXE%
  exit /b 1
)

if not exist "%PUBLISH_EXAMPLE%" (
  echo [ERROR] Missing publish.example.json: %PUBLISH_EXAMPLE%
  exit /b 1
)

if not exist "%TOOL_README%" (
  echo [ERROR] Missing tool README: %TOOL_README%
  exit /b 1
)

if not exist "%INSTALLER_SCRIPT%" (
  echo [ERROR] Missing installer script: %INSTALLER_SCRIPT%
  exit /b 1
)

if not defined APP_VERSION (
  echo [ERROR] Failed to parse app version from %SRC_DIR%\pubspec.yaml
  exit /b 1
)

if not defined ISCC_EXE (
  echo [ERROR] Inno Setup Compiler not found. Please install ISCC.exe first.
  exit /b 1
)

if not defined RESOLVED_FLUTTER_BIN (
  echo [ERROR] Flutter not found. Tried FLUTTER_BIN, G:\data\flutter\bin\flutter.bat and D:\flutter\bin\flutter.bat
  exit /b 1
)

if not exist "%SRC_DIR%\pubspec.yaml" (
  echo [ERROR] Flutter project not found: %SRC_DIR%
  exit /b 1
)

echo [INFO] Using Flutter:
echo %RESOLVED_FLUTTER_BIN%

if exist "%STAGE_DIR%" rmdir /s /q "%STAGE_DIR%"
robocopy "%SRC_DIR%" "%STAGE_DIR%" /MIR /XD build .dart_tool >nul
if errorlevel 8 (
  echo [ERROR] Failed to mirror Flutter project to ASCII staging path.
  exit /b 1
)

if exist "%STAGE_DIR%\windows\flutter\ephemeral" rmdir /s /q "%STAGE_DIR%\windows\flutter\ephemeral"

pushd "%STAGE_DIR%"
call "%RESOLVED_FLUTTER_BIN%" pub get
if errorlevel 1 (
  popd
  echo [ERROR] flutter pub get failed.
  exit /b 1
)

call "%RESOLVED_FLUTTER_BIN%" build windows --dart-define=EE2X_BUILD_ID=%BUILD_ID% --dart-define=EE2X_BUILD_TIME=%BUILD_TIME%
if errorlevel 1 (
  popd
  echo [ERROR] flutter build windows failed.
  exit /b 1
)
popd

if exist "%OUT_DIR%" rmdir /s /q "%OUT_DIR%"
mkdir "%OUT_DIR%"
robocopy "%STAGE_DIR%\build\windows\x64\runner\Release" "%OUT_DIR%" /E >nul
if errorlevel 8 (
  echo [ERROR] Failed to copy build output into official directory: %OUT_DIR%
  echo [WARN] Trying fallback directory for manual recovery...
  if exist "%ALT_OUT_DIR%" rmdir /s /q "%ALT_OUT_DIR%"
  mkdir "%ALT_OUT_DIR%"
  robocopy "%STAGE_DIR%\build\windows\x64\runner\Release" "%ALT_OUT_DIR%" /E >nul
  if errorlevel 8 (
    echo [ERROR] Failed to copy build output into %OUT_DIR% and %ALT_OUT_DIR%.
    exit /b 1
  )
  echo [WARN] Fallback build saved to:
  echo %ALT_OUT_DIR%
  echo [ERROR] Official output directory was not updated. Please close the running EXE and rebuild.
  exit /b 1
)

copy /Y "%BRIDGE_EXE%" "%OUT_DIR%\ee2x-bridge.exe" >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy bridge sidecar into official directory.
  exit /b 1
)

if not exist "%OUT_DIR%\config" mkdir "%OUT_DIR%\config"
copy /Y "%PUBLISH_EXAMPLE%" "%OUT_DIR%\config\publish.example.json" >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy publish.example.json into official directory.
  exit /b 1
)

copy /Y "%TOOL_README%" "%OUT_DIR%\README-standalone-tool.md" >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy standalone README into official directory.
  exit /b 1
)

> "%OUT_DIR%\BUILD_INFO.txt" (
  echo APP_VERSION=%APP_VERSION%
  echo BUILD_ID=%BUILD_ID%
  echo BUILD_TIME=%BUILD_TIME%
)

"%ISCC_EXE%" "/DMyAppVersion=%APP_VERSION%" "/DMyBuildId=%BUILD_ID%" "%INSTALLER_SCRIPT%"
if errorlevel 1 (
  echo [ERROR] Inno Setup build failed.
  exit /b 1
)

echo [OK] Flutter publisher built to:
echo %OUT_DIR%
echo [OK] Installer built to:
echo %SCRIPT_DIR%dist\installer\ee2x-update-pack-tool-%APP_VERSION%-setup.exe
echo [OK] Build marker:
echo %BUILD_ID% ^| %BUILD_TIME%
exit /b 0
