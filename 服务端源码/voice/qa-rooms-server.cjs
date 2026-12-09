// 独立合成账号与本机SFU，不连接生产数据库、不写真实账号配置。
const express = require('express');
const { registerVoice } = require('../user-admin/voice.cjs');
const app = express(); app.use(express.json());
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', 'http://127.0.0.1:1421');
  res.set('Access-Control-Allow-Headers', 'authorization,content-type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
let scenario = 'team';
const users = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, username: `房间测试玩家${i + 1}`, avatar: '', token: `room-test-${i + 1}` }));
const fresh = u => ({ ...u, last_seen: new Date().toISOString(), launcher_status: scenario === 'playing' ? '游戏中' : '大厅' });
const service = registerVoice(app, {
  getQuery: async (_, [token]) => { const u = users.find(u => u.token === token); return u && fresh(u); },
  allQuery: async () => users.map(fresh),
  listLiveSessions: async () => scenario === 'unknown' ? [] : [{ sessionKey: 'a'.repeat(64), receivedAt: new Date().toISOString(),
    players: users.map(u => ({ accountId: u.id, teamId: u.id <= 2 ? '0' : '1', identityStatus: 'confirmed', isObserver: false, isComputer: false })) }],
  env: { EE2X_VOICE_URL: 'ws://127.0.0.1:7880', EE2X_VOICE_API_KEY: 'devkey', EE2X_VOICE_API_SECRET: 'secret' }
});
app.post('/qa/scenario', async (req, res) => { scenario = req.body.scenario; await service.sweep(); res.json({ scenario }); });
app.get('/qa/state', (_, res) => res.json({ active: service.active.size, rooms: service.rooms.size }));
app.listen(17884, '127.0.0.1', () => console.log('独立房间验收 http://127.0.0.1:17884'));
