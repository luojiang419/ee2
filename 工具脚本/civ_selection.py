from pathlib import Path
import sys
import argparse
import struct

ROOT = Path(__file__).resolve().parents[1] / "Empire Earth II/Unofficial Patch Files"
FILES = ("EnabledUP15Units/EE2X.exe", "DisabledUP15Units/EE2X.exe",
         "EXEGeneratorData/EE2XExeUP17Part1")
# German, English, American, Chinese, Japanese, French, Russian
IDS = (0, 1, 3, 5, 7, 16, 17)
MASK = b"\xb8" + struct.pack("<I", sum(1 << i for i in IDS))


def branch(op, src, dst):
    return bytes([op]) + struct.pack("<i", dst - src - 5)


# 仅适用 UP1.7.0.015。这里用文件偏移，两个调用点与目标在同一代码段。
# eCivs 以 EBX 遍历，BT 检查 ID。隐藏项直接返回，保留项沿用原添加函数。
# eCivsAndCustomCivs 以 ESI 遍历，保留排序调用，跳过隐藏项的添加步骤。
CHANGES = {
    0x4f8028: (bytes.fromhex("e853f3ffff"), branch(0xe8, 0x4f8028, 0x4f9fc1)),
    0x4f9fc1: (b"\x90"*15, MASK + bytes.fromhex("0fa3d8 73f5") + branch(0xe9, 0x4f9fcb, 0x4f7380)),
    0x4f9eea: (bytes.fromhex("8bcfe8df000000"), branch(0xe8, 0x4f9eea, 0x4f9e83) + bytes.fromhex("7340")),
    0x4f9e83: (b"\x90"*9, b"\x8b\xcf" + branch(0xe8, 0x4f9e85, 0x4f9fd0) + b"\xeb\x09"),
    0x4f9e95: (b"\x90"*9, MASK + bytes.fromhex("0fa3f0 c3")),
}


def transform(data, restore=False):
    for pos, signature in ((0x4f9fc0, "c3"), (0x4f9f31, "4683fe117eb3"),
                           (0x4f802d, "83c4104383fb117eed"), (0x4f7380, "5355568b742414")):
        if not data.startswith(bytes.fromhex(signature), pos):
            raise ValueError(f"不支持的游戏版本，偏移 {pos:#x}")
    out = bytearray(data)
    for pos, pair in CHANGES.items():
        old, new = pair[::-1] if restore else pair
        if len(old) != len(new) or not data.startswith(old, pos):
            raise ValueError(f"文明列表代码不匹配，偏移 {pos:#x}")
        out[pos:pos+len(old)] = new
    return bytes(out)


def main():
    parser = argparse.ArgumentParser(description="UP1.7 文明选择。请先关闭游戏并备份三个文件。")
    parser.add_argument("mode", choices=["apply", "restore", "check"])
    args = parser.parse_args()
    pending = {}
    for name in FILES:
        path = ROOT / name
        data = path.read_bytes()
        patched = data.startswith(CHANGES[0x4f8028][1], 0x4f8028)
        result = transform(data, patched)
        if transform(result, not patched) != data:
            raise ValueError(f"回退校验失败 {path}")
        print(name, "七文明" if patched else "原始列表")
        if args.mode == "check" and not patched:
            sys.exit("未应用七文明筛选")
        if (args.mode == "apply" and not patched) or (args.mode == "restore" and patched):
            pending[path] = result
    for path, data in pending.items():
        tmp = path.with_name(path.name + ".civ7.tmp")
        with tmp.open("xb") as stream:
            stream.write(data)
        tmp.replace(path)


if __name__ == "__main__":
    main()
