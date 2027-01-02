"""限制 EE2X 1.5.5 菜单的纪元列表。输入原包和独立输出文件。"""
import re
import sys
from zipfile import ZipFile

MENU = 'EE2X_db/UI/dbwidget_f5.csv'
FIELDS = [b'fe_gamesettings_startEpoch', b'fe_gamesettings_endEpoch', b'fe_cqstart_epoch']


def restrict(data):
    for field in FIELDS:
        pattern = rb'(?m)^(' + field + rb',Combo,.*?enum=eEpochs) [^"\r\n]+'
        data, count = re.subn(pattern, rb'\1 startIndex=13 endIndex=13 useNumbers useOnlyNumberOnButton', data)
        if count != 1:
            raise ValueError(field)
    # 去除旧提示中的随机纪元说明，仅修改这两个控件。
    return re.sub(rb'(?m)^(fe_gamesettings_(?:start|end)Epoch,Combo,.*?)tt_fe_gameset_(?:start|end)Epoch,', rb'\1,', data)


def build(source, target):
    with ZipFile(source) as original:
        menu = restrict(original.read(MENU))
        with ZipFile(target, 'x', compression=8) as output:
            for entry in original.infolist():
                contents = original.read(entry)
                output.writestr(entry.filename, menu if entry.filename == MENU else contents)
    with ZipFile(source) as original, ZipFile(target) as result:
        assert result.testzip() is None and original.namelist() == result.namelist()
        for name in original.namelist():
            assert result.read(name) == (menu if name == MENU else original.read(name))
        assert menu.count(b'startIndex=13 endIndex=13 useNumbers') == 3


if __name__ == '__main__':
    build(*sys.argv[1:])
