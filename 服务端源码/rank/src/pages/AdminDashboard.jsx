import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Settings, Users, Trophy, Trash2, Plus, Save, AlertCircle, Clock, Swords } from 'lucide-react';

const ADMIN_ACCESS_PASSWORD = 'REDACTED_CONFIGURE_LOCALLY';
const ADMIN_ACCESS_KEY = 'ee2x-admin-access';

// ============================================================
// 名称对照表管理组件
// ============================================================
function NameAliasManager() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState({});
  const [search, setSearch] = useState('');
  const [editMap, setEditMap] = useState({}); // { userId: ['alias1','alias2'] }
  const [inputMap, setInputMap] = useState({}); // { userId: '当前输入框内容' }
  const [saved, setSaved] = useState({}); // { userId: true } 保存成功提示

  useEffect(() => { fetchData(); }, []);

  const fetchData = () => {
    setLoading(true);
    api.get('/admin/name-aliases').then(res => {
      const list = res.data.users || [];
      setUsers(list);
      const em = {};
      list.forEach(u => { em[u.id] = u.name_aliases || []; });
      setEditMap(em);
    }).catch(console.error).finally(() => setLoading(false));
  };

  const addAlias = (userId) => {
    const input = (inputMap[userId] || '').trim();
    if (!input) return;
    const current = editMap[userId] || [];
    if (current.includes(input)) return;
    setEditMap(prev => ({ ...prev, [userId]: [...current, input] }));
    setInputMap(prev => ({ ...prev, [userId]: '' }));
  };

  const removeAlias = (userId, alias) => {
    setEditMap(prev => ({ ...prev, [userId]: (prev[userId] || []).filter(a => a !== alias) }));
  };

  const saveAliases = async (userId) => {
    setSaving(prev => ({ ...prev, [userId]: true }));
    try {
      await api.post('/admin/name-aliases/' + userId, { aliases: editMap[userId] || [] });
      setSaved(prev => ({ ...prev, [userId]: true }));
      setTimeout(() => setSaved(prev => ({ ...prev, [userId]: false })), 2000);
    } catch (e) {
      alert('保存失败: ' + e.message);
    } finally {
      setSaving(prev => ({ ...prev, [userId]: false }));
    }
  };

  const filtered = users.filter(u =>
    !search || u.username.toLowerCase().includes(search.toLowerCase()) ||
    (editMap[u.id] || []).some(a => a.toLowerCase().includes(search.toLowerCase()))
  );

  if (loading) return <div className="text-slate-400 text-center py-12">加载中...</div>;

  return (
    <div className="space-y-4">
      {/* 说明 */}
      <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-4 text-sm text-blue-300">
        <div className="font-bold mb-1 flex items-center gap-2">
          <Users className="w-4 h-4" /> 名称对照表
        </div>
        <div className="text-blue-400/80 text-xs leading-relaxed">
          为每位玩家添加游戏内使用的别名（可多个）。CSV结算匹配时优先查询对照表，再精确匹配，最后模糊匹配。
          适用于玩家使用与账号名不同的游戏昵称的情况。
        </div>
      </div>

      {/* 搜索 */}
      <input
        type="text"
        placeholder="搜索用户名或别名..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        className="w-full px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500"
      />

      {/* 统计 */}
      <div className="text-xs text-slate-500">
        共 {users.length} 名玩家，{users.filter(u => (editMap[u.id]||[]).length > 0).length} 名已设置别名
        {search && <span className="ml-2 text-blue-400">筛选结果: {filtered.length} 名</span>}
      </div>

      {/* 表格 */}
      <div className="rounded-xl border border-slate-700 overflow-hidden">
        {/* 表头 */}
        <div className="grid grid-cols-[2fr_3fr_auto] gap-4 px-4 py-2 bg-slate-800/80 text-xs text-slate-400 font-bold uppercase tracking-wider border-b border-slate-700">
          <div>账号名称</div>
          <div>游戏别名（对照映射）</div>
          <div>操作</div>
        </div>

        {/* 行 */}
        <div className="divide-y divide-slate-800">
          {filtered.map(user => {
            const aliases = editMap[user.id] || [];
            const isSaving = saving[user.id];
            const isSaved = saved[user.id];
            const hasChanged = JSON.stringify(aliases) !== JSON.stringify(user.name_aliases || []);

            return (
              <div key={user.id} className="grid grid-cols-[2fr_3fr_auto] gap-4 px-4 py-3 items-start hover:bg-slate-800/30 transition-colors">
                {/* 左：账号信息 */}
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-700 flex-shrink-0 overflow-hidden">
                    {user.avatar ? (
                      <img src={user.avatar.startsWith('http') ? user.avatar : 'http://115.231.35.105:3001' + user.avatar}
                        className="w-full h-full object-cover" alt="" onError={e => { e.target.style.display='none'; }} />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-400">
                        {user.username.substring(0,2)}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{user.username}</div>
                    <div className="text-xs text-slate-500">{user.rank_tier} · {user.combat_power || 0}战力</div>
                  </div>
                </div>

                {/* 右：别名编辑 */}
                <div className="space-y-2">
                  {/* 已有别名标签 */}
                  <div className="flex flex-wrap gap-1.5 min-h-[24px]">
                    {aliases.map(alias => (
                      <span key={alias} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-500/40 text-blue-300 text-xs">
                        {alias}
                        <button onClick={() => removeAlias(user.id, alias)}
                          className="hover:text-red-400 transition-colors ml-0.5 font-bold leading-none">×</button>
                      </span>
                    ))}
                    {aliases.length === 0 && (
                      <span className="text-xs text-slate-600 italic">暂无别名</span>
                    )}
                  </div>
                  {/* 输入框 */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="输入游戏别名，按回车直接保存"
                      value={inputMap[user.id] || ''}
                      onChange={e => setInputMap(prev => ({ ...prev, [user.id]: e.target.value }))}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); const input = (inputMap[user.id] || '').trim(); if (input) { const newAliases = [...(editMap[user.id] || [])]; if (!newAliases.includes(input)) newAliases.push(input); setEditMap(prev => ({ ...prev, [user.id]: newAliases })); setInputMap(prev => ({ ...prev, [user.id]: '' })); api.post('/admin/name-aliases/' + user.id, { aliases: newAliases }).then(() => { setSaved(prev => ({ ...prev, [user.id]: true })); setTimeout(() => setSaved(prev => ({ ...prev, [user.id]: false })), 2000); }).catch(e => alert('保存失败: ' + e.message)); } } }}
                      className="flex-1 px-2 py-1 text-xs rounded bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-blue-500 placeholder-slate-600"
                    />
                    <button onClick={() => addAlias(user.id)}
                      className="px-2 py-1 text-xs rounded bg-slate-700 hover:bg-slate-600 text-slate-300 transition-colors border border-slate-600">
                      + 添加
                    </button>
                  </div>
                </div>

                {/* 保存按钮 */}
                <div className="flex items-start pt-0.5">
                  <button
                    onClick={() => saveAliases(user.id)}
                    disabled={isSaving || !hasChanged}
                    className={[
                      'px-3 py-1.5 text-xs rounded-lg font-bold transition-all border',
                      isSaved ? 'bg-green-500/20 border-green-500/50 text-green-400' :
                      hasChanged ? 'bg-blue-500/20 border-blue-500/50 text-blue-400 hover:bg-blue-500/30' :
                      'bg-slate-800 border-slate-700 text-slate-600 cursor-not-allowed'
                    ].join(' ')}
                  >
                    {isSaving ? '保存...' : isSaved ? '✓ 已保存' : '保存'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
// ============================================================
// 名称对照表管理组件 END
// ============================================================

function AdminPasswordGate({ children }) {
  const [isUnlocked, setIsUnlocked] = useState(() => {
    try {
      return sessionStorage.getItem(ADMIN_ACCESS_KEY) === 'granted';
    } catch (error) {
      return false;
    }
  });
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const handleSubmit = (event) => {
    event.preventDefault();
    if (password === ADMIN_ACCESS_PASSWORD) {
      try {
        sessionStorage.setItem(ADMIN_ACCESS_KEY, 'granted');
      } catch (storageError) {
        console.warn('Failed to persist admin access state:', storageError);
      }
      setIsUnlocked(true);
      setError('');
      return;
    }

    setError('访问密码错误，请重试。');
  };

  return (
    <>
      <div className={isUnlocked ? '' : 'pointer-events-none select-none blur-[2px] opacity-40'}>
        {children}
      </div>
      {!isUnlocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-2xl">
            <div className="mb-5">
              <h1 className="text-2xl font-bold text-white">战报管理访问验证</h1>
              <p className="mt-2 text-sm text-slate-400">请输入访问密码后继续进入管理页面。</p>
            </div>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <input
                type="password"
                autoFocus
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (error) {
                    setError('');
                  }
                }}
                placeholder="请输入访问密码"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition-colors focus:border-blue-500"
              />
              {error && <p className="text-sm text-red-400">{error}</p>}
              <button
                type="submit"
                className="w-full rounded-xl bg-blue-600 px-4 py-3 font-bold text-white transition-colors hover:bg-blue-500"
              >
                进入管理页面
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

function AdminDashboardContent() {
  const [activeTab, setActiveTab] = useState('players');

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
        <button
          onClick={() => setActiveTab('aliases')}
          className={`px-4 py-2 border-b-2 font-medium transition-colors ${activeTab === 'aliases' ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
        >
           <div className="flex items-center gap-2"><Users className="w-4 h-4" /> 名称对照表</div>
        </button>
      </div>

      <div className="mt-6">
        {activeTab === 'players' && <PlayerManager />}
        {activeTab === 'tiers' && <TierManager />}
        {activeTab === 'reports' && <ReportManager />}
        {activeTab === 'aliases' && <NameAliasManager />}
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  return (
    <AdminPasswordGate>
      <AdminDashboardContent />
    </AdminPasswordGate>
  );
}

function PlayerManager() {
  const [users, setUsers] = useState({});
  const [tiersConfig, setTiersConfig] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editingUser, setEditingUser] = useState(null); // 跟踪正在编辑的用户ID和新战力值

  // Default tiers as fallback (matching remote server ranges)
  const defaultTiers = [
    { name: 'S级', order_index: 0, range: '3000-10000', color: 'text-red-500' },
    { name: 'A级', order_index: 1, range: '2500-2999', color: 'text-purple-400' },
    { name: 'A-', order_index: 2, range: '2000-2499', color: 'text-purple-300' },
    { name: 'B级', order_index: 3, range: '1500-1999', color: 'text-blue-400' },
    { name: 'B-', order_index: 4, range: '1200-1499', color: 'text-blue-300' },
    { name: 'C级', order_index: 5, range: '600-1199', color: 'text-green-400' },
    { name: 'C-', order_index: 6, range: '300-599', color: 'text-green-300' },
    { name: 'D级', order_index: 7, range: '0-299', color: 'text-yellow-400' },
    { name: '定级中', order_index: 998, range: '0-0', color: 'text-orange-400' },
    { name: '候场区', order_index: 999, range: '0-0', color: 'text-slate-400' }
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

        // Group users by tier
        const grouped = {};
        tiers.forEach(t => grouped[t.name] = []);
        if (!grouped['候场区']) grouped['候场区'] = [];

        userList.forEach(u => {
            let tier = u.rank_tier || '候场区';

            // Map simple tier names to display names
            const tierMapping = {
              'S': 'S级',
              'A': 'A级',
              'B': 'B级',
              'C': 'C级',
              'D': 'D级'
            };

            if (tierMapping[tier]) {
              tier = tierMapping[tier];
            }

            if (!grouped[tier]) grouped[tier] = [];
            grouped[tier].push(u);
        });

        // Sort each group by combat_power (Descending)
        Object.keys(grouped).forEach(key => {
            grouped[key].sort((a, b) => {
                const powerA = Number(a.combat_power) || 0;
                const powerB = Number(b.combat_power) || 0;
                return powerB - powerA;
            });
        });

        setUsers(grouped);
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
      // Update local state without refetching all data
      setUsers(prevUsers => {
        const newUsers = { ...prevUsers };

        // Find which tier the user is currently in
        let foundUser = null;
        let oldTierName = null;

        for (const tierName in newUsers) {
          const userIndex = newUsers[tierName].findIndex(u => u.id === id);
          if (userIndex !== -1) {
            foundUser = { ...newUsers[tierName][userIndex] };
            oldTierName = tierName;
            // Remove from old tier
            newUsers[tierName] = newUsers[tierName].filter(u => u.id !== id);
            break;
          }
        }

        if (foundUser) {
          // Update user's combat_power and rank_tier
          foundUser.combat_power = power;
          foundUser.rank_tier = targetTier;

          // Add to new tier
          if (!newUsers[targetTier]) {
            newUsers[targetTier] = [];
          }
          newUsers[targetTier].push(foundUser);

          // Re-sort the new tier by combat_power
          newUsers[targetTier].sort((a, b) => {
            const powerA = Number(a.combat_power) || 0;
            const powerB = Number(b.combat_power) || 0;
            return powerB - powerA;
          });
        }

        return newUsers;
      });
    }).catch(err => {
      console.error('Failed to update user:', err);
      alert('更新失败，请检查服务器连接');
    });
  };

  const getTierOrder = (tierName) => {
    if (tierName === '候场区') return 999;
    const tier = tiersConfig.find(t => t.name === tierName);
    return tier ? (tier.order_index || 0) : 999;
  };

  if (loading) return <div className="text-slate-500">加载中...</div>;

  // Sort tiers by order_index (ascending: 0 is highest)
  const sortedTierNames = Object.keys(users).sort((a, b) => {
    const orderA = getTierOrder(a);
    const orderB = getTierOrder(b);
    return orderA - orderB;
  });

  // Filter by search
  const filteredUsers = {};
  sortedTierNames.forEach(tier => {
    filteredUsers[tier] = users[tier].filter(u =>
      u.username.toLowerCase().includes(search.toLowerCase())
    );
  });

  const totalPlayers = Object.values(filteredUsers).reduce((sum, arr) => sum + arr.length, 0);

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
          共 {totalPlayers} 名玩家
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

      <div className="space-y-6">
        {sortedTierNames.map(tier => {
          if (filteredUsers[tier].length === 0) return null;
          const tierInfo = tiersConfig.find(t => t.name === tier);
          return (
            <div key={tier} className="space-y-2">
              <div className="flex items-center gap-2 px-2">
                <span className={`text-sm font-bold uppercase tracking-wider ${tierInfo?.color || 'text-slate-400'}`}>
                  {tier}
                </span>
                <span className="text-xs text-slate-600">
                  ({tierInfo?.range || 'N/A'})
                </span>
                <span className="text-xs text-slate-500">
                  {filteredUsers[tier].length} 人
                </span>
                <div className="h-[1px] bg-slate-800 flex-1"></div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredUsers[tier].map(user => (
                  <div key={user.id} className="bg-slate-900/50 p-4 rounded-xl border border-slate-800 flex items-center gap-4">
                    <img
                       src={user.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random`}
                       className="w-12 h-12 rounded-lg bg-slate-950 object-cover"
                       onError={(e) => { e.target.onerror = null; e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random` }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-white truncate">{user.username}</div>
                      <div className="text-xs text-slate-500">战力: {user.combat_power || 0}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-xs text-slate-500">设置战力</span>
                        <input
                          type="number"
                          className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-sm text-blue-400 font-mono focus:border-blue-500 outline-none"
                          defaultValue={user.combat_power || 0}
                          onChange={(e) => setEditingUser({ id: user.id, power: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleUpdateCP(user.id, e.target.value);
                              e.target.blur();
                            }
                          }}
                          onBlur={(e) => {
                            const newValue = Number(e.target.value);
                            const oldValue = Number(user.combat_power) || 0;
                            // 只有当值发生变化时才保存
                            if (newValue !== oldValue) {
                              handleUpdateCP(user.id, e.target.value);
                            }
                            setEditingUser(null);
                          }}
                        />
                      </div>
                      <button
                        onClick={() => {
                          const input = document.querySelector(`input[defaultValue="${user.combat_power || 0}"]`);
                          if (editingUser?.id === user.id && editingUser.power !== undefined) {
                            handleUpdateCP(user.id, editingUser.power);
                          }
                        }}
                        className="mt-5 px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white text-xs rounded transition-colors"
                        title="保存战力"
                      >
                        <Save className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {totalPlayers === 0 && (
        <div className="text-center py-12 text-slate-500">
          <div className="text-4xl mb-2">🔍</div>
          <div>没有找到匹配的玩家</div>
        </div>
      )}
    </div>
  );
}


function TierManager() {
  const [confirmDialog, setConfirmDialog] = useState({ show: false, message: '', onConfirm: null });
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
    setConfirmDialog({
      show: true,
      message: '确定要删除这个段位吗？',
      onConfirm: () => {
        api.delete(`/admin/tiers/${id}`).then(() => {
          fetchTiers();
          setConfirmDialog({ show: false, message: '', onConfirm: null });
        }).catch(err => {
          console.error('Failed to delete tier:', err);
          alert('删除失败，请检查服务器连接');
          setConfirmDialog({ show: false, message: '', onConfirm: null });
        });
      }
    });
  };

  return (
    <>
      {/* 确认删除对话框 */}
      {confirmDialog.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-4">确认删除</h3>
            <p className="text-slate-300 mb-6">{confirmDialog.message}</p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setConfirmDialog({ show: false, message: '', onConfirm: null })}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition-colors"
              >
                取消
              </button>
              <button
                onClick={confirmDialog.onConfirm}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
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
    </>
  );
}

function ReportManager() {
  const [confirmDialog, setConfirmDialog] = useState({ show: false, message: '', onConfirm: null });
  const [history, setHistory] = useState({ matches: [], tierChanges: [] });
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [selectedMatchIds, setSelectedMatchIds] = useState([]);
  const [lastSelectedMatchId, setLastSelectedMatchId] = useState(null);

  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = () => {
    setLoading(true);
    api.get('/admin/history').then(res => {
      setHistory(res.data);
      setSelectedMatchIds([]);
      setLastSelectedMatchId(null);
      setLoading(false);
    }).catch(err => {
      console.error('Failed to fetch history:', err);
      setLoading(false);
    });
  };

  const handleDeleteMatch = (matchId) => {
    setConfirmDialog({
      show: true,
      message: '确定要删除这场比赛记录吗？此操作不可撤销。',
      onConfirm: async () => {
        setDeleting(true);
        api.delete(`/admin/history/match/${matchId}`).then(() => {
          fetchHistory();
          setConfirmDialog({ show: false, message: '', onConfirm: null });
        }).catch(err => {
          console.error('Failed to delete match:', err);
          alert('删除失败，请检查服务器连接');
          setConfirmDialog({ show: false, message: '', onConfirm: null });
        }).finally(() => {
          setDeleting(false);
        });
      }
    });
  };

  const matches = history.matches || [];
  const displayedMatches = matches.slice().reverse();
  const displayedMatchIds = displayedMatches.map(match => String(match.id));
  const selectedMatchIdSet = new Set(selectedMatchIds);
  const allSelected = displayedMatchIds.length > 0 && displayedMatchIds.every(matchId => selectedMatchIdSet.has(matchId));

  const handleToggleMatchSelection = (matchId, checked, shiftKey) => {
    const nextMatchId = String(matchId);

    setSelectedMatchIds(prev => {
      const nextSelected = new Set(prev);

      if (shiftKey && lastSelectedMatchId !== null) {
        const startIndex = displayedMatchIds.indexOf(String(lastSelectedMatchId));
        const endIndex = displayedMatchIds.indexOf(nextMatchId);

        if (startIndex !== -1 && endIndex !== -1) {
          const rangeStart = Math.min(startIndex, endIndex);
          const rangeEnd = Math.max(startIndex, endIndex);
          for (let index = rangeStart; index <= rangeEnd; index += 1) {
            const currentMatchId = displayedMatchIds[index];
            if (checked) {
              nextSelected.add(currentMatchId);
            } else {
              nextSelected.delete(currentMatchId);
            }
          }
        } else if (checked) {
          nextSelected.add(nextMatchId);
        } else {
          nextSelected.delete(nextMatchId);
        }
      } else if (checked) {
        nextSelected.add(nextMatchId);
      } else {
        nextSelected.delete(nextMatchId);
      }

      return Array.from(nextSelected);
    });

    setLastSelectedMatchId(nextMatchId);
  };

  const handleToggleAllMatches = (checked) => {
    setSelectedMatchIds(checked ? displayedMatchIds : []);
    setLastSelectedMatchId(checked && displayedMatchIds.length > 0 ? displayedMatchIds[displayedMatchIds.length - 1] : null);
  };

  const handleDeleteSelectedMatches = () => {
    if (selectedMatchIds.length === 0) {
      return;
    }

    setConfirmDialog({
      show: true,
      message: `确定要批量删除选中的 ${selectedMatchIds.length} 场比赛记录吗？此操作不可撤销。`,
      onConfirm: async () => {
        setDeleting(true);
        const results = await Promise.allSettled(
          selectedMatchIds.map(matchId => api.delete(`/admin/history/match/${matchId}`))
        );
        const failedCount = results.filter(result => result.status === 'rejected').length;

        setConfirmDialog({ show: false, message: '', onConfirm: null });
        setDeleting(false);

        if (failedCount > 0) {
          alert(`批量删除完成，成功 ${selectedMatchIds.length - failedCount} 场，失败 ${failedCount} 场。`);
        }

        fetchHistory();
      }
    });
  };

  if (loading) return <div className="text-slate-500">加载中...</div>;

  return (
    <>
      {/* 确认删除对话框 */}
      {confirmDialog.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-4">确认删除</h3>
            <p className="text-slate-300 mb-6">{confirmDialog.message}</p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setConfirmDialog({ show: false, message: '', onConfirm: null })}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition-colors"
              >
                取消
              </button>
              <button
                onClick={confirmDialog.onConfirm}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    <div className="space-y-6">
      {/* Matches Section */}
      <div>
        <div className="mb-4 flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/30 p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Swords className="w-5 h-5 text-blue-500" />
              比赛记录 ({matches.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(event) => handleToggleAllMatches(event.target.checked)}
                  disabled={deleting || displayedMatches.length === 0}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-blue-500"
                />
                全选当前
              </label>
              <button
                onClick={() => handleToggleAllMatches(false)}
                disabled={deleting || selectedMatchIds.length === 0}
                className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 transition-colors hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:border-slate-800 disabled:text-slate-600"
              >
                清空选择
              </button>
              <button
                onClick={handleDeleteSelectedMatches}
                disabled={deleting || selectedMatchIds.length === 0}
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-red-900/40 disabled:text-red-200/50"
              >
                {deleting ? '删除中...' : `批量删除 (${selectedMatchIds.length})`}
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            已选中 {selectedMatchIds.length} 场战报。按住 Shift 再点击复选框，可按范围连续加选或减选。
          </p>
        </div>
        {matches.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed border-slate-800 rounded-xl bg-slate-900/30">
            <Swords className="w-12 h-12 text-slate-700 mx-auto mb-4" />
            <p className="text-slate-500">暂无比赛记录</p>
          </div>
        ) : (
          <div className="space-y-3">
            {displayedMatches.map((match) => {
              const isTeam1Win = match.winner === 'team1';
              const matchId = String(match.id);
              const isSelected = selectedMatchIdSet.has(matchId);
              return (
                <div
                  key={match.id}
                  className={`rounded-xl border p-4 transition-colors ${isSelected ? 'border-blue-500/50 bg-blue-500/10' : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-1 items-start gap-3">
                      <label className="mt-1 flex items-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={deleting}
                          onChange={(event) => handleToggleMatchSelection(match.id, event.target.checked, event.nativeEvent.shiftKey)}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-blue-500"
                        />
                      </label>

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
                    </div>

                    {/* Delete Button */}
                    <button
                      onClick={() => handleDeleteMatch(match.id)}
                      disabled={deleting}
                      className="text-red-500 hover:text-red-400 hover:bg-red-500/10 p-2 rounded transition-colors disabled:cursor-not-allowed disabled:text-slate-600"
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
    </div>
    </>
  );
}
