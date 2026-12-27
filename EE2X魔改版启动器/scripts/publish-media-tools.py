"""上传固定版本转换工具至既有魔塔仓库，并完整公开下载验证。"""
import argparse
import hashlib
import json
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from modelscope.hub.api import HubApi

REPO = 'wanglili157/ee2x-mod-updates'
SPECS = [
    ('ffmpeg-9.0.2-essentials_build.7z', 'media-tools/ffmpeg/9.0.2/ffmpeg-9.0.2-essentials_build.7z', 35430500, '4705843ccaaf54257c16ad90f3e952ece33c17df964ecf7bfdbb0f49c7171077'),
    ('RADTools.7z', 'media-tools/rad/1754fb784de787fb9/RADTools.7z', 1101490, '1754fb784de787fb96cd601f97b4cb77bd645a843ece05cff4426998d7d57d5c'),
    ('ffmpeg-946fcce07b-source.tar.gz', 'media-tools/ffmpeg/9.0.2/ffmpeg-946fcce07b-source.tar.gz', 17320345, '86f82e82456005881d1b97e9ce02f8a40bf2d181c8c958f8ae736886fdba2a34'),
]


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts-dir', type=Path, required=True)
    args = parser.parse_args()
    directory = args.artifacts_dir.resolve()
    # 所有本地材料先校验，避免上传一半才发现版本混淆。
    for name, _, size, expected in SPECS:
        local = directory / name
        if local.stat().st_size != size or sha(local) != expected:
            raise RuntimeError(f'{name} 与固定清单不符')
    api = HubApi()
    if not api.repo_exists(REPO, repo_type='dataset'):
        raise RuntimeError('既有魔塔仓库不存在')
    public = directory / 'public-tools'
    public.mkdir(exist_ok=True)
    results = []
    for name, remote, size, expected in SPECS:
        api.upload_file(path_or_fileobj=directory / name, path_in_repo=remote,
                        repo_id=REPO, repo_type='dataset', commit_message=f'Add media tool {name}')
        url = api.get_dataset_file_url(remote, 'ee2x-mod-updates', 'wanglili157')
        started = time.monotonic()
        downloaded = public / name
        for attempt in range(6):
            request = Request(url + f'&download_nonce={time.time_ns()}', headers={
                'User-Agent': 'EE2X-Release-Verification/1.0', 'Cache-Control': 'no-cache'})
            try:
                with urlopen(request, timeout=120) as response, downloaded.open('wb') as target:
                    for block in iter(lambda: response.read(1024 * 1024), b''):
                        target.write(block)
                break
            except HTTPError as error:
                if error.code != 404 or attempt == 5:
                    raise
                time.sleep((attempt + 1) * 2)
        elapsed = time.monotonic() - started
        if downloaded.stat().st_size != size or sha(downloaded) != expected:
            raise RuntimeError(f'{name} 公开完整下载校验失败')
        result = dict(name=name, remotePath=remote, url=url, bytes=size, sha256=expected,
                      publicVerified=True, seconds=round(elapsed, 3))
        results.append(result)
        print(json.dumps(result, ensure_ascii=False), flush=True)
    # 保留原版许可、构建说明及对应FFmpeg源码；不修改厂商二进制或许可。
    root = Path(__file__).resolve().parent.parent
    documents = [
        (directory / 'extracted/LICENSE', 'media-tools/ffmpeg/9.0.2/LICENSE'),
        (directory / 'extracted/README.txt', 'media-tools/ffmpeg/9.0.2/README.txt'),
        (root / 'src-tauri/resources/media-tools/licenses/RAD-Video-Tools-EULA.txt', 'media-tools/rad/1754fb784de787fb9/EULA.txt'),
    ]
    for local, remote in documents:
        api.upload_file(path_or_fileobj=local, path_in_repo=remote, repo_id=REPO, repo_type='dataset',
                        commit_message='Preserve media tool licenses and build information')
    manifest = directory / 'tools-public-verification.json'
    manifest.write_text(json.dumps({'passed': True, 'files': results, 'runtimeBytes': 36531990},
                                   ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    api.upload_file(path_or_fileobj=manifest, path_in_repo='media-tools/20261025-manifest.json',
                    repo_id=REPO, repo_type='dataset', commit_message='Record verified media tool mirrors')


if __name__ == '__main__':
    main()
