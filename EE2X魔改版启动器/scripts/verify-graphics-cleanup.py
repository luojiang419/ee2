"""执行与正式安装器共用的NSIS清理宏，只操作隔离夹具。"""
from pathlib import Path
import hashlib
import json
import os
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/graphics-recovery-cleanup'
OUT.mkdir(parents=True, exist_ok=True)
profiles = OUT / 'profiles with spaces'
install = OUT / 'isolated install'
directories = [profiles / name for name in ['com.ee2x.yuanhanglauncher', 'com.ee2x.yuanhanglauncher.modelpreview',
                                           'com.ee2x.yuanhanglauncher.modelcandidate.modelpreview']]
directories.append(install / 'isolated-profile')
preserved = {}
games = OUT / 'games'
originals = {}
expected = {}
for name, content in [
    ('utf8-bom', b'\xef\xbb\xbfDirectXWrapperMode = 2\r\nOther=\xe6\xb1\x89\xe5\xad\x97\r\n'),
    ('ansi', 'Other=中文\r\n\tDirectXWrapperMode = 2 \r\n#DirectXWrapperMode=2\r\nUseWindowedMode=2\r\n'.encode('gbk')),
    ('dx9', b'DirectXWrapperMode=1\r\nOther=2\r\n'),
    ('manual', b'DirectXWrapperMode=0\r\nOther=2\r\n'),
    ('untracked', b'DirectXWrapperMode=2\r\nOther=2\r\n')
]:
    path = games / name / 'UnofficialVersionConfig.txt'; path.parent.mkdir(parents=True, exist_ok=True)
    backup = path.with_name(path.name + '.before-launcher-2.1.21.bak')
    if backup.exists(): backup.unlink()
    path.write_bytes(content); originals[path] = content
    expected[path] = content.replace(b'DirectXWrapperMode = 2', b'DirectXWrapperMode = 1') if name in ['utf8-bom', 'ansi'] else content
roots = [str(path.parent) for path in originals if path.parent.name != 'untracked']
roots[1] = '\\\\?\\' + roots[1]
for directory in directories:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / 'graphics-setup-v1.json').write_text(json.dumps(roots), encoding='utf-8')
    for name in ['config.json', 'user.json', 'graphics-setup-v1.json.keep', 'UnofficialVersionConfig.txt']:
        path = directory / name
        path.write_text('keep-player-data\nDirectXWrapperMode=1\n', encoding='utf-8')
        preserved[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
hook = ROOT / 'src-tauri/windows/installer-hooks.nsh'
source = OUT / 'cleanup-test.nsi'
exe = OUT / 'cleanup-test.exe'
source.write_text(f'''Unicode true
RequestExecutionLevel user
SilentInstall silent
OutFile "{exe}"
!define PRODUCTNAME "EE2X cleanup fixture"
!include "LogicLib.nsh"
!include "{hook}"
Section
  !insertmacro EE2X_REPAIR_GRAPHICS_SETUP "{profiles}" "{install}"
  !insertmacro EE2X_CLEANUP_GRAPHICS_SETUP "{profiles}" "{install}"
SectionEnd
''', encoding='utf-8-sig')
makensis = Path(os.environ['LOCALAPPDATA']) / 'tauri/NSIS/makensis.exe'
result = subprocess.run([str(makensis), '/V2', str(source)], capture_output=True, text=True, errors='replace')
assert result.returncode == 0, result.stdout + result.stderr
for _ in range(2):
    subprocess.run([str(exe), '/S'], check=True)
    assert all(not (directory / 'graphics-setup-v1.json').exists() for directory in directories)
    assert all(hashlib.sha256(Path(path).read_bytes()).hexdigest() == digest for path, digest in preserved.items())
    assert all(path.read_bytes() == content for path, content in expected.items())
    for path in originals:
        backup = path.with_name(path.name + '.before-launcher-2.1.21.bak')
        if path.parent.name in ['utf8-bom', 'ansi']:
            assert backup.read_bytes() == originals[path]
        else:
            assert not backup.exists()
assert '!insertmacro EE2X_CLEANUP_GRAPHICS_SETUP "$APPDATA" "$INSTDIR"' in hook.read_text(encoding='utf-8')
report = {'passed': True, 'removedStateFiles': 4, 'preservedFiles': len(preserved), 'repeatedCleanupPassed': True,
          'sameMacroAsInstaller': True, 'onlyRecordedVulkanModeRepaired': True, 'repairedGameConfigs': 2,
          'originalGameBackupsVerified': True, 'ansiBOMAndOtherSettingsPreserved': True}
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
