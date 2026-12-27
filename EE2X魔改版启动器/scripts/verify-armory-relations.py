"""真实数据库全目录、升级链和旧目录失效集成验收；仅写隔离目录。"""
from pathlib import Path
from collections import Counter
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import gzip
import json
import os
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parents[2]
EVIDENCE = WORK / '临时验收/20261025-武备库科技树重整'
CACHE = EVIDENCE / 'model-cache'
RUNTIME = WORK / '临时验收/20261025-背景修复/runtime/model-tools'
STAGE = CACHE / 'service-tools'


def validate(catalog):
    assert catalog['schema'] == 3
    entries = catalog['entries']
    ids = {e['id']: e for e in entries}
    assert len(ids) == len(entries)
    assert catalog['technologyEntries'] == sum(e['definitionStatus'] == 'technology' for e in entries)
    for e in entries:
        assert e['epochEnd'] >= e['epoch']
        assert not e['model'] or e['model'] in [v['id'] for v in e['modelVariants']]
        for key in e['chainIds']:
            other = ids[key]
            assert other['unitId'] == e['unitId'] and other['definitionStatus'] == 'technology'
            assert key == e['id'] or set(other['countries']) & set(e['countries'])
    def row(unit, epoch):
        return next(e for e in entries if e['unitId'] == unit and e['epoch'] == epoch and e['definitionStatus'] == 'technology')
    expectations = [('T99A',13,'中国62式轻型坦克','type62.nifcache',4397),
                    ('T99A',14,'99式坦克','t99a2.nifcache',5276),
                    ('China_T99A',14,'中国99A坦克','ztz99a2.nifcache',5400),
                    ('Ticonderoga',14,'提康德罗加级巡洋舰','ticonderogacruiser14.nifcache',15500),
                    ('Ch055',14,'中国海军055导弹驱逐舰','ch055.nifcache',16720),
                    ('Ch055A',14,'中国海军055A导弹驱逐舰','ch055a.nifcache',14630)]
    for unit, epoch, name, model, hp in expectations:
        e = row(unit,epoch)
        assert e['name'] == name and e['model'] == model and e['stats']['hp'] == hp, e
        assert len(e['chainIds']) == 5
    assert row('LightInfantry',1)['stats']['hp'] == 180
    assert row('LightArtillery2',11)['name']=='防空半履带车'
    assert not any(e['definitionStatus']=='technology' and e['epoch']<11 and e['unitId'] in ['LightArtillery2','LightArtillery2Hero'] for e in entries)
    assert not any(e['definitionStatus']=='technology' and e['epoch']==1 and e['category']=='防空' for e in entries)
    for e in entries:
        if e['definitionStatus'] == 'technology' and e['unitId'] in ['LightInfantry','HeavyInfantry1','HeavyInfantry2','LightMounted1','HeavyMounted1'] and e['epoch'] <= 10:
            assert e['countryScope'] == 'shared'
    assert row('LightMounted1',2)['stats']['hp'] == 210
    assert sum(e['unitId']=='LightMounted1' and e['epoch']==2 and e['definitionStatus']=='technology' for e in entries)==1
    assert row('EnglishCarrier',12)['upgradeId']=='EnglishCarrierEpoch11'
    assert row('DestroyerAkitsuki',14)['countries']==['japanese']
    assert not any(e['unitId'] in ['Rusimp','Ussr','Rusfed'] and e['definitionStatus']=='technology' for e in entries)
    assert not any(e['definitionStatus']=='technology' and e['epoch']==1 and '坦克' in e['name'] for e in entries)
    assert row('Mirage4',14)['countries']==['french']
    assert not any('_15.ddf' in e['visualSource'] for e in entries if e['visualSource'])
    return {'entryCount':len(entries),'technologyEntries':catalog['technologyEntries'],
            'statuses':dict(Counter(e['definitionStatus'] for e in entries)),
            'criticalMappings':len(expectations),'allChainReferencesValid':True}


def main():
    STAGE.mkdir(parents=True,exist_ok=True)
    for folder in [RUNTIME/'tools',ROOT/'model-tools']:
        for source in folder.glob('*.py'):shutil.copy2(source,STAGE/source.name)
    handshake=CACHE/'service.json';handshake.unlink(missing_ok=True)
    catalog_path=CACHE/'public/armory/catalog.json'
    catalog_path.parent.mkdir(parents=True,exist_ok=True)
    catalog_path.write_text('{"schema":2,"entries":[]}',encoding='utf-8')
    (CACHE/'public/armory/source-state.json').unlink(missing_ok=True)
    log=(EVIDENCE/'relation-service.log').open('w',encoding='utf-8')
    process=subprocess.Popen([str(RUNTIME/'python.exe'),'-B',str(STAGE/'resource_server.py'),
        '--game',str(WORK/'Empire Earth II'),'--cache',str(CACHE),'--handshake',str(handshake),
        '--token','a'*64],creationflags=0x08000000,stdout=log,stderr=log,
        env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf-8'})
    report={'passed':False}
    try:
        start=time.perf_counter()
        while not handshake.exists():
            assert process.poll() is None and time.perf_counter()-start<30
            time.sleep(.1)
        base=json.loads(handshake.read_text(encoding='utf-8'))['url']
        def request(route,body=None):
            req=Request(base+route,data=json.dumps(body).encode() if body else None,headers={'Content-Type':'application/json'})
            try:
                response=urlopen(req,timeout=180)
            except HTTPError as error:
                raise RuntimeError(error.read().decode('utf-8')) from error
            with response:
                raw=response.read()
                if response.headers.get('Content-Encoding')=='gzip':raw=gzip.decompress(raw)
                return raw
        c=json.loads(request('/armory/catalog.json'))
        report.update(validate(c))
        first=catalog_path.stat().st_mtime_ns
        assert json.loads(request('/armory/catalog.json'))['relationRevision']==c['relationRevision']
        assert first==catalog_path.stat().st_mtime_ns
        report['oldSchemaRebuilt']=True;report['unchangedCatalogReused']=True
        report['models']=[]
        for unit,epoch in [('T99A',13),('T99A',14),('Ticonderoga',14),('Ch055',14),('LightInfantry',1)]:
            e=next(e for e in c['entries'] if e['unitId']==unit and e['epoch']==epoch and e['definitionStatus']=='technology')
            meta=json.loads(request('/__armory/load',{'id':e['id'],'variant':''}))
            bundle=json.loads(request(meta['url']))
            assert bundle.get('nodes') and bundle.get('meshCount'),bundle.keys()
            again=json.loads(request('/__armory/load',{'id':e['id'],'variant':''}))
            assert again['url']==meta['url']
            if e['icon']:assert request(e['icon'])[:8]==b'\x89PNG\r\n\x1a\n'
            report['models'].append({'unit':unit,'epoch':epoch,'bundle':meta['url'],'meshes':bundle['meshCount'],'actions':len(bundle['actions'])})
        report['passed']=True
    finally:
        process.terminate();process.wait(timeout=15);log.close()
        (EVIDENCE/'relations-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
