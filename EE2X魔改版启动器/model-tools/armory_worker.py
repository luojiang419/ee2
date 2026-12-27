"""串行武备转换进程：复用导出模块；空闲退出，生命周期由原生Job预算控制。"""
import argparse
import contextlib
import gc
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import traceback
sys.path.insert(0,str(Path(__file__).resolve().parent))
from model_cache_support import atomic_json, database_stamp
from armory_relations import SCHEMA, REVISION


def serve(game, cache, idle_seconds=45):
    tools=Path(__file__).resolve().parent
    os.environ.update(EE2X_GAME_ROOT=str(game),EE2X_MODEL_CACHE=str(cache),PYTHONDONTWRITEBYTECODE='1')
    from armory_cache import lookup
    from display_bank_policy import trim_bank
    exporter=None
    def idle_timer():
        timer=threading.Timer(idle_seconds,lambda:os._exit(0));timer.daemon=True;timer.start();return timer
    timer=idle_timer()
    for line in sys.stdin:
        timer.cancel();started=time.perf_counter();request={};timings={}
        try:
            request=json.loads(line)
            if request.get('path')!='/__armory/load':raise ValueError('转换进程仅接受武备单位请求')
            body=json.loads(request.get('body') or '{}');identifier=body.get('id','');variant=body.get('variant','')
            if len(identifier)!=20 or any(c not in '0123456789abcdef' for c in identifier) or not isinstance(variant,str) or len(variant)>256:raise ValueError('单位或样式无效')
            catalog_started=time.perf_counter()
            identity=hashlib.sha256()
            for name in ['armory_catalog.py','armory_relations.py','armory_countries.py','game_unit_names.py','game_resources.py']:identity.update((tools/name).read_bytes())
            expected={'database':database_stamp(game),'schema':SCHEMA,'revision':REVISION,'scripts':identity.hexdigest()}
            marker=cache/'public/armory/source-state.json';catalog=marker.with_name('catalog.json')
            try:valid=catalog.is_file() and json.loads(marker.read_text('utf-8'))==expected
            except (OSError,ValueError):valid=False
            if not valid:
                subprocess.run([sys.executable,'-B',str(tools/'armory_catalog.py')],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180)
                atomic_json(marker,expected)
            timings['catalogMs']=(time.perf_counter()-catalog_started)*1000
            result=lookup(identifier,variant);cached=bool(result)
            if not result:
                export_started=time.perf_counter()
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    if exporter is None:exporter=importlib.import_module('armory_model')
                    exporter.export(identifier,variant)
                result=json.loads(output.getvalue().strip().splitlines()[-1])
                timings['exportMs']=(time.perf_counter()-export_started)*1000
                trim_started=time.perf_counter();trim_bank(cache,protected_asset=result['url'].removeprefix('/__armory/assets/'))
                timings['trimMs']=(time.perf_counter()-trim_started)*1000
            reply={'ok':True,'result':result,'cached':cached}
        except Exception as error:
            traceback.print_exc(file=sys.stderr);reply={'ok':False,'error':f'{type(error).__name__}: {error}'}
        timings['totalMs']=(time.perf_counter()-started)*1000
        reply.update(requestId=request.get('requestId'),pid=os.getpid(),timings=timings)
        print(json.dumps(reply,ensure_ascii=False,separators=(',',':')),flush=True)
        gc.collect();timer=idle_timer()
    timer.cancel()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--game',required=True);parser.add_argument('--cache',required=True)
    args=parser.parse_args();serve(Path(args.game).resolve(strict=True),Path(args.cache).resolve())
