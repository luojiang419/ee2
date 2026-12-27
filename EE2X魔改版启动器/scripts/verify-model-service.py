"""真实独立运行时验收，不使用开发机Python依赖或预先转换的资产。"""
from pathlib import Path
import gzip
import hashlib
import json
import os
import subprocess
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT.parents[2] / 'Empire Earth II'
EVIDENCE = ROOT.parents[2] / '临时验收/20261025-插件与武备库'
EVIDENCE.mkdir(parents=True, exist_ok=True)
CACHE = EVIDENCE / 'clean-model-cache'
RUNTIME = ROOT / 'output/optional-plugins/runtime/model-tools'


def snapshot():
    extensions = {'.zip', '.nifcache', '.nif', '.texcache', '.kf', '.tga', '.dds', '.ddf', '.civ', '.ttciv', '.utf8'}
    return {str(path.relative_to(GAME)): [path.stat().st_size, path.stat().st_mtime_ns] for path in GAME.rglob('*') if path.is_file() and path.suffix.lower() in extensions}


def main():
    before = snapshot()
    CACHE.mkdir(parents=True, exist_ok=True)
    handshake = CACHE / 'service.json'
    handshake.unlink(missing_ok=True)
    log = (EVIDENCE / 'resource-service.log').open('w', encoding='utf-8')
    server = subprocess.Popen([str(RUNTIME / 'python.exe'), '-B', str(RUNTIME / 'tools/resource_server.py'), '--game', str(GAME), '--cache', str(CACHE), '--handshake', str(handshake), '--token', 'a' * 64], stdout=log, stderr=log, creationflags=0x08000000)
    report = {'runtime': str(RUNTIME), 'gameRoot': str(GAME), 'tests': []}
    try:
        for _ in range(300):
            if handshake.exists():
                break
            if server.poll() is not None:
                raise RuntimeError('service exited before handshake')
            time.sleep(.1)
        base = json.loads(handshake.read_text(encoding='utf-8'))['url']
        def request(path, body=None):
            req = Request(base + path, data=json.dumps(body).encode() if body is not None else None, headers={'Content-Type': 'application/json'})
            with urlopen(req, timeout=240) as response:
                raw = response.read()
                return gzip.decompress(raw) if response.headers.get('Content-Encoding') == 'gzip' else raw
        for name in ['game99a', 'j20', 'shandong']:
            raw = request('/game-assets/' + name + '.glb')
            assert raw[:4] == b'glTF'
            document = json.loads(raw[20:20+int.from_bytes(raw[12:16], 'little')])
            assert len(document['meshes']) > 0 and document.get('images')
            report['tests'].append({'model': name, 'bytes': len(raw), 'meshes': len(document['meshes']), 'textures': len(document['images'])})
            print('GLB', name, len(raw), flush=True)
        catalog = json.loads(request('/armory/catalog.json'))
        assert catalog['entryCount'] > 500 and catalog['withModels'] > 500
        report['catalog'] = {key: catalog[key] for key in ['unitDefinitions', 'entryCount', 'withModels', 'withChineseDescriptions']}
        print('catalog', report['catalog'], flush=True)
        for category in ['步兵', '装甲', '航空', '海军']:
            entry = next(e for e in catalog['entries'] if e['model'] and e['category'] == category and e['actions'])
            metadata = json.loads(request('/__armory/load', {'id': entry['id'], 'variant': ''}))
            bundle = json.loads(request(metadata['url']))
            assert bundle.get('meshes') or bundle.get('nodes')
            report['tests'].append({'category': category, 'unit': entry['name'], 'id': entry['id'], 'actions': len(bundle['actions']), 'skinMeshes': bundle.get('nativeSkinMeshes')})
            print('native', category, entry['name'], len(bundle['actions']), flush=True)
        for name in ['type055a', 'type054a', 'j15', 'fujian', 'kj2000', 'support']:
            raw = request('/carrier-cinema/' + name + '.glb')
            assert raw[:4] == b'glTF'
        report['carrierDependencies'] = 6
        for path, body in [('/__armory/load', {'id': '../bad'}), ('/../../config.json', None)]:
            try:
                request(path, body)
                raise AssertionError('invalid request accepted')
            except HTTPError as error:
                assert error.code in [404, 422]
        report['sourceMetadataUnchanged'] = before == snapshot()
        assert report['sourceMetadataUnchanged']
        report['sourceFileCount'] = len(before)
        manifest = json.loads((CACHE / 'public/game-assets/manifest.json').read_text(encoding='utf-8'))
        report['sourceHashes'] = []
        for model in manifest['models']:
            source = GAME / model['source']
            actual = hashlib.sha256(source.read_bytes()).hexdigest()
            assert actual == model['sourceSha256']
            report['sourceHashes'].append({'path': model['source'], 'sha256': actual})
        report['passed'] = True
    finally:
        server.terminate()
        server.wait(timeout=20)
        log.close()
        (EVIDENCE / 'model-service-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
