"""合成夹具验证来源失效、ZIP缓存损坏与更新，以及游戏目录隔离。"""
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile


class ArmoryCacheTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix='ee2x-armory-cache-')
        cls.game = Path(cls.temporary.name) / 'game'
        cls.cache = cls.game / '.ee2x-cache/models-v1'
        cls.game.mkdir()
        os.environ.update(EE2X_GAME_ROOT=str(cls.game), EE2X_MODEL_CACHE=str(cls.cache))
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'model-tools'))

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    def test_export_dependency_and_catalog_changes_invalidate(self):
        import armory_cache as cache
        catalog = self.cache / 'public/armory/catalog.json'
        catalog.parent.mkdir(parents=True, exist_ok=True)
        catalog.write_text('{}')
        source = self.game / 'model.nifcache'
        source.write_bytes(b'first-source')
        key = 'a' * 20
        cache.CACHE.mkdir(parents=True, exist_ok=True)
        target = cache.CACHE / (key + '.json.gz')
        target.write_bytes(b'exported-content')
        metadata = {'url': '/__armory/assets/' + key}
        cache.store('b' * 20, '', key, ['model.nifcache'], metadata)
        self.assertEqual(cache.lookup('b' * 20), metadata)
        source.write_bytes(b'changed-source')
        self.assertIsNone(cache.lookup('b' * 20))
        cache.store('b' * 20, '', key, ['model.nifcache'], metadata)
        target.write_bytes(b'corrupted-content')
        self.assertIsNone(cache.lookup('b' * 20))
        cache.store('b' * 20, '', key, ['model.nifcache'], metadata)
        catalog.write_text('{"new":true}')
        self.assertIsNone(cache.lookup('b' * 20))
        self.assertIsNone(cache.lookup('b' * 20, 'other-variant'))

    def test_zip_raw_cache_crc_update_and_scan_isolation(self):
        from game_resources import GameResources
        folder = self.game / 'zips'
        folder.mkdir(exist_ok=True)
        archive = folder / 'test.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('models/unique.nifcache', b'first-archive-model')
        # 即便缓存内有同名NIF，也不能污染游戏资源索引。
        fake = self.cache / 'unique.nifcache'
        fake.parent.mkdir(parents=True, exist_ok=True)
        fake.write_bytes(b'wrong-cache-model')
        r = GameResources(rebuild=True)
        try:
            self.assertEqual(r.read('unique.nifcache'), b'first-archive-model')
            self.assertEqual(len(r._archives), 1)
            self.assertEqual(r.read('unique.nifcache'), b'first-archive-model')
            self.assertNotIn('.ee2x-cache', json.dumps(r.items))
            raw = next((self.cache / 'raw-resources').glob('*.bin'))
            raw.write_bytes(b'corrupt')
            self.assertEqual(r.read('unique.nifcache'), b'first-archive-model')
            self.assertEqual(raw.read_bytes(), b'first-archive-model')
        finally:
            r.close()
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('models/unique.nifcache', b'updated-archive-model')
        r = GameResources(rebuild=True)
        try:
            self.assertEqual(r.read('unique.nifcache'), b'updated-archive-model')
        finally:
            r.close()


if __name__ == '__main__':
    unittest.main(verbosity=2)
