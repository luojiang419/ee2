"""验证在线新鲜度、IP 隔离、服务原始城市坐标、缓存迁移与业务库只读。"""
import hashlib
import json
import sqlite3
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch
from http.server import ThreadingHTTPServer
import server


class WorldMapTests(unittest.TestCase):
    def test_online_expiry_readonly(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'users.db'
            with sqlite3.connect(path) as db:
                db.execute('CREATE TABLE users(id,username,ip,launcher_status,last_seen,is_online,avatar,rank_tier,combat_power,rank_wins,rank_losses)')
                db.executemany('INSERT INTO users(id,username,ip,launcher_status,last_seen,is_online) VALUES(?,?,?,?,?,?)', [
                    (1,'新鲜','8.8.8.8','游戏中','2026-11-13T12:04:00.000Z',1),
                    (2,'过期','8.8.4.4','大厅','2026-11-13T11:59:00.000Z',1),
                    (3,'已退出','1.1.1.1','在线','2026-11-13T12:04:00.000Z',0)])
            db.close()
            before = path.read_bytes()
            rows = server.online_users(path, 1794571500)  # 2026-11-13 12:05 UTC
            self.assertEqual([row['id'] for row in rows],[1])
            self.assertEqual(path.read_bytes(),before)

    def test_ip_validation(self):
        for value in ['127.0.0.1','192.168.1.4','10.0.0.2','::1','8.8.8.8, 1.1.1.1','https://8.8.8.8','']:
            self.assertIsNone(server.public_ip(value))
        self.assertEqual(server.public_ip('::ffff:8.8.8.8'),'8.8.8.8')

    def test_profile_real_fields_and_winrate(self):
        profile = server.player_profile({'id':12,'avatar':'/avatars/测试.png','rank_tier':'A-',
            'combat_power':2033,'rank_wins':58,'rank_losses':13})
        self.assertEqual((profile['rankTier'],profile['combatPower'],profile['wins'],profile['losses']),('A-',2033,58,13))
        self.assertEqual(profile['winRate'],81.7)
        self.assertTrue(profile['avatar'].startswith('api/avatars/12?v='))
        empty = server.player_profile({'id':13,'rank_tier':'Unranked','rank_wins':0,'rank_losses':0})
        self.assertIsNone(empty['winRate'])
        self.assertIsNone(empty['avatar'])
        self.assertEqual(empty['rankTier'],'定级中')

    def test_avatar_source_restrictions(self):
        for value in ['https://evil.test/a.png','/api/user/list.png','/avatars/../../server.py',
                      '/avatars/a.svg','/avatars/a.png?token=secret','/avatars/a\\b.png']:
            self.assertIsNone(server.avatar_path(value))
        self.assertEqual(server.avatar_path('/avatars/测试_123.jpeg'),'/avatars/测试_123.jpeg')

    def test_provider_city_and_coordinates_are_not_replaced(self):
        location = server.normalize_location({'success':True,'country_code':'CN','city':'Guangzhou',
            'region':'广东','latitude':23.1166691,'longitude':113.2529533})
        self.assertEqual(location['city'],'Guangzhou')
        self.assertEqual(location['provinceCode'],'440000')
        self.assertEqual(location['region'],'广东')
        self.assertEqual(location['latitude'],23.1166691)
        self.assertEqual(location['longitude'],113.2529533)
        self.assertEqual(location['coordinateMode'],'provider')
        international = server.normalize_location({'city':'San Jose','country_code':'US',
            'region':'California','latitude':37.3361663,'longitude':-121.8905913})
        self.assertEqual(international['longitude'],-121.8905913)
        # 就算坐标靠近其他行政市，也不能擅自重命名服务返回的城市。
        mismatch = server.normalize_location({'city':'来源城市','country_code':'CN',
            'latitude':23.1166691,'longitude':113.2529533})
        self.assertEqual(mismatch['city'],'来源城市')
        for latitude in [91,float('nan')]:
            with self.assertRaises(ValueError):
                server.normalize_location({'city':'x','latitude':latitude,'longitude':0})

    def test_grouping_no_private_fields_and_unknown(self):
        now = time.time()
        location = server.normalize_location({'city':'Guangzhou','country_code':'CN','latitude':23.12,'longitude':113.25})
        cache = {hashlib.sha256(ip.encode()).hexdigest():{'at':now,'location':location,'version':server.GEO_CACHE_VERSION} for ip in ['8.8.8.8','1.1.1.1']}
        rows = [{'id':i,'username':f'玩家{i}','ip':ip,'launcher_status':'游戏中','token':'secret'}
                for i,ip in enumerate(['8.8.8.8','1.1.1.1','192.168.0.1','9.9.9.9'])]
        result = server.group_users(rows,cache,now)
        self.assertEqual((result['online'],result['located'],len(result['cities']),len(result['unknown'])),(4,2,1,2))
        text = json.dumps(result)
        for secret in ['8.8.8.8','192.168.0.1','token','secret','last_seen']:
            self.assertNotIn(secret,text)
        self.assertEqual(server.group_users(rows,cache,now+server.GEO_TTL+1)['located'],0)

    def test_distinct_provider_locations_are_not_merged_into_city_center(self):
        now=time.time()
        one=server.normalize_location({'city':'来源城市','country_code':'CN','latitude':23.1166691,'longitude':113.2529533})
        two={**one,'longitude':113.2987123}
        rows=[{'id':1,'username':'甲','ip':'8.8.8.8'},{'id':2,'username':'乙','ip':'1.1.1.1'}]
        cache={hashlib.sha256(row['ip'].encode()).hexdigest():{'at':now,'location':location,'version':server.GEO_CACHE_VERSION}
               for row,location in zip(rows,[one,two])}
        result=server.group_users(rows,cache,now)
        self.assertEqual(len(result['cities']),2)
        self.assertEqual({c['longitude'] for c in result['cities']},{113.2529533,113.2987123})
        self.assertEqual(result['coordinateMode'],'provider')

    def test_old_cache_is_invalidated_and_refetched(self):
        with tempfile.TemporaryDirectory() as temp:
            key=hashlib.sha256(b'8.8.8.8').hexdigest()
            old={key:{'at':time.time(),'location':{'city':'旧城市','latitude':23.1,'longitude':113.3}}}
            path=Path(temp)/'geo-cache.json'
            path.write_text(json.dumps(old),encoding='utf-8')
            state=server.MapState(state=Path(temp))
            self.assertEqual(state.cache,{})
            fresh=server.normalize_location({'city':'新城市','latitude':23.1166691,'longitude':113.2529533})
            with patch.object(server,'online_users',return_value=[{'ip':'8.8.8.8'}]),patch.object(server,'locate',return_value=fresh) as lookup:
                state.refresh();state.refresh()
                self.assertEqual(lookup.call_count,1)
            self.assertEqual(state.cache[key]['version'],server.GEO_CACHE_VERSION)
            self.assertEqual(state.cache[key]['location']['longitude'],113.2529533)
            self.assertNotIn('8.8.8.8',path.read_text(encoding='utf-8'))

    def test_lookup_uses_chinese_response(self):
        value={'city':'来源城市','latitude':23.1166691,'longitude':113.2529533}
        with patch.object(server,'fetch_json',return_value=value) as fetch:
            location=server.locate('8.8.8.8')
            self.assertIn('?lang=zh-CN',fetch.call_args.args[0])
            self.assertEqual(location['city'],'来源城市')

    def test_lookup_failure_negative_cache(self):
        with tempfile.TemporaryDirectory() as temp:
            state = server.MapState(state=Path(temp))
            rows = [{'ip':'8.8.8.8'}]
            with patch.object(server,'online_users',return_value=rows),patch.object(server,'locate',side_effect=ValueError('provider failure')) as lookup:
                state.refresh(); state.refresh()
                self.assertEqual(lookup.call_count,1)
            self.assertNotIn('8.8.8.8',state.cache_file.read_text())

    def test_live_game_links_confirmed_accounts_not_names_or_computers(self):
        now=time.time()
        received=server.datetime.fromtimestamp(now-5,server.timezone.utc).isoformat()
        result={'cities':[{'players':[{'id':1,'name':'甲'},{'id':2,'name':'乙'},{'id':3,'name':'丙'}]}],'unknown':[]}
        session={'sessionKey':'session-private','roundId':'a'*64,'receivedAt':received,'gameSeconds':120,'stale':False,
                 'sources':['8.8.8.8'],'token':'secret','details':{'gameType':'征服','ip':'1.1.1.1'},'players':[
                     {'accountId':1,'name':'不同的游戏名','identityStatus':'confirmed'},
                     {'accountId':2,'identityStatus':'confirmed','isObserver':True},
                     {'accountId':3,'identityStatus':'ambiguous'},
                     {'accountId':1,'isComputer':True},
                     {'name':'甲','accountId':None}]}
        output=server.attach_live_games(result,[session],now=now)
        one,two,three=output['cities'][0]['players']
        self.assertEqual(one['game']['title'],'征服')
        self.assertEqual(one['game']['role'],'player')
        self.assertEqual(one['game']['roundId'],'a'*64)
        self.assertAlmostEqual(one['game']['seconds'],125,delta=.01)
        self.assertEqual(two['game']['role'],'observer')
        self.assertIsNone(three['game'])
        self.assertEqual(output['games'][0]['playerIds'],[1,2])
        text=json.dumps(output)
        for value in ['8.8.8.8','1.1.1.1','secret','session-private','sources']:
            self.assertNotIn(value,text)

    def test_sandbox_round_id_must_be_explicit_and_valid(self):
        now=time.time()
        base={'sessionKey':'b'*64,'receivedAt':server.datetime.fromtimestamp(now,server.timezone.utc).isoformat(),
              'gameSeconds':10,'players':[{'accountId':1,'identityStatus':'confirmed'}]}
        for value in [None,'','a'*63,'A'*64,'javascript:alert(1)',123,{'round':'a'*64}]:
            result={'cities':[{'players':[{'id':1,'name':'甲'}]}],'unknown':[]}
            output=server.attach_live_games(result,[{**base,'roundId':value}],now=now)
            self.assertIsNone(output['cities'][0]['players'][0]['game']['roundId'])

    def test_live_games_drop_stale_ended_and_failed_source(self):
        now=time.time()
        base={'sessionKey':'sample','receivedAt':server.datetime.fromtimestamp(now,server.timezone.utc).isoformat(),
              'gameSeconds':15,'players':[{'accountId':1,'identityStatus':'confirmed'}]}
        cases=[{**base,'stale':True},{**base,'status':'ended'},{**base,'endedAt':'done'},
               {**base,'receivedAt':server.datetime.fromtimestamp(now-server.LIVE_SESSION_SECONDS-1,server.timezone.utc).isoformat()},
               {**base,'gameSeconds':float('nan')}]
        for session in cases:
            result={'cities':[{'players':[{'id':1,'name':'甲'}]}],'unknown':[]}
            self.assertEqual(server.attach_live_games(result,[session],now=now)['games'],[])
        result={'cities':[],'unknown':[{'id':1,'name':'甲','game':{'old':True}}]}
        output=server.attach_live_games(result,[base],available=False,now=now)
        self.assertEqual(output['gamesStatus'],'unavailable')
        self.assertEqual(output['games'],[])
        self.assertIsNone(output['unknown'][0]['game'])

    def test_duplicate_live_account_uses_newest_session(self):
        now=time.time()
        def session(key,age,title):
            return {'sessionKey':key,'roundId':('a' if key=='old' else 'b')*64,'receivedAt':server.datetime.fromtimestamp(now-age,server.timezone.utc).isoformat(),
                    'gameSeconds':15,'details':{'gameType':title},'players':[{'accountId':1,'identityStatus':'confirmed'}]}
        result={'cities':[{'players':[{'id':1,'name':'甲'}]}],'unknown':[]}
        output=server.attach_live_games(result,[session('old',20,'旧局'),session('new',1,'新局')],now=now)
        self.assertEqual(len(output['games']),1)
        self.assertEqual(output['cities'][0]['players'][0]['game']['title'],'新局')
        self.assertEqual(output['cities'][0]['players'][0]['game']['roundId'],'b'*64)

    def test_live_snapshot_cache_and_failure_do_not_remove_online_players(self):
        with tempfile.TemporaryDirectory() as temp:
            state=server.MapState(state=Path(temp))
            with patch.object(server,'online_users',return_value=[{'id':1,'username':'甲','ip':'8.8.8.8'}]),patch.object(server,'fetch_live_sessions',side_effect=OSError('offline')) as fetch:
                first=state.snapshot();second=state.snapshot()
                self.assertEqual(fetch.call_count,1)
            self.assertEqual(first['online'],1)
            self.assertEqual(second['gamesStatus'],'unavailable')
            self.assertEqual(first['unknown'][0]['name'],'甲')

    def test_http_static_traversal_and_boundary_allowlist(self):
        with tempfile.TemporaryDirectory() as temp:
            server.Handler.state = server.MapState(state=Path(temp))
            http = ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
            thread = threading.Thread(target=http.serve_forever,daemon=True);thread.start()
            base=f'http://127.0.0.1:{http.server_port}/world-map/'
            try:
                with urllib.request.urlopen(base) as response:
                    self.assertEqual(response.status,200)
                    self.assertIn("script-src 'self'",response.headers['Content-Security-Policy'])
                for path in ['../server.py','%2e%2e/server.py','api/boundaries/999999','data/not-found']:
                    with self.assertRaises(urllib.error.HTTPError) as result:
                        urllib.request.urlopen(base+path)
                    self.assertEqual(result.exception.code,404)
            finally:
                http.shutdown();http.server_close();thread.join()


if __name__ == '__main__':
    unittest.main()
