"""读取 EE2X 单人存档，按领土核对独立木材树。只读，同时检查原生森林坐标和独立补树。"""
import argparse
import csv
import struct
from collections import Counter
from pathlib import Path


def inspect(path):
    data = path.read_bytes()

    def uint(i):
        return struct.unpack_from("<I", data, i)[0]

    def children(i, tag):
        end = uint(i + 4)
        j = uint(i + 16)
        while j != 0xffffffff:
            if not i < j < end or not j + 20 <= uint(j + 4) <= end:
                raise ValueError("无效的存档块")
            if data[j:j+4] == tag:
                yield j
            nxt = uint(j + 12)
            if nxt <= j:
                raise ValueError("存档块顺序错误")
            j = nxt

    if not data.startswith(b"LChunkFile") or data[38:42] != b"Wrld":
        raise ValueError("仅支持 EE2X LChunkFile 单人存档")
    terrain, territory = children(38, b"Terr")
    width, height = (uint(terrain + k) - 1 for k in (20, 24))
    if not (0 < width <= 800 and 0 < height <= 800):
        raise ValueError("地图尺寸不支持")
    grid = struct.unpack_from(f"<{width * height}i", data, territory + 26)
    tiles = Counter(grid)
    tiles.pop(-1, None)
    if len(tiles) != uint(territory + 21):
        raise ValueError("领土数量与网格不一致")
    trees, wood, cities = Counter(), Counter(), Counter()
    world, = children(38, b"Wrld")
    for j in children(world, b"Unit"):
        size = struct.unpack_from("<H", data, j + 44)[0]
        name = data[j+46:j+46+size]
        if name not in (b"TerritoryOak", b"TerritoryPalm", b"TerritoryFir", b"CityCenter"):
            continue
        x, y = struct.unpack_from("<ff", data, j + 24)
        if not (0 <= x < width and 0 <= y < height):
            continue
        tid = grid[int(y) * width + int(x)]
        if tid not in tiles:
            continue
        if name == b"CityCenter":
            cities[tid] += 1
            continue
        for ability in children(j, b"UAbD"):
            if uint(ability + 4) - ability == 29:
                amount = struct.unpack_from("<f", data, ability + 24)[0]
                if 0 < amount <= 5000:
                    trees[tid] += 1
                    wood[tid] += amount
                    break
    # UtFt stores two unsigned 16-bit coordinates in units of 1/128 tile.
    # Do not count points on the territory edge or outside assigned land.
    native = Counter()
    forest, = children(world, b"UtFt")
    if (uint(forest + 20), uint(forest + 24)) != (width, height):
        raise ValueError("原生林与地图尺寸不符")
    pos = forest + 32
    for _ in range(uint(forest + 28)):
        fx, fy, size = struct.unpack_from("<HHH", data, pos)
        x, y = fx // 128, fy // 128
        name = data[pos+6:pos+6+size].upper()
        pos += 9 + size
        if not name.startswith((b"TRE_", b"TREE_")) or not (0 < x < width-1 and 0 < y < height-1):
            continue
        cell = y * width + x
        tid = grid[cell]
        if tid in tiles and all(grid[cell + delta] == tid for delta in (-1, 1, -width, width)):
            native[tid] += 1
    if pos != uint(forest + 4):
        raise ValueError("原生林记录长度异常")
    without_extra = tiles.keys() - trees.keys()
    print(
        f"{path.name} {width}×{height} 领土 {len(tiles)}，市中心领土 {len(cities)}，"
        f"独立木材树 {sum(trees.values())}，覆盖 {len(trees)} 块。"
        f"仅原生树 {sorted(without_extra & native.keys())}，缺树 {sorted(without_extra - native.keys())}"
    )
    return [(k, tiles[k], cities[k], trees[k], int(wood[k]), native[k]) for k in sorted(tiles)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("save", type=Path)
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args()
    if args.csv and args.csv.exists() and args.csv.samefile(args.save):
        parser.error("导出路径不能覆盖存档")
    rows = inspect(args.save)
    if args.csv:
        with args.csv.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["领土ID", "格数", "市中心", "补树数量", "补树剩余木材", "内陆原生树"])
            writer.writerows(rows)
    if not rows or any(not (row[3] or row[5]) for row in rows):
        raise SystemExit(1)
