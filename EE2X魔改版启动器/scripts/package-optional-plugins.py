"""构建完整可选运行时，并生成编译进启动器的固定哈希清单。"""
from pathlib import Path
import argparse
from datetime import date
import hashlib
import json
import shutil
import sys
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'output/optional-plugins'
OUTPUT.mkdir(parents=True, exist_ok=True)
RUNTIME = OUTPUT / 'runtime/model-tools'


def models_runtime():
    if not (RUNTIME / 'python.exe').exists():
        archive = OUTPUT / 'python-3.12.10-embed-amd64.zip'
        if not archive.exists():
            with urlopen('https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip', timeout=120) as source:
                archive.write_bytes(source.read())
        RUNTIME.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(archive) as bundle:
            bundle.extractall(RUNTIME)
    (RUNTIME / 'python312._pth').write_text('python312.zip\n.\nLib/site-packages\ntools\nimport site\n', encoding='utf-8')
    site = Path(sys.executable).parent / 'Lib/site-packages'
    for name in ['numpy', 'numpy.libs', 'PIL', 'setuptools', '_distutils_hack']:
        shutil.copytree(site / name, RUNTIME / 'Lib/site-packages' / name, dirs_exist_ok=True, ignore=shutil.ignore_patterns('__pycache__', 'tests'))
    shutil.copy2(site / 'distutils-precedence.pth', RUNTIME / 'Lib/site-packages/distutils-precedence.pth')
    source = ROOT.parents[2] / '演示项目/99A真实启动器适配/tools/python-deps'
    for name in ['pyffi']:
        shutil.copytree(source / name, RUNTIME / 'Lib/site-packages' / name, dirs_exist_ok=True, ignore=shutil.ignore_patterns('__pycache__'))
    shutil.copytree(ROOT / 'model-tools', RUNTIME / 'tools', dirs_exist_ok=True, ignore=shutil.ignore_patterns('__pycache__'))


def build(sandbox_runtime=None):
    manifest_path = ROOT / 'src-tauri/plugin-manifest.json'
    if sandbox_runtime:
        all_specs = json.loads(manifest_path.read_bytes())
    else:
        models_runtime()
        all_specs = {}
    for identity, base, folder in [('recording', ROOT / 'src-tauri/resources', 'segra'), ('sandbox', ROOT / 'src-tauri/resources', 'live'), ('models', OUTPUT / 'runtime', 'model-tools')]:
        if sandbox_runtime and identity != 'sandbox':
            continue
        temporary = OUTPUT / (identity + '.zip')
        files = []
        with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as bundle:
            sources = list((base / folder).rglob('*'))
            if identity == 'sandbox':
                sources.extend((base / 'endgame').glob('*.ps1'))
                sources.append(base / 'presence/Read-EpochRange.ps1')
            entries = {source.relative_to(base).as_posix(): source for source in sources if source.is_file()}
            if sandbox_runtime:
                # 保留已发布 PowerShell 运行时，探针和采集器始终来自本次构建。
                runtime_base = sandbox_runtime / 'live/pwsh'
                for source in runtime_base.rglob('*'):
                    if source.is_file():
                        entries[source.relative_to(sandbox_runtime).as_posix()] = source
                entries['live/live_sidecar.exe'] = ROOT / 'live-sidecar/target/release/live_sidecar.exe'
            if identity == 'sandbox':
                for required in ('live/pwsh/pwsh.exe', 'live/live_sidecar.exe', 'presence/Read-EpochRange.ps1',
                                 'endgame/Get-GameExeCompatibility.ps1', 'live/Read-LiveTelemetry.ps1'):
                    if required not in entries or not entries[required].is_file():
                        raise FileNotFoundError(required)
            for name, source in sorted(entries.items()):
                if not source.is_file() or '__pycache__' in source.parts or source.suffix == '.pyc':
                    continue
                content = source.read_bytes()
                files.append({'path': name, 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()})
                info = zipfile.ZipInfo(name, (2026, 10, 25, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                bundle.writestr(info, content)
        digest = hashlib.sha256(temporary.read_bytes()).hexdigest()
        version = digest[:16]
        path = f'plugins/{date.today():%Y%m%d}/{identity}-{version}.zip'
        target = OUTPUT / Path(path).name
        temporary.replace(target)
        all_specs[identity] = {'version': version, 'url': 'https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?Source=SDK&Revision=master&FilePath=' + path + '&View=False', 'remotePath': path, 'bytes': target.stat().st_size, 'sha256': digest, 'files': files}
        print(identity, len(files), target.stat().st_size, digest, flush=True)
    manifest_path.write_text(json.dumps(all_specs, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--sandbox-runtime', type=Path, help='仅重建沙盘，复用已解包的正式 PowerShell 运行时')
    build(parser.parse_args().sandbox_runtime)
