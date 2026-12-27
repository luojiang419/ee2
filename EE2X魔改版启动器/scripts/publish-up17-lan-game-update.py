"""将已核验的UP1.7 LAN免勾选运行变体和生成源发布为独立游戏增量。"""

import argparse
import importlib.util
import logging
from pathlib import Path


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ROOT = Path(__file__).resolve().parent.parent
updates = load("game_overlay", ROOT / "scripts/publish-startup-screen-game-update.py")
patch = load("lan_patch", ROOT.parents[1] / "04-更新包工具/lan_no_confirm_patch.py")
NOTES = "修复UP1.7局域网入口：无需重复勾选确认，LAN直接进入原菜单；同步两个运行变体和分辨率/单位切换生成源，保留联网入口、DX9免确认、启动动画、配置及存档。"


def verify_patched(runtime):
    for name, expected in patch.UP17_HASHES.items():
        data = (runtime / name).read_bytes()
        if data[patch.ENTRY_OFFSET:patch.ENTRY_OFFSET + 5] != patch.ENTRY_PATCH or data[patch.CAVE_OFFSET:patch.CAVE_OFFSET + len(patch.STUB)] != patch.STUB:
            raise ValueError("UP1.7补丁入口或代码空洞不匹配")
        original = bytearray(data)
        original[patch.ENTRY_OFFSET:patch.ENTRY_OFFSET + 5] = patch.ORIGINAL_ENTRY
        original[patch.CAVE_OFFSET:patch.CAVE_OFFSET + len(patch.STUB)] = b"\xcc" * len(patch.STUB)
        if patch.sha256(original) != expected:
            raise ValueError("补丁之外的字节与正式UP1.7原件不一致")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "stage", "activate"))
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--runtime", type=Path)
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)
    try:
        if args.command == "prepare":
            if not args.runtime:
                parser.error("prepare需要--runtime")
            verify_patched(args.runtime)
            updates.prepare(args.runtime, args.output, files=tuple(patch.UP17_HASHES), notes=NOTES, prefix="", check_pid=False)
        else:
            updates.publish(args.output, args.command == "activate")
    except Exception as error:
        print(f"UP1.7 LAN游戏更新失败（{type(error).__name__}）")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
