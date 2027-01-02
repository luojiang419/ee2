"""准备与编译清单完全一致的离线依赖。缓存命中时无需联网。"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src-tauri'
OUT = SRC / 'resources/offline-plugins'
SPEC = SRC / 'plugin-manifest.json'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def prepare():
    OUT.mkdir(parents=True, exist_ok=True)
    specs = json.loads(SPEC.read_bytes())
    recording = specs['recording']
    if not recording['url'].startswith('https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?'):
        raise ValueError('游戏录制工具缺少魔塔下载地址')
    for name in ('models', 'sandbox'):
        spec = specs[name]
        target = OUT / (name + '.zip')
        if not target.is_file() or digest(target) != spec['sha256']:
            temp = target.with_suffix('.part')
            try:
                subprocess.run(['curl.exe', '-fLsS', '--retry', '3', '--max-time', '600',
                                '-o', str(temp), spec['url']], check=True)
            except subprocess.CalledProcessError:
                if not shutil.which('gh'):
                    raise
                tag = spec['url'].split('/')[-2]
                subprocess.run(['gh', 'release', 'download', tag, '-R', 'luojiang419/ee2',
                                '-p', spec['remotePath'], '-O', str(temp), '--clobber'], check=True)
            if digest(temp) != spec['sha256']:
                raise ValueError(f'{name} 离线包校验失败，未覆盖已有缓存')
            temp.replace(target)
        with zipfile.ZipFile(target) as archive:
            if len(archive.infolist()) != len(spec['files']):
                raise ValueError(f'{name} 文件数量不匹配')
            for entry in spec['files']:
                data = archive.read(entry['path'])
                if len(data) != entry['bytes'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
                    raise ValueError(entry['path'])
        print(name, spec['version'], len(spec['files']), 'OK', flush=True)


if __name__ == '__main__':
    prepare()
