#ifndef MultiLauncher
  #error 请使用 npm run build:release -- --multi 生成多版本安装包
#endif
; 多版本安装包与单版 NSIS 完全分离，游戏目录只允许安装到空目录。
[Setup]
AppId={{0E3AAF8F-8527-4B28-A7E6-624FD3AEAB3F}
AppName=EE2X 多版本启动器
AppVersion={#Version}
AppPublisher=EE2X
DefaultDirName={code:InstallPath}
DefaultGroupName=EE2X 多版本启动器
UsePreviousAppDir=no
DisableProgramGroupPage=yes
DisableDirPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
OutputDir=..\output\多版本-{#Version}
OutputBaseFilename=EE2X多版本启动器-{#Version}
SetupIconFile=..\src-tauri\icons\EE2X.ico
UninstallDisplayIcon={app}\ee2x_mod_launcher.exe
Compression=lzma2/fast
SolidCompression=yes
DiskSpanning=yes
DiskSliceSize=1900000000
SlicesPerDisk=1
ExtraDiskSpaceRequired=1500000000
CloseApplications=no

[Messages]
SetupWindowTitle=安装 %1
ButtonNext=下一步(&N) >
ButtonBack=< 上一步(&B)
ButtonCancel=取消
ButtonFinish=完成(&F)
ButtonInstall=安装(&I)
ButtonBrowse=浏览(&B)…
WizardSelectDir=选择安装目录
SelectDirDesc=请选择多版本启动器和游戏的独立目录。
SelectDirLabel3=远航版与魔改版将共用安装素材，各自保存运行文件。
SelectDirBrowseLabel=请使用空目录，请选择 NTFS 分区，建议预留 12 GB。安装后首次启动时可选择默认版本。
WizardReady=准备安装
ReadyLabel1=即将安装 EE2X 多版本启动器、远航版和魔改版素材。
ReadyMemoDir=安装目录
WizardInstalling=正在安装
InstallingLabel=正在安装双版本游戏素材，请稍候。
StatusExtractFiles=正在解压游戏文件…
FinishedHeadingLabel=安装完成
FinishedLabel=启动后请选择默认版本。首次准备文件需要一些时间，请勿关闭启动器。

[Files]
Source: "baselines.json"; DestDir: "{app}\library"; Flags: ignoreversion
Source: "..\staging\multi\launcher\ee2x_mod_launcher.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\staging\multi\launcher\resources\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs
Source: "..\staging\multi\library\*"; DestDir: "{app}\library"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{autodesktop}\EE2X多版本启动器"; Filename: "{app}\ee2x_mod_launcher.exe"; WorkingDir: "{app}"
Name: "{group}\EE2X多版本启动器"; Filename: "{app}\ee2x_mod_launcher.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\ee2x_mod_launcher.exe"; Description: "启动并选择游戏版本"; Flags: nowait postinstall skipifsilent

[Code]
function GetDriveTypeW(Path: String): Cardinal;
  external 'GetDriveTypeW@kernel32.dll stdcall';

function VolumeInfo(Root: String; Volume: Integer; Size: Cardinal; Serial, MaxName: Integer;
  var Flags: Cardinal; FileSystem: Integer; Length: Cardinal): Boolean;
  external 'GetVolumeInformationW@kernel32.dll stdcall';

function SupportsLinks(Dir: String): Boolean;
var
  Flags: Cardinal;
begin
  Result := VolumeInfo(AddBackslash(ExtractFileDrive(Dir)), 0, 0, 0, 0, Flags, 0, 0)
    and ((Flags and $00400000) <> 0);
end;

function InstallPath(Param: String): String;
var
  Drive: String;
  I: Integer;
  FreeMB, TotalMB: Cardinal;
begin
  Result := ExpandConstant('{localappdata}\Programs\EE2X-Multi');
  for I := 68 to 90 do begin
    Drive := Chr(I) + ':\';
    if (GetDriveTypeW(Drive) = 3) and SupportsLinks(Drive) and GetSpaceOnDisk(Drive, True, FreeMB, TotalMB) and (FreeMB >= 11000) then begin
      Result := Drive + 'game\EE2X-Multi';
      Exit;
    end;
  end;
end;

function DirIsEmpty(Dir: String): Boolean;
var
  Entry: TFindRec;
begin
  Result := True;
  if FindFirst(AddBackslash(Dir) + '*', Entry) then begin
    try
      repeat
        if (Entry.Name <> '.') and (Entry.Name <> '..') then begin
          Result := False;
          Exit;
        end;
      until not FindNext(Entry);
    finally
      FindClose(Entry);
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not SupportsLinks(WizardDirValue) then
    Result := '该磁盘不支持文件硬链接。请改选本地 NTFS 分区以复用两个版本的公共资源。'
  else if DirExists(WizardDirValue) and not DirIsEmpty(WizardDirValue) then
    Result := '请选择空目录。为保护已有版本和存档，不能覆盖原游戏或旧启动器。';
end;
