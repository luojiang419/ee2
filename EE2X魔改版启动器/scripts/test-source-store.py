"""持久源模型库：热读不打开ZIP、增量更新、损坏修复与完整副本。"""
from pathlib import Path
import json
import sys
import tempfile
import unittest
import zipfile
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'model-tools'))
from source_store import SourceStore


class SourceStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.game=Path(self.temp.name)
        (self.game/'zips').mkdir();self.archive=self.game/'zips/models.zip'
        self.zip({'models/tank.nif':b'original model','textures/tank.dds':b'original texture'})
        (self.game/'walk.kf').write_bytes(b'original action')
        self.items={'tank.nif':{'archive':'zips/models.zip','member':'models/tank.nif'},'tank.dds':{'archive':'zips/models.zip','member':'textures/tank.dds'},'walk.kf':{'file':'walk.kf'}}
        self.store=SourceStore(self.game)
    def zip(self,files):
        with zipfile.ZipFile(self.archive,'w',compression=zipfile.ZIP_DEFLATED) as archive:
            for name,raw in files.items():archive.writestr(name,raw)
    def tearDown(self):self.store.close();self.temp.cleanup()
    def test_complete_copy_and_restart_without_archive_open(self):
        original=self.archive.read_bytes();first=self.store.prepare(self.items)
        self.assertEqual(first['decompressions'],2);self.assertEqual(first['looseReads'],1)
        self.assertEqual(first['completed'],3);self.assertEqual(self.archive.read_bytes(),original)
        self.store.close();self.store=SourceStore(self.game)
        with patch('source_store.zipfile.ZipFile',side_effect=AssertionError('热读不能打开压缩包')):
            second=self.store.prepare(self.items)
        self.assertEqual(second['cacheHits'],3);self.assertEqual(second['writtenBytes'],0)
        self.assertEqual(second['archiveOpens'],0);self.assertEqual(second['decompressions'],0)
    def test_corrupt_copy_repairs_only_that_file(self):
        self.store.prepare(self.items);self.store.close();self.store=SourceStore(self.game)
        _,target=self.store.paths('tank.nif');target.write_bytes(b'broken')
        result=self.store.prepare(self.items)
        self.assertEqual(target.read_bytes(),b'original model');self.assertEqual(result['decompressions'],1);self.assertEqual(result['cacheHits'],2)
    def test_archive_change_updates_and_retains_loose_copy(self):
        self.store.prepare(self.items);self.store.close()
        self.zip({'models/tank.nif':b'new model version','textures/tank.dds':b'new texture version'})
        self.store=SourceStore(self.game);result=self.store.prepare(self.items)
        self.assertEqual(result['cacheHits'],1);self.assertEqual(result['decompressions'],2)
        self.assertEqual(self.store.read('tank.nif',self.items['tank.nif']),b'new model version')
    def test_interrupted_store_resumes_and_preserves_user_file(self):
        self.store.read('tank.nif',self.items['tank.nif'])
        note=self.store.root/'user-note.txt';note.write_text('keep')
        self.store.close();self.store=SourceStore(self.game);result=self.store.prepare(self.items)
        self.assertEqual(result['cacheHits'],1);self.assertEqual(note.read_text(),'keep')
        self.assertEqual(json.loads((self.store.root/'status.json').read_text())['phase'],'complete')
    def test_index_scan_preserves_rglob_override_order_and_prunes_cache(self):
        import os,importlib
        for name in ['zips/graphics/cache/tank.nif','zips/graphics_130/tank.nif','.ee2x-cache/nested/must-not-scan.nif']:
            path=self.game/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(b'fixture')
        expected=[p for p in self.game.rglob('*') if p.relative_to(self.game).parts[0].lower() not in {'.ee2x-cache','.segra-cache'}]
        with patch.dict(os.environ,EE2X_GAME_ROOT=str(self.game),EE2X_MODEL_CACHE=str(self.game/'cache')):
            module=importlib.import_module('game_resources')
            scandir=os.scandir
            def guarded(path):
                if '.ee2x-cache' in Path(path).parts:raise AssertionError('不能扫描缓存树')
                return scandir(path)
            with patch.object(module,'GAME',self.game),patch('os.scandir',guarded):
                actual=list(module.game_files())
        self.assertEqual(actual,expected)

    def test_origin_escape_is_rejected(self):
        with self.assertRaises(ValueError):self.store.read('unsafe.nif',{'file':'../outside.nif'})


if __name__=='__main__':unittest.main(verbosity=2)
