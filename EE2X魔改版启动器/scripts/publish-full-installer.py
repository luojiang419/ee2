"""发布已本地核验的完整精简安装器，不修改latest。"""
from pathlib import Path
import hashlib
import json
import argparse
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from modelscope.hub.api import HubApi

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT.parents[2] / '临时验收/20261025-插件与武备库'
HEADERS = {'User-Agent':'EE2X-Release-Verification/1.0', 'Cache-Control':'no-cache'}


def main():
    global EVIDENCE
    parser=argparse.ArgumentParser()
    parser.add_argument('--evidence-dir',type=Path,default=EVIDENCE)
    args=parser.parse_args()
    EVIDENCE=args.evidence_dir.resolve()
    EVIDENCE.mkdir(parents=True,exist_ok=True)
    config = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
    local = json.loads((EVIDENCE / 'release-local-verification.json').read_text(encoding='utf-8'))
    assert local['version'] == config['version'] and local['signatureVerified']
    source = ROOT / 'output' / f"{config['productName']}_{config['version']}_x64-setup.exe"
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    assert digest == local['full']['sha256']
    remote = f"releases/{config['version']}/{source.name}"
    api = HubApi()
    url = api.get_dataset_file_url(remote, 'ee2x-mod-updates', 'wanglili157')
    exists=False
    try:
        with urlopen(Request(url+f'&head_nonce={time.time_ns()}',method='HEAD',headers=HEADERS),timeout=30):exists=True
    except HTTPError as error:
        if error.code!=404:raise
    if exists:
        with urlopen(Request(url+f'&reuse_nonce={time.time_ns()}',headers=HEADERS),timeout=90) as response:existing=hashlib.sha256(response.read()).hexdigest()
        if existing!=digest:raise RuntimeError('同版本完整安装器已存在且哈希不同，拒绝覆盖')
    else:
        api.upload_file(path_or_fileobj=source, path_in_repo=remote, repo_id='wanglili157/ee2x-mod-updates', repo_type='dataset', commit_message=f"Publish full lightweight installer {config['version']}")
    for attempt in range(12):
        try:
            with urlopen(Request(url + f'&verify_nonce={time.time_ns()}', headers=HEADERS),timeout=90) as response:
                actual = hashlib.sha256(response.read()).hexdigest()
            assert actual == digest
            break
        except HTTPError as error:
            if error.code != 404 or attempt == 11:
                raise
            time.sleep(5)
    result = {'version':config['version'],'bytes':source.stat().st_size,'sha256':digest,'url':url,'passed':True}
    (EVIDENCE / 'full-installer-public-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))


if __name__ == '__main__':
    main()
