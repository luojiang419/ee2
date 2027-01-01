from pathlib import Path
from zipfile import ZipFile
import re

root = Path(__file__).resolve().parents[1]
with ZipFile(next((root / "backup").glob("*-287-*.zip"))) as z:
    old_ms = {k: z.read(k).decode("latin1").replace("\r", "") for k in z.namelist()}


def prior_ms(k, text):
    """先严格验证新价格及升级引用，再按原口径执行历史回归。"""
    if k not in old_ms or not k.startswith("TechTree/"):
        return text
    before = old_ms[k]
    if k.endswith(".ddf"):
        e = re.search(r"epoch(\d+)", k)[1]
        pos = before.index("\t\t// GunsEnd", before.index("UpgradeRefSet MainEpoch"+e))
        assert text == before[:pos] + f"\t\tHQ22ReachEpoch{e}\n" + before[pos:]
        return before
    units = k.endswith("upgrade_unittypes.csv")
    expected = before.splitlines(True)
    count = 0
    for i, line in enumerate(expected):
        v = line.split(",")
        if units:
            if v[0] not in {f"Guns14_{j}" for j in range(21,42)}:
                continue
            start, tactical = 10, int(v[0][7:]) < 28
        else:
            if not re.fullmatch("G14_[345]_[0-6]", v[0]):
                continue
            start, tactical = 14, v[0].startswith("G14_3")
        for j in range(start, start+9):
            v[j] = str(int(v[j]) * (14 if tactical else 15) // 10)
        expected[i] = ",".join(v)
        count += 1
    assert count == (21 if units else 17) and text == "".join(expected), k
    return before


if __name__ == "__main__":
    db = root / "game-metadata/EE2X_db"
    from check_navy14 import previous
    for k in old_ms:
        text = previous(k,(db/k).read_bytes()).decode("latin1").replace("\r", "")
        prior_ms(k, text)
        if k.startswith("AreaEffects/"):
            assert text.startswith(old_ms[k])
            assert text[len(old_ms[k]):].split() == """DbAreaEffectInfo HQ22Reach {
                selectionType = None effects = [
                EffectRange { range = Unit; player = Self; scale = 1.6 }
                EffectAddLOS { range = Unit; player = Self; additionalLOS = 15 }
                ] }""".split()
        if k.startswith("Units/"):
            assert text.startswith(old_ms[k])
            assert text[len(old_ms[k]):].split() == """UpgradeEffects HQ22ReachEpoch14 { unitType = HQ22; effectsToAdd = [ HQ22Reach ]; effectsToRemove = [ ] }
            UpgradeEffects HQ22ReachEpoch15 { unitType = HQ22; effectsToAdd = [ ]; effectsToRemove = [ HQ22Reach ] }""".split()
    print("21项导弹造价、17项生产节点和红旗22纪元开关通过")
