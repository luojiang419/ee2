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
        from check_navy14 import previous, before_balance
        live_tips = (root/"game-metadata/EE2X_db"/key).read_bytes()
        assert raw == previous(key,live_tips)
        assert live_tips.count(r"\n用法　".encode()) == 329
        assert without_intro(raw) == old.read(key) == prev.read("EE2X_db/"+key)
        assert set(prev.namelist()) == set(game.namelist())
        assert [n for n in game.namelist() if prev.read(n) != game.read(n)] == ["EE2X_db/"+key]
        rows = [x.split(",")[0] for x in raw.decode("utf8").splitlines() if r"\n用法　" in x]
        assert len(set(rows)) == len(rows) == 271
        with ZipFile(root/"Empire Earth II/zips_ee2x/EE2X_db.zip") as live:
            assert live.read("EE2X_db/"+key) == live_tips
        with ZipFile(next((root/"backup").glob("*-298-*.zip"))) as live:
            base = live.read("EE2X_db/"+key)
            with ZipFile(next((root/"backup").glob("*-296-*.zip"))) as prior:
                assert set(live.namelist()) == set(prior.namelist())
                assert [n for n in live.namelist() if live.read(n)!=prior.read(n)] == ["EE2X_db/"+key]
                before = prior.read("EE2X_db/"+key)
                assert without_intro(before) == without_intro(base)
        doc = (root/"单位属性文档/E14七国单位介绍.md").read_text(encoding="utf8")
        use = {r.split("|")[2]:r.split("|")[3] for r in doc.splitlines() if r.startswith("|")}
        def tips(data):
            return {line.split(",")[0]:line for line in data.decode("utf8").splitlines() if r"\n用法　" in line}
        old, current = tips(before), tips(base)
        changed = {k for k in current if current[k]!=old.get(k)}
        assert len(current)==325 and len(changed)==61 and set(old)<=set(current)
        for k in changed:
            assert k.startswith(("vtt_Mar","vtt_S14_4_"))
            assert tips(live_tips)[k].endswith(r"\n用法　"+use[k]+'"""')
        updated = tips(before_balance(key,live_tips))
        assert without_intro(live_tips).count(b"vtt_g14_") >= 7
        latest = tips(live_tips)
        revised = {"vtt_air14_Su24", "vtt_Mar_Ch055A", "vtt_Mar_DDG1001", "vtt_Mar_DestroyerAtago", "vtt_Mar_DestroyerLeader"}
        assert set(updated) == set(latest)
        assert {k for k in updated if updated[k].split(r"\n用法")[-1] != latest[k].split(r"\n用法")[-1]} == revised
        for k in revised:
            assert latest[k].endswith(r"\n用法　"+use[k]+'"""')
        assert len(updated)==329 and current.items() <= updated.items()
        for k in updated.keys()-current.keys():
            assert k.startswith("vtt_BB14") and updated[k].endswith(r"\n用法　"+use[k]+'"""')
        print("329条用法通过，含四艘独立战列舰")
