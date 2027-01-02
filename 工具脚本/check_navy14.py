"""第14纪元海军配置与跨纪元回归。"""
import csv
import re
from pathlib import Path
from zipfile import ZipFile
from functools import lru_cache

ROOT = Path(__file__).resolve().parents[1]
GAME = ROOT / "Empire Earth II/zips_ee2x/EE2X_db.zip"
DB = ROOT / "game-metadata/EE2X_db"
NAV = 'Units/Yuanhang_Tao_13naval_units.ddf'
FX = 'AreaEffects/dbareaeffects_unittype.ddf'
TAB = 'TechTree/upgrade_unittypes.csv'
NODE = 'TechTree/dbtechtreenode.csv'
TIP = 'Text/dbtext_unittypetips.utf8'
ADJ = 'Simulation/dbcombat_unittypeadjust.csv'


@lru_cache(None)
def before_balance(k, raw):
    if k == "Text/dbtext_fe_widgets.utf8":
        with ZipFile(next((ROOT/'backup').glob('*-324-*.zip'))) as live:
            assert raw == live.read('EE2X_db/'+k)
        with ZipFile(next((ROOT/'backup').glob('*-321-*.zip'))) as pre:
            raw = pre.read('game-metadata/EE2X_db/'+k)
    for pre_id, live_id in [(330, 331), (328, 329), (326, 327), (319, 320), (315, 316), (313, 314), (311, 312), (309, 310)]:
        with ZipFile(next((ROOT/'backup').glob(f'*-{pre_id}-*.zip'))) as old:
            if k in old.namelist():
                with ZipFile(next((ROOT/'backup').glob(f'*-{live_id}-*.zip'))) as after:
                    assert after.read('EE2X_db/'+k) == raw, k
                raw = old.read(k)
    with ZipFile(next((ROOT/'backup').glob('*-303-*.zip'))) as pre:
        if k not in pre.namelist():
            return raw
        with ZipFile(next((ROOT/'backup').glob('*-304-*.zip'))) as live:
            assert live.read('EE2X_db/'+k) == raw, k
        return pre.read(k)


@lru_cache(None)
def previous(k, raw):
    """仅对与海军发布基线完全一致的文件还原旧断言的输入。"""
    raw = before_balance(k, raw)
    with ZipFile(next((ROOT/'backup').glob('*-299-*.zip'))) as pre:
        if k in pre.namelist():
            with ZipFile(next((ROOT/'backup').glob('*-300-*.zip'))) as current:
                assert current.read('EE2X_db/'+k) == raw
            raw = pre.read(k)
    if k == TIP:
        with ZipFile(next((ROOT/'backup').glob('*-298-*.zip'))) as current:
            assert current.read('EE2X_db/'+k) == raw
        with ZipFile(next((ROOT/'backup').glob('*-297-*.zip'))) as baseline:
            raw = baseline.read(k)
    with ZipFile(next((ROOT/'backup').glob('*-295-*.zip'))) as before:
        if k not in before.namelist():
            return raw
        old = before.read(k)
        if old == raw:
            return raw
    with ZipFile(next((ROOT/'backup').glob('*-296-*.zip'))) as after:
        assert after.read('EE2X_db/'+k) == raw, k
    return old


def legacy(data):
    return {k:previous(k,v) for k,v in data.items()}


def block(s, prefix):
    return s.split(prefix+'\n',1)[1].split('\n}',1)[0]


