"""兼容旧的仓库启动快捷方式。全局大地块由游戏配置控制。"""
from pathlib import Path
import subprocess


def start(root):
    root = root.resolve()
    subprocess.Popen([str(root / "EE2X.exe")], cwd=root)


if __name__ == "__main__":
    start(Path(__file__).resolve().parents[1] / "Empire Earth II")
