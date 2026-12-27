"""展示服务独立性、缓存命中和缺失不回退的集成回归，不读取真实游戏。"""
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
from urllib.request import Request,urlopen
from urllib.error import HTTPError

spec=importlib.util.spec_from_file_location('display_server',Path(__file__).resolve().parent.parent/'model-tools/display_server.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'model-tools'))

class DisplayBankTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.base=Path(self.temp.name)
        self.source=self.base/'old-game-cache';self.bank=self.base/'independent-bank'
        model=self.source/'backgrounds/models/land/game99a';model.mkdir(parents=True)
        (model/'model.glb').write_bytes(b'glTF-cached-complete')
        (model/'metadata.json').write_text(json.dumps({'id':'game99a','modelUrl':'/background-models/land/game99a.glb'}))
        catalog=self.source/'public/armory/catalog.json';catalog.parent.mkdir(parents=True);catalog.write_text('{"entries":[]}')
        self.entry='b'*20;self.key='a'*20
        digest=hashlib.sha256(json.dumps([self.entry,''],separators=(',',':')).encode()).hexdigest()
        requests=self.source/'public/armory/cache/requests';requests.mkdir(parents=True)
        (requests/(digest+'.json')).write_text(json.dumps({'key':self.key,'metadata':{'url':'/__armory/assets/'+self.key}}))
        self.payload=gzip.compress(b'{"model":"fixture","nodes":[]}')
        (requests.parent/(self.key+'.json.gz')).write_bytes(self.payload)
        (self.source/'public/must-not-copy.nif').write_bytes(b'original')
        self.bank.mkdir();module.seed_bank(self.bank,[self.source])
        # 迁移后原目录整体改名，命中请求仍必须成功，不允许偷偷读旧地址。
        self.source.rename(self.base/'unavailable-original')
        self.server=module.create_server(module.DisplayBank(self.bank),'fixture-token')
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
        self.url=f'http://127.0.0.1:{self.server.server_port}/fixture-token'
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join();self.temp.cleanup()
    def request(self,path,body=None):
        request=Request(self.url+path,data=json.dumps(body).encode() if body is not None else None)
        return urlopen(request,timeout=3)
    def test_background_survives_original_removal(self):
        with self.request('/game-assets/game99a.glb') as response:self.assertEqual(response.read(),b'glTF-cached-complete')
        with self.request('/__game-assets/metadata/game99a') as response:self.assertEqual(json.load(response)['id'],'game99a')
        self.assertFalse((self.bank/'public/must-not-copy.nif').exists())
        self.assertNotIn('game_resources',sys.modules)
    def test_armory_request_and_compressed_asset(self):
        with self.request('/__armory/load',{'id':self.entry,'variant':''}) as response:self.assertEqual(json.load(response)['url'],'/__armory/assets/'+self.key)
        with self.request('/__armory/assets/'+self.key) as response:self.assertEqual(response.read(),self.payload)
    def test_missing_model_is_explicit_and_does_not_generate(self):
        before={p.relative_to(self.bank) for p in self.bank.rglob('*')}
        with self.assertRaises(HTTPError) as error:self.request('/game-assets/f22.glb')
        self.assertEqual(error.exception.code,409);self.assertTrue(json.load(error.exception)['prepareRequired'])
        self.assertEqual(before,{p.relative_to(self.bank) for p in self.bank.rglob('*')})
    def test_token_and_path_boundary(self):
        with self.assertRaises(HTTPError) as error:urlopen(self.url.replace('fixture-token','wrong')+'/armory/catalog.json')
        self.assertEqual(error.exception.code,403)
        (self.bank/'private.json').write_text('secret')
        with self.assertRaises(HTTPError):self.request('/%2e%2e/private.json')
    def test_local_miss_does_not_request_original(self):
        with self.assertRaises(HTTPError) as error:self.request('/__game-assets/metadata/local-00000000-0000-0000-0000-000000000000')
        self.assertEqual(error.exception.code,404)
    def test_corrupted_armory_copy_requests_repair(self):
        requests=self.bank/'public/armory/cache/requests'
        marker=next(requests.glob('*.json'));saved=json.loads(marker.read_text())
        saved['sha256']=hashlib.sha256(self.payload).hexdigest();marker.write_text(json.dumps(saved))
        with self.request('/__armory/load',{'id':self.entry,'variant':''}) as response:self.assertEqual(response.status,200)
        (requests.parent/(self.key+'.json.gz')).write_bytes(b'interrupted-export')
        with self.assertRaises(HTTPError) as error:self.request('/__armory/load',{'id':self.entry,'variant':''})
        self.assertEqual(error.exception.code,409)
    def test_status_is_display_only(self):
        with self.request('/__game-assets/status') as response:
            status=json.load(response);self.assertEqual(status['mode'],'display-only');self.assertEqual(status['conversions'],0);self.assertEqual(status['sourceReads'],0)

    def test_source_changes_invalidate_only_game_copies(self):
        from display_bootstrap import validate_bank
        game=self.base/'synthetic-game';game.mkdir();original=game/'one.nif';original.write_bytes(b'first')
        stat=original.stat();directory=self.bank/'backgrounds/models/land/game99a'
        meta={'id':'game99a','source':'game','sourceStamp':[['one.nif',stat.st_size,stat.st_mtime_ns]]}
        (directory/'metadata.json').write_text(json.dumps(meta))
        local=self.bank/'backgrounds/models/other/local-test';local.mkdir(parents=True)
        (local/'metadata.json').write_text('{"source":"local"}');(local/'model.glb').write_bytes(b'local')
        validate_bank(self.bank,game);self.assertTrue((directory/'model.glb').exists())
        original.write_bytes(b'changed-source')
        validate_bank(self.bank,game);self.assertFalse((directory/'model.glb').exists());self.assertTrue((local/'model.glb').exists())
        self.assertEqual(original.read_bytes(),b'changed-source')

    def test_fast_fingerprint_preserves_full_tree_contract(self):
        from display_bootstrap import source_fingerprint
        import os
        game=self.base/'fingerprint-game';game.mkdir()
        for name in ['one.nif','nested/two.DDS','nested/note.txt','.ee2x-cache/ignored.glb','.segra-cache/ignored.nif']:
            path=game/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(name.encode())
        rows=[]
        for directory,dirs,names in os.walk(game):
            dirs[:]=[d for d in dirs if d.lower() not in ['.ee2x-cache','.segra-cache']]
            for name in names:
                path=Path(directory)/name
                if path.suffix.lower() not in ['.zip','.nif','.nifcache','.kf','.texcache','.dds','.tga','.png','.bmp','.jpg','.jpeg']:continue
                stat=path.stat();rows.append((path.relative_to(game).as_posix(),stat.st_size,stat.st_mtime_ns))
        expected=hashlib.sha256(json.dumps(sorted(rows),separators=(',',':')).encode()).hexdigest()
        self.assertEqual(source_fingerprint(game),expected)
        added=game/'nested/added.nif';added.write_bytes(b'new')
        self.assertNotEqual(source_fingerprint(game),expected)
        added.unlink();self.assertEqual(source_fingerprint(game),expected)

    def test_disk_budget_preserves_unknown_and_protected_asset(self):
        from display_bank_policy import trim_bank
        separate=self.base/'budget-bank';cache=separate/'public/armory/cache';cache.mkdir(parents=True)
        old=cache/('1'*20+'.json.gz');old.write_bytes(b'x'*100)
        protected=cache/('2'*20+'.json.gz');protected.write_bytes(b'y'*20)
        unknown=cache/'user-notes.bin';unknown.write_bytes(b'user-data')
        total=trim_bank(separate,protected_asset='2'*20,limit=40)
        self.assertLessEqual(total,40);self.assertFalse(old.exists());self.assertTrue(protected.exists());self.assertTrue(unknown.exists())

if __name__=='__main__':unittest.main(verbosity=2)
