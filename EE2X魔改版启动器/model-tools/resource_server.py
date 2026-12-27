"""启动器安装目录模型服务：预设后台预热，热请求只读取完整持久缓存。"""
import argparse
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit, parse_qs
sys.path.insert(0, str(Path(__file__).resolve().parent))
from background_cache import BackgroundCache
from naval_preset_bindings import BINDING_REVISION, PRESETS
from model_cache_policy import PINNED_MODELS, CARRIER_ASSETS, MODEL_ID_PATTERN
from model_cache_support import atomic_json, cache_revision, current, database_stamp, migrate, source_stamp
from armory_relations import SCHEMA as ARMORY_SCHEMA, REVISION as ARMORY_REVISION


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--game', required=True)
    parser.add_argument('--cache', required=True)
    parser.add_argument('--handshake')
    parser.add_argument('--prepare-only')
    parser.add_argument('--result')
    parser.add_argument('--backgrounds')
    parser.add_argument('--legacy-cache')
    parser.add_argument('--legacy-backgrounds')
    parser.add_argument('--token', default='')
    parser.add_argument('--parent', type=int, default=0)
    parser.add_argument('--prewarm', action='store_true')
    args = parser.parse_args()
    game = Path(args.game).resolve(strict=True)
    cache = Path(args.cache).resolve()
    if (cache == game or cache.is_relative_to(game)) and cache != game / '.ee2x-cache/models-v1':
        raise ValueError('游戏内缓存仅允许使用独立.ee2x-cache/models-v1目录')
    cache.mkdir(parents=True, exist_ok=True)
    os.environ.update(EE2X_GAME_ROOT=str(game), EE2X_MODEL_CACHE=str(cache), PYTHONDONTWRITEBYTECODE='1')
    from armory_cache import lookup as armory_cached
    tools = Path(__file__).resolve().parent
    public = cache / 'public'
    public.mkdir(exist_ok=True)
    gate = threading.RLock()
    catalog_gate = threading.RLock()
    background_catalog_gate = threading.RLock()
    armory_gate = threading.RLock()
    revision = cache_revision(tools)
    ready = threading.Event()
    first_background_request = threading.Event()
    foreground_condition = threading.Condition()
    foreground_pending = 0
    foreground_idle_after = 0.0
    preferred_background = None
    diagnostics = {'conversions': 0, 'catalogBuilds': 0, 'subprocesses': 0, 'armoryCacheHits': 0, 'armoryExports': 0}
    status = {'phase': 'waiting', 'ready': [], 'failed': {}, 'total': len(PINNED_MODELS) + len(CARRIER_ASSETS)}

    def evict_conversion(model_id):
        if not model_id.startswith('game-'):
            return
        target = public / ('game-imports/' + model_id[5:] + '.glb')
        if target.resolve().is_relative_to(public.resolve()):
            target.unlink(missing_ok=True)

    backgrounds = BackgroundCache(args.backgrounds or cache / 'backgrounds/models', evict_conversion)

    def prefer_background(identifier):
        nonlocal preferred_background, foreground_idle_after
        with foreground_condition:
            if identifier:
                preferred_background = identifier
            foreground_idle_after = time.monotonic() + 2.5
            first_background_request.set()
            foreground_condition.notify_all()

    @contextlib.contextmanager
    def foreground_job():
        nonlocal foreground_pending
        with foreground_condition:
            foreground_pending += 1
        try:
            with gate:
                yield
        finally:
            with foreground_condition:
                foreground_pending -= 1
                foreground_condition.notify_all()

    @contextlib.contextmanager
    def background_job():
        # 当前模型请求和首帧解码期间，让后台批量转换保持空闲。
        with foreground_condition:
            while foreground_pending or time.monotonic() < foreground_idle_after:
                foreground_condition.wait(timeout=.05)
        with gate:
            yield

    def run(script, *params):
        diagnostics['subprocesses'] += 1
        result = subprocess.run([sys.executable, '-B', '-u', str(tools / script), *params],
                                cwd=tools, capture_output=True, encoding='utf-8', errors='replace',
                                env={**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'},
                                timeout=180, creationflags=0x08000000 if os.name == 'nt' else 0)
        if result.returncode:
            raise ValueError(result.stderr.strip()[-1200:] or '游戏原资产暂不可读取')
        return json.loads(result.stdout.strip().splitlines()[-1]) if result.stdout.strip() else {}

    def catalog(armory=False):
        # 目录更新有自己的锁，不等待背景预设或航母场景转换。
        with catalog_gate if armory else background_catalog_gate:
            return build_catalog(armory)

    def build_catalog(armory=False):
        stamp = database_stamp(game)
        if armory:
            armory_path = public / 'armory/catalog.json'
            armory_marker = public / 'armory/source-state.json'
            identity = hashlib.sha256()
            for name in ['armory_catalog.py', 'armory_relations.py', 'armory_countries.py', 'game_unit_names.py', 'game_resources.py']:
                identity.update((tools / name).read_bytes())
            expected = {'database': stamp, 'schema': ARMORY_SCHEMA, 'revision': ARMORY_REVISION, 'scripts': identity.hexdigest()}
            try:
                previous = json.loads(armory_marker.read_text(encoding='utf-8'))
                valid = armory_path.exists() and previous == expected
            except (OSError, ValueError):
                valid = False
            if not valid:
                run('armory_catalog.py')
                atomic_json(armory_marker, expected)
            return {}
        path = public / 'game-library/catalog.json'
        data = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        marker = public / 'game-library/source-state.json'
        old = json.loads(marker.read_text(encoding='utf-8')) if marker.exists() else None
        if data.get('backgroundCatalogVersion', 0) < 4 or old != stamp or not (public / 'game-library/preset-bindings.json').exists():
            # 数据库变化时重建索引，完整背景副本仍由各自来源stat决定是否失效。
            if old is not None and old != stamp:
                (public / 'armory/resource-index.json').unlink(missing_ok=True)
            run('game-library.py', '--catalog')
            diagnostics['catalogBuilds'] += 1
            atomic_json(marker, stamp)
            data = json.loads(path.read_text(encoding='utf-8'))
        return data

    def armory_model(identifier, variant=''):
        if not re.fullmatch('[a-f0-9]{20}', identifier) or not isinstance(variant, str) or len(variant) > 256:
            raise ValueError('模型编号或样式无效')
        with armory_gate:
            catalog(True)
            cached = armory_cached(identifier, variant)
            if cached:
                diagnostics['armoryCacheHits'] += 1
                return cached
            diagnostics['armoryExports'] += 1
            return run('armory_model.py', identifier, variant)

    def builtin(name):
        import importlib.util
        spec = importlib.util.spec_from_file_location('converter', tools / 'convert-game-models.py')
        converter = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(converter)
        source = next((row for row in converter.SOURCES if row[0] == name), None)
        if source is None:
            raise ValueError('游戏模型不存在')
        from game_resources import GameResources
        resources = GameResources()
        catalog()
        binding = json.loads((public / 'game-library/preset-bindings.json').read_text(encoding='utf-8')).get(name)
        if binding:
            source = (source[0], binding['modelKey'], *source[2:])
        index = {key: [game / item['file']] for key, item in resources.items.items() if 'file' in item}
        converter.OUT.mkdir(parents=True, exist_ok=True)
        with contextlib.redirect_stdout(io.StringIO()):
            report = converter.convert(*source, index, resources=resources, binding=binding)
        report['cacheRevision'] = revision
        report['sourceStamp'] = source_stamp(game, [report['source'], *[t['source'] for t in report.get('textures', [])]])
        manifest = public / 'game-assets/manifest.json'
        previous = json.loads(manifest.read_text(encoding='utf-8'))['models'] if manifest.exists() else []
        atomic_json(manifest, {'models': [m for m in previous if m['id'] != name] + [report]})
        diagnostics['conversions'] += 1
        return report

    def usable(model_id, metadata):
        return metadata and (metadata.get('source') == 'local' or current(metadata, game, revision)) and (model_id not in PRESETS or metadata.get('bindingRevision') == BINDING_REVISION)

    def model_copy(model_id, refresh=False):
        saved = backgrounds.metadata(model_id)
        if usable(model_id, saved) and not refresh and backgrounds.read(model_id) is not None:
            return saved
        if model_id.startswith('local-'):
            if saved and backgrounds.read(model_id) is not None:
                return saved
            raise FileNotFoundError('本地模型缓存暂不可用，请从收藏中的原文件重新恢复')
        ready.wait()
        rows = catalog()['models']
        row = next((r for r in rows if r['modelId'] == model_id or 'game-' + r['id'] == model_id), None)
        if not row:
            raise ValueError('游戏模型不存在，请重新添加')
        canonical_id = row['modelId']
        manifest = public / 'game-assets/manifest.json'
        previous = json.loads(manifest.read_text(encoding='utf-8'))['models'] if manifest.exists() else []
        converted = next((m for m in previous if m['id'] == canonical_id), {})
        target = public / ('game-assets/' + canonical_id + '.glb' if row['builtin'] else 'game-imports/' + row['id'] + '.glb')
        if row['builtin']:
            stale = not current(converted, game, revision) or not target.exists()
            if not stale and converted.get('glbSha256'):
                stale = hashlib.sha256(target.read_bytes()).hexdigest() != converted['glbSha256']
            if stale:
                converted = builtin(canonical_id)
        elif not usable(model_id, saved) or backgrounds.read(model_id) is None:
            # 强制过期转换重建，但只在新的转换成功后替换完整背景副本。
            target.unlink(missing_ok=True)
            diagnostics['conversions'] += 1
        data = run('game-library.py', '--import-model', row['id'])
        origins = data.get('sourceFiles', [row['source']])
        if row['builtin']:
            origins = [converted['source'], *[t['source'] for t in converted.get('textures', [])]]
        data.update(cacheRevision=revision, sourceStamp=source_stamp(game, origins))
        return backgrounds.store(model_id, target, {**data, 'id': model_id})

    def carrier_assets(identifier=None):
        manifest = public / 'carrier-cinema/manifest.json'
        rows = json.loads(manifest.read_text(encoding='utf-8'))['models'] if manifest.exists() else []
        wanted = (identifier,) if identifier else CARRIER_ASSETS
        for name in wanted:
            row = next((r for r in rows if r['id'] == name), {})
            target = public / 'carrier-cinema' / (name + '.glb')
            complete = current(row, game, revision) and target.is_file()
            if complete and hashlib.sha256(target.read_bytes()).hexdigest() == row.get('glbSha256'):
                continue
            run('export_carrier_cinema.py', '--model', name)
            data = json.loads(manifest.read_text(encoding='utf-8'))
            for converted in data['models']:
                if converted['id'] == name:
                    converted.update(cacheRevision=revision, sourceStamp=source_stamp(game, [converted['source'], *[t['source'] for t in converted.get('textures', [])]]))
            atomic_json(manifest, data)
            rows = data['models']
            diagnostics['conversions'] += 1

    def cached_carrier(identifier):
        try:
            rows = json.loads((public / 'carrier-cinema/manifest.json').read_text(encoding='utf-8'))['models']
            row = next((r for r in rows if r['id'] == identifier), {})
            if not current(row, game, revision):
                return None
            raw = (public / 'carrier-cinema' / (identifier + '.glb')).read_bytes()
            return raw if hashlib.sha256(raw).hexdigest() == row.get('glbSha256') else None
        except (OSError, ValueError, KeyError):
            return None

    def prepare():
        started = time.perf_counter()
        try:
            migrate(cache, backgrounds.root, Path(args.legacy_cache).resolve() if args.legacy_cache else None,
                    Path(args.legacy_backgrounds).resolve() if args.legacy_backgrounds else None)
            backgrounds.trim()
        except Exception as error:
            status['failed']['migration'] = str(error)
        finally:
            ready.set()
        if not args.prewarm:
            return
        status['phase'] = 'preparing'
        # 等待前端实际选择；前台直接读取/转换当前模型，其余工作让出首帧。
        first_background_request.wait(timeout=1.5)
        ordered = ([preferred_background] if preferred_background in PINNED_MODELS else [])
        ordered += [model for model in PINNED_MODELS if model not in ordered]
        for identifier in ordered:
            try:
                with background_job():
                    model_copy(identifier)
                status['ready'].append(identifier)
            except Exception as error:
                status['failed'][identifier] = str(error)
            time.sleep(.025)
        try:
            with armory_gate:
                catalog(True)
                entries = json.loads((public / 'armory/catalog.json').read_text(encoding='utf-8'))['entries']
                initial = next((e for e in entries if e['unitId'] == 'LightInfantry' and e['epoch'] == 1 and e['model']), None)
                if initial:
                    armory_model(initial['id'])
        except Exception as error:
            status['failed']['armory-first-frame'] = str(error)
        for identifier in CARRIER_ASSETS:
            try:
                with background_job():
                    carrier_assets(identifier)
                status['ready'].append(identifier)
            except Exception as error:
                status['failed'][identifier] = str(error)
            time.sleep(.025)
        try:
            with background_job():
                if not (public / 'armory/aircraft-effects/catalog.json').exists():
                    run('export_aircraft_exhaust.py')
        except Exception as error:
            status['failed']['optional-exhaust'] = str(error)
        status.update(phase='complete' if len(status['ready']) == status['total'] else 'partial', seconds=time.perf_counter() - started)
        atomic_json(cache / 'preload-status.json', status)

    if args.prepare_only:
        ready.set()
        request = json.loads(Path(args.prepare_only).read_text(encoding='utf-8'))
        path = request['path']
        body = json.loads(request.get('body') or '{}')
        result = {}
        match = re.fullmatch('/(?:__game-assets/metadata|__game-assets/use)/(' + MODEL_ID_PATTERN + ')', path)
        background = re.fullmatch('/background-models/[a-z-]+/(' + MODEL_ID_PATTERN + r')\.glb', path) or re.fullmatch('/game-assets/(' + MODEL_ID_PATTERN + r')\.glb', path)
        imported = re.fullmatch(r'/__game-assets/assets/([a-f0-9]{20})\.glb', path)
        carrier = re.fullmatch(r'/carrier-cinema/([a-z0-9]+)\.glb', path)
        if path == '/__game-assets/source-store':
            from game_resources import GameResources
            resources=GameResources()
            try:result=resources.prepare_source_store()
            finally:resources.close()
        elif path == '/__armory/load':
            result = armory_model(body.get('id', ''), body.get('variant', ''))
        elif path == '/__game-assets/import':
            row = next((r for r in catalog()['models'] if r['id'] == body.get('id')), None)
            if not row:
                raise ValueError('模型不存在')
            result = model_copy(row['modelId'])
        elif match or background or imported:
            result = model_copy(match[1] if match else background[1] if background else 'game-' + imported[1])
        elif carrier and carrier[1] in CARRIER_ASSETS:
            carrier_assets(carrier[1])
        elif path == '/armory/catalog.json':
            from display_bootstrap import validate_bank
            validate_bank(cache, game)
            catalog(True)
        elif path.startswith('/game-library/') or path.startswith('/game-icons/'):
            catalog()
        elif path.startswith('/armory/icons/'):
            catalog(True)
        elif path.startswith('/armory/aircraft-effects/'):
            run('export_aircraft_exhaust.py')
        else:
            raise ValueError('不支持准备该展示资源')
        from display_bank_policy import trim_bank
        asset = result.get("url", "").removeprefix("/__armory/assets/")
        trim_bank(cache, protected_id=result.get("id"), protected_asset=asset)
        if args.result:
            atomic_json(Path(args.result), result)
        return

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def headers_for(self, code, content_type='application/json; charset=utf-8'):
            self.send_response(code)
            self.send_header('Content-Type', content_type)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Cache-Control', 'no-store')

        def reply(self, code, data):
            self.headers_for(code)
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode())

        def do_OPTIONS(self):
            self.headers_for(204)
            self.end_headers()

        def do_GET(self):
            self.handle_request()

        def do_POST(self):
            self.handle_request()

        def do_DELETE(self):
            self.handle_request()

        def handle_request(self):
            try:
                parsed = urlsplit(self.path)
                prefix = '/' + args.token
                path = unquote(parsed.path)
                if not path.startswith(prefix + '/'):
                    return self.reply(403, {'error': '请求来源无效'})
                path = path[len(prefix):]
                if path == '/__game-assets/status':
                    return self.reply(200, {**status, 'diagnostics': dict(diagnostics), 'cacheRoot': str(cache), 'backgroundRoot': str(backgrounds.root)})
                local = re.fullmatch(r'/__game-assets/local/(local-[a-f0-9-]{36})', path)
                if local and self.command == 'POST':
                    size = int(self.headers.get('Content-Length', '0'))
                    if not 20 <= size <= 300 * 1024 * 1024:
                        raise ValueError('本地GLB大小应在20字节至300MiB之间')
                    raw = self.rfile.read(size)
                    if len(raw) != size or raw[:4] != b'glTF' or struct.unpack_from('<II', raw, 4) != (2, size):
                        raise ValueError('GLB内容无效')
                    length = struct.unpack_from('<I', raw, 12)[0]
                    doc = json.loads(raw[20:20 + length])
                    if any(item.get('uri') and not item['uri'].startswith('data:') for item in [*doc.get('buffers', []), *doc.get('images', [])]):
                        raise ValueError('本地模型必须内嵌贴图与缓冲')
                    ready.wait()
                    with gate:
                        upload = cache / 'local-upload.glb.tmp'
                        upload.write_bytes(raw)
                        try:
                            name = parse_qs(parsed.query).get('name', ['本地模型'])[0][:200]
                            data = backgrounds.store(local[1], upload, {'id': local[1], 'name': name, 'source': 'local', 'category': '本地', 'kind': 'rigid', 'defaultScale': 1.3})
                        finally:
                            upload.unlink(missing_ok=True)
                    return self.reply(200, data)
                if local and self.command == 'DELETE':
                    backgrounds.remove(local[1])
                    return self.reply(200, {'removed': True})
                usage = re.fullmatch('/__game-assets/use/(' + MODEL_ID_PATTERN + ')', path)
                if self.command == 'POST' and usage:
                    ready.wait()
                    saved = backgrounds.metadata(usage[1])
                    cached = usable(usage[1], saved) and backgrounds.read(usage[1]) is not None
                    return self.reply(200, {'ready': bool(cached)})
                background = re.fullmatch('/background-models/(aircraft|naval|land|air-defense|buildings|other)/(' + MODEL_ID_PATTERN + r')\.glb', path)
                legacy = re.fullmatch(r'/game-assets/([a-z0-9]+)\.glb', path)
                imported = re.fullmatch(r'/__game-assets/assets/([a-f0-9]{20})\.glb', path)
                model_id = background[2] if background else legacy[1] if legacy else 'game-' + imported[1] if imported else None
                metadata = re.fullmatch('/__game-assets/metadata/(' + MODEL_ID_PATTERN + ')', path)
                if self.command == 'GET' and (model_id or metadata):
                    identifier = model_id or metadata[1]
                    prefer_background(identifier)
                    ready.wait()
                    saved = backgrounds.metadata(identifier)
                    raw = backgrounds.read(identifier) if usable(identifier, saved) else None
                    if raw is None:
                        if identifier.startswith('local-'):
                            return self.reply(404, {'error': '本地模型缓存已淘汰，可从收藏原文件恢复'})
                        with foreground_job():
                            saved = model_copy(identifier, refresh=bool(metadata))
                            raw = backgrounds.read(identifier)
                    if metadata:
                        return self.reply(200, saved)
                    if raw is None:
                        raise ValueError('模型缓存未生成完整文件')
                    self.headers_for(200, 'model/gltf-binary')
                    self.end_headers()
                    self.wfile.write(raw)
                    return
                ready.wait()
                carrier = re.fullmatch(r'/carrier-cinema/([a-z0-9]+)\.glb', path)
                if self.command == 'GET' and carrier and carrier[1] in CARRIER_ASSETS:
                    prefer_background(None)
                    raw = cached_carrier(carrier[1])
                    if raw is None:
                        with foreground_job():
                            carrier_assets(carrier[1])
                            raw = cached_carrier(carrier[1])
                    if raw is None:
                        raise ValueError('航母场景模型缓存未生成完整文件')
                    self.headers_for(200, 'model/gltf-binary')
                    self.end_headers()
                    self.wfile.write(raw)
                    return
                if self.command == 'POST' and path == '/__armory/load':
                    size = int(self.headers.get('Content-Length', '0'))
                    if not 0 < size <= 2048:
                        raise ValueError('请求长度无效')
                    body = json.loads(self.rfile.read(size))
                    return self.reply(200, armory_model(body.get('id', ''), body.get('variant', '')))
                if self.command == 'GET' and path == '/armory/catalog.json':
                    catalog(True)
                    self.headers_for(200)
                    self.end_headers()
                    self.wfile.write((public / 'armory/catalog.json').read_bytes())
                    return
                asset = re.fullmatch('/__armory/assets/([a-f0-9]{20})', path)
                if self.command == 'GET' and asset:
                    target = public / 'armory/cache' / (asset[1] + '.json.gz')
                    raw = target.read_bytes()
                    self.headers_for(200)
                    self.send_header('Content-Encoding', 'gzip')
                    self.end_headers()
                    self.wfile.write(raw)
                    return
                # 航母/图标命中也不等待后台转换锁。
                if path.startswith(('/carrier-cinema/', '/game-icons/', '/armory/icons/', '/armory/aircraft-effects/')):
                    target = (public / path.lstrip('/')).resolve()
                    if target.is_relative_to(public.resolve()) and target.is_file():
                        self.headers_for(200, 'model/gltf-binary' if target.suffix == '.glb' else 'image/png' if target.suffix == '.png' else 'application/json; charset=utf-8')
                        self.end_headers()
                        self.wfile.write(target.read_bytes())
                        return
                with foreground_job():
                    if self.command == 'POST':
                        size = int(self.headers.get('Content-Length', '0'))
                        if not 0 < size <= 2048:
                            raise ValueError('请求长度无效')
                        body = json.loads(self.rfile.read(size))
                        if not re.fullmatch('[a-f0-9]{20}', body.get('id', '')):
                            raise ValueError('模型编号无效')
                        if path == '/__game-assets/import':
                            row = next((r for r in catalog()['models'] if r['id'] == body['id']), None)
                            if not row:
                                raise ValueError('模型不存在')
                            return self.reply(200, model_copy(row['modelId']))
                        raise ValueError('接口不存在')
                    if path.startswith('/game-icons/'):
                        catalog()
                    if path == '/game-library/catalog.json':
                        catalog()
                    elif path == '/armory/catalog.json':
                        catalog(True)
                    if path.startswith('/carrier-cinema/'):
                        carrier_assets()
                    if path.startswith('/armory/aircraft-effects/'):
                        try:
                            run('export_aircraft_exhaust.py')
                        except Exception:
                            return self.reply(200, {'models': {}, 'texture': ''})
                    asset = re.fullmatch('/__armory/assets/([a-f0-9]{20})', path)
                    if asset:
                        target = public / 'armory/cache' / (asset[1] + '.json.gz')
                        self.headers_for(200)
                        self.send_header('Content-Encoding', 'gzip')
                        self.end_headers()
                        self.wfile.write(target.read_bytes())
                        return
                    target = (public / path.lstrip('/')).resolve()
                    if not target.is_relative_to(public.resolve()) or not target.is_file():
                        return self.reply(404, {'error': '本机游戏未提供该资源'})
                    self.headers_for(200, 'model/gltf-binary' if target.suffix == '.glb' else 'image/png' if target.suffix == '.png' else 'application/json; charset=utf-8')
                    self.end_headers()
                    self.wfile.write(target.read_bytes())
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as error:
                self.reply(422, {'error': str(error)})

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    atomic_json(Path(args.handshake), {'url': f'http://127.0.0.1:{server.server_port}/{args.token}'})
    threading.Thread(target=prepare, daemon=True).start()
    if args.parent and os.name == 'nt':
        def parent_watch():
            import ctypes
            handle = ctypes.windll.kernel32.OpenProcess(0x100000, False, args.parent)
            if handle:
                ctypes.windll.kernel32.WaitForSingleObject(handle, 0xFFFFFFFF)
                os._exit(0)
        threading.Thread(target=parent_watch, daemon=True).start()
    server.serve_forever()


if __name__ == '__main__':
    main()
