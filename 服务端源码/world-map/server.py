"""EE2X 三维在线地图：业务库只读，IP 定位仅在后台，公开响应不含 IP。"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import math
import mimetypes
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / 'static'
DATABASE = Path(os.environ.get('WORLD_MAP_DATABASE', '/www/APP/yuanhang-data/users.db'))
STATE = Path(os.environ.get('WORLD_MAP_STATE', '/var/lib/ee2x-world-map'))
ONLINE_SECONDS = 300
REFRESH_SECONDS = 15
GEO_TTL = 7 * 86400
MAX_GEO_PER_CYCLE = 15
GEO_CACHE_VERSION = 2
LIVE_SESSION_SECONDS = 90
AREAS = json.loads((STATIC / 'data/cities.json').read_text(encoding='utf-8'))
PROVINCES = {str(a['adcode']): a for a in AREAS if a['level'] == 'province'}


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def public_ip(value):
    """拒绝代理链、内网和非地址内容；不信任浏览器提供的定位 IP。"""
    try:
        address = ipaddress.ip_address(str(value).strip())
        if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
            address = address.ipv4_mapped
        return str(address) if address.is_global else None
    except ValueError:
        return None


def online_users(database=DATABASE, now=None):
    now = time.time() if now is None else now
    cutoff = datetime.fromtimestamp(now - ONLINE_SECONDS, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    connection = sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)
    try:
        connection.execute('PRAGMA query_only=ON')
        connection.row_factory = sqlite3.Row
        return [dict(row) for row in connection.execute(
            'SELECT id, username, ip, launcher_status, last_seen, avatar, rank_tier, combat_power, rank_wins, rank_losses FROM users '
            'WHERE is_online=1 AND last_seen>? ORDER BY id', (cutoff,))]
    finally:
        connection.close()


def normalize_location(data):
    if data.get('success') is False or not data.get('city'):
        raise ValueError('城市定位不可用')
    lat, lon = float(data['latitude']), float(data['longitude'])
    if not math.isfinite(lat) or not math.isfinite(lon) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError('定位坐标无效')
    country = str(data.get('country_code', '')).upper()[:2]
    location = {'country': '中国' if country == 'CN' else str(data.get('country', country))[:80],
                'countryCode': country, 'region': str(data.get('region', ''))[:80],
                'city': str(data['city'])[:80], 'latitude': lat, 'longitude': lon,
                'provinceCode': None, 'accuracy': 'city', 'source': 'ip', 'coordinateMode': 'provider'}
    if country == 'CN':
        # 省码仅用于区划关联；不按坐标猜城市，也不替换服务返回的名称或位置。
        suffix = r'(?:省|市|(?:壮族|回族|维吾尔)?自治区|特别行政区)$'
        region = re.sub(suffix, '', location['region'].strip())
        for code, province in PROVINCES.items():
            if region and re.sub(suffix, '', province['name']) == region:
                location['provinceCode'] = code
                break
    return location


def fetch_json(url, limit=6_000_000, timeout=10):
    request = urllib.request.Request(url, headers={'User-Agent': 'EE2X-WorldMap/1.0', 'Accept': 'application/json'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read(limit + 1)
        if len(body) > limit:
            raise ValueError('响应体过大')
        return json.loads(body)


def locate(ip):
    return normalize_location(fetch_json('https://ipwho.is/' + ip + '?lang=zh-CN', 65536))


def fetch_live_sessions():
    origin = os.environ.get('WORLD_MAP_LIVE_ORIGIN', 'http://115.231.35.105:4002').rstrip('/')
    value = fetch_json(origin+'/api/live-match/sessions', 2_000_000, timeout=6)
    if not isinstance(value, dict) or not isinstance(value.get('sessions'), list):
        raise ValueError('实时对局响应无效')
    return value['sessions']


def attach_live_games(result, sessions, available=True, now=None):
    """只按已确认账号ID关联，不按昵称猜测；坐标仍取玩家各自的IP定位。"""
    now = time.time() if now is None else now
    players = {str(player['id']): player for city in result['cities'] for player in city['players']}
    players.update({str(player['id']): player for player in result['unknown']})
    for player in players.values():
        player['game'] = None
    result['games'], result['gamesStatus'] = [], 'ready' if available else 'unavailable'
    if not available:
        return result
    candidates = []
    for session in sessions:
        if not isinstance(session, dict) or session.get('stale') or session.get('endedAt') or session.get('finishedAt'):
            continue
        if str(session.get('status','')).lower() in ('ended','finished','completed','closed'):
            continue
        try:
            received = datetime.fromisoformat(str(session['receivedAt']).replace('Z','+00:00')).timestamp()
            seconds = float(session['gameSeconds'])
        except (ValueError, TypeError, KeyError):
            continue
        if not math.isfinite(seconds) or seconds < 0 or now-received > LIVE_SESSION_SECONDS or received-now > 30:
            continue
        key = str(session.get('sessionKey') or session.get('roundId') or '')
        members = session.get('players')
        if not key or not isinstance(members,list):
            continue
        candidates.append((received,key,seconds,members,session.get('details'),session.get('roundId')))
    assigned = set()
    for received,key,seconds,members,details,round_id in sorted(candidates,key=lambda item:item[0],reverse=True):
        linked = {}
        for member in members:
            if not isinstance(member,dict) or member.get('isComputer') or member.get('identityStatus') not in (None,'','confirmed'):
                continue
            account = str(member.get('accountId') or '')
            if not account.isdigit() or account not in players or account in assigned:
                continue
            linked[account] = 'observer' if member.get('isObserver') else 'player'
        if not linked:
            continue
        details = details if isinstance(details,dict) else {}
        title = details.get('gameType')
        title = title.strip()[:60] if isinstance(title,str) and title.strip() else '进行中对局'
        round_id = round_id if isinstance(round_id,str) and re.fullmatch(r'[0-9a-f]{64}',round_id) else None
        game = {'id':hashlib.sha256(key.encode()).hexdigest()[:16], 'title':title,
                'roundId':round_id,
                'seconds':seconds+max(0,now-received),
                'asOf':datetime.fromtimestamp(now,timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),
                'humanCount':sum(1 for member in members if isinstance(member,dict) and not member.get('isComputer') and not member.get('isObserver')),
                'computerCount':sum(1 for member in members if isinstance(member,dict) and member.get('isComputer') and not member.get('isObserver')),
                'source':'live-match'}
        result['games'].append({**game,'playerIds':[players[account]['id'] for account in linked]})
        for account,role in linked.items():
            players[account]['game'] = {**game,'role':role}
            assigned.add(account)
    return result


def avatar_path(value):
    # 只代理现有头像目录中的图片，数据库字段不能成为任意URL/路径请求入口。
    value = str(value or '')
    return value if re.fullmatch(r'/avatars/[^/\\?#\x00-\x1f]+\.(?:png|jpe?g|webp|gif)', value, re.I) else None


def nonnegative_int(value):
    try:
        return max(0, int(value))
    except (ValueError, TypeError, OverflowError):
        return 0


def player_profile(row):
    wins, losses = nonnegative_int(row.get('rank_wins')), nonnegative_int(row.get('rank_losses'))
    tier = str(row.get('rank_tier') or '定级中')[:30]
    if tier == 'Unranked':
        tier = '定级中'
    avatar = avatar_path(row.get('avatar'))
    return {'rankTier': tier, 'combatPower': nonnegative_int(row.get('combat_power')),
            'wins': wins, 'losses': losses, 'winRate': round(wins/(wins+losses)*100, 1) if wins+losses else None,
            'avatar': f"api/avatars/{row['id']}?v={hashlib.sha256(avatar.encode()).hexdigest()[:10]}" if avatar else None}


def group_users(rows, cache, now=None):
    now = time.time() if now is None else now
    groups, unknown = {}, []
    for row in rows:
        ip = public_ip(row.get('ip'))
        entry = cache.get(hashlib.sha256(ip.encode()).hexdigest()) if ip else None
        status = row.get('launcher_status')
        player = {'id': row['id'], 'name': str(row['username'])[:100],
                  'status': status if status in ('在线', '大厅', '房间内', '游戏中') else '在线', **player_profile(row)}
        if not entry or entry.get('version') != GEO_CACHE_VERSION or not entry.get('location') or now-entry.get('at', 0) > GEO_TTL:
            unknown.append(player)
            continue
        location = entry['location']
        key = '|'.join(str(location.get(k, '')) for k in ('countryCode', 'region', 'city', 'latitude', 'longitude'))
        if key not in groups:
            groups[key] = {**location, 'id': hashlib.sha256(key.encode()).hexdigest()[:16], 'players': []}
        groups[key]['players'].append(player)
    cities = sorted(groups.values(), key=lambda city: (-len(city['players']), city['city']))
    return {'updatedAt': utc_now(), 'refreshSeconds': REFRESH_SECONDS, 'onlineWindowSeconds': ONLINE_SECONDS,
            'online': len(rows), 'located': len(rows)-len(unknown), 'unknown': unknown, 'cities': cities,
            'countries': len({city['countryCode'] for city in cities}), 'accuracy': 'city',
            'coordinateMode': 'provider',
            'notice': '展示 IP 定位服务返回的城市与坐标，不取整或替换城市中心；IP 归属地不等于设备精确位置。'}


class MapState:
    def __init__(self, database=DATABASE, state=STATE):
        self.database, self.state = database, state
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.cache, self.last_error = {}, False
        self.avatar_cache = {}
        self.live_lock = threading.Lock()
        self.live_at, self.live_sessions, self.live_available = float('-inf'), [], False
        self.ready = False
        self.state.mkdir(parents=True, exist_ok=True)
        self.cache_file = self.state / 'geo-cache.json'
        if self.cache_file.exists():
            try:
                saved = json.loads(self.cache_file.read_text(encoding='utf-8'))
                if not isinstance(saved, dict):
                    raise ValueError('定位缓存格式无效')
                self.cache = {key: entry for key, entry in saved.items()
                              if isinstance(entry, dict) and entry.get('version') == GEO_CACHE_VERSION}
            except (ValueError, OSError):
                self.last_error = True

    def refresh(self):
        rows = online_users(self.database)
        now, count = time.time(), 0
        for row in rows:
            ip = public_ip(row.get('ip'))
            if not ip:
                continue
            key = hashlib.sha256(ip.encode()).hexdigest()
            with self.lock:
                prior = self.cache.get(key, {})
            ttl = GEO_TTL if prior.get('location') else 300
            if (prior.get('version') == GEO_CACHE_VERSION and now-prior.get('at', 0) < ttl) or count >= MAX_GEO_PER_CYCLE:
                continue
            count += 1
            try:
                entry = {'at': time.time(), 'location': locate(ip), 'version': GEO_CACHE_VERSION}
            except (OSError, ValueError, KeyError, TypeError):
                entry = {'at': time.time(), 'location': None, 'version': GEO_CACHE_VERSION}
            with self.lock:
                self.cache[key] = entry
            if self.stop.wait(0.3):
                return
        with self.lock:
            self.cache = {key: value for key, value in self.cache.items() if now-value.get('at', 0) <= GEO_TTL+3600}
            temporary = self.cache_file.with_suffix('.tmp')
            temporary.write_text(json.dumps(self.cache, ensure_ascii=False), encoding='utf-8')
            temporary.chmod(0o600)
            temporary.replace(self.cache_file)
            self.last_error, self.ready = False, True

    def run(self):
        while not self.stop.is_set():
            try:
                self.refresh()
            except (OSError, sqlite3.Error, ValueError):
                self.last_error = True
                print('地图后台刷新失败，将在下一轮重试', flush=True)
            self.stop.wait(REFRESH_SECONDS)

    def snapshot(self):
        # 每次获取当前心跳，定位慢或上游失败不会把离线玩家保留在地图。
        rows = online_users(self.database)
        with self.lock:
            result = group_users(rows, self.cache)
        result['geolocationPending'] = not self.ready
        with self.live_lock:
            if time.monotonic()-self.live_at >= REFRESH_SECONDS:
                try:
                    self.live_sessions = fetch_live_sessions()
                    self.live_available = True
                except (OSError, ValueError, TypeError):
                    self.live_sessions, self.live_available = [], False
                self.live_at = time.monotonic()
            sessions, available = self.live_sessions, self.live_available
        return attach_live_games(result, sessions, available)

    def avatar(self, user_id):
        rows = online_users(self.database)
        row = next((row for row in rows if str(row['id']) == user_id), None)
        path = avatar_path(row.get('avatar')) if row else None
        if not path:
            return None
        key = (user_id,path)
        with self.lock:
            cached = self.avatar_cache.get(key)
        if cached and time.time()-cached[0] < 600:
            return cached[1:]

        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_args, **_kwargs):
                raise ValueError('不允许重定向头像请求')

        origin = os.environ.get('WORLD_MAP_AVATAR_ORIGIN', 'http://115.231.35.105:3001').rstrip('/')
        request = urllib.request.Request(origin+quote(path,safe='/'), headers={'User-Agent':'EE2X-WorldMap/1.0'})
        with urllib.request.build_opener(NoRedirect).open(request, timeout=8) as response:
            content_type = response.headers.get_content_type()
            body = response.read(1_048_577)
        if len(body) > 1_048_576 or content_type not in ('image/jpeg','image/png','image/webp','image/gif'):
            raise ValueError('头像格式或大小无效')
        with self.lock:
            if len(self.avatar_cache) >= 64:
                self.avatar_cache.pop(next(iter(self.avatar_cache)))
            self.avatar_cache[key] = (time.time(),body,content_type)
        return body,content_type


class Handler(BaseHTTPRequestHandler):
    state: MapState
    boundary_lock = threading.Lock()

    def log_message(self, format, *args):
        pass

    def send_bytes(self, body, content_type, status=200, cache='no-store'):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Permissions-Policy', 'geolocation=(), camera=(), microphone=()')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'")
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def json(self, data, status=200, cache='no-store'):
        self.send_bytes(json.dumps(data, ensure_ascii=False, allow_nan=False).encode(), 'application/json; charset=utf-8', status, cache)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        route = unquote(urlsplit(self.path).path)
        if route.startswith('/world-map/'):
            route = route[len('/world-map'):]
        try:
            if route == '/api/players':
                return self.json(self.state.snapshot())
            if route.startswith('/api/avatars/'):
                user_id = route.rsplit('/',1)[-1]
                if not re.fullmatch(r'\d{1,12}', user_id):
                    return self.json({'error':'头像不存在'},404)
                avatar = self.state.avatar(user_id)
                if not avatar:
                    return self.json({'error':'暂无头像'},404)
                return self.send_bytes(avatar[0],avatar[1],cache='private, max-age=300')
            if route == '/api/health':
                online_users(self.state.database)
                return self.json({'ok': True, 'geolocationReady': self.state.ready})
            if route.startswith('/api/boundaries/'):
                code = route.rsplit('/', 1)[-1]
                if code not in PROVINCES:
                    return self.json({'error': '省份代码无效'}, 404)
                target = self.state.state / ('boundary-' + code + '.json')
                with self.boundary_lock:
                    if not target.exists():
                        data = fetch_json('https://geo.datav.aliyun.com/areas_v3/bound/' + code + '_full.json')
                        if data.get('type') != 'FeatureCollection' or not data.get('features'):
                            raise ValueError('行政区划数据不可用')
                        target.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
                    body = target.read_bytes()
                return self.send_bytes(body, 'application/json; charset=utf-8', cache='public, max-age=86400')
            relative = route.lstrip('/') or 'index.html'
            target = (STATIC / relative).resolve()
            if not target.is_relative_to(STATIC.resolve()) or not target.is_file():
                return self.json({'error': '页面不存在'}, 404)
            mime = 'text/javascript' if target.suffix == '.js' else mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
            self.send_bytes(target.read_bytes(), mime + ('; charset=utf-8' if mime.startswith('text/') else ''),
                            cache='no-cache' if target.suffix in ('.html', '.js', '.css') else 'public, max-age=3600')
        except (sqlite3.Error, OSError, ValueError, KeyError, TypeError):
            self.json({'error': '数据暂不可用，请稍后重试'}, 503)


def main():
    Handler.state = MapState()
    threading.Thread(target=Handler.state.run, daemon=True).start()
    server = ThreadingHTTPServer((os.environ.get('WORLD_MAP_HOST', '127.0.0.1'), int(os.environ.get('WORLD_MAP_PORT', '4013'))), Handler)
    print('EE2X 世界地图已启动', flush=True)
    try:
        server.serve_forever()
    finally:
        Handler.state.stop.set()
        server.server_close()


if __name__ == '__main__':
    main()
