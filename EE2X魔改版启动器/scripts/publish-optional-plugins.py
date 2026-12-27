"""先发布不可变依赖并公开核验；本脚本不修改启动器latest索引。"""
from pathlib import Path
import hashlib
import json
import zipfile
import time
from urllib.request import urlopen, Request
from urllib.error import HTTPError
from modelscope.hub.api import HubApi

ROOT = Path(__file__).resolve().parent.parent
REPO = 'wanglili157/ee2x-mod-updates'
EVIDENCE = ROOT.parents[2] / '临时验收/20261025-插件与武备库'


def main():
    api = HubApi()
    manifest = json.loads((ROOT / 'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))
    verification = {}
    for identity, spec in manifest.items():
        source = ROOT / 'output/optional-plugins' / Path(spec['remotePath']).name
        assert source.stat().st_size == spec['bytes']
        assert hashlib.sha256(source.read_bytes()).hexdigest() == spec['sha256']
        with zipfile.ZipFile(source) as archive:
            assert len(archive.infolist()) == len(spec['files'])
            for entry in spec['files']:
                raw = archive.read(entry['path'])
                assert len(raw) == entry['bytes'] and hashlib.sha256(raw).hexdigest() == entry['sha256']
        print('upload', identity, spec['bytes'], flush=True)
        api.upload_file(path_or_fileobj=source, path_in_repo=spec['remotePath'], repo_id=REPO, repo_type='dataset', commit_message=f'Publish optional launcher runtime: {identity}')
        digest = hashlib.sha256()
        count = 0
        response = None
        for attempt in range(12):
            try:
                response = urlopen(Request(spec['url'] + f'&verify={int(time.time())}', headers={'User-Agent':'EE2X-Plugin-Release-Verification/1.0'}), timeout=180)
                break
            except HTTPError as error:
                if error.code != 404 or attempt == 11:
                    raise
                print('waiting for public file', identity, attempt + 1, flush=True)
                time.sleep(5)
        with response:
            assert response.status == 200
            for block in iter(lambda: response.read(1024 * 1024), b''):
                count += len(block)
                digest.update(block)
        assert count == spec['bytes'] and digest.hexdigest() == spec['sha256']
        verification[identity] = {'bytes':count,'sha256':digest.hexdigest(),'fileCount':len(spec['files']),'url':spec['url'],'passed':True}
        (EVIDENCE / 'plugin-public-verification.json').write_text(json.dumps(verification, ensure_ascii=False, indent=2), encoding='utf-8')
        print('public verified', identity, count, flush=True)


if __name__ == '__main__':
    main()
