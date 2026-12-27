"""原生武备库导出缓存的轻量入口；命中时无需numpy、PyFFI或转换子进程。"""
import hashlib
import json
from pathlib import Path
import os
from model_cache_support import atomic_json, source_stamp

ROOT = Path(os.environ['EE2X_MODEL_CACHE']).resolve()
GAME = Path(os.environ['EE2X_GAME_ROOT']).resolve()
CACHE = ROOT / 'public/armory/cache'
TOOLS = Path(__file__).resolve().parent
REVISION = hashlib.sha256(b'armory-direct-cache-v1' + b''.join(
    (TOOLS / name).read_bytes() for name in ['armory_model.py', 'ee2_nif.py', 'game_resources.py'])).hexdigest()


def request_path(entry, variant):
    key = hashlib.sha256(json.dumps([entry, variant], separators=(',', ':')).encode()).hexdigest()
    return CACHE / 'requests' / (key + '.json')


def catalog_stamp():
    stat = (ROOT / 'public/armory/catalog.json').stat()
    return [stat.st_size, stat.st_mtime_ns]


def lookup(entry, variant=''):
    try:
        saved = json.loads(request_path(entry, variant).read_text(encoding='utf-8'))
        if saved['revision'] != REVISION or saved['catalog'] != catalog_stamp():
            return None
        if saved['sources'] != source_stamp(GAME, [row[0] for row in saved['sources']]):
            return None
        target = CACHE / (saved['key'] + '.json.gz')
        if target.parent != CACHE or len(saved['key']) != 20 or any(c not in '0123456789abcdef' for c in saved['key']):
            return None
        raw = target.read_bytes()
        if hashlib.sha256(raw).hexdigest() != saved['sha256']:
            return None
        return saved['metadata']
    except (OSError, ValueError, KeyError, TypeError):
        return None


def store(entry, variant, key, origins, metadata):
    target = CACHE / (key + '.json.gz')
    atomic_json(request_path(entry, variant), {
        'revision': REVISION, 'catalog': catalog_stamp(), 'key': key,
        'sources': source_stamp(GAME, [s for s in origins if s and s.split(':', 1)[0]]),
        'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'metadata': metadata,
    })
