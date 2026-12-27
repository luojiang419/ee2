"""从同仓库已验证工坊协议构建只接收的引擎，并记录源码/产物哈希。"""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / "更新器" / "魔塔更新包工坊" / "engine"
OUTPUT = ROOT / "src-tauri/resources/game-update"
BUILD = ROOT / "output/game-update-engine-build"
OUTPUT.mkdir(parents=True, exist_ok=True)
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
source = {p.name: digest(p) for p in SOURCE.glob("*.py")}
record_path = OUTPUT / "build-record.json"
binary = OUTPUT / "game-update-engine.exe"
if record_path.is_file() and binary.is_file():
    previous = json.loads(record_path.read_text(encoding="utf-8"))
    if previous.get("source") == source and previous.get("engineSha256") == digest(binary):
        print("内置接收引擎源码和产物哈希均未变化，复用已验证EXE。")
        sys.exit(0)
subprocess.run([
    sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile", "--console",
    "--name", "game-update-engine", "--paths", str(SOURCE),
    "--workpath", str(BUILD / "work"), "--specpath", str(BUILD / "spec"),
    "--distpath", str(OUTPUT), str(SOURCE / "launcher_worker.py"),
], check=True)
record = {"source": source,
          "engineSha256": digest(OUTPUT / "game-update-engine.exe"), "receiverOnly": True}
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(record))
