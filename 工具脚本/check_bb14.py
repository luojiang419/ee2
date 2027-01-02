"""核对船坞第二页独立按钮、模型、伤害和停产。"""
from check_navy14 import before_balance, ROOT, GAME, NAV, NODE, TAB, ADJ, TIP
from zipfile import ZipFile

with ZipFile(GAME) as game, ZipFile(next((ROOT/'backup').glob('*-298-*.zip'))) as base:
    def read(k):
        return game.read('EE2X_db/'+k).decode('utf8' if k==TIP else 'latin1')
    nodes = [s.split(',') for s in read(NODE).splitlines() if not s.startswith('//')]
    buttons = [n for n in nodes if n[7:11]==['1','2','2','Dock']]
    assert len(buttons)==4
    for n in buttons:
        x = n[0]
        assert n[3]=='14' and x==n[11]
        assert n[24]==dict(BB14Iowa='American',BB14Bismark='German',BB14vanguard='English',BB14Yamato='Japanese')[x]
        u, = [s.split(',') for s in read(TAB).splitlines() if s.startswith('Tag'+x+',')]
        assert u[1]==x and u[3]=='14' and u[9:19]==n[13:23] and u[33]==n[24]
        assert u[23]=='icon_unit_'+x[4:] and u[27]=='vtt_'+x
        assert 'UnitModel '+u[21]+'\n' in read('Units/Yuanhang_720_units.ddf').replace('\r','')
        assert 'UpgradeObsoleteTech Stop'+x+' { tech = '+x+' }' in read(NAV)
        for e,ref in [(14,u[0]),(15,'Stop'+x)]:
            assert ref in read(f'TechTree/epoch{e}_upgrades.ddf').split(f'UpgradeRefSet MainEpoch{e}')[1].split(']')[0].split()
        assert '生命'+u[4]+'  成本'+str(sum(map(int,n[14:23])))+'  建造'+u[9]+'秒' in read(TIP)
        assert 'rps = UP16RPS2' in read(NAV).replace('\r','').split('UnitType '+x+'\n')[1].split('\n}')[0]
        coast = dict(BB14Iowa=218, BB14Bismark=218, BB14vanguard=225, BB14Yamato=233)[x]
        actual = {row[2]: int(row[3]) for row in (line.split(',') for line in read(ADJ).splitlines())
                  if len(row)==4 and row[1]==u[0]}
        assert actual == {'[DockUpgradeEpoch13]':150, '[CoastalDefenseUpgradeEpoch14]':coast,
                          '[AICoastalDefenseUpgradeEpoch14]':coast}
    matrix = [line.split(',') for line in read('Simulation/dbcombat.csv').splitlines()[2:]]
    col = matrix[0].index('UP16RPS2')
    assert len(matrix)==46 and all(len(row)==46 for row in matrix)
    for i, row in enumerate(matrix[1:],1):
        assert row[0]==matrix[0][i]
        if 16<=i<=21:
            assert row[col]=='0', row[0]
        elif 22<=i<=32 or i==col:
            assert row[col]=='50', row[0]
        elif 2<=i<=36:
            assert row[col]=='100', row[0]
    for j in range(1,46):
        if j!=col:
            assert matrix[col][j]==matrix[matrix[0].index('Battleship')][j]
    # 以战列舰交付包核对原始改动，后续发布仅允许首页版本行变化。
    with ZipFile(next((ROOT/'backup').glob('*-300-*.zip'))) as delivered:
        assert set(game.namelist()) == set(delivered.namelist()) == set(base.namelist())
        for k in delivered.namelist():
            if k == 'EE2X_db/Text/dbtext_fe_widgets.utf8':
                import re
                pattern = rb'(?m)^tx_fe_main_version,.*$'
                assert len(re.findall(pattern, game.read(k))) == 1
                assert re.sub(pattern,b'',game.read(k)) == re.sub(pattern,b'',delivered.read(k))
            else:
                assert before_balance(k[8:],game.read(k)) == delivered.read(k), k
        for k in base.namelist():
            if delivered.read(k)!=base.read(k):
                assert k[8:] in (NAV,NODE,TAB,ADJ,TIP,'Text/dbtext_unittypenames.utf8','TechTree/epoch14_upgrades.ddf','TechTree/epoch15_upgrades.ddf')
                assert [l for l in delivered.read(k).splitlines() if b'BB14' not in l][:len(base.read(k).splitlines())]==base.read(k).splitlines()
print('战列舰四国按钮、属性、岸防倍率、模型和纪元开关通过')
