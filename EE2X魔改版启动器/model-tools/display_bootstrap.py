"""仅在非游戏期间迁移/检查来源，随后进入不访问原目录的展示服务。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from display_server import seed_bank,atomic

def valid_sources(game, sources):
    if not sources: return False
    for relative,size,mtime in sources:
        path=(game/relative).resolve()
        if not path.is_relative_to(game):return False
        try:
            stat=path.stat()
            if [stat.st_size,stat.st_mtime_ns]!=[size,mtime]:return False
        except FileNotFoundError:
            if size is not None or mtime is not None:return False
    return True

def source_fingerprint(game):
    rows=[]
    # Windows目录枚举已附带尺寸/时间，复用DirEntry元信息，避免每个资产再次stat。
    # 输出指纹与原全树规则相同，继续识别松散资产新增、删除及更新。
    pending=[(game,'')]
    extensions={'.zip','.nif','.nifcache','.kf','.texcache','.dds','.tga','.png','.bmp','.jpg','.jpeg'}
    while pending:
        directory,prefix=pending.pop()
        with os.scandir(directory) as entries:
            for entry in entries:
                relative=prefix+entry.name
                if entry.is_dir(follow_symlinks=False):
                    if entry.name.lower() not in ['.ee2x-cache','.segra-cache']:
                        pending.append((entry.path,relative+'/'))
                elif os.path.splitext(entry.name)[1].lower() in extensions:
                    stat=entry.stat();rows.append((relative,stat.st_size,stat.st_mtime_ns))
    return hashlib.sha256(json.dumps(sorted(rows),separators=(',',':')).encode()).hexdigest()

def validate_bank(bank, game):
    marker=bank/'source-snapshot.json'
    fingerprint=source_fingerprint(game)
    previous=json.loads(marker.read_text(encoding='utf-8')) if marker.exists() else {}
    changed=bool(previous) and previous.get('fingerprint')!=fingerprint
    for file in (bank/'backgrounds/models').rglob('metadata.json'):
        try:data=json.loads(file.read_text(encoding='utf-8'))
        except (OSError,ValueError):continue
        if data.get('source')=='local':continue
        if changed or not valid_sources(game,data.get('sourceStamp')):
            file.unlink(missing_ok=True);file.with_name('model.glb').unlink(missing_ok=True)
    for file in (bank/'public/armory/cache/requests').glob('*.json'):
        try:data=json.loads(file.read_text(encoding='utf-8'))
        except (OSError,ValueError):continue
        if changed or not valid_sources(game,data.get('sources')):file.unlink(missing_ok=True)
    for folder in ['game-assets','carrier-cinema']:
        manifest=bank/'public'/folder/'manifest.json'
        try:data=json.loads(manifest.read_text(encoding='utf-8'))
        except (OSError,ValueError):continue
        models=data.get('models',[])
        if isinstance(models,dict):models=models.values()
        for row in models:
            if isinstance(row,dict) and (changed or not valid_sources(game,row.get('sourceStamp'))):
                identifier=row.get('id','')
                if identifier and all(c.isalnum() or c=='-' for c in identifier):(manifest.parent/(identifier+'.glb')).unlink(missing_ok=True)
    databases=['zips/db.zip','zips/db_155.zip','zips_ee2x/EE2X_db.zip','zips_ee2x/EE2X_db_155.zip','zips_ee2x/EE2X_db_156.zip']
    stamps=[]
    for relative in sorted(databases):
        try:stat=(game/relative).stat();stamps.append([relative,stat.st_size,stat.st_mtime_ns])
        except FileNotFoundError:stamps.append([relative,None,None])
    for folder in ['armory','game-library']:
        state=bank/'public'/folder/'source-state.json'
        try:saved=json.loads(state.read_text(encoding='utf-8'))
        except (OSError,ValueError):saved=None
        if changed or (saved.get('database') if isinstance(saved,dict) else saved)!=stamps:
            (state.parent/'catalog.json').unlink(missing_ok=True);state.unlink(missing_ok=True)
            (bank/'public/armory/resource-index.json').unlink(missing_ok=True)
    atomic(marker,json.dumps({'fingerprint':fingerprint,'validationComplete':True}).encode())

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--game',required=True);parser.add_argument('--bank',required=True)
    parser.add_argument('--seed',action='append',default=[])
    args,remaining=parser.parse_known_args();bank=Path(args.bank).resolve();bank.mkdir(parents=True,exist_ok=True)
    seed_bank(bank,args.seed);validate_bank(bank,Path(args.game).resolve(strict=True))
    from display_bank_policy import trim_bank
    trim_bank(bank)
    # 展示主模块只获得bank及握手参数，后续请求不再校验或回退原游戏。
    sys.argv=[sys.argv[0],'--bank',str(bank),*remaining]
    from display_server import main as serve
    serve()

if __name__=='__main__':main()
