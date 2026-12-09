"""为已核验的 UP1.6 和 UP1.7 EE2X 构建启用 LAN 直入。"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import struct
import zlib
from pathlib import Path


WORKSPACE = Path(__file__).resolve().parents[2]
BACKUP = WORKSPACE / "backup" / "v022" / "局域网免确认"
GAME_ROOTS = (
    Path("Empire Earth II"),
    Path("EE2X远航版独立项目") / "staging" / "game",
)
VARIANTS = (
    "DisabledUP15UnitsDX9",
    "EnabledUP15UnitsDX9",
    "DisabledUP15Units",
    "EnabledUP15Units",
)
ORIGINAL_HASHES = {
    "DisabledUP15UnitsDX9": "7806d0821db6d29a37f881d24199ab5880438226964da5208d18fb20bbf315d9",
    "EnabledUP15UnitsDX9": "7806d0821db6d29a37f881d24199ab5880438226964da5208d18fb20bbf315d9",
    "DisabledUP15Units": "3f0f44d9032769afe7731285d20279ce02b5e52ce700c9d74c9098622178fce2",
    "EnabledUP15Units": "3f0f44d9032769afe7731285d20279ce02b5e52ce700c9d74c9098622178fce2",
    "EE2XExeSourcePart1c": "2ffebc153518efc7275ae270ddf8c5ab339a64f91ab6a712770656aa664b85cc",
}
CHECKSUM_HASHES = {
    "Checksums-data": "046acde903c74acd29baaa40173b589107be79d1989dafef7c56b8a8e3488a11",
    "Checksums-data-LargeAddressAware": "68ddc43ca57192384ce69391ba38b1a0f12c92a6e511419dba8e69f56826ef58",
}
CRC_DELTA = 0x14E3A8B4
ORIGINAL_ENTRY = bytes.fromhex("83 7c 24 04 06")
ENTRY_VA = 0x5862A0
CAVE_VA = 0x96D7D0
ENTRY_OFFSET = 0x1862A0
CAVE_OFFSET = 0x56D7D0
SOURCE_DELTA = 0xDD
UP17_BRANCH_VA = 0x021519DE
UP17_ACCEPTED_VA = 0x02151AED
UP17_ORIGINAL_JUMP = bytes.fromhex("e9 25 00 00 00")
UP17_ACCEPTED_PATH = bytes.fromhex("6a 00 6a 00 6a 00 e9 c0 47 43 fe")
UP17_TARGETS = {
    Path("EnabledUP15Units/EE2X.exe"): (
        0x1CBA9DE, "3fa1737597691ddd56e3aaeabf312260b09f94102a8763676f5caa907dbe6310"
    ),
    Path("DisabledUP15Units/EE2X.exe"): (
        0x1CBA9DE, "4924cd3bd37076b0467d25139b40fbc610e17b51fce1d2de601a28e74e762499"
    ),
    Path("EXEGeneratorData/EE2XExeUP17Part2"): (
        0x9DE, "0c80ad7fa78069700a8621a32336cfd31208edf1ac143ac6e28df6b87bf2f91f"
    ),
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def targets() -> list[tuple[Path, str, bool]]:
    result = []
    for root in GAME_ROOTS:
        for variant in VARIANTS:
            result.append((root / "Unofficial Patch Files" / variant / "EE2X.exe", variant, False))
        result.append(
            (
                root / "Unofficial Patch Files" / "EXEGeneratorData" / "EE2XExeSourcePart1c",
                "EE2XExeSourcePart1c",
                True,
            )
        )
    return result


def checksum_targets() -> list[tuple[Path, str]]:
    return [
        (root / "Unofficial Patch Files" / name, name)
        for root in GAME_ROOTS
        for name in CHECKSUM_HASHES
    ]


def relative_jump(origin: int, destination: int) -> bytes:
    return b"\xe9" + struct.pack("<i", destination - (origin + 5))


def build_stub() -> bytes:
    code = bytearray()

    def conditional_jump(destination: int) -> None:
        origin = CAVE_VA + len(code)
        code.extend(b"\x0f\x85")  # jne rel32
        code.extend(struct.pack("<i", destination - (origin + 6)))

    # 完整复现原入口分派，仅 LAN 按钮走无弹窗路径。
    code.extend(b"\x83\x7c\x24\x04\x06")  # cmp [esp+4], 6
    conditional_jump(0x586302)
    code.extend(b"\x8b\x44\x24\x08\x8b\x51\x2c\x3b\xc2")
    conditional_jump(0x5862CE)
    # UP1.6 原确认成功路径会压入三个零参数；缺少它们会导致崩溃。
    code.extend(b"\x6a\x00" * 3)
    code.extend(relative_jump(CAVE_VA + len(code), 0x5862B8))
    assert len(code) == 37
    return bytes(code)


STUB = build_stub()
ENTRY_PATCH = relative_jump(ENTRY_VA, CAVE_VA)

# 8.62.4引入UP1.7；两个运行变体与新的完整PE生成源必须一起修复。
# DX9和UP1.6的旧CRC表沿用8.59.9，不可对已修补的表再次异或。
UP17_HASHES = {
    "Unofficial Patch Files/DisabledUP15Units/EE2X.exe": "4924cd3bd37076b0467d25139b40fbc610e17b51fce1d2de601a28e74e762499",
    "Unofficial Patch Files/EnabledUP15Units/EE2X.exe": "3fa1737597691ddd56e3aaeabf312260b09f94102a8763676f5caa907dbe6310",
    "Unofficial Patch Files/EXEGeneratorData/EE2XExeUP17Part1": "e62286230c1a4e2fb33352a873365fe456578cda5b6eac67a72a22992cb892c7",
}


def prepare_up17(source_root: Path, output_root: Path) -> None:
    """只生成独立候选，不覆盖游戏；不匹配正式8.62.4原件时拒绝修补。"""
    if output_root.exists():
        raise ValueError("候选目录已存在，拒绝覆盖")
    prepared = []
    for relative, expected in UP17_HASHES.items():
        data = (source_root / relative).read_bytes()
        if sha256(data) != expected:
            raise ValueError(f"UP1.7原件版本不匹配，未生成补丁：{relative}")
        # UP17Part1自身含完整PE头，不使用UP1.6 SourcePart1c的0xDD偏移修正。
        patched = patched_data(data, False)
        allowed = set(range(ENTRY_OFFSET, ENTRY_OFFSET + 5)) | set(range(CAVE_OFFSET, CAVE_OFFSET + len(STUB)))
        for start, end in ((0, ENTRY_OFFSET), (ENTRY_OFFSET + 5, CAVE_OFFSET), (CAVE_OFFSET + len(STUB), len(data))):
            if data[start:end] != patched[start:end]:
                raise ValueError("补丁修改超出已核验的LAN入口与代码空洞")
        differences = [i for i in allowed if data[i] != patched[i]]
        if len(data) != len(patched) or not differences:
            raise ValueError("补丁大小或差异无效")
        prepared.append((relative, data, patched, differences))
    report = {"purpose": "UP1.7 LAN入口免重复勾选", "baseGameVersion": "8.62.4",
              "entryVA": hex(ENTRY_VA), "caveVA": hex(CAVE_VA), "files": {}}
    for relative, original, patched, differences in prepared:
        target = output_root / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(patched)
        if sha256(target.read_bytes()) != sha256(patched):
            raise IOError(f"UP1.7候选写入校验失败：{relative}")
        report["files"][relative] = {"before": sha256(original), "after": sha256(patched),
                                    "size": len(patched), "changedByteCount": len(differences),
                                    "crc32Before": f"{zlib.crc32(original):08x}",
                                    "crc32After": f"{zlib.crc32(patched):08x}"}
    (output_root / "lan-no-confirm-verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("已生成UP1.7的两个运行变体及生成源候选；未修改游戏安装或UP1.6 CRC表")


def offsets(source: bool) -> tuple[int, int]:
    delta = SOURCE_DELTA if source else 0
    return ENTRY_OFFSET - delta, CAVE_OFFSET - delta


def patched_data(data: bytes, source: bool) -> bytes:
    entry, cave = offsets(source)
    if data[entry : entry + 5] != ORIGINAL_ENTRY:
        raise ValueError("入口原始指令不匹配")
    if data[cave : cave + 48] != b"\xcc" * 48:
        raise ValueError("代码空洞不匹配")
    result = bytearray(data)
    result[cave : cave + len(STUB)] = STUB
    result[entry : entry + 5] = ENTRY_PATCH
    return bytes(result)


def patched_checksums(data: bytes) -> bytes:
    count = 0

    def replace(match: re.Match[bytes]) -> bytes:
        nonlocal count
        count += 1
        new_crc = int(match.group(2), 16) ^ CRC_DELTA
        return match.group(1) + f"{new_crc:x}".encode("ascii") + match.group(3)

    result = re.sub(
        rb"(\[EE2XScreenResGroup\d{2}\]\[HEX\]NOTNEEDED\[/HEX\]\[CRC\])([0-9a-f]+)(\[/CRC\])",
        replace,
        data,
    )
    if count != 21:
        raise ValueError(f"预期 21 个 EE2X 分辨率校验值，实际 {count} 个")
    return result


def replace_file(path: Path, data: bytes, stat_source: Path) -> None:
    temp = path.with_name(path.name + ".lanpatch.tmp")
    try:
        temp.write_bytes(data)
        shutil.copystat(stat_source, temp)
        os.replace(temp, path)
    finally:
        if temp.exists():
            temp.unlink()


def apply() -> None:
    prepared = []
    for relative, variant, source in targets():
        path = WORKSPACE / relative
        data = path.read_bytes()
        if sha256(data) != ORIGINAL_HASHES[variant]:
            raise ValueError(f"版本哈希不匹配，未修改任何文件：{path}")
        prepared.append((relative, path, data, patched_data(data, source)))
    for relative, name in checksum_targets():
        path = WORKSPACE / relative
        data = path.read_bytes()
        if sha256(data) != CHECKSUM_HASHES[name]:
            raise ValueError(f"校验表版本不匹配，未修改任何文件：{path}")
        prepared.append((relative, path, data, patched_checksums(data)))

    for relative, path, data, _ in prepared:
        saved = BACKUP / relative
        saved.parent.mkdir(parents=True, exist_ok=True)
        if saved.exists():
            if sha256(saved.read_bytes()) != sha256(data):
                raise ValueError(f"既有备份与原件不同：{saved}")
        else:
            shutil.copy2(path, saved)
        if sha256(saved.read_bytes()) != sha256(data):
            raise IOError(f"备份校验失败：{saved}")

    changed = []
    try:
        for relative, path, _, new_data in prepared:
            replace_file(path, new_data, BACKUP / relative)
            changed.append((relative, path))
            if sha256(path.read_bytes()) != sha256(new_data):
                raise IOError(f"写入后校验失败：{path}")
    except Exception:
        for relative, path in changed:
            original = BACKUP / relative
            replace_file(path, original.read_bytes(), original)
        raise

    manifest = {
        "purpose": "UP1.6 LAN 入口免重复勾选",
        "entry_va": hex(ENTRY_VA),
        "cave_va": hex(CAVE_VA),
        "entry_patch": ENTRY_PATCH.hex(),
        "stub": STUB.hex(),
        "files": {
            str(relative): {"before": sha256(data), "after": sha256(new_data)}
            for relative, _, data, new_data in prepared
        },
    }
    (BACKUP / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已修补 {len(prepared)} 个文件；原件备份：{BACKUP}")


def verify() -> None:
    for relative, variant, source in targets():
        path = WORKSPACE / relative
        original = BACKUP / relative
        if not original.exists() or sha256(original.read_bytes()) != ORIGINAL_HASHES[variant]:
            raise ValueError(f"缺少有效原件备份：{original}")
        expected = patched_data(original.read_bytes(), source)
        if sha256(path.read_bytes()) != sha256(expected):
            raise ValueError(f"修补校验失败：{path}")
    for relative, name in checksum_targets():
        path = WORKSPACE / relative
        original = BACKUP / relative
        if not original.exists() or sha256(original.read_bytes()) != CHECKSUM_HASHES[name]:
            raise ValueError(f"缺少有效校验表备份：{original}")
        if sha256(path.read_bytes()) != sha256(patched_checksums(original.read_bytes())):
            raise ValueError(f"校验表修补失败：{path}")
    print("14 个目标文件的 LAN 跳转和 CRC32 校验均已核验")


def restore() -> None:
    verify()
    for relative in [item[0] for item in targets()] + [item[0] for item in checksum_targets()]:
        path = WORKSPACE / relative
        original = BACKUP / relative
        replace_file(path, original.read_bytes(), original)
    print("已从 backup/v022 恢复原文件")


def patch_up17(data: bytes, branch: int) -> bytes:
    accepted = branch + UP17_ACCEPTED_VA - UP17_BRANCH_VA
    if data[branch : branch + 5] != UP17_ORIGINAL_JUMP:
        raise ValueError("UP1.7 弹窗跳转与已核验版本不符")
    if data[accepted : accepted + len(UP17_ACCEPTED_PATH)] != UP17_ACCEPTED_PATH:
        raise ValueError("UP1.7 局域网确认成功路径与已核验版本不符")
    jump = relative_jump(UP17_BRANCH_VA, UP17_ACCEPTED_VA)
    return data[:branch] + jump + data[branch + len(jump) :]


def handle_up17(action: str, game_root: Path, backup_root: Path) -> None:
    patch_root = game_root / "Unofficial Patch Files"
    if backup_root.resolve() == patch_root.resolve():
        raise ValueError("UP1.7 原件备份目录必须与目标目录分开")
    prepared = []
    for relative, (branch, expected_hash) in UP17_TARGETS.items():
        target = patch_root / relative
        saved = backup_root / relative
        current = target.read_bytes()
        original = current if action == "apply" and not saved.exists() else saved.read_bytes()
        if sha256(original) != expected_hash:
            raise ValueError(f"UP1.7 原文件哈希不匹配：{target}")
        patched = patch_up17(original, branch)
        if current != original and current != patched:
            raise ValueError(f"UP1.7 现有文件与核验版本不符：{target}")
        if action == "verify" and current != patched:
            raise ValueError(f"UP1.7 局域网修补未生效：{target}")
        desired = original if action == "restore" else patched
        prepared.append((target, saved, original, current, desired))

    if action == "apply":
        for target, saved, original, _, _ in prepared:
            if not saved.exists():
                saved.parent.mkdir(parents=True, exist_ok=True)
                with saved.open("xb") as backup_file:
                    backup_file.write(original)
                shutil.copystat(target, saved)
            if saved.read_bytes() != original:
                raise IOError(f"UP1.7 原件备份校验失败：{saved}")

    changed = []
    try:
        for target, saved, _, current, desired in prepared:
            if current == desired:
                continue
            if target.read_bytes() != current:
                raise IOError(f"UP1.7 文件在修补前已发生变化：{target}")
            replace_file(target, desired, saved)
            changed.append((target, saved, current))
            if target.read_bytes() != desired:
                raise IOError(f"UP1.7 写入后校验失败：{target}")
    except Exception:
        for target, saved, current in reversed(changed):
            replace_file(target, current, saved)
        raise

    status = {"apply": "已应用", "verify": "已验证", "restore": "已恢复原件"}[action]
    print(f"UP1.7 局域网免确认，{len(prepared)} 个文件{status}。备份目录：{backup_root}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("apply", "verify", "restore", "prepare-up17"))
    parser.add_argument("--up17-game-root", type=Path, help="UP1.7 游戏安装目录")
    parser.add_argument("--backup-dir", type=Path, help="UP1.7 原件备份目录")
    parser.add_argument("--source-root", type=Path)
    parser.add_argument("--output-root", type=Path)
    args = parser.parse_args()
    if args.action == "prepare-up17":
        if not args.source_root or not args.output_root:
            parser.error("prepare-up17需要--source-root和--output-root")
        if args.up17_game_root or args.backup_dir:
            parser.error("prepare-up17使用--source-root和--output-root")
        prepare_up17(args.source_root, args.output_root)
    else:
        if (args.up17_game_root is None) != (args.backup_dir is None):
            parser.error("--up17-game-root 和 --backup-dir 需同时指定")
        if args.up17_game_root is None:
            {"apply": apply, "verify": verify, "restore": restore}[args.action]()
        else:
            handle_up17(args.action, args.up17_game_root, args.backup_dir)
