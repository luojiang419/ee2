"""核对精简包的签名、版本、文件清单及正式前端，验证不安装覆盖用户软件。"""
from pathlib import Path
import base64
import hashlib
import json
import argparse
import re
import subprocess
import zipfile
import minisign

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / 'output' / '临时验收/20261025-插件与武备库'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    global EVIDENCE
    parser=argparse.ArgumentParser()
    parser.add_argument('--evidence-dir',type=Path,default=EVIDENCE)
    args=parser.parse_args()
    EVIDENCE=args.evidence_dir.resolve()
    EVIDENCE.mkdir(parents=True,exist_ok=True)
    package = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    version = package['version']
    config = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
    assert config['version'] == version
    assert f'version = "{version}"' in (ROOT / 'src-tauri/Cargo.toml').read_text(encoding='utf-8')
    lock = json.loads((ROOT / 'package-lock.json').read_text(encoding='utf-8'))
    assert lock['version'] == version and lock['packages']['']['version'] == version
    assert config['bundle']['windows']['webviewInstallMode']['type'] == 'downloadBootstrapper'
    bundle = ROOT / 'src-tauri/target/release/bundle/nsis'
    full = bundle / f"{config['productName']}_{version}_x64-setup.exe"
    updater = bundle / f"{config['productName']}_{version}_x64-setup.nsis.zip"
    signature = updater.with_suffix(updater.suffix + '.sig')
    public_text = base64.b64decode(config['plugins']['updater']['pubkey']).decode()
    key = minisign.PublicKey.from_base64(public_text.splitlines()[1])
    key.verify_file(updater, minisign.Signature.from_file(signature))
    with zipfile.ZipFile(updater) as archive:
        assert all(info.compress_type == zipfile.ZIP_STORED for info in archive.infolist())
        assert archive.testzip() is None
        assert len(archive.infolist()) == 1
        update_exe = EVIDENCE / 'update-installer.exe'
        update_exe.write_bytes(archive.read(archive.infolist()[0]))
    resource_files = []
    for pattern in config['bundle']['resources']:
        assert '/live/' not in pattern and '/segra/' not in pattern
        resource_files.extend((ROOT / 'src-tauri').glob(pattern))
    source_exe = ROOT / 'src-tauri/target/release/ee2x_mod_launcher.exe'
    results = {}
    for kind, installer in [('full', full), ('updater', update_exe)]:
        target = EVIDENCE / ('extracted-' + kind)
        target.mkdir(exist_ok=True)
        subprocess.run(['7z', 'x', '-y', '-bd', str(installer), '-o' + str(target)], capture_output=True, check=True)
        files = [path for path in target.rglob('*') if path.is_file()]
        assert not any({'live', 'segra'} & set(path.relative_to(target).parts) for path in files)
        assert not any('MicrosoftEdgeWebView2RuntimeInstaller' in path.name for path in files)
        installed_exe = next(path for path in files if path.name == source_exe.name)
        original = source_exe.read_bytes()
        assert original.count(b'__TAURI_BUNDLE_TYPE_VAR_UNK') == 1
        expected = original.replace(b'__TAURI_BUNDLE_TYPE_VAR_UNK', b'__TAURI_BUNDLE_TYPE_VAR_NSS')
        assert installed_exe.read_bytes() == expected
        for source in resource_files:
            if not source.is_file():
                continue
            relative = source.relative_to(ROOT / 'src-tauri').as_posix()
            candidates = [path for path in files if path.relative_to(target).as_posix().endswith(relative)]
            assert len(candidates) == 1, relative
            assert sha(candidates[0]) == sha(source), relative
        results[kind] = {'bytes': installer.stat().st_size, 'sha256': sha(installer), 'resourceCount': len(resource_files), 'mainExeSha256': sha(installed_exe), 'sandboxAbsent': True, 'recordingRuntimeAbsent': True}
    scripts = '\n'.join(path.read_text(encoding='utf-8') for path in (ROOT / 'dist/assets').glob('*.js'))
    assert '本地隔离验收' not in scripts and 'local-qa-only' not in scripts and '127.0.0.1:18097' not in scripts
    assert 'const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = false;' in (ROOT / 'src/App.tsx').read_text(encoding='utf-8')
    assert not (ROOT / 'dist/game-assets').exists()
    assert not (ROOT / 'dist/armory/cache').exists()
    results.update(version=version, updaterBytes=updater.stat().st_size, updaterSha256=sha(updater), signatureVerified=True, storedZip=True, noPreconvertedGameAssets=True, noQaFixturesInProduction=True, fullSizeReduction=1-full.stat().st_size/352888763)
    (EVIDENCE / 'release-local-verification.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
