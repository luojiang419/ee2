"""独立展示库HTTP服务。只读副本，不导入转换器、不接受游戏根目录、不触发源目录回退。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit, parse_qs

ID = r'(?:[a-z0-9][a-z0-9-]{0,100})'

def atomic(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, stage = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    try:
        with os.fdopen(handle,'wb') as stream: stream.write(raw)
        os.replace(stage,path)
    finally:
        if os.path.exists(stage): os.unlink(stage)

def seed_bank(bank, sources):
    """仅迁移已有转换物，临时文件不被当作可用资源；旧副本不删除。"""
    marker=bank/'display-migration-v1.json'
    if marker.exists(): return
    for source in sources:
        source=Path(source)
        if not source.is_dir() or source.resolve()==bank.resolve(): continue
        for name in ['public','backgrounds/models']:
            base=source/name
            if not base.is_dir(): continue
            for file in base.rglob('*'):
                if file.is_file() and file.resolve().is_relative_to(source.resolve()) and file.name.endswith(('.glb','.json','.json.gz','.png')):
                    target=bank/file.relative_to(source)
                    if not target.exists(): atomic(target,file.read_bytes())
    atomic(marker,json.dumps({'complete':True,'originalsPreserved':True}).encode())

class DisplayBank:
    def __init__(self, root): self.root=Path(root).resolve();self.verified={}
    def intact(self, path, digest):
        if not digest:return True
        try:
            stat=path.stat();signature=(stat.st_size,stat.st_mtime_ns,digest)
            if self.verified.get(str(path))==signature:return True
            if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:return False
            self.verified[str(path)]=signature;return True
        except OSError:return False
    def metadata(self, identifier):
        if not re.fullmatch(ID,identifier): return None
        for category in ['aircraft','naval','land','air-defense','buildings','other']:
            directory=self.root/'backgrounds/models'/category/identifier
            try:
                data=json.loads((directory/'metadata.json').read_text(encoding='utf-8'))
                if (directory/'model.glb').is_file() and self.intact(directory/'model.glb',data.get('glbSha256')): return data,directory/'model.glb'
            except (OSError,ValueError): pass
        return None
    def file(self, relative):
        path=(self.root/'public'/relative).resolve()
        return path if path.is_relative_to((self.root/'public').resolve()) and path.is_file() else None
    def armory(self, entry, variant):
        if not re.fullmatch('[a-f0-9]{20}',str(entry)) or not isinstance(variant,str) or len(variant)>256: return None
        digest=hashlib.sha256(json.dumps([entry,variant],separators=(',',':')).encode()).hexdigest()
        try:
            saved=json.loads((self.root/'public/armory/cache/requests'/(digest+'.json')).read_text(encoding='utf-8'))
            if not re.fullmatch('[a-f0-9]{20}',saved['key']): return None
            asset=self.file('armory/cache/'+saved['key']+'.json.gz')
            if not asset or not self.intact(asset,saved.get('sha256')): return None
            return saved['metadata']
        except (OSError,ValueError,KeyError,TypeError): return None

def create_server(bank, token):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*_): pass
        def reply(self,status,raw,kind='application/json; charset=utf-8',gzip=False):
            if not isinstance(raw,bytes):raw=json.dumps(raw,ensure_ascii=False).encode()
            self.send_response(status);self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(raw)));self.send_header('Access-Control-Allow-Origin','*')
            self.send_header('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS')
            self.send_header('Access-Control-Allow-Headers','Content-Type');self.send_header('Cache-Control','no-store')
            if gzip:self.send_header('Content-Encoding','gzip')
            self.end_headers();self.wfile.write(raw)
        def pending(self):self.reply(409,{'prepareRequired':True,'error':'此模型尚未准备，游戏未运行时才能补齐'})
        def do_OPTIONS(self):self.reply(200,{})
        def do_GET(self):self.route()
        def do_POST(self):self.route()
        def do_DELETE(self):self.route()
        def route(self):
            try:
                parsed=urlsplit(self.path);path=unquote(parsed.path)
                if not path.startswith('/'+token+'/'):return self.reply(403,{'error':'请求来源无效'})
                path=path[len(token)+1:]
                if path=='/__game-assets/status':return self.reply(200,{'mode':'display-only','sourceReads':0,'conversions':0,'cacheRoot':str(bank.root)})
                if self.command=='POST' and path=='/__armory/load':
                    length=int(self.headers.get('Content-Length','0'))
                    if not 0<length<=2048:return self.reply(400,{'error':'请求长度无效'})
                    body=json.loads(self.rfile.read(length));data=bank.armory(body.get('id'),body.get('variant',''))
                    return self.reply(200,data) if data else self.pending()
                if self.command=='POST' and path=='/__game-assets/import':return self.pending()
                local=re.fullmatch('/__game-assets/local/(local-[a-f0-9-]{36})',path)
                if local and self.command in ['POST','DELETE']:
                    directory=bank.root/'backgrounds/models/other'/local[1]
                    if self.command=='DELETE':
                        for name in ['model.glb','metadata.json']:(directory/name).unlink(missing_ok=True)
                        return self.reply(200,{'removed':True})
                    size=int(self.headers.get('Content-Length','0'))
                    if not 20<=size<=300*1024*1024:return self.reply(400,{'error':'本地模型大小无效'})
                    raw=self.rfile.read(size)
                    if len(raw)!=size or raw[:4]!=b'glTF' or struct.unpack_from('<II',raw,4)!=(2,size):return self.reply(400,{'error':'GLB无效'})
                    length=struct.unpack_from('<I',raw,12)[0];doc=json.loads(raw[20:20+length])
                    if any(x.get('uri') and not x['uri'].startswith('data:') for x in [*doc.get('buffers',[]),*doc.get('images',[])]):return self.reply(400,{'error':'模型必须内嵌贴图'})
                    from display_bank_policy import trim_bank,BANK_LIMIT
                    trim_bank(bank.root,protected_id=local[1],limit=BANK_LIMIT-size)
                    meta={'id':local[1],'name':parse_qs(parsed.query).get('name',['本地模型'])[0][:200],'modelUrl':'/background-models/other/'+local[1]+'.glb','source':'local','glbSha256':hashlib.sha256(raw).hexdigest()}
                    atomic(directory/'model.glb',raw);atomic(directory/'metadata.json',json.dumps(meta,ensure_ascii=False).encode())
                    return self.reply(200,meta)
                match=re.fullmatch('/__game-assets/(metadata|use)/('+ID+')',path)
                if match:
                    result=bank.metadata(match[2])
                    if match[1]=='use':return self.reply(200,{'ready':bool(result)})
                    return self.reply(200,result[0]) if result else self.reply(404,{'error':'本地模型副本不存在'}) if match[2].startswith('local-') else self.pending()
                match=re.fullmatch('/background-models/[a-z-]+/('+ID+')'+r'\.glb',path) or re.fullmatch('/game-assets/('+ID+')'+r'\.glb',path)
                imported=re.fullmatch(r'/__game-assets/assets/([a-f0-9]{20})\.glb',path)
                if match or imported:
                    identifier=match[1] if match else 'game-'+imported[1];result=bank.metadata(identifier)
                    if result:return self.reply(200,result[1].read_bytes(),'model/gltf-binary')
                    target=bank.file(path.lstrip('/'))
                    return self.reply(200,target.read_bytes(),'model/gltf-binary') if target else self.pending()
                asset=re.fullmatch('/__armory/assets/([a-f0-9]{20})',path)
                target=bank.file('armory/cache/'+asset[1]+'.json.gz' if asset else path.lstrip('/'))
                if not target:return self.pending()
                kind='image/png' if target.suffix=='.png' else 'model/gltf-binary' if target.suffix=='.glb' else 'application/json; charset=utf-8'
                return self.reply(200,target.read_bytes(),kind,gzip=bool(asset))
            except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
            except Exception as error:self.reply(422,{'error':str(error)})
    return ThreadingHTTPServer(('127.0.0.1',0),Handler)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--bank',required=True);parser.add_argument('--handshake',required=True)
    parser.add_argument('--token',required=True);parser.add_argument('--parent',type=int,required=True);parser.add_argument('--seed',action='append',default=[])
    args=parser.parse_args();root=Path(args.bank).resolve();root.mkdir(parents=True,exist_ok=True)
    seed_bank(root,args.seed)
    server=create_server(DisplayBank(root),args.token)
    atomic(Path(args.handshake),json.dumps({'url':f'http://127.0.0.1:{server.server_port}/{args.token}','mode':'display-only'}).encode())
    if os.name=='nt':
        def watch():
            import ctypes
            from ctypes import wintypes
            ctypes.windll.kernel32.OpenProcess.restype=wintypes.HANDLE
            ctypes.windll.kernel32.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD]
            handle=ctypes.windll.kernel32.OpenProcess(0x100000,False,args.parent)
            if not handle:os._exit(0)
            ctypes.windll.kernel32.WaitForSingleObject(handle,0xFFFFFFFF);os._exit(0)
        threading.Thread(target=watch,daemon=True).start()
    server.serve_forever()

if __name__=='__main__':main()
