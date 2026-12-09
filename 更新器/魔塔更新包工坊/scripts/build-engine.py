"""生成无需用户安装Python的内置引擎。"""
from pathlib import Path
import subprocess
import sys
import shutil

ROOT = Path(__file__).resolve().parents[1]
resources = ROOT / "src-tauri/resources"
resources.mkdir(parents=True, exist_ok=True)
for name in ("API配置与使用说明.md", "api.example.json", "api-key.example.txt", "智能体API文档.md", "agent-api.openapi.json"):
    shutil.copy2(ROOT / "docs" / name, resources / name)
shutil.copy2(ROOT / "scripts/agent-api-client.py", resources / "agent-api-client.py")
subprocess.run([
    sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile", "--console",
    "--name", "studio-engine", "--paths", str(ROOT / "engine"),
    "--add-data", str(ROOT / "package.json") + ";.",
    "--workpath", str(ROOT / "engine/build"), "--distpath", str(ROOT / "src-tauri/resources"),
    "--specpath", str(ROOT / "engine/build-spec"), str(ROOT / "engine/worker.py"),
], cwd=ROOT, check=True)
