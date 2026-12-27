; ╔══════════════════════════════════════════════════════════════╗
; ║   EE2X魔改版 统一安装包 — Inno Setup 安装脚本                 ║
; ║   包含：Tauri 启动器 + Empire Earth II 游戏本体                ║
; ╚══════════════════════════════════════════════════════════════╝

#define AppName      "EE2X魔改版"
#define AppVersion   "1.0.58"
#define AppPublisher "EE2X"
#define LauncherName "EE2X魔改版启动器"
#define GameFolder   "Empire Earth II"
#define RequiredSpaceMB 10240  ; 10 GB

[Setup]
AppId={{D8F3A1B6-4E2C-4F5A-8D3E-1C7B9A5F6E0D}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\{#LauncherName}
DefaultGroupName={#AppName}
OutputDir=..\..\output
OutputBaseFilename=地球帝国魔改版
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName={#AppName}
DisableProgramGroupPage=yes
; 不注册到控制面板（避免和 Tauri 启动器的条目重复）
Uninstallable=no

; 中文化关键 UI 字符串
[Messages]
BeveledLabel={#AppName} v{#AppVersion}
ButtonNext=&下一步 >
ButtonBack=< &上一步
ButtonCancel=取消
ButtonFinish=完成(&F)
ButtonInstall=安装(&I)
WelcomeLabel1=欢迎使用 {#AppName} 安装向导
WelcomeLabel2=本向导将安装 {#LauncherName} 和 {#GameFolder} 游戏本体。%n%n建议在继续之前关闭所有其他应用程序。
SelectDirLabel3=安装程序将把 {#LauncherName} 安装到以下文件夹。
SelectDirBrowseLabel=点击"下一步"继续。如需选择其他文件夹，请点击"浏览"。
ReadyLabel1=安装程序已准备就绪，将进行以下操作：%n%n  - 安装 {#LauncherName}%n  - 安装 {#GameFolder} 游戏本体
FinishedLabel=安装完成。{#LauncherName} 已配置完毕，可直接启动游戏。

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "完整安装（启动器 + 游戏本体）"

[Components]
Name: "launcher"; Description: "{#LauncherName}"; Types: full; Flags: fixed
Name: "game";     Description: "{#GameFolder} 游戏本体"; Types: full; Flags: fixed

; ─────────────────────────────────────────────────────────────
;  桌面快捷方式由 Tauri NSIS 安装器自动创建，此处不重复添加
; ─────────────────────────────────────────────────────────────

; ─────────────────────────────────────────────────────────────
;  嵌入式文件
;  启动器安装包 (Tauri NSIS)
;  7z 解压工具（支持 LZMA2 分卷，依赖 7z.dll）
; ─────────────────────────────────────────────────────────────
[Files]
; 启动器安装包 → 临时释放到 {app}（安装时运行后删除）
Source: "..\staging\launcher_setup.exe"; \
  DestDir: "{app}\.ee2x_setup"; Flags: deleteafterinstall ignoreversion nocompression

; 7-Zip 解压工具
Source: "..\staging\7z.exe"; \
  DestDir: "{app}\.ee2x_setup"; Flags: deleteafterinstall ignoreversion nocompression

Source: "..\staging\7z.dll"; \
  DestDir: "{app}\.ee2x_setup"; Flags: deleteafterinstall ignoreversion nocompression

; 游戏数据分卷（不压缩，已有 7z LZMA2 压缩）
Source: "..\staging\game_data.7z.*"; \
  DestDir: "{app}\.ee2x_setup"; Flags: deleteafterinstall ignoreversion nocompression

; 配置文件生成脚本
Source: "write-config.ps1"; \
  DestDir: "{app}\.ee2x_setup"; Flags: deleteafterinstall ignoreversion

[Run]

[Code]

var
  GameDirPage: TInputDirWizardPage;
  SelectedDrive: String;

// ── 获取游戏目录（供 Pascal 代码和参数使用）──
function GetGameDir(Param: String): String;
begin
  Result := GameDirPage.Values[0];
end;

// ── Windows API: GetDiskFreeSpaceEx ──
function GetDiskFreeSpaceExW(RootPath: String; var FreeForCaller, TotalBytes, FreeBytes: Int64): Boolean;
  external 'GetDiskFreeSpaceExW@kernel32.dll stdcall';

function GameDirForDrive(Drive: String): String;
begin
  Result := Drive + '\game\地球帝国魔改版\{#GameFolder}';
end;

function HasEnoughSpace(Drive: String): Boolean;
var
  FreeForCaller, TotalBytes, FreeBytes, RequiredBytes: Int64;
begin
  Result := False;
  RequiredBytes := 10737418240;  // 10 GB in bytes
  if GetDiskFreeSpaceExW(Drive + '\', FreeForCaller, TotalBytes, FreeBytes) then
    Result := FreeForCaller >= RequiredBytes;
end;

// ── 检测最佳安装盘符 ──
function DetectBestDrive: String;
var
  Drive: Integer;
begin
  Result := '';

  // 1. 优先 D:\
  if HasEnoughSpace('D:') then
  begin
    Result := 'D:';
    Exit;
  end;

  // 2. 遍历 E: → Z:（跳过 C:）
  for Drive := Ord('E') to Ord('Z') do
  begin
    if HasEnoughSpace(Chr(Drive) + ':') then
    begin
      Result := Chr(Drive) + ':';
      Exit;
    end;
  end;
end;

// ── 初始化向导 ──
procedure InitializeWizard;
var
  DefaultGameDir: String;
  DriveFreeGB: Extended;
  FreeForCaller, TotalDummy, FreeDummy, RequiredBytes: Int64;
  InfoText: String;
  AutoSelected: Boolean;
begin
  SelectedDrive := DetectBestDrive;
  AutoSelected := SelectedDrive <> '';
  if not AutoSelected then
    SelectedDrive := 'D:';
  DefaultGameDir := GameDirForDrive(SelectedDrive);
  RequiredBytes := 10737418240;

  // 设置启动器默认安装路径
  WizardForm.DirEdit.Text := ExpandConstant('{localappdata}\Programs\{#LauncherName}');

  // 创建游戏目录选择页面
  GameDirPage := CreateInputDirPage(
    wpSelectDir,
    '选择游戏安装路径',
    '选择 Empire Earth II 游戏本体的安装路径',
    '安装程序会优先使用 D 盘；如果 D 盘空间不足，会自动选择其他空间充足的非 C 盘，并安装到 \game\地球帝国魔改版\Empire Earth II。',
    False,
    ''
  );
  GameDirPage.Add('Empire Earth II 游戏本体安装路径：');
  GameDirPage.Values[0] := DefaultGameDir;

  // 显示磁盘空间信息
  if GetDiskFreeSpaceExW(SelectedDrive + '\', FreeForCaller, TotalDummy, FreeDummy) then
  begin
    DriveFreeGB := FreeForCaller / (1024.0 * 1024.0 * 1024.0);
    if FreeForCaller >= RequiredBytes then
    begin
      if DriveFreeGB > 2000.0 then
        InfoText := '目标磁盘：' + SelectedDrive + '  可用空间：> 2 TB（充足，已自动选择）'
      else
        InfoText := '目标磁盘：' + SelectedDrive + '  可用空间：' + Format('%.1f GB', [DriveFreeGB]) + '（充足，已自动选择）';
    end
    else
      InfoText := '目标磁盘：' + SelectedDrive + '  可用空间：' + Format('%.1f GB', [DriveFreeGB]) +
        '（不足 10 GB，未找到可自动切换的非 C 盘）';
  end
  else
    InfoText := '目标磁盘：' + SelectedDrive + '（未能检测可用空间）';

  with TNewStaticText.Create(GameDirPage) do
  begin
    Caption := InfoText;
    Top := GameDirPage.Edits[0].Top + GameDirPage.Edits[0].Height + ScaleY(8);
    Left := GameDirPage.Edits[0].Left;
    Parent := GameDirPage.Surface;
  end;

end;

// ── 验证游戏目录 ──
function NextButtonClick(CurPageID: Integer): Boolean;
var
  DriveStr, BestDrive: String;
  FreeForCaller, FreeBytes, TotalBytes: Int64;
  RequiredBytes: Int64;
begin
  Result := True;

  if CurPageID = GameDirPage.ID then
  begin
    if GameDirPage.Values[0] = '' then
    begin
      MsgBox('请选择游戏安装路径。', mbError, MB_OK);
      Result := False;
      Exit;
    end;

    // 检查目标磁盘空间
    DriveStr := Copy(GameDirPage.Values[0], 1, 2) + '\';
    RequiredBytes := 10737418240;
    if GetDiskFreeSpaceExW(DriveStr, FreeForCaller, TotalBytes, FreeBytes) then
    begin
      if (FreeForCaller > 0) and (FreeForCaller < RequiredBytes) then
      begin
        BestDrive := DetectBestDrive;
        if (BestDrive <> '') and (BestDrive <> Copy(GameDirPage.Values[0], 1, 2)) then
        begin
          GameDirPage.Values[0] := GameDirForDrive(BestDrive);
          MsgBox('当前目标磁盘可用空间不足 10 GB，安装程序已自动切换到：' + #13#10#13#10 +
                 GameDirPage.Values[0], mbInformation, MB_OK);
          Exit;
        end;

        MsgBox('未找到空间充足的非 C 盘。请释放至少 10 GB 空间，或手动选择其他磁盘后继续安装。',
               mbError, MB_OK);
        Result := False;
        Exit;
      end;
    end;
  end;
end;

// ── 更新状态文本 ──
procedure SetStatus(const Msg: String);
begin
  WizardForm.StatusLabel.Caption := Msg;
  WizardForm.Refresh;
end;

// ── 安装完成后（所有步骤用 Pascal Exec 执行，确保路径正确）──
procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  AppDir, GameDirStr, Cmd, Params: String;
begin
  if CurStep <> ssPostInstall then Exit;

  AppDir := ExpandConstant('{app}');
  GameDirStr := GetGameDir('');

  try
    // ══════════════════════════════════════════════════
    //  [1/5] 安装 Tauri 启动器
    // ══════════════════════════════════════════════════
    SetStatus('[1/5] 正在安装 EE2X魔改版启动器...');
    Cmd := AppDir + '\.ee2x_setup\launcher_setup.exe';
    Params := '/S /D="' + AppDir + '"';
    if not Exec(Cmd, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      RaiseException('无法运行启动器安装程序。');
    if ResultCode <> 0 then
      RaiseException('启动器安装失败（错误代码：' + IntToStr(ResultCode) + '）。');

    // ══════════════════════════════════════════════════
    //  [2/5] 解压游戏文件
    // ══════════════════════════════════════════════════
    SetStatus('[2/5] 正在解压游戏文件（约 3-10 分钟，请耐心等待，不要关闭安装程序）...');
    WizardForm.Refresh;

    // 先创建游戏目录
    CreateDir(GameDirStr);

    Cmd := AppDir + '\.ee2x_setup\7z.exe';
    Params := 'x "' + AppDir + '\.ee2x_setup\game_data.7z.001" -o"' +
              GameDirStr + '" -y';
    if not Exec(Cmd, Params, '', SW_SHOW, ewWaitUntilTerminated, ResultCode) then
      RaiseException('无法运行游戏文件解压程序。');

    if ResultCode <> 0 then
      RaiseException('游戏文件解压失败（错误代码：' + IntToStr(ResultCode) + '）。');

    // ══════════════════════════════════════════════════
    //  [3/5] 写入启动器配置
    // ══════════════════════════════════════════════════
    SetStatus('[3/5] 正在配置启动器...');
    Cmd := 'powershell.exe';
    Params := '-NoProfile -ExecutionPolicy Bypass -File "' +
              AppDir + '\.ee2x_setup\write-config.ps1" -GameDir "' +
              GameDirStr + '"';
    if not Exec(Cmd, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      RaiseException('无法运行配置脚本。');
    if ResultCode <> 0 then
      RaiseException('启动器配置失败（错误代码：' + IntToStr(ResultCode) + '）。');

    // ══════════════════════════════════════════════════
    //  [4/5] 创建运行时目录 + 卸载脚本
    // ══════════════════════════════════════════════════
    SetStatus('[4/5] 正在创建运行时目录...');
    CreateDir(GameDirStr + '\savegame_SP');
    CreateDir(GameDirStr + '\savegame_MP');
    CreateDir(GameDirStr + '\screenshots');
    CreateDir(GameDirStr + '\playback');
    CreateDir(GameDirStr + '\logs');
    CreateDir(GameDirStr + '\CustomCivs');
    CreateDir(GameDirStr + '\CustomForces');
    CreateDir(GameDirStr + '\UserMusic');

    SaveStringToFile(GameDirStr + '\卸载游戏本体.bat',
      '@echo off' + #13#10 +
      'echo 即将删除 Empire Earth II 游戏本体...' + #13#10 +
      'echo 路径: ' + GameDirStr + #13#10 +
      'echo.' + #13#10 +
      'echo 注意: 启动器请通过控制面板单独卸载。' + #13#10 +
      'pause' + #13#10 +
      'echo 正在删除游戏文件...' + #13#10 +
      'rmdir /s /q "' + GameDirStr + '"' + #13#10 +
      'echo 游戏文件已删除。' + #13#10 +
      'pause', False);

    // ══════════════════════════════════════════════════
    //  [5/5] 清理临时文件
    // ══════════════════════════════════════════════════
    SetStatus('[5/5] 正在清理临时文件...');
    Exec(ExpandConstant('{cmd}'), '/c rmdir /s /q "' + AppDir + '\.ee2x_setup"',
         '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

  except
    // 出错时尽力清理
    Exec(ExpandConstant('{cmd}'), '/c rmdir /s /q "' + AppDir + '\.ee2x_setup"',
         '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    RaiseException(GetExceptionMessage);
  end;
end;
