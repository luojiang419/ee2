"""游戏内持久模型源库：原ZIP/松散文件只读，完整副本可校验、增量修复。"""
from pathlib import Path
import hashlib
import json
import os
import tempfile
import time
import zipfile
from model_cache_support import atomic_json


def atomic_bytes(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, stage = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    try:
        with os.fdopen(handle, 'wb') as stream:stream.write(raw)
        os.replace(stage, path)
    finally:
        if os.path.exists(stage):os.unlink(stage)


class SourceStore:
    def __init__(self, game):
        self.game=Path(game).resolve()
        self.root=self.game/'.ee2x-cache/模型资源库'
        if not self.root.resolve().is_relative_to(self.game):raise ValueError('模型资源库路径越界')
        self.archives={}
        self.stats={'cacheHits':0,'archiveOpens':0,'decompressions':0,'looseReads':0,'writtenBytes':0}

    def paths(self, name):
        digest=hashlib.sha256(name.encode()).hexdigest()
        safe=name if Path(name).name==name and not any(c in name for c in '/\\:<>"|?*\0') and name.split('.')[0].lower() not in {'con','prn','aux','nul','com1','lpt1'} else digest+Path(name).suffix
        return self.root/'records'/digest[:2]/(digest+'.json'),self.root/'files'/digest[:2]/safe

    def read(self, name, item):
        relative=item.get('file') or item['archive']
        origin=(self.game/relative).resolve()
        if not origin.is_relative_to(self.game) or origin.is_relative_to(self.root):raise ValueError('原模型来源路径越界')
        stat=origin.stat();stamp=[stat.st_size,stat.st_mtime_ns]
        marker,target=self.paths(name)
        if not target.resolve().is_relative_to(self.root.resolve()) or not marker.resolve().is_relative_to(self.root.resolve()):raise ValueError('模型副本路径越界')
        try:
            saved=json.loads(marker.read_text('utf-8'))
            if saved.get('schema')==1 and saved['item']==item and saved['source']==stamp:
                raw=target.read_bytes()
                if len(raw)==saved['bytes'] and hashlib.sha256(raw).hexdigest()==saved['sha256']:
                    self.stats['cacheHits']+=1;return raw
        except (OSError,ValueError,KeyError):pass
        if 'file' in item:
            raw=origin.read_bytes();self.stats['looseReads']+=1
        else:
            opened=self.archives.get(relative)
            if opened is None or opened[0]!=stamp:
                if opened:opened[1].close()
                opened=(stamp,zipfile.ZipFile(origin));self.archives[relative]=opened;self.stats['archiveOpens']+=1
            raw=opened[1].read(item['member']);self.stats['decompressions']+=1
        # 来源在复制中变化时不发布错误版本，下次读取会重新准备。
        current=origin.stat()
        if [current.st_size,current.st_mtime_ns]!=stamp:raise ValueError('原模型来源正在更新，请稍后重试')
        atomic_bytes(target,raw)
        atomic_json(marker,{'schema':1,'item':item,'source':stamp,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
        self.stats['writtenBytes']+=len(raw)
        return raw

    def prepare(self, items):
        started=time.perf_counter();done=0;total_bytes=0
        status={'phase':'preparing','completed':0,'total':len(items),'bytes':0,'root':str(self.root)}
        atomic_json(self.root/'status.json',status)
        try:
            for name,item in sorted(items.items()):
                total_bytes+=len(self.read(name,item));done+=1
                if done%25==0:atomic_json(self.root/'status.json',{**status,'completed':done,'bytes':total_bytes})
            status.update(phase='complete',completed=done,bytes=total_bytes,seconds=time.perf_counter()-started,**self.stats)
            atomic_json(self.root/'status.json',status)
            (self.root/'说明.md').write_text('# 模型资源库\n\nfiles保存模型、贴图和动作的原始副本，records记录来源版本与SHA256。游戏原文件和ZIP均未修改。后续直接读取副本，源文件变化或副本损坏时只更新对应项。此目录由启动器管理，不作为游戏资源覆盖目录。\n',encoding='utf-8')
            return status
        except Exception:
            atomic_json(self.root/'status.json',{**status,'phase':'failed','completed':done,'bytes':total_bytes});raise

    def close(self):
        for _,archive in self.archives.values():archive.close()
        self.archives.clear()
