"""缓存来源校验和旧目录迁移；热读取只检查已记录资源的stat，不遍历游戏。"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
from model_cache_policy import CACHE_SCHEMA

DATABASES = ('zips/db.zip', 'zips/db_155.zip', 'zips_ee2x/EE2X_db.zip', 'zips_ee2x/EE2X_db_155.zip', 'zips_ee2x/EE2X_db_156.zip')


def atomic_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, stage = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as stream:
            json.dump(data, stream, ensure_ascii=False)
        os.replace(stage, path)
    finally:
        if os.path.exists(stage):
            os.unlink(stage)


def source_stamp(game, origins):
    entries = []
    relatives={origin.replace('\\', '/').split(':',1)[0] for origin in [*DATABASES,*origins]}
    for relative in sorted(relatives):
        path = (game / relative).resolve()
        if not path.is_relative_to(game):
            raise ValueError('资源来源越界')
        try:
            stat = path.stat()
            entries.append([relative, stat.st_size, stat.st_mtime_ns])
        except FileNotFoundError:
            entries.append([relative, None, None])
    return entries


def database_stamp(game):
    return source_stamp(game, [])


def cache_revision(tools):
    digest = hashlib.sha256(CACHE_SCHEMA.encode())
    for name in ['convert-game-models.py', 'naval_preset_bindings.py', 'model_cache_policy.py', 'game_resources.py']:
        digest.update((tools / name).read_bytes())
    return digest.hexdigest()


def current(data, game, revision):
    if not data or data.get('cacheRevision') != revision or not data.get('sourceStamp'):
        return False
    return data['sourceStamp'] == source_stamp(game, [item[0] for item in data['sourceStamp']])


def migrate(cache, backgrounds, legacy_cache=None, legacy_backgrounds=None):
    marker = cache / 'migration-v1.json'
    if marker.is_file():
        return
    copied = 0
    # 只迁移本功能确切格式，不移动/删除AppData或未知文件。
    for source, destination, patterns in [
        (legacy_cache, cache, ('public/**/*.glb', 'public/**/*.json', 'public/**/*.json.gz', 'public/**/*.png')),
        (legacy_backgrounds, backgrounds, ('*/*/model.glb', '*/*/metadata.json')),
    ]:
        if not source or not source.is_dir() or source.resolve() == destination.resolve():
            continue
        for pattern in patterns:
            for file in source.glob(pattern):
                if not file.is_file() or not file.resolve().is_relative_to(source.resolve()):
                    continue
                target = destination / file.relative_to(source)
                if not target.resolve().is_relative_to(destination.resolve()) or target.exists():
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                stage = target.with_suffix(target.suffix + '.migrating')
                shutil.copy2(file, stage)
                stage.replace(target)
                copied += 1
    atomic_json(marker, {'copied': copied, 'legacyPreserved': True})