def main():
    with ZipFile(GAME) as z:
        assert not z.testzip()
        data = {n[8:]:z.read(n) for n in z.namelist() if not n.endswith('/')}
    assert len(data)==512 and all((DB/k).read_bytes()==v for k,v in data.items())
    with ZipFile(next((ROOT/'backup').glob('*-295-*.zip'))) as z:
        old = {n:z.read(n).decode('latin1').replace('\r','') for n in z.namelist()}
    txt = {k:v.decode('latin1').replace('\r','') for k,v in data.items() if k in old}
    table = lambda k: list(csv.reader(txt[k].splitlines()))
    nodes = {x[0]:x for x in table(NODE) if len(x)==27}
    ups = {x[1]:x for x in table(TAB) if len(x)==34 and x[3]=='14'}
    nav = txt[NAV]
    tips = data[TIP].decode('utf8')
    refs = {e:txt[f'TechTree/epoch{e}_upgrades.ddf'].split(f'UpgradeRefSet MainEpoch{e}')[1].split(']')[0].split() for e in (14,15)}
    doc = (ROOT/'单位属性文档/E14七国海军.md').read_text(encoding='utf8')
    units = [l.strip('|').split('|') for l in doc.splitlines() if l.startswith('|')][2:]
    assert len(units)==len(set(x[0] for x in units))==61
    fleets = {'Ch055A':'72750','DDG1001':'74250','DestroyerLeader':'82500','DestroyerAtago':'66000'}
    assert {x:h for x,c,g,h,*_ in units if g=='齐射旗舰'}==fleets
    from check_salvo14 import audit
    assert not audit(GAME)
    for x in fleets:
        assert block(nav,'UnitType '+x)==block(old[NAV],'UnitType '+x)
    for x,c,g,h,cost,d,r,t,b,skill in units:
        if x.startswith(('MarRepair','S14_4_','MarJP')):
            row=nodes[x]
            assert row[3]=='14' and row[13]==b and sum(map(int,row[14:23]))==int(cost)
            assert row[24]=='Chinese American Russian German English French Japanese'.split()['中国 美国 俄罗斯 德国 英国 法国 日本'.split().index(c)]
            assert 'Stop'+x in refs[15]
            body=block(nav,'UnitType '+x)
            assert re.search(r'(?i)HitPoints\s*=\s*'+h+r'\b',body)
            if x.startswith('MarRepair'):
                assert re.findall(r'(?:range|healRate|HealRadius)\s*=\s*(\d+)',body)[:3]==list(map(re.findall(r'\d+',skill).__getitem__,(1,0,2)))
            if x.startswith('S14_4_'):
                dist=[30,32,28,30,32,29,33][int(x[-1])]
                assert f'radius = {dist}; player = Enemies; mask = MarSubs14' in block(txt[FX],'DbAreaEffectInfo EW'+x)
        else:
            row=ups[x]
            assert row[0] in refs[14] and row[4]==h and row[6:10]==[d,r,t,b]
            assert sum(map(int,row[10:19]))==int(cost)
            name=next(i for i in row[32].strip('[]').split() if i.startswith('Mar'))
            body=block(nav,'UpgradeAbilities '+name)
            if row[0].startswith('MarTag14_'):
                assert 'MarTag15_'+x in refs[15]
            else:
                assert row[0].replace('Epoch14','Epoch15') in refs[15]
        if d!='0':
            hit=re.search(r'(?m)^\s*Attack\s*\{([^}]+)',body)[1]
            for key,v in [('damage',d),('range',r),('reloadTime',t)]:
                assert re.search(r'(?i)\b'+key+r'\s*=\s*'+re.escape(v)+r'\b',hit),(x,key)
        assert f'【{c}·{g}】生命{h}  成本{cost}  建造{b}秒' in tips
        if g in ('轻型警戒舰','反潜护航舰'):
            assert all(f'Mar{e}_{x}' in refs[e] for e in [14,15])
            assert 'radius = '+skill.split()[1]+';' in block(txt[FX],'DbAreaEffectInfo MarFx_'+x)
    assert 'MarShips14' not in txt[FX]
    pairs={(x[1],x[2]):int(x[3]) for x in table(ADJ) if len(x)==4 and x[3].isdigit()}
    for x,c,g,*tail in units:
        if g not in ('攻击潜艇','反舰主力舰','反潜护航舰','区域防空舰'):
            continue
        for y,_,role,*fields in units:
            val=None
            if g=='反潜护航舰' and '潜艇' in role:val=180
            if g=='攻击潜艇' and role=='反潜护航舰':val=45
            if role=='齐射旗舰':
                val={'反潜护航舰':55,'区域防空舰':65}.get(g)
                if g in ('攻击潜艇','反舰主力舰'):val=int(tail[-1].split()[-1][:-1])
            if val:
                assert pairs[ups[x][0],'['+ups[y][0]+']']==val
    escort = nodes['MarEscortJP']
    assert escort[3]=='14' and escort[7:11]==nodes['AsagiriDestroyer'][7:11]
    assert escort[24]=='Japanese' and escort[13:23]==ups['AsagiriDestroyer'][9:19]
    assert 'StopEscortJP' in refs[15] and 'EscortJP14' in refs[14] and 'EscortJP15' in refs[15]
    assert ups['MarEscortJP'][4:19]==ups['AsagiriDestroyer'][4:19]
    with ZipFile(next((ROOT/'backup').glob('*-303-*.zip'))) as pre:
        prior = {r[1]:r for r in csv.reader(pre.read(TAB).decode('latin1').splitlines()) if len(r)==34 and r[3]=='14'}
        for x,c,g,h,cost,d,r,t,b,skill in units:
            if g=='攻击潜艇':
                assert int(h)*5==int(prior[x][4]) and int(d)==2*int(prior[x][6])
            if g=='补给维修舰':
                previous_ship=block(pre.read(NAV).decode('latin1').replace('\r',''),'UnitType '+x)
                rate=int(re.search(r'healRate\s*=\s*(\d+)',previous_ship)[1])
                assert '维修速率'+str(rate*5) in skill
            if g=='轻型警戒舰':
                assert int(cost)*2==sum(map(int,prior[x][10:19]))
                assert (d,r,t)==('500','20','0.5')
                assert 'speed = '+('2.52' if x=='AsagiriDestroyer' else '2.38') in block(nav,'UpgradeAbilities MarFire_'+x)
                actual='MarEscortJP' if x=='AsagiriDestroyer' else x
                assert 'rps = Destroyer' in block(nav,'UnitType '+actual)
    print('海军61项、七国探潜、补给维修、伤害系数、四舰齐射与512文件一致性检查通过')


if __name__=='__main__':
    main()
