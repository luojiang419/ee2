"""安装目录中的完整模型缓存：预设常驻，额外用户模型独立LRU。"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import threading
from model_cache_policy import PINNED_MODELS, USER_MODEL_LIMIT, MODEL_ID_PATTERN


class BackgroundCache:
    LIMIT = USER_MODEL_LIMIT
    CATEGORIES = {'航空': 'aircraft', '海军': 'naval', '陆地': 'land', '防空': 'air-defense', '建筑': 'buildings'}

    def __init__(self, root, on_evict=None):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.on_evict = on_evict
        self.verified = {}

    def entry(self, model_id):
        if not re.fullmatch(MODEL_ID_PATTERN, model_id):
            raise ValueError('背景模型编号无效')
        for category in [*self.CATEGORIES.values(), 'other']:
            path = self.root / category / model_id / 'model.glb'
            if not path.resolve().is_relative_to(self.root):
                raise ValueError('背景缓存路径超出目录')
            if path.is_file():
                return path

    def metadata(self, model_id):
        with self.lock:
            path = self.entry(model_id)
            try:
                return json.loads(path.with_name('metadata.json').read_text(encoding='utf-8')) if path else None
            except (OSError, ValueError):
                return None

    def read(self, model_id):
        with self.lock:
            path = self.entry(model_id)
            if not path:
                return None
            raw = path.read_bytes()
            if len(raw) < 20 or raw[:4] != b'glTF' or struct.unpack_from('<II', raw, 4) != (2, len(raw)):
                return None
            metadata = self.metadata(model_id) or {}
            signature = (path.stat().st_mtime_ns, len(raw), metadata.get('glbSha256'))
            if self.verified.get(model_id) != signature:
                if metadata.get('glbSha256') and hashlib.sha256(raw).hexdigest() != metadata['glbSha256']:
                    return None
                self.verified[model_id] = signature
            if model_id not in PINNED_MODELS:
                path.touch()
                self.verified[model_id] = (path.stat().st_mtime_ns, len(raw), metadata.get('glbSha256'))
            return raw

    def touch(self, model_id):
        with self.lock:
            path = self.entry(model_id)
            if path and model_id not in PINNED_MODELS:
                path.touch()
            return path is not None

    def remove(self, model_id):
        with self.lock:
            if model_id in PINNED_MODELS:
                return
            path = self.entry(model_id)
            if path and path.with_name('metadata.json').is_file():
                for name in ['model.glb', 'metadata.json']:
                    path.with_name(name).unlink(missing_ok=True)
                if not any(path.parent.iterdir()):
                    path.parent.rmdir()
                self.verified.pop(model_id, None)
                if self.on_evict:
                    self.on_evict(model_id)

    def store(self, model_id, source, metadata):
        with self.lock:
            category = self.CATEGORIES.get(metadata.get('category'), 'other')
            folder = self.root / category / model_id
            self.entry(model_id)
            if not folder.resolve().is_relative_to(self.root):
                raise ValueError('背景缓存路径超出目录')
            folder.mkdir(parents=True, exist_ok=True)
            target = folder / 'model.glb'
            source = Path(source)
            digest = hashlib.sha256(source.read_bytes()).hexdigest()
            existing = self.metadata(model_id)
            if not target.exists() or not existing or existing.get('glbSha256') != digest or self.read(model_id) is None:
                stage = folder / 'model.tmp'
                stage.unlink(missing_ok=True)
                try:
                    os.link(source, stage)
                except OSError:
                    shutil.copyfile(source, stage)
                stage.replace(target)
            if model_id not in PINNED_MODELS:
                target.touch()
            data = {**metadata, 'glbSha256': digest, 'cachePinned': model_id in PINNED_MODELS,
                    'modelUrl': f'/background-models/{category}/{model_id}.glb'}
            stage = folder / 'metadata.tmp'
            stage.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
            stage.replace(folder / 'metadata.json')
            self.verified.pop(model_id, None)
            for old_category in [*self.CATEGORIES.values(), 'other']:
                old_folder = self.root / old_category / model_id
                if old_folder != folder and old_folder.resolve().is_relative_to(self.root) and (old_folder / 'metadata.json').is_file():
                    for name in ['model.glb', 'metadata.json']:
                        (old_folder / name).unlink(missing_ok=True)
                    if not any(old_folder.iterdir()):
                        old_folder.rmdir()
            self.trim()
            return data

    def trim(self):
        with self.lock:
            entries = []
            for category in [*self.CATEGORIES.values(), 'other']:
                for path in (self.root / category).glob('*/model.glb'):
                    if path.resolve().is_relative_to(self.root) and re.fullmatch(MODEL_ID_PATTERN, path.parent.name) and path.with_name('metadata.json').is_file() and path.parent.name not in PINNED_MODELS:
                        entries.append(path)
            entries.sort(key=lambda p: (p.stat().st_mtime_ns, str(p)), reverse=True)
            for old in entries[self.LIMIT:]:
                self.remove(old.parent.name)
