"""Publish a signed launcher updater package to the public ModelScope dataset."""

import argparse
import base64
import hashlib
import json
import re
import zipfile
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import minisign
from urllib.parse import urlencode
from modelscope_hub import HubApi


ROOT = Path(__file__).resolve().parent.parent
REPO_ID = "wanglili157/ee2x-mod-updates"


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_signature(package, signature, config):
    encoded = config["plugins"]["updater"]["pubkey"]
    public_key_text = base64.b64decode(encoded).decode("utf-8")
    key_line = public_key_text.splitlines()[1]
    public_key = minisign.PublicKey.from_base64(key_line)
    public_key.verify_file(package, minisign.Signature.from_file(signature))


def download_and_hash(url, target):
    separator = "&" if "?" in url else "?"
    request = Request(url + separator + f"verify_nonce={time.time_ns()}", headers={"User-Agent": "EE2X-Release-Verification/1.0", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=60) as response, target.open("wb") as output:
        if response.status != 200:
            raise RuntimeError(f"公开下载返回 HTTP {response.status}")
        for chunk in iter(lambda: response.read(1024 * 1024), b""):
            output.write(chunk)
    return sha256_file(target)


def remote_file_exists(url):
    try:
        with urlopen(Request(url + f"&head_nonce={time.time_ns()}", method="HEAD", headers={"User-Agent": "EE2X-Release-Verification/1.0", "Cache-Control": "no-cache"}), timeout=30):
            return True
    except HTTPError as error:
        if error.code == 404:
            return False
        raise


def wait_for_download(url, target):
    for attempt in range(1, 13):
        try:
            return download_and_hash(url, target)
        except HTTPError as error:
            if error.code != 404 or attempt == 12:
                raise
            time.sleep(min(attempt * 2, 10))
    raise RuntimeError("魔塔更新包未能公开读取")


def published_version(latest_url):
    try:
        with urlopen(Request(latest_url + f"&check_nonce={time.time_ns()}", headers={"User-Agent": "EE2X-Release-Verification/1.0", "Cache-Control": "no-cache"}), timeout=30) as response:
            current = json.load(response)
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    version = str(current.get("version", ""))
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise RuntimeError("远端 latest.json 版本号无效，停止发布")
    return version


def main():
    parser = argparse.ArgumentParser(description="发布启动器签名更新包到魔塔")
    parser.add_argument("--version")
    parser.add_argument("--notes", default="")
    parser.add_argument("--notes-file", type=Path)
    parser.add_argument("--bundle-dir", type=Path, default=ROOT / "src-tauri/target/release/bundle/nsis")
    parser.add_argument("--stage-only", action="store_true", help="仅上传并匿名核验当前版本资源，不切换latest")
    args = parser.parse_args()

    package_info = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    version = args.version or package_info["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise RuntimeError(f"版本号无效: {version}")
    if version != package_info["version"]:
        raise RuntimeError("发布版本必须与当前启动器源码版本一致")
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    if config["version"] != version:
        raise RuntimeError("Tauri 配置版本与 package.json 不一致")

    stem = f"{config['productName']}_{version}_x64-setup.nsis.zip"
    package = args.bundle_dir / stem
    signature = args.bundle_dir / f"{stem}.sig"
    installer = args.bundle_dir / f"{config['productName']}_{version}_x64-setup.exe"
    if not package.is_file() or not signature.is_file() or not installer.is_file():
        raise RuntimeError(f"缺少当前版本的签名更新包: {package}")
    with zipfile.ZipFile(package) as archive:
        entries = archive.infolist()
        if len(entries) != 1 or entries[0].filename != installer.name or entries[0].compress_type != zipfile.ZIP_STORED:
            raise RuntimeError("更新 ZIP 必须仅包含同版安装器，且使用 Stored 格式以兼容旧客户端")
        if hashlib.sha256(archive.read(entries[0])).hexdigest() != sha256_file(installer):
            raise RuntimeError("更新 ZIP 内的安装器与发布安装器不一致")
    verify_signature(package, signature, config)
    digest = sha256_file(package)
    notes = args.notes_file.read_text(encoding="utf-8").strip() if args.notes_file else args.notes.strip()

    token = (ROOT.parent / "doc/魔塔凭据.txt").read_text(encoding="utf-8-sig").strip()
    api = HubApi(token=token)
    if not api.repo_exists(REPO_ID, repo_type="dataset"):
        raise RuntimeError(f"魔塔仓库不存在: {REPO_ID}")
    def dataset_url(path):
        return f"https://www.modelscope.cn/api/v1/datasets/{REPO_ID}/repo?" + urlencode(
            dict(Source="SDK", Revision="master", FilePath=path, View="False")
        )
    remote_package = f"releases/{version}/updater.nsis.zip"
    package_url = dataset_url(remote_package)
    latest_url = dataset_url("latest.json")
    current_version = published_version(latest_url)
    if current_version and tuple(map(int, version.split("."))) <= tuple(map(int, current_version.split("."))):
        raise RuntimeError(f"发布版本 {version} 必须高于远端版本 {current_version}")

    # 同时提供旧客户端手动覆盖升级入口，全部资源核验后才允许切换latest。
    installer_url = dataset_url(f"releases/{version}/{installer.name}")
    if not remote_file_exists(installer_url):
        api.upload_file(path_or_fileobj=installer, path_in_repo=f"releases/{version}/{installer.name}",
                        repo_id=REPO_ID, repo_type="dataset", commit_message=f"Stage launcher installer {version}")
    with tempfile.TemporaryDirectory() as temporary:
        if wait_for_download(installer_url, Path(temporary) / installer.name) != sha256_file(installer):
            raise RuntimeError("魔搭公开安装器与本地产物哈希不一致，未切换latest")

    if remote_file_exists(package_url):
        print(f"复用已上传的 {version} 更新包，核对公开文件哈希", flush=True)
    else:
        print(f"上传 {version} 更新包 ({package.stat().st_size} bytes, SHA256 {digest})", flush=True)
        api.upload_file(
            path_or_fileobj=package,
            path_in_repo=remote_package,
            repo_id=REPO_ID,
            repo_type="dataset",
            commit_message=f"Publish launcher updater {version}",
        )
    with tempfile.TemporaryDirectory() as temporary:
        downloaded = Path(temporary) / "updater.nsis.zip"
        remote_digest = wait_for_download(package_url, downloaded)
        if remote_digest != digest:
            raise RuntimeError(f"魔塔下载校验失败: {remote_digest} != {digest}")
        verify_signature(downloaded, signature, config)

    if args.stage_only:
        print(json.dumps({"staged": True, "version": version, "latestUnchanged": published_version(latest_url) == current_version,
                          "installerUrl": installer_url, "updaterUrl": package_url, "sha256": digest}, ensure_ascii=False))
        return

    signature_text = signature.read_text(encoding="utf-8").strip()
    latest = {
        "version": version,
        "notes": notes,
        "pub_date": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "url": package_url,
        "signature": base64.b64encode(signature_text.encode("utf-8")).decode("ascii"),
        "sha256": digest,
        "size": package.stat().st_size,
        "installer": {"url": installer_url, "sha256": sha256_file(installer), "size": installer.stat().st_size},
    }
    with tempfile.TemporaryDirectory() as temporary:
        latest_path = Path(temporary) / "latest.json"
        latest_path.write_text(json.dumps(latest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        if published_version(latest_url) != current_version:
            raise RuntimeError("发布期间远端 latest.json 版本已变化，停止切换更新索引，请重新核对。")
        api.upload_file(
            path_or_fileobj=latest_path,
            path_in_repo="latest.json",
            repo_id=REPO_ID,
            repo_type="dataset",
            commit_message=f"Set latest launcher updater to {version}",
        )
    for attempt in range(1, 7):
        with urlopen(Request(latest_url + f"&read_nonce={time.time_ns()}", headers={"User-Agent": "EE2X-Release-Verification/1.0", "Cache-Control": "no-cache"}), timeout=30) as response:
            published = json.load(response)
        if published.get("version") == version and published.get("sha256") == digest:
            break
        if attempt == 6:
            raise RuntimeError("latest.json 发布后内容与当前版本不一致")
        time.sleep(attempt * 2)
    print(f"已发布并验证: {latest_url}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # 避免把 SDK 临时上传地址或认证信息打印到构建日志。
        print("发布失败", type(exc).__name__, getattr(getattr(exc, "response", None), "status_code", ""))
        raise SystemExit(1)
