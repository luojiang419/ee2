"""从已发布的 ZIP64 生成内容一致的高压缩 7z，避免 Windows 拒绝超大 PE 文件。"""
import argparse
import json
import subprocess
import tempfile
import zipfile
from pathlib import Path

from pack import APP, OUTPUT, sha


def verify(seven, archive, original):
    listing = subprocess.check_output([seven, "l", "-slt", "-ba", "-sccUTF-8", archive]).decode("utf8")
    files = {}
    for item in listing.replace("\r", "").strip().split("\n\n"):
        fields = dict(line.split(" = ", 1) for line in item.splitlines() if " = " in line)
        if not fields or fields.get("Attributes", "").startswith("D"):
            continue
        key = fields["Path"].replace("\\", "/")
        if key in files:
            raise ValueError(key)
        files[key] = (int(fields["Size"]), int(fields["CRC"] or "0", 16))
    with zipfile.ZipFile(original) as source:
        expected = {f.filename: (f.file_size, f.CRC) for f in source.infolist() if not f.is_dir()}
    if files != expected:
        raise ValueError("7z 文件清单、长度或 CRC 与已验证整包不一致")
    print(len(files), "files verified")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    info = json.loads((OUTPUT / "payload.json").read_bytes())
    original = OUTPUT / info["file"]
    seven = APP / "src-tauri/resources/media-tools/7z.exe"
    dest = args.dest.resolve()
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        if sha(original) != info["sha256"]:
            raise ValueError("原始整包损坏")
        with tempfile.TemporaryDirectory(dir=dest.parent) as work:
            subprocess.run([seven, "x", "-y", "-bso0", original], cwd=work, check=True)
            archive = Path(work) / "full.7z"
            subprocess.run([seven, "a", "-t7z", "-mx=7", "-m0=LZMA2:d=64m:fb=64",
                            "-ms=2g", "-mqs=on", "-mmt=8", archive, "game", "launcher"],
                           cwd=work, check=True)
            archive.replace(dest)
    verify(seven, dest, original)
    subprocess.run([seven, "t", "-bso0", dest], check=True)


if __name__ == "__main__":
    main()
