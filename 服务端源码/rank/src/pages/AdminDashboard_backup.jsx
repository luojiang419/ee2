import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Settings, Users, Trophy, Trash2, Plus, Save, AlertCircle, Clock, Swords } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('players');
  const [isAdmin, setIsAdmin] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const adminCheck = localStorage.getItem('isAdmin') === 'true';
    if (!adminCheck) {
      navigate('/');
      return;
    }
    setIsAdmin(true);
  }, [navigate]);

  if (!isAdmin) return null;

  return (
    <div className="space-y-6 pb-24">
      <header className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-3">
            <Settings className="w-8 h-8 text-blue-500" />
            系统管理
          </h1>
          <p className="text-slate-400 mt-1">管理玩家、段位及系统设置</p>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex gap-4 border-b border-slate-800">
        <button
          onClick={() => setActiveTab('players')}
          className={`px-4 py-2 border-b-2 font-medium transition-colors ${activeTab === 'players' ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
        >
          <div className="flex items-center gap-2"><Users className="w-4 h-4" /> 玩家管理</div>
        </button>
        <button
          onClick={() => setActiveTab('tiers')}
          className={`px-4 py-2 border-b-2 font-medium transition-colors ${activeTab === 'tiers' ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
        >
           <div className="flex items-center gap-2"><Trophy className="w-4 h-4" /> 段位管理</div>
        </button>
        <button
          onClick={() => setActiveTab('reports')}
          className={`px-4 py-2 border-b-2 font-medium transition-colors ${activeTab === 'reports' ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
        >
           <div className="flex items-center gap-2"><AlertCircle className="w-4 h-4" /> 战报管理</div>
        </button>
      </div>

      <div className="mt-6">
        {activeTab === 'players' && <PlayerManager />}
        {activeTab === 'tiers' && <TierManager />}
        {activeTab === 'reports' && <ReportManager />}
      </div>
    </div>
  );
}

function PlayerManager() {
  const [users, setUsers] = useState([]);
  const [tiersConfig, setTiersConfig] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Default tiers as fallback (matching remote server ranges)
  const defaultTiers = [
    { name: 'S级', order_index: 0, range: '3000-10000' },
    { name: 'A级', order_index: 1, range: '2500-2999' },
    { name: 'A-', order_index: 2, range: '2000-2499' },
    { name: 'B级', order_index: 3, range: '1500-1999' },
    { name: 'B-', order_index: 4, range: '1200-1499' },
    { name: 'C级', order_index: 5, range: '600-1199' },
    { name: 'C-', order_index: 6, range: '300-599' },
    { name: 'D级', order_index: 7, range: '0-299' },
    { name: '定级中', order_index: 998, range: '0-0' },
    { name: '候场区', order_index: 999, range: '0-0' }
  ];

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = () => {
    setLoading(true);
    Promise.all([
        api.get('/tiers').catch(() => ({ data: { tiers: defaultTiers } })),
        api.get('/admin/users')
    ]).then(([tiersRes, usersRes]) => {
        let tiers = tiersRes.data.tiers || [];
        if (!tiers || tiers.length === 0) {
          tiers = defaultTiers;
        }
        const userList = usersRes.data.users || [];

        setTiersConfig(tiers);

        // Sort users by combat_power (Descending)
        userList.sort((a, b) => {
            const powerA = Number(a.combat_power) || 0;
            const powerB = Number(b.combat_power) || 0;
            return powerB - powerA;
        });

        setUsers(userList);
        setLoading(false);
    });
  };

  // Get tier for a given combat power
  const getTierByPower = (power) => {
    const numPower = Number(power) || 0;
    // Find matching tier based on range
    for (const tier of tiersConfig) {
      if (tier.range && tier.range !== '0-0') {
        const [min, max] = tier.range.split('-').map(Number);
        if (numPower >= min && numPower <= max) {
          return tier.name;
        }
      }
    }
    // Default to 候场区 if no tier matches
    return '候场区';
  };

  const handleUpdateCP = (id, newPower) => {
    const power = Number(newPower);

    // Auto-calculate tier based on combat power
    const targetTier = getTierByPower(power);

    // Update both combat_power and rank_tier
    api.post('/admin/user/update', { id, combat_power: power, rank_tier: targetTier }).then(() => {
      fetchData();
    }).catch(err => {
      console.error('Failed to update user:', err);
      alert('更新失败，请检查服务器连接');
    });
  };

  if (loading) return <div className="text-slate-500">加载中...</div>;

  // Filter by search
  const filteredUsers = users.filter(u =>
    u.username.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <input
          type="text"
          placeholder="搜索玩家..."
          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="text-sm text-slate-400">
          共 {filteredUsers.length} 名玩家
        </div>
      </div>

      <div className="bg-slate-900/30 border border-slate-800 rounded-xl p-4">
        <p className="text-sm text-slate-400 mb-3">
          <span className="text-blue-400 font-bold">提示：</span>
          修改战力值后，玩家将自动进入对应战力值区间的段位等级栏
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 text-xs">
          {tiersConfig.filter(t => t.range && t.range !== '0-0').map(tier => (
            <div key={tier.name} className="bg-slate-950/50 px-3 py-2 rounded border border-slate-800">
              <div className={`font-bold ${tier.color}`}>{tier.name}</div>
              <div className="text-slate-500">{tier.range}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredUsers.map(user => {
          const userTier = user.rank_tier || '候场区';
          const tierInfo = tiersConfig.find(t => t.name === userTier);
          return (
            <div key={user.id} className="bg-slate-900/50 p-4 rounded-xl border border-slate-800 flex items-center gap-4">
              <img
                 src={user.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random`}
                 className="w-12 h-12 rounded-lg bg-slate-950 object-cover"
                 onError={(e) => { e.target.onerror = null; e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random` }}
              />
              <div className="flex-1 min-w-0">
                <div className="font-bold text-white truncate">{user.username}</div>
                <div className={`text-xs ${tierInfo?.color || 'text-slate-400'}`}>{userTier}</div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-xs text-slate-500">战力值</span>
                <input
                  type="number"
                  className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-sm text-blue-400 font-mono focus:border-blue-500 outline-none"
                  defaultValue={user.combat_power || 0}
                  onBlur={(e) => handleUpdateCP(user.id, e.target.value)}
                />
              </div>
            </div>
          );
        })}
      </div>

      {filteredUsers.length === 0 && (
        <div className="text-center py-12 text-slate-500">
          <div className="text-4xl mb-2">🔍</div>
          <div>没有找到匹配的玩家</div>
        </div>
      )}
    </div>
  );
}

function TierManager() {
  const [tiers, setTiers] = useState([]);
  const [newTier, setNewTier] = useState({ name: '', color: 'text-red-500', order_index: '', range: '' });
  const [editingTier, setEditingTier] = useState(null);

  useEffect(() => {
    fetchTiers();
  }, []);

  const fetchTiers = () => {
    api.get('/tiers').then(res => {
      const tierList = res.data.tiers || [];
      // Sort by order_index
      tierList.sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
      setTiers(tierList);
    });
  };

  const handleAddTier = () => {
    if (!newTier.name || newTier.order_index === '' || !newTier.range) {
      alert('请填写完整的段位信息');
      return;
    }
    api.post('/admin/tiers/add', {
      name: newTier.name,
      color: newTier.color,
      order_index: Number(newTier.order_index),
      range: newTier.range
    }).then(() => {
      setNewTier({ name: '', color: 'text-red-500', order_index: '', range: '' });
      fetchTiers();
    });
  };

  const handleUpdateTier = (id, updates) => {
    api.post('/admin/tiers/update', { id, ...updates }).then(() => {
      fetchTiers();
      setEditingTier(null);
    });
  };

  const handleDeleteTier = (id) => {
    if (!confirm('确定要删除这个段位吗？')) return;
    api.delete(`/admin/tiers/${id}`).then(() => {
      fetchTiers();
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-900/50 p-6 rounded-xl border border-slate-800">
        <h3 className="font-bold text-white mb-4 flex items-center gap-2"><Plus className="w-4 h-4" /> 新增段位</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <input
            type="text"
            placeholder="段位名称 (如: S级)"
            className="bg-slate-950 border border-slate-700 rounded px-4 py-2 text-white"
            value={newTier.name}
            onChange={e => setNewTier({ ...newTier, name: e.target.value })}
          />
          <input
            type="number"
            placeholder="序号 (0=最高级)"
            className="bg-slate-950 border border-slate-700 rounded px-4 py-2 text-white"
            value={newTier.order_index}
            onChange={e => setNewTier({ ...newTier, order_index: e.target.value })}
          />
          <input
            type="text"
            placeholder="战力区间 (如: 9000-10000)"
            className="bg-slate-950 border border-slate-700 rounded px-4 py-2 text-white"
            value={newTier.range}
            onChange={e => setNewTier({ ...newTier, range: e.target.value })}
          />
          <button onClick={handleAddTier} className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-2 rounded font-bold">
            添加段位
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-2">序号越小等级越高，0为最高级。战力区间格式：最小值-最大值</p>
      </div>

      <div className="space-y-2">
        {tiers.map(tier => (
          <div key={tier.id} className="flex items-center justify-between bg-slate-900/30 p-4 rounded-lg border border-slate-800">
            {editingTier === tier.id ? (
              <div className="flex items-center gap-4 flex-1">
                <input
                  type="number"
                  className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white text-sm"
                  defaultValue={tier.order_index}
                  placeholder="序号"
                  onBlur={(e) => handleUpdateTier(tier.id, { order_index: Number(e.target.value) })}
                />
                <input
                  type="text"
                  className="w-40 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white text-sm"
                  defaultValue={tier.range}
                  placeholder="战力区间"
                  onBlur={(e) => handleUpdateTier(tier.id, { range: e.target.value })}
                />
                <button
                  onClick={() => setEditingTier(null)}
                  className="text-green-500 text-sm hover:text-green-400"
                >
                  完成
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <span className="font-mono text-slate-500 text-sm w-16">序号: {tier.order_index}</span>
                  <span className={`font-bold ${tier.color}`}>{tier.name}</span>
                  <span className="text-xs text-slate-600">战力: {tier.range || 'N/A'}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setEditingTier(tier.id)}
                    className="text-blue-500 hover:text-blue-400 text-sm px-2 py-1 bg-blue-500/10 rounded"
                  >
                    编辑
                  </button>
                  <button
                    onClick={() => handleDeleteTier(tier.id)}
                    className="text-red-500 hover:text-red-400 text-sm px-2 py-1 bg-red-500/10 rounded"
                  >
                    删除
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ReportManager() {
  const [history, setHistory] = useState({ matches: [], tierChanges: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = () => {
    setLoading(true);
    api.get('/admin/history').then(res => {
      setHistory(res.data);
      setLoading(false);
    }).catch(err => {
      console.error('Failed to fetch history:', err);
      setLoading(false);
    });
  };

  const handleDeleteMatch = (matchId) => {
    if (!confirm('确定要删除这场比赛记录吗？此操作不可撤销。')) return;
    api.delete(`/admin/history/match/${matchId}`).then(() => {
      fetchHistory();
    }).catch(err => {
      console.error('Failed to delete match:', err);
      alert('删除失败，请检查服务器连接');
    });
  };

  const handleDeleteTierChange = (changeId) => {
    if (!confirm('确定要删除这条段位变更记录吗？此操作不可撤销。')) return;
    api.delete(`/admin/history/rank-change/${changeId}`).then(() => {
      fetchHistory();
    }).catch(err => {
      console.error('Failed to delete tier change:', err);
      alert('删除失败，请检查服务器连接');
    });
  };

  if (loading) return <div className="text-slate-500">加载中...</div>;

  const matches = history.matches || [];
  const tierChanges = history.tierChanges || [];

  return (
    <div className="space-y-6">
      {/* Matches Section */}
      <div>
        <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
          <Swords className="w-5 h-5 text-blue-500" />
          比赛记录 ({matches.length})
        </h3>
        {matches.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed border-slate-800 rounded-xl bg-slate-900/30">
            <Swords className="w-12 h-12 text-slate-700 mx-auto mb-4" />
            <p className="text-slate-500">暂无比赛记录</p>
          </div>
        ) : (
          <div className="space-y-3">
            {matches.slice().reverse().map((match) => {
              const isTeam1Win = match.winner === 'team1';
              return (
                <div key={match.id} className="bg-slate-900/50 p-4 rounded-xl border border-slate-800 hover:border-slate-700 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    {/* Match Info */}
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {new Date(match.date).toLocaleString('zh-CN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20">
                          {match.type}
                        </span>
                        <span className="text-xs text-slate-500">
                          时长: {match.duration}s
                        </span>
                      </div>

                      {/* Teams Display */}
                      <div className="flex items-center gap-4">
                        <div className={`flex-1 rounded-lg p-3 border ${isTeam1Win ? 'bg-blue-500/10 border-blue-500/20' : 'bg-slate-800/30 border-transparent'}`}>
                          <div className="text-xs mb-2 font-medium text-slate-400">
                            Team 1 {isTeam1Win && <span className="text-blue-400 ml-1">✓ 胜利</span>}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {match.teams.team1.map(p => (
                              <span key={p.id} className="text-xs px-2 py-1 bg-slate-950/50 rounded text-slate-300">
                                {p.name}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="text-slate-600 font-bold">VS</div>

                        <div className={`flex-1 rounded-lg p-3 border ${!isTeam1Win ? 'bg-red-500/10 border-red-500/20' : 'bg-slate-800/30 border-transparent'}`}>
                          <div className="text-xs mb-2 font-medium text-slate-400">
                            Team 2 {!isTeam1Win && <span className="text-red-400 ml-1">✓ 胜利</span>}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {match.teams.team2.map(p => (
                              <span key={p.id} className="text-xs px-2 py-1 bg-slate-950/50 rounded text-slate-300">
                                {p.name}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Delete Button */}
                    <button
                      onClick={() => handleDeleteMatch(match.id)}
                      className="text-red-500 hover:text-red-400 hover:bg-red-500/10 p-2 rounded transition-colors"
                      title="删除这场比赛"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tier Changes Section */}
      <div>
        <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
          <Trophy className="w-5 h-5 text-yellow-500" />
          段位变更记录 ({tierChanges.length})
        </h3>
        {tierChanges.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed border-slate-800 rounded-xl bg-slate-900/30">
            <Trophy className="w-12 h-12 text-slate-700 mx-auto mb-4" />
            <p className="text-slate-500">暂无段位变更记录</p>
          </div>
        ) : (
          <div className="space-y-2">
            {tierChanges.slice().reverse().map((change) => (
              <div key={change.id} className="bg-slate-900/30 p-4 rounded-lg border border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <img
                    src={change.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(change.username)}&background=random`}
                    className="w-10 h-10 rounded-lg bg-slate-950 object-cover"
                    alt={change.username}
                  />
                  <div>
                    <div className="font-medium text-white">{change.username}</div>
                    <div className="text-sm text-slate-400">
                      <span className={`${change.oldTierColor || 'text-slate-500'}`}>{change.oldTier}</span>
                      <span className="mx-2">→</span>
                      <span className={`${change.newTierColor || 'text-slate-500'}`}>{change.newTier}</span>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500">
                    {new Date(change.date).toLocaleString()}
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteTierChange(change.id)}
                  className="text-red-500 hover:text-red-400 hover:bg-red-500/10 p-2 rounded transition-colors"
                  title="删除这条记录"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}