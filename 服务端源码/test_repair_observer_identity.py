"""历史观战恢复的证据边界、幂等与数据保护验证。"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from repair_observer_identity import repair, LOCAL_HASHES


class ObserverRecoveryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp.name) / 'users.db'
        self.history_path = Path(self.temp.name) / 'history.json'
        self.db = sqlite3.connect(self.db_path)
        self.db.executescript('''
            CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,avatar TEXT,combat_power INTEGER);
            INSERT INTO users VALUES(1,'参赛账号','',100),(2,'观战账号','/avatar.png',200),(3,'重名账号','',300);
            CREATE TABLE probe_matches(match_fingerprint TEXT,observed_at TEXT,match_id INTEGER,finalized_at TEXT);
            INSERT INTO probe_matches VALUES('match','2026-09-30T14:14:24Z',123,'done');
            CREATE TABLE probe_match_participants(id INTEGER PRIMARY KEY,match_fingerprint TEXT,slot INTEGER,
                game_name TEXT,normalized_game_name TEXT,resolved_user_id INTEGER,lease_id TEXT,identity_status TEXT,stats_json TEXT);
            INSERT INTO probe_match_participants VALUES(1,'match',1,'参赛','参赛',1,'fighter','resolved','{}');
            INSERT INTO probe_match_participants VALUES(2,'match',2,'青衣','青衣',NULL,NULL,'observer','{}');
            CREATE TABLE probe_match_submissions(match_fingerprint TEXT,submitted_by_user_id INTEGER,lease_id TEXT,local_slot INTEGER);
            CREATE TABLE game_identity_leases(lease_id TEXT,user_id INTEGER,local_slot INTEGER,normalized_game_name TEXT,
                local_game_pid INTEGER,game_exe_hash TEXT,exe_hash TEXT,issued_at TEXT,expires_at TEXT,confirmed_at TEXT,status TEXT);
            CREATE TABLE rating_transactions(user_id INTEGER,points_change INTEGER);
            INSERT INTO rating_transactions VALUES(1,30);
        ''')
        self.add_lease('lease', 2, 2)
        self.history_path.write_text(json.dumps({'matches': [{'id': 123, 'matchFingerprint': 'match', 'source': 'memory_probe',
            'teams': {'team1': [{'id': 1, 'name': '参赛'}], 'team2': []},
            'observers': [{'id': None, 'name': '青衣', 'accountName': None, 'avatar': '', 'isObserver': True}]}]}), encoding='utf-8')
        self.db.commit()

    def add_lease(self, lease, user, slot):
        game_hash = next(iter(LOCAL_HASHES))
        self.db.execute('INSERT INTO game_identity_leases VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            (lease, user, slot, '青衣', 12, game_hash, game_hash,
             '2026-09-30T11:00:00Z', '2026-09-30T17:00:00Z', '2026-09-30T11:01:00Z', 'closed'))

    def tearDown(self):
        self.db.close()
        self.temp.cleanup()

    def test_verified_lease_apply_and_idempotence(self):
        before = self.history_path.read_bytes()
        self.assertEqual(repair(self.db_path, self.history_path)['count'], 1)
        self.assertEqual(self.history_path.read_bytes(), before)
        result = repair(self.db_path, self.history_path, True)
        self.assertEqual(result['protectedBefore'], result['protectedAfter'])
        observer = json.loads(self.history_path.read_text(encoding='utf-8'))['matches'][0]['observers'][0]
        self.assertEqual(observer['accountName'], '观战账号')
        self.assertEqual(observer['id'], 2)
        self.assertEqual(repair(self.db_path, self.history_path, True)['count'], 0)
        self.assertEqual(self.db.execute('SELECT combat_power FROM users WHERE id=2').fetchone()[0], 200)

    def test_ambiguous_lease_is_not_bound(self):
        self.add_lease('competing', 3, 2)
        self.db.commit()
        result = repair(self.db_path, self.history_path, True)
        self.assertEqual(result['count'], 0)
        self.assertEqual(result['skipped'][0]['reason'], 'ambiguous_slot_evidence')

    def test_direct_match_claim_overrides_unrelated_lease(self):
        self.add_lease('competing', 3, 2)
        self.db.execute("INSERT INTO probe_match_submissions VALUES('match',2,'lease',2)")
        self.db.commit()
        result = repair(self.db_path, self.history_path, True)
        self.assertEqual(result['count'], 1)
        self.assertEqual(result['changes'][0]['reason'], 'verified_match_slot_submission')
        self.assertEqual(result['changes'][0]['userId'], 2)

    def test_wrong_slot_and_existing_fighter_not_bound(self):
        self.db.execute('UPDATE game_identity_leases SET local_slot=3')
        self.db.commit()
        self.assertEqual(repair(self.db_path, self.history_path)['count'], 0)
        self.db.execute('UPDATE game_identity_leases SET local_slot=2,user_id=1')
        self.db.commit()
        result = repair(self.db_path, self.history_path)
        self.assertEqual(result['count'], 0)
        self.assertEqual(result['skipped'][0]['reason'], 'existing_identity_conflict')


if __name__ == '__main__':
    unittest.main()
