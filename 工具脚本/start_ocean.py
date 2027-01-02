"""为本次远洋对局设置领土格数，游戏初始化后原样还原玩家配置。"""
from pathlib import Path
import subprocess
import time


def start(root):
    root = root.resolve()
    cfg = root / "config_EE2X.cfg"
    exe = root / "EE2X.exe"
    if not exe.is_file():
        raise FileNotFoundError(exe)
    saved = cfg.with_suffix(".cfg.ocean-original")
    setting = b"\r\ns_TerritoryTilesPerTerritory=2000\r\n"
    if saved.exists():
        raise RuntimeError(f"已有远洋启动任务或未恢复的配置，请先核对 {saved}")
    original = cfg.read_bytes()
    if b"s_territorytilesperterritory" in original.lower():
        raise RuntimeError("自定义配置已有领土设置，未覆盖。")
    with saved.open("xb") as out:
        out.write(original)
    try:
        with cfg.open("ab") as out:
            out.write(setting)
        subprocess.Popen([str(exe)], cwd=root)
        print("远洋模式已启动。请选 6 或 7 档和对应地形。配置恢复前请勿关闭本窗口。", flush=True)
        time.sleep(45)
    finally:
        data = cfg.read_bytes()
        if data == original + setting:
            with cfg.open("r+b") as out:
                out.truncate(len(original))
            saved.unlink()
        elif data.endswith(setting):
            cfg.write_bytes(data[:-len(setting)])
            saved.unlink()
        else:
            raise RuntimeError(f"配置已被外部修改，已保留备份 {saved}")


if __name__ == "__main__":
    start(Path(__file__).resolve().parents[1] / "Empire Earth II")
