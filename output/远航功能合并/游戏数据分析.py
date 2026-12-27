from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile
import csv, re, subprocess, json
ROOT=Path.cwd()
WORK=ROOT/'output/远航功能合并'
DEV=ROOT/'game-metadata/EE2X_db'
SOURCE=Path('F:/APP-backup/EE2XYH/Empire Earth II')
def archive(path):
    with ZipFile(path) as zipfile:
        return {name.lower(): (name,zipfile.read(name)) for name in zipfile.namelist() if not name.endswith('/')}
def normalize(data):
    return data.replace(b'\r\n', b'\n')
TOKEN = re.compile(rb'//[^\r\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|[A-Za-z_][\w.-]*|[{}=]', re.S)
HEADER = re.compile(rb'(?m)^[ \t]*([A-Za-z_]\w*)[ \t]+([A-Za-z_0-9][\w.-]*)[ \t\r\n]*\{')
def ddf(data):
    matches={x.end()-1:x for x in HEADER.finditer(data)}
    depth=0
    start=None
    results=[]
    for match in TOKEN.finditer(data):
        token=match[0]
        if token==b'{':
            if depth==0: start=matches.get(match.start())
            depth+=1
        elif token==b'}':
            depth-=1
            if depth==0 and start:
                key=tuple(x.lower() for x in start.groups())
                results.append((key,start.start(),match.end()))
                start=None
    return results,depth
def label(key):return ' '.join(x.decode('ascii','replace') for x in key)
def csv_index(data,skip=()):
    rows=[]
    for row in normalize(data).splitlines():
        row_key=row.lstrip(b'\xef\xbb\xbf \t').split(b',',1)[0].strip().strip(b'"').lower()
        if row_key and not row_key.startswith(b'//') and b',' in row and row_key not in skip: rows.append((row_key,row))
    return rows
def group_ddf(data):
    return {k:data[a:b] for k,a,b in ddf(data)[0]}
pub=archive(WORK/'魔改版-1.0.77-原始数据库.zip')
local=archive(ROOT/'backup/v001/远航功能合并前/zips_ee2x/EE2X_db.zip')
yh=archive(SOURCE/'zips_ee2x/EE2X_db.zip')
previous=archive(WORK/'EE2X_db.zip')
if __name__=='__main__':
    with (WORK/'数据库结构预查.txt').open('w',encoding='utf-8') as out:
        for k in sorted(set(pub)|set(yh)):
            if not k.endswith(('.ddf','.csv','.utf8','.cfg')):continue
            bn,a=pub.get(k,yh.get(k))
            a=pub.get(k,('',b''))[1]; l=local.get(k,('',b''))[1]; y=yh.get(k,('',b''))[1]
            if normalize(a).rstrip()==normalize(y).rstrip() and normalize(a).rstrip()==normalize(l).rstrip():continue
            if k.endswith('.ddf'):
                groups=[ddf(b) for b in (a,l,y)]
                aa,ll,yy=[group_ddf(b) for b in (a,l,y)]
                print(bn,*(f'{len(g[0])}/{g[1]}/dup={len(g[0])-len(r)}' for g,r in zip(groups,(aa,ll,yy))),file=out)
                for text,keys in [('YH new',yy.keys()-(aa.keys()|ll.keys())),('local changed',[x for x in ll.keys() & aa.keys() if normalize(ll[x])!=normalize(aa[x])]),('YH changed',[x for x in yy.keys() & aa.keys() if normalize(yy[x])!=normalize(aa[x])])]:
                    keys=sorted(keys)
                    if keys:print(text,len(keys),' '.join(label(n) for n in keys[:32]),file=out)
            else:
                aa,ll,yy=[dict(csv_index(b)) for b in (a,l,y)]
                print(bn,len(aa),len(ll),len(yy),'duplicates',*[len(csv_index(b))-len(idx) for b,idx in zip((a,l,y),(aa,ll,yy))],file=out)
                for text,keys in [('YH new',yy.keys()-(aa.keys()|ll.keys())),('local changed',[x for x in ll.keys() & aa.keys() if ll[x]!=aa[x]]),('YH changed',[x for x in yy.keys() & aa.keys() if yy[x]!=aa[x]])]:
                    keys=sorted(keys)
                    if keys: print(text,len(keys),' '.join(n.decode('utf-8','replace') for n in keys[:38]),file=out)
