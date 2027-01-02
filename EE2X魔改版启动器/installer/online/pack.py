"""从项目本体和已校验的单版启动器制作下载包。不会上传任何文件。"""
import argparse
import re
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent
APP = ROOT.parents[1]
GAME = APP.parent / 'Empire Earth II'
OUTPUT = APP / 'output' / 'online'
SKIP = set('logs ablogs .ee2x-cache fontcache tmp playback savegame_mp savegame_sp screenshots usermusic customcivs customforces import'.split())
SKIP.update(['desktop.ini', 'settings/users.cfg', 'ping.ini', 'ee2x.undo1', 'myhotkeys.csv',
             '地球帝国二代魔改版启动器.exe', '地球帝国二代魔改版启动器'])


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


STARTUP_CONFIGS = ("myconfig.cfg", "myconfig_EE2X.cfg", "myconfig_sim.cfg", "myconfig_sim_EE2X.cfg")
STARTUP_NAMES = {name.lower() for name in STARTUP_CONFIGS}


def include(path):
    rel = path.relative_to(GAME).as_posix().lower()
    return (path.name.lower() != 'desktop.ini' and not any(x.startswith('.') for x in rel.split('/'))
            and rel.split('/')[0] not in SKIP and rel not in SKIP
            and (not rel.startswith('myconfig') or rel in STARTUP_NAMES) and ' - 副本.' not in rel
            and not rel.endswith(('.log', '.dmp', '.lnk', '.bak', '_autofonts_backup.zip')))


CONFIG = "game/UnofficialVersionConfig.txt"
DX9 = {b"DirectXWrapperMode": b"1", b"EnableDirectX9Support": b"1", b"UseD3D9On12InDirectX9": b"0"}


DX9_DIR = "game/Unofficial Patch Files/DX9SupportForUP15/"
DX9_FILES = ("DXSETUP.exe", "DSETUP.dll", "dsetup32.dll", "dxupdate.cab", "dxdllreg_x86.cab",
             "Jun2010_D3DCompiler_43_x86.cab", "Jun2010_d3dx9_43_x86.cab", "OCT2006_d3dx9_31_x86.cab")


def check_dx9_files(names):
    missing = {DX9_DIR + f for f in DX9_FILES} - set(names)
    if missing:
        raise ValueError(f"缺少 DX9 安装文件 {sorted(missing)}")


def dx9_defaults(data):
    # 保留原始编码、BOM、换行及无关项，只更改分发副本。
    bom = b"\xef\xbb\xbf" if data.startswith(b"\xef\xbb\xbf") else b""
    data = data[len(bom):]
    for key, value in DX9.items():
        pattern = rb"(?im)^[ \t]*" + key + rb"[ \t]*=[^\r\n]*"
        data, count = re.subn(pattern, key + b"=" + value, data)
        if not count:
            data += (b"" if data.endswith(b"\n") else b"\r\n") + key + b"=" + value + b"\r\n"
    return bom + data


def check_version(version):
    current = json.loads((APP / "package.json").read_bytes())["version"]
    if version != current or tuple(map(int, version.split("."))) < (2, 2, 4):
        raise ValueError("启动器版本过旧或与项目不一致，请重新编译并验证联机")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--launcher', type=Path, default=APP / 'output/统一启动器')
    args = parser.parse_args()
    built = json.loads((args.launcher / '文件校验.json').read_bytes())
    check_version(built['version'])
    if built['identifier'] != 'com.ee2x.modlauncher':
        raise ValueError('只允许使用魔改版启动器')
    entries = {}
    for entry in built['files']:
        key = entry['path']
        if Path(key).as_posix().lower() == 'resources/offline-plugins/recording.zip':
            raise ValueError('旧版启动器依赖内置录制包，请先重新构建支持按需下载的启动器')
        path = (args.launcher / key).resolve(strict=True)
        if not path.is_relative_to(args.launcher.resolve()) or sha(path) != entry['sha256']:
            raise ValueError(key)
        entries['launcher/' + path.relative_to(args.launcher.resolve()).as_posix()] = path
    for name in ['ee2x_mod_launcher.exe', *['resources/offline-plugins/'+i+'.zip' for i in ('models','sandbox')]]:
        if 'launcher/' + name not in entries:
            raise ValueError(name)
    if (GAME / '远航版启动界面').exists() or (GAME / '魔改版启动界面/launcher-pid-v1').read_bytes() != b'1':
        raise ValueError('游戏版本不匹配')
    for path in sorted(GAME.rglob('*')):
        if path.is_file() and include(path):
            if not path.resolve().is_relative_to(GAME.resolve()):
                raise ValueError(path)
            entries['game/' + path.relative_to(GAME).as_posix()] = path
    for key in ('game/EE2X.exe','game/zips_ee2x/EE2X_db.zip','game/魔改版启动界面/启动地球帝国魔改版.exe'):
        if key not in entries:
            raise ValueError(key)
    for name in STARTUP_CONFIGS:
        path = entries.get("game/" + name)
        if path is None or not path.read_bytes().strip():
            raise ValueError(f"缺少启动配置或文件为空 {name}")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    temp = OUTPUT / 'payload.building'
    if entries["game/Unofficial Patch Files/MinorVersion-data"].read_bytes().strip() != b"MinorVersion=170015;":
        raise ValueError("需要已验证的 UP1.7.0.15")
    check_dx9_files(entries)
    config = dx9_defaults(entries[CONFIG].read_bytes())
    size = sum(p.stat().st_size for p in entries.values()) - entries[CONFIG].stat().st_size + len(config)
    print(len(entries), size, flush=True)
    with zipfile.ZipFile(temp, 'w', zipfile.ZIP_DEFLATED, compresslevel=1, allowZip64=True) as archive:
        for key, path in entries.items():
            if key == CONFIG:
                archive.writestr(key, config)
            else:
                archive.write(path, key)
    digest = sha(temp)
    name = f"EE2X-Mod-{built['version']}-{digest[:16]}.zip"
    temp.replace(OUTPUT / name)
    info = dict(file=name, sha256=digest, size=(OUTPUT / name).stat().st_size,
                expanded=size, launcher=built['version'], files=len(entries))
    (OUTPUT / 'payload.json').write_text(json.dumps(info, indent=2), encoding='utf8')
    print(info)


if __name__ == '__main__':
    main()
