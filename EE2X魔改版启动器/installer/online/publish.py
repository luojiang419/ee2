"""上传并核验魔改整包，最后切换独立的在线安装签名索引。"""
import argparse
import json
import time
import zipfile
from urllib.parse import urlencode
import requests
from pack import APP, OUTPUT, ROOT, sha, check_version, CONFIG, dx9_defaults, check_dx9_files

import base64
import hashlib
import io
import re


REPO = "wanglili157/ee2x-mod-updates"
API = "https://www.modelscope.cn/api/v1/datasets/" + REPO + "/repo"


def remote_info(key):
    result = requests.get(API + "/tree", params=dict(Revision="master", Root="online",
                          Recursive="false", PageNumber=1, PageSize=100, nonce=time.time_ns()), timeout=30)
    result.raise_for_status()
    return next((x for x in result.json()["Data"]["Files"] if x["Path"] == key), None)


def signed_index(info, archive):
    import minisign
    with zipfile.ZipFile(archive) as outer:
        with zipfile.ZipFile(io.BytesIO(outer.read("game/zips_ee2x/EE2X_db.zip"))) as db:
            widgets = db.read("EE2X_db/Text/dbtext_fe_widgets.utf8").replace(b"\0", b"")
            game = re.search(rb"(?im)^tx_fe_main_version,[^\r\n]*?(\d+\.\d+\.\d+|3\.0)(?=\")", widgets)
            if not game:
                raise ValueError("无法读取游戏首页版本")
    doc = {key: info[key] for key in ("launcher", "file", "size", "expanded", "sha256")}
    doc.update(schema=1, game="3.0.0" if game[1] == b"3.0" else game[1].decode())
    if not all(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", doc[k]) for k in ("game", "launcher")):
        raise ValueError("无效版本号")
    message = "EE2X-Mod-online-v1\n{game}\n{launcher}\n{file}\n{size}\n{expanded}\n{sha256}\n".format(**doc).encode()
    raw = (APP.parent / "doc/.tauri/ee2x-updater.key").read_bytes().strip()
    sk = minisign.SecretKey.from_bytes(raw if raw.startswith(b"untrusted comment") else base64.b64decode(raw))
    if sk.is_encrypted():
        sk.decrypt("")
    signature = sk.sign(message, prehash=False)
    config = json.loads((APP / "src-tauri/tauri.conf.json").read_bytes())
    public = base64.b64decode(config["plugins"]["updater"]["pubkey"]).splitlines()[1]
    minisign.PublicKey.from_base64(public).verify(message, signature)
    packet = base64.b64decode(bytes(signature).splitlines()[1])
    if len(packet) != 74 or packet[:2] != b"Ed":
        raise ValueError("不支持的签名格式")
    doc["signature"] = base64.b64encode(packet[10:]).decode()
    return doc


def activate(info, archive):
    from modelscope_hub import HubApi
    doc = signed_index(info, archive)
    data = (json.dumps(doc, indent=2) + "\n").encode()
    path = OUTPUT / "latest.json"
    path.write_bytes(data)
    key = "online/latest.json"
    digest = hashlib.sha256(data).hexdigest()
    url = API + "?" + urlencode(dict(Source="SDK", Revision="master", FilePath=key, View="False"))
    previous = remote_info(key)
    if previous and previous["Sha256"] != digest:
        current = requests.get(url + "&download_nonce=" + str(time.time_ns()), timeout=30)
        current.raise_for_status()
        if hashlib.sha256(current.content).hexdigest() != previous["Sha256"]:
            raise RuntimeError("当前索引不一致，停止切换")
        old = current.json()
        for k in ("launcher", "game"):
            if tuple(map(int, old[k].split("."))) > tuple(map(int, doc[k].split("."))):
                raise ValueError("拒绝覆盖更高版本")
    if not previous or previous["Sha256"] != digest:
        token = (APP.parent / "doc/魔塔凭据.txt").read_text("utf-8-sig").strip()
        HubApi(token=token).upload_file(REPO, "dataset", path, key, commit_message="Activate verified online package " + doc["launcher"], disable_tqdm=True)
    for _ in range(12):
        r = requests.get(url + "&download_nonce=" + str(time.time_ns()), timeout=30)
        if r.status_code == 200 and r.content == data:
            print("在线安装索引已核验", doc["file"])
            return
        time.sleep(5)
    raise RuntimeError("在线索引公网回读失败")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--upload", action="store_true")
    args = parser.parse_args()
    info = json.loads((OUTPUT / "payload.json").read_bytes())
    check_version(info["launcher"])
    name = info["file"]
    if name != f"EE2X-Mod-{info['launcher']}-{info['sha256'][:16]}.zip" or "/" in name or "\\" in name:
        raise ValueError("整包名异常")
    archive = OUTPUT / name
    if archive.stat().st_size != info["size"] or sha(archive) != info["sha256"]:
        raise ValueError("本地整包校验失败")
    with zipfile.ZipFile(archive) as z:
        if len(z.infolist()) != info["files"] or z.testzip() is not None:
            raise ValueError("本地 ZIP 校验失败")
        check_dx9_files(z.namelist())
        config = z.read(CONFIG)
        if config != dx9_defaults(config) or z.read("game/Unofficial Patch Files/MinorVersion-data").strip() != b"MinorVersion=170015;":
            raise ValueError("整包未使用 UP1.7.0.15 和 DX9 默认设置")
        for key in ("game/EE2X.exe", "game/魔改版启动界面/启动地球帝国魔改版.exe",
                    "launcher/ee2x_mod_launcher.exe", "game/zips_ee2x/EE2X_db.zip"):
            z.getinfo(key)
    print("本地校验通过", name, flush=True)
    key = "online/" + name
    if args.upload and not remote_info(key):
        from modelscope_hub import HubApi
        token = (APP.parent / "doc/魔塔凭据.txt").read_text("utf-8-sig").strip()
        print("上传", REPO, key, flush=True)
        HubApi(token=token).upload_file(REPO, "dataset", archive, key,
            commit_message="Stage verified EE2X Mod online installer payload " + info["launcher"],
            disable_tqdm=True)
    url = API + "?" + urlencode(dict(Source="SDK", Revision="master", FilePath=key, View="False"))
    for attempt in range(12):
        remote = remote_info(key)
        if remote and remote["Size"] == info["size"] and remote["Sha256"] == info["sha256"]:
            with requests.get(url + "&download_nonce=" + str(time.time_ns()),
                              headers={"Range": f"bytes={info['size']-65536}-"}, stream=True, timeout=60) as r:
                if r.status_code == 206 and r.headers.get("Content-Range") == f"bytes {info['size']-65536}-{info['size']-1}/{info['size']}":
                    with archive.open("rb") as f:
                        f.seek(-65536, 2)
                        if f.read() == r.content:
                            break
        time.sleep(5)
    else:
        raise RuntimeError("公网 SHA-256、长度或续传校验未通过")
    constants = {"URL": url, "HASH": info["sha256"], "PACKAGE": name + ".part",
                 "SIZE": info["size"], "EXPANDED": info["expanded"]}
    text = "".join(f"pub const {k}: {'u64' if isinstance(v,int) else '&str'} = {json.dumps(v)};\n"
                   for k, v in constants.items())
    (ROOT / "src-tauri/src/release.rs").write_bytes(text.encode())
    print("公网核验通过", url, flush=True)
    if args.upload:
        activate(info, archive)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # SDK 异常可能带临时授权链接，不在构建日志中打印请求内容。
        print("发布失败", type(exc).__name__, getattr(getattr(exc,"response",None),"status_code",""))
        raise SystemExit(1)
