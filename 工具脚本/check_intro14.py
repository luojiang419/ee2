"""核验新增用法只在原提示末尾追加一行。"""
from pathlib import Path
from zipfile import ZipFile
import re

root = Path(__file__).resolve().parents[1]
key = "Text/dbtext_unittypetips.utf8"


def without_intro(data):
    return re.sub(rb'\\n' + "用法　".encode() + rb'[^"\\\r\n]{1,105}(?="""(?:\r?\n|$))', b'', data)


if __name__ == "__main__":
    with ZipFile(next((root/"backup").glob("*-291-*.zip"))) as old, \
         ZipFile(next((root/"backup").glob("*-290-*.zip"))) as prev, \
         ZipFile(next((root/"backup").glob("*-292-*.zip"))) as game:
        raw = game.read("EE2X_db/"+key)
        from check_navy14 import previous
        live_tips = (root/"game-metadata/EE2X_db"/key).read_bytes()
        assert raw == previous(key,live_tips)
        assert live_tips.count(r"\n用法　".encode()) == 271
        assert without_intro(raw) == old.read(key) == prev.read("EE2X_db/"+key)
        assert set(prev.namelist()) == set(game.namelist())
        assert [n for n in game.namelist() if prev.read(n) != game.read(n)] == ["EE2X_db/"+key]
        rows = [x.split(",")[0] for x in raw.decode("utf8").splitlines() if r"\n用法　" in x]
        assert len(set(rows)) == len(rows) == 271
        with ZipFile(root/"Empire Earth II/zips_ee2x/EE2X_db.zip") as live:
            assert live.read("EE2X_db/"+key) == live_tips
        print("271条介绍通过，原提示和其他文件保持不变")
