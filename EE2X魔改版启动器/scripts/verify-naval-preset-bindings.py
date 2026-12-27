"""真实科技树、图标像素和旧热缓存迁移验收，只操作独立验收目录。"""
from pathlib import Path
from urllib.request import urlopen
from urllib.error import HTTPError
import hashlib
import io
import json
import os
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE = ROOT.parents[2]
EVIDENCE = WORKSPACE / '临时验收/20261025-海军预设绑定修复'
RUNTIME = WORKSPACE / '临时验收/20261025-背景修复/runtime/model-tools'
LEGACY = WORKSPACE / '临时验收/20261025-背景战斗CG/model-cache'
RUN = EVIDENCE / ('service-run-' + str(time.time_ns()))
CACHE = RUN / 'cache'
BACKGROUNDS = RUN / 'backgrounds/models'


def document(raw):
    assert raw[:4] == b'glTF'
    return json.loads(raw[20:20 + int.from_bytes(raw[12:16], 'little')])


def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    for folder in ['game-assets', 'game-library', 'game-imports', 'armory']:
        (CACHE / 'public' / folder).mkdir(parents=True, exist_ok=True)
    # 使用旧已发布运行时的脚本，再按Rust实际机制覆盖新内嵌脚本。
    stage = CACHE / 'service-tools'
    shutil.copytree(RUNTIME / 'tools', stage)
    patched = ['resource_server.py', 'game-library.py', 'background_cache.py', 'convert-game-models.py', 'naval_preset_bindings.py']
    for name in patched:
        shutil.copyfile(ROOT / 'model-tools' / name, stage / name)
    for relative in ['game-library/catalog.json', 'armory/resource-index.json', 'game-assets/manifest.json']:
        shutil.copyfile(LEGACY / 'public' / relative, CACHE / 'public' / relative)
    source_before = {}
    for identifier in ['ticonderoga', 'type055']:
        old = (LEGACY / 'public/game-assets' / (identifier + '.glb')).read_bytes()
        shutil.copyfile(LEGACY / 'public/game-assets' / (identifier + '.glb'), CACHE / 'public/game-assets' / (identifier + '.glb'))
        folder = BACKGROUNDS / 'naval' / identifier
        folder.mkdir(parents=True)
        (folder / 'model.glb').write_bytes(old)
        (folder / 'metadata.json').write_text(json.dumps({'id': identifier, 'category': '海军', 'icon': '', 'epoch': 13,
                                                         'modelUrl': f'/background-models/naval/{identifier}.glb'}), encoding='utf-8')
        source = WORKSPACE / 'Empire Earth II' / document(old)['extras']['sourceFile']
        source_before[str(source)] = hashlib.sha256(source.read_bytes()).hexdigest()
    # 055仍是同一模型ID/文件哈希，确保旧导入元数据路径也确实命中修复分支。
    old_metadata = LEGACY / 'public/game-imports/7371d612ab759aeb7d46.json'
    if old_metadata.exists():
        value = json.loads(old_metadata.read_text(encoding='utf-8'))
        value.update(icon='', epoch=13, bindingRevision='old')
        (CACHE / 'public/game-imports/7371d612ab759aeb7d46.json').write_text(json.dumps(value), encoding='utf-8')
    before = (BACKGROUNDS / 'naval/ticonderoga/model.glb').read_bytes()
    assert Path(document(before)['extras']['sourceFile']).name.lower()=='ticonderoga.nifcache'
    log = (EVIDENCE / 'resource-verification.log').open('w', encoding='utf-8')
    server = None
    report = {'patchedScripts': patched, 'legacySeeded': True, 'models': []}

    def start():
        nonlocal server
        handshake = CACHE / 'service.json'
        handshake.unlink(missing_ok=True)
        server = subprocess.Popen([str(RUNTIME / 'python.exe'), '-B', str(stage / 'resource_server.py'),
                                   '--game', str(WORKSPACE / 'Empire Earth II'), '--cache', str(CACHE),
                                   '--backgrounds', str(BACKGROUNDS), '--handshake', str(handshake), '--token', 'e' * 64],
                                  creationflags=0x08000000, stdout=log, stderr=log,
                                  env={**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'})
        started = time.perf_counter()
        while not handshake.exists():
            if server.poll() is not None or time.perf_counter() - started > 20:
                raise RuntimeError('资源服务未就绪')
            time.sleep(.03)
        return json.loads(handshake.read_text(encoding='utf-8'))['url']

    def request(path):
        try:
            with urlopen(base + path, timeout=180) as response:
                return response.read()
        except HTTPError as error:
            raise RuntimeError(error.read().decode('utf-8')) from error

    try:
        base = start()
        assets = {}
        for identifier, model, icon in [('ticonderoga', 'TiconderogaCruiser14.nifcache', 'TiconderogaCruiser14'),
                                        ('type055', 'Ch055.nifcache', '055')]:
            raw = request('/game-assets/' + identifier + '.glb')
            data = document(raw)
            binding = data['extras']['presetBinding']
            assert binding['epoch'] == 14 and binding['visual'].endswith('_14')
            assert binding['icon'] == 'icon_unit_' + icon
            assert Path(data['extras']['sourceFile']).name.lower() == model.lower()
            source = WORKSPACE / 'Empire Earth II' / data['extras']['sourceFile']
            assert hashlib.sha256(source.read_bytes()).hexdigest() == data['extras']['sourceSha256']
            metadata = json.loads(request('/__game-assets/metadata/' + identifier))
            assert metadata['epoch'] == 14 and metadata['bindingRevision'] == binding['revision']
            assert metadata['presetBinding']['visual'] == binding['visual']
            assert 'preset-' + identifier in metadata['icon']
            image = request(metadata['icon'])
            image_file = EVIDENCE / (identifier + '-original-icon.png')
            image_file.write_bytes(image)
            raw_file = EVIDENCE / (identifier + '-epoch14.glb')
            raw_file.write_bytes(raw)
            assets[identifier] = raw
            if identifier == 'ticonderoga':
                assert raw != before and len(data['meshes']) > 0
            report['models'].append({'id': identifier, 'bytes': len(raw), 'source': data['extras']['sourceFile'],
                                     'meshes': len(data['meshes']), 'binding': binding, 'metadata': metadata,
                                     'iconBytes': len(image), 'sha256': hashlib.sha256(raw).hexdigest()})
        catalog = json.loads(request('/game-library/catalog.json'))
        assert catalog['backgroundCatalogVersion'] == 4
        for identifier in assets:
            rows = [r for r in catalog['models'] if r['modelId'] == identifier]
            assert len(rows) == 1 and rows[0]['builtin'] and rows[0]['epoch'] == 14 and rows[0]['icon']
        old_row = next(r for r in catalog['models'] if r['code'].lower() == 'ticonderoga')
        assert not old_row['builtin'] and old_row['modelId'].startswith('game-')
        server.terminate()
        server.wait(timeout=15)
        base = start()
        started = time.perf_counter()
        for identifier, raw in assets.items():
            assert request('/background-models/naval/' + identifier + '.glb') == raw
        report['warmReadSeconds'] = time.perf_counter() - started
        for file, digest in source_before.items():
            assert hashlib.sha256(Path(file).read_bytes()).hexdigest() == digest
        report.update(passed=True, oldCacheReplaced=True, warmRestartStable=True, originalFilesUnchanged=True,
                      oldUnusedModelStillSelectable=True)
    finally:
        if server and server.poll() is None:
            server.terminate()
            server.wait(timeout=15)
        log.close()
        (EVIDENCE / 'resource-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': report['passed'], 'models': [{k: row[k] for k in ['id', 'bytes', 'source', 'meshes']} for row in report['models']],
                      'oldCacheReplaced': report['oldCacheReplaced'], 'warmReadSeconds': report['warmReadSeconds']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
