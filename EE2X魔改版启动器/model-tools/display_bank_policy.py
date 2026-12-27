"""展示副本磁盘预算：仅在准备/启动阶段清理可重建产物，保留未知文件与原游戏。"""
from pathlib import Path
import os
import re
import json
from model_cache_policy import PINNED_MODELS

BANK_LIMIT=1024*1024*1024

def trim_bank(root, protected_id=None, protected_asset=None, limit=BANK_LIMIT):
    root=Path(root).resolve()
    # Windows枚举已包含stat，避免为每个文件重复resolve/stat；不跟随链接。
    files={};pending=[root]
    while pending:
        with os.scandir(pending.pop()) as entries:
            for entry in entries:
                if entry.is_symlink():continue
                if entry.is_dir(follow_symlinks=False):pending.append(Path(entry.path))
                elif entry.is_file(follow_symlinks=False):
                    stat=entry.stat();files[Path(entry.path)]=(stat.st_size,stat.st_mtime_ns)
    total=sum(size for size,_ in files.values())
    if total<=limit:return total
    candidates=[]
    for folder,pattern in [('public/armory/cache','*.json.gz'),('raw-resources','*.bin')]:
        for file in (root/folder).glob(pattern):
            if re.fullmatch(r'[a-f0-9]{20}\.json\.gz' if pattern=='*.json.gz' else r'[a-f0-9]{64}\.bin',file.name) and file in files and file.name.removesuffix('.json.gz')!=protected_asset:candidates.append([file])
    for meta in (root/'backgrounds/models').glob('*/*/metadata.json'):
        identifier=meta.parent.name
        try:data=json.loads(meta.read_text(encoding='utf-8'))
        except (OSError,ValueError):continue
        if data.get('id')!=identifier or not data.get('glbSha256'):continue
        if identifier not in PINNED_MODELS and identifier!=protected_id:
            pair=[p for p in [meta.parent/'model.glb',meta] if p in files]
            if pair:candidates.append(pair)
    candidates.sort(key=lambda group:min(files[p][1] for p in group))
    for group in candidates:
        if total<=limit:break
        for file in group:
            size=files[file][0];file.unlink();total-=size
    if total>limit:raise ValueError('展示副本已超过1GiB预算，请移除不需要的本地模型后重试')
    return total
