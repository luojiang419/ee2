"""仅上传魔改整包。公网核验成功后生成编译常量，不修改增量更新索引。"""
import argparse
import json
import time
import zipfile
from urllib.parse import urlencode
import requests
from pack import APP, OUTPUT, ROOT, sha, check_version, CONFIG, dx9_defaults, check_dx9_files

REPO = "wanglili157/ee2x-mod-updates"
API = "https://www.modelscope.cn/api/v1/datasets/" + REPO + "/repo"


def remote_info(key):
    result = requests.get(API + "/tree", params=dict(Revision="master", Root="online",
                          Recursive="false", PageNumber=1, PageSize=100, nonce=time.time_ns()), timeout=30)
    result.raise_for_status()
    return next((x for x in result.json()["Data"]["Files"] if x["Path"] == key), None)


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


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # SDK 异常可能带临时授权链接，不在构建日志中打印请求内容。
        print("发布失败", type(exc).__name__, getattr(getattr(exc,"response",None),"status_code",""))
        raise SystemExit(1)
