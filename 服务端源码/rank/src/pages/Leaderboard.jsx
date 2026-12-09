import { useEffect, useState } from 'react';
import api from '../api/axios';
import { Trophy, Medal, Crown, User, AlertCircle, Swords, ScrollText, X } from 'lucide-react';
import clsx from 'clsx';
import { Fragment } from 'react';
import BattlePlayerDialog from '../components/BattlePlayerDialog';
import { useOutletContext } from 'react-router-dom';

const TIER_ORDER = ['S级', 'A级', 'A-', 'B级', 'B-', 'C级', 'C-', 'D级', '定级中', '候场区'];

const getUserTierName = (user) => {
  if (!(Number(user.combat_power) > 0)) return '候场区';
  const tier = user.rank_tier || '候场区';
  return { S: 'S级', A: 'A级', 'A-级': 'A-', B: 'B级', 'B-级': 'B-', C: 'C级', 'C-级': 'C-', D: 'D级' }[tier] || tier;
};

// Helper function to convert relative avatar paths to full URLs
const getAvatarUrl = (avatar) => {
  if (!avatar) return null;
  if (avatar.startsWith('http')) return avatar;
  return `http://115.231.35.105:3001${avatar}`;
};

function battleParticipant(value, fallbackId = 0) {
  if (value && typeof value === 'object') {
    return {
      id: value.userId || value.id || fallbackId,
      name: value.gameName || value.name || '未命名玩家',
      isComputer: value.isComputer === true
    };
  }
  const name = String(value || '未命名玩家');
  return { id: fallbackId, name, isComputer: /^computer\s+\d+$/i.test(name) };
}

// User Card Component - Now with theme support
function UserCard({ user, rankIndex, tierName, onOpenLegacy, onOpenProfile, theme }) {
  const rankLabel = tierName === '候场区' ? '-' : `${tierName.replace('级', '')}${rankIndex}`;

  return (
    <div
      onClick={() => onOpenProfile(user)}
      role="button"
      aria-haspopup="dialog"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpenProfile(user); }
      }}
      className={clsx(
        "group relative bg-gradient-to-br p-2.5 sm:p-3 rounded-xl border shadow-lg hover:shadow-xl transition-all duration-300 cursor-pointer overflow-hidden",
        theme.cardBg,
        theme.cardBorder,
        theme.cardHoverBorder,
        theme.cardGlow
      )}
    >
      {/* Background Glow Effect */}
      <div className={clsx(
        "absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none",
        `bg-gradient-to-br ${theme.gradient} opacity-10`
      )} />

      {/* Rank Badge - Improved */}
      <div className={clsx(
        "absolute -top-1 -right-1 px-1.5 sm:px-2 py-0.5 rounded-lg text-[9px] sm:text-[10px] font-black border backdrop-blur-sm z-20 shadow-lg",
        theme.badgeBg,
        theme.badgeText,
        theme.cardBorder
      )}>
        {rankLabel}
      </div>

      {/* Content - Adjusted for better name display */}
      <div className="relative flex items-center gap-2">
        {/* Avatar - Compact */}
        <div className="relative flex-shrink-0">
          <div className="relative">
            <div className={clsx(
              "absolute inset-0 rounded-lg bg-gradient-to-br opacity-75 blur-sm",
              theme.text.replace('text-', 'from-').replace('50', '400')
            )} />
            <img
              src={getAvatarUrl(user.avatar) || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random&size=64`}
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-slate-950 object-cover border border-slate-600 shadow-lg"
              alt={user.username}
              onError={(e) => {
                e.target.onerror = null;
                e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random&size=64`
              }}
            />
            {/* Online Status - Compact */}
            {user.is_online === 1 && (
              <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border-2 border-slate-900 rounded-full shadow-lg shadow-green-500/50" />
            )}
          </div>
        </div>

        {/* User Info - Full width for name */}
        <div className="flex-1 min-w-0 flex flex-col justify-center">
          {/* Username - Full display */}
          <div className={clsx("font-bold text-xs sm:text-sm truncate mb-0.5 leading-tight", theme.text)}>
            {user.username}
          </div>

          {/* Stats Row - Responsive */}
          <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px]">
            <button type="button" title="查看旧战报" aria-label={`查看${user.username}的旧战报`} onClick={(event) => { event.stopPropagation(); onOpenLegacy(user); }} className="p-1 text-slate-400 hover:text-white"><ScrollText size={14} /></button>
            <span className={clsx(
              "font-bold px-1 py-0.5 rounded flex items-center gap-0.5",
              theme.badgeBg,
              theme.badgeText
            )}>
              <span className="opacity-70">⚔</span>
              {(user.combat_power || 0).toLocaleString()}
            </span>
            <span className={clsx("text-slate-600", theme.textMuted)}>•</span>
            <span className="text-green-400/90 font-semibold flex items-center gap-0.5">
              <span>✓</span>
              {user.rank_wins || 0}
            </span>
            <span className="text-red-400/90 font-semibold flex items-center gap-0.5">
              <span>✗</span>
              {user.rank_losses || 0}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Leaderboard() {
  const { theme } = useOutletContext();
  const [profileUser, setProfileUser] = useState(null);
  const [columns, setColumns] = useState({});
  const [columnOrder, setColumnOrder] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => fetchData(false), 10000);
    return () => clearInterval(interval);
  }, []);

  const handleOpenLegacy = (user) => {
    setSelectedUser(user);
  };
  const handleOpenProfile = (user) => setProfileUser({ id: user.id, name: user.username });

  const fetchData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      // 1. Fetch Tiers (Use admin/tiers to get the full JSON definition including IDs)
      const tiersRes = await api.get('/tiers');
      // /admin/tiers returns array directly
      const tiersData = Array.isArray(tiersRes.data) ? tiersRes.data : (tiersRes.data.tiers || []);

      // 2. Fetch Users and Match History in parallel
      const [usersRes, historyRes] = await Promise.all([
        api.get('/admin/users'),
        api.get('/admin/history')
      ]);
      const users = usersRes.data.users || [];
      const matches = historyRes.data.matches || [];

      // 3. Calculate actual win/loss stats for each user from match history
      const userStats = {};
      matches.forEach(match => {
        const team1Players = match.teams?.team1 || [];
        const team2Players = match.teams?.team2 || [];
        const isTeam1Win = match.winner === 'team1';

        team1Players.forEach(player => {
          const pid = player.id;
          if (!userStats[pid]) userStats[pid] = { wins: 0, losses: 0 };
          if (isTeam1Win) userStats[pid].wins++;
          else userStats[pid].losses++;
        });

        team2Players.forEach(player => {
          const pid = player.id;
          if (!userStats[pid]) userStats[pid] = { wins: 0, losses: 0 };
          if (!isTeam1Win) userStats[pid].wins++;
          else userStats[pid].losses++;
        });
      });

      // Update users with calculated stats
      const usersWithStats = users.map(user => ({
        ...user,
        rank_wins: userStats[user.id]?.wins || 0,
        rank_losses: userStats[user.id]?.losses || 0
      }));

      // 4. Build Columns
      const newColumns = {};
      const newColumnOrder = [];
      const tierIdToName = {}; // Map ID (e.g. "S") to Name (e.g. "S级")

      // Initialize columns based on tiers from DB
      if (tiersData.length > 0) {
        tiersData.forEach(t => {
          newColumns[t.name] = [];
          newColumnOrder.push(t.name);
          if (t.id) tierIdToName[t.id] = t.name;
        });
      } else {
         // Fallback if no tiers in DB
         const defaultOrder = ['候场区', 'S级', 'A级', 'B级', 'C级'];
         defaultOrder.forEach(t => {
           newColumns[t] = [];
           newColumnOrder.push(t);
         });
      }

      // Ensure '候场区' is first
      // First, remove it if it was added from DB to ensure we control the position
      const waitingIndex = newColumnOrder.indexOf('候场区');
      if (waitingIndex > -1) {
        newColumnOrder.splice(waitingIndex, 1);
      }

      // Now add it to the front
      newColumnOrder.unshift('候场区');

      // Ensure the storage exists
      if (!newColumns['候场区']) {
        newColumns['候场区'] = [];
      }

      // Distribute users based on rank_tier from database
      usersWithStats.forEach(user => {
        // Use rank_tier from database
        let tier = getUserTierName(user);

        // Fallback to column if tier doesn't exist
        if (!newColumns[tier]) {
          tier = '候场区';
        }

        newColumns[tier].push(user);
      });

      // Sort users by combat_power (descending)
      Object.keys(newColumns).forEach(key => {
        newColumns[key].sort((a, b) => (b.combat_power || 0) - (a.combat_power || 0));
      });

      setColumns(newColumns);
      setColumnOrder(newColumnOrder);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-[50vh]">
      <div className="flex flex-col items-center gap-4">
        <div className={`w-12 h-12 border-4 ${theme.badgeBg} ${theme.buttonBg} rounded-full animate-spin`} />
        <p className={`${theme.textMuted} font-mono animate-pulse`}>同步数据中...</p>
      </div>
    </div>
  );

  return (
    <Fragment>
      <div className="h-full flex flex-col">
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 sm:gap-4 lg:gap-6 overflow-hidden pb-2 sm:pb-4 pr-1 sm:pr-2">
          {/* Left: Waiting Area (候场区) - Desktop only */}
          {'候场区' in columns && (
            <div className="hidden lg:flex lg:w-80 flex-shrink-0 min-h-0 lg:order-1">
              <div className={clsx("war-honor-panel rounded-xl border backdrop-blur-sm flex flex-col min-h-0 w-full", theme.cardBg, theme.cardBorder)}>
                <div className={clsx("p-3 sm:p-4 border-b flex items-center justify-between", theme.cardBorder)}>
                  <div className="flex items-center gap-2 sm:gap-3">
                    <h3 className={clsx("font-bold text-base sm:text-lg", theme.textMuted)}>候场区</h3>
                  </div>
                  <span className="bg-slate-900/50 px-2 py-0.5 rounded text-xs font-mono text-slate-400">
                    {columns['候场区'].length}
                  </span>
                </div>
                <div className="p-3 space-y-2 overflow-y-auto min-h-0 custom-scrollbar">
                    {columns['候场区'].map((user, index) => (
                      <UserCard
                        key={user.id}
                        user={user}
                        rankIndex={index + 1}
                        tierName="候场区"
                        onOpenLegacy={handleOpenLegacy}
                        onOpenProfile={handleOpenProfile}
                        theme={theme}
                      />
                    ))}
                    {columns['候场区'].length === 0 && (
                      <div className={`h-24 flex items-center justify-center ${theme.textMuted} text-sm font-medium border-2 border-dashed ${theme.cardBorder} rounded-lg`}>
                        暂无玩家
                      </div>
                    )}
                  </div>

              </div>
            </div>
          )}

          {/* Right: Other Tiers - Responsive - First on mobile */}
          <div className="flex-1 overflow-y-auto order-first lg:order-2">
            <div className="flex flex-col gap-3 sm:gap-4 lg:gap-6">
              {columnOrder.filter(key => key !== '候场区').map((tierKey) => {
                const users = columns[tierKey];

                return (
                  <div key={tierKey} className={clsx("war-honor-panel w-full flex-shrink-0 flex flex-col rounded-xl border backdrop-blur-sm transition-colors", theme.cardBg, theme.cardBorder)}>
                    {/* Column Header - Responsive */}
                    <div className={clsx("p-3 sm:p-4 border-b flex items-center justify-between", theme.cardBorder)}>
                      <div className="flex items-center gap-2 sm:gap-3">
                        <h3 className={clsx("font-bold text-base sm:text-lg", theme.badgeText)}>{tierKey}</h3>
                      </div>
                      <span className={clsx("px-2 py-0.5 rounded text-xs font-mono", theme.badgeBg, theme.badgeText)}>
                        {users.length}
                      </span>
                    </div>

                    {/* Droppable Area - Responsive Grid */}
                    <div className="p-2 sm:p-3 lg:p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2 sm:gap-2 lg:gap-3 lg:gap-4 min-h-[100px]">
                        {users.map((user, index) => (
                          <UserCard
                            key={user.id}
                            user={user}
                            rankIndex={index + 1}
                            tierName={tierKey}
                            onOpenLegacy={handleOpenLegacy}
                            onOpenProfile={handleOpenProfile}
                            theme={theme}
                          />
                        ))}
                        {users.length === 0 && (
                          <div className={`col-span-full h-24 flex items-center justify-center ${theme.textMuted} text-sm font-medium border-2 border-dashed ${theme.cardBorder} rounded-lg`}>
                            暂无玩家
                          </div>
                        )}
                      </div>
                    
                  </div>
                );
              })}
            </div>
          </div>
        </div>

    </div>

    {profileUser && <BattlePlayerDialog player={profileUser} returnLabel="天梯排行" onClose={() => setProfileUser(null)} />}
    {/* User Detail Modal */}
    {selectedUser && (
      <UserDetailModal user={selectedUser} onClose={() => setSelectedUser(null)} theme={theme} />
    )}
  </Fragment>
);

function UserDetailModal({ user, onClose, theme }) {
  const [history, setHistory] = useState([]);
  const [playerStats, setPlayerStats] = useState({ wins: 0, losses: 0 });
  const [tierChanges, setTierChanges] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    // 同时读取全局对战历史和个人战报（battle_history）
    Promise.all([
      api.get('/admin/history').catch(() => ({ data: { matches: [], tierChanges: [] } })),
      api.get('/user/' + user.id + '/battle-history').catch(() => ({ data: { history: [] } }))
    ]).then(([histRes, battleRes]) => {
      const allMatches = histRes.data.matches || [];
      const changes = histRes.data.tierChanges || [];
      const battleHistory = battleRes.data.history || [];

      // 1. 从全局 history.json 过滤该玩家参与的对局
      const userMatches = allMatches.filter(match => {
        const team1Players = match.teams?.team1 || [];
        const team2Players = match.teams?.team2 || [];
        return [...team1Players, ...team2Players].some(p => p.id == user.id);
      });

      // 2. 将 battle_history（智能结算）转换为 history.json 格式
      // battle_history 结构：{ result:'赢'/'输', team:'红方'/'蓝方', teammates:[], opponents:[], scores:{} }
      const battleMatches = battleHistory.map(b => {
        const isWin = b.result === '赢';
        // 当前玩家所在队（含队友）
        const myTeam = [
          { id: user.id, name: user.username, avatar: user.avatar },
          ...(b.teammates || []).map((entry, index) => battleParticipant(entry, `teammate-${index}`))
        ];
        // 对手队
        const oppTeam = (b.opponents || []).map((entry, index) => battleParticipant(entry, `opponent-${index}`));
        let computerIndex = 0;
        for (const participant of [...myTeam, ...oppTeam]) {
          if (participant.isComputer) participant.computerIndex = ++computerIndex;
        }
        return {
          id: b.id,
          date: new Date(b.date).getTime(),
          type: (myTeam.length + oppTeam.length) === 2 ? '单挑赛' : '匹配赛',
          duration: b.duration || 0,
          winner: 'team1', // team1 始终是赢方
          csvFile: b.csvFile,
          scores: b.scores,
          powerChange: b.powerChange,
          // 赢：当前玩家在 team1（赢方）；输：当前玩家在 team2（输方）
          teams: {
            team1: isWin ? myTeam : oppTeam,
            team2: isWin ? oppTeam : myTeam
          }
        };
      });

      // 3. 合并去重：智能结算记录包含电脑玩家，优先保留其完整队伍名单。
      const battleIds = new Set(battleMatches.map(match => String(match.id)));
      const unmatchedGlobalMatches = userMatches.filter(match => !battleIds.has(String(match.id)));
      const merged = [...unmatchedGlobalMatches, ...battleMatches];

      // 4. 按时间倒序排列
      merged.sort((a, b) => (b.date || b.id || 0) - (a.date || a.id || 0));

      // 5. 计算胜负
      let wins = 0, losses = 0;
      merged.forEach(match => {
        const team1Players = match.teams?.team1 || [];
        const team2Players = match.teams?.team2 || [];
        const userInTeam1 = team1Players.some(p => p.id == user.id);
        const userInTeam2 = team2Players.some(p => p.id == user.id);
        if (userInTeam1 && match.winner === 'team1') wins++;
        else if (userInTeam1 && match.winner === 'team2') losses++;
        else if (userInTeam2 && match.winner === 'team2') wins++;
        else if (userInTeam2 && match.winner === 'team1') losses++;
      });

      const userTierChanges = changes.filter(change => change.user_id == user.id);
      setHistory(merged);
      setPlayerStats({ wins, losses });
      setTierChanges(userTierChanges);
    }).catch(console.error).finally(() => {
      setLoading(false);
    });
  }, [user.id]);

  // Handle ESC key to close modal
  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose}>
      <div className={clsx("border rounded-2xl w-full max-w-[95vw] sm:max-w-[90vw] lg:max-w-[60rem] overflow-y-auto shadow-2xl relative animate-in zoom-in-95 duration-200 flex flex-col max-h-[95vh] sm:max-h-[92vh]", theme.cardBg, theme.cardBorder)} onClick={e => e.stopPropagation()}>
        {/* Close Button - Absolute positioned */}
        <button
          onClick={onClose}
          className={clsx(
            "absolute top-3 right-3 z-10 hover:text-white hover:bg-red-500/20 transition-all rounded-lg p-2 group",
            theme.textMuted
          )}
          title="关闭 (ESC)"
        >
          <X className="w-5 h-5" />
        </button>

        {/* User Info Section */}
        <div className="px-4 sm:px-6 lg:px-8 pb-4 sm:pb-6 lg:pb-8 pt-6 sm:pt-8">
          <div className="flex flex-col xl:flex-row items-stretch gap-4 sm:gap-6 mb-6 sm:mb-8">
            {/* Left: Avatar and Name */}
            <div className="flex flex-row xl:flex-col items-center xl:items-start gap-4 xl:gap-6 flex-shrink-0">
              <div className="relative flex-shrink-0">
                <div className={clsx("w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-gradient-to-br p-1 shadow-2xl", theme.gradient)}>
                  <img
                    src={getAvatarUrl(user.avatar) || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random&size=128`}
                    className="w-full h-full rounded-xl object-cover"
                    alt={user.username}
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=random&size=128`
                    }}
                  />
                </div>
                {user.is_online === 1 && (
                  <div className="absolute -bottom-2 -right-2 w-6 h-6 bg-green-500 border-4 border-slate-900 rounded-full shadow-lg shadow-green-500/50" />
                )}
              </div>
              <div className="text-center xl:text-left">
                <h2 className={clsx("text-2xl sm:text-3xl font-bold mb-1 sm:mb-2", theme.text)}>{user.username}</h2>
                <div className="flex items-center justify-center xl:justify-start gap-2 sm:gap-3 text-sm sm:text-base">
                  <span className={user.is_online ? "text-green-400" : theme.textMuted}>
                    {user.is_online ? '在线' : '离线'}
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className={theme.textMuted}>ID: {user.id}</span>
                </div>
              </div>
            </div>

            {/* Right: User Details */}
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {/* Left Card: Player Info */}
              <div className={clsx("rounded-xl p-3 sm:p-4 border flex flex-col justify-between", theme.cardBg, theme.cardBorder)}>
                <div className="space-y-2 sm:space-y-2.5">
                  <div className="flex justify-between items-center gap-2 border-b pb-2" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                    <span className={clsx("text-xs sm:text-sm", theme.textMuted)}>注册时间</span>
                    <span className={clsx("text-xs sm:text-sm font-medium", theme.text)}>{user.register_time ? new Date(user.register_time).toLocaleDateString() : '-'}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className={clsx("text-xs sm:text-sm", theme.textMuted)}>游戏时长</span>
                    <span className={clsx("text-xs sm:text-sm font-medium", theme.text)}>{Math.floor((user.total_runtime_seconds || 0) / 3600)}小时</span>
                  </div>
                  <div className="flex justify-between items-center gap-2 border-b pb-2" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                    <span className={clsx("text-xs sm:text-sm", theme.textMuted)}>最后登录</span>
                    <span className={clsx("text-xs sm:text-sm font-medium", theme.text)}>{user.last_login ? new Date(user.last_login).toLocaleDateString() : '-'}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className={clsx("text-xs sm:text-sm", theme.textMuted)}>状态</span>
                    <span className={user.is_online ? "text-green-400" : theme.textMuted}>
                      {user.is_online ? '在线' : '离线'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Card: Tier Changes */}
              <div className={clsx("rounded-xl p-3 sm:p-4 border flex flex-col", theme.cardBg, theme.cardBorder)}>
                <div className="flex items-center gap-2 mb-2">
                  <Medal className={clsx("w-4 h-4", theme.badgeText)} />
                  <span className={clsx("text-xs sm:text-sm font-bold", theme.text)}>段位变化</span>
                </div>
                <div className="flex-1 overflow-y-auto max-h-[120px] space-y-2 custom-scrollbar">
                  {tierChanges.length > 0 ? (
                    tierChanges.slice().reverse().map((change, index) => {
                      const isPromotion = change.tier_order_before > change.tier_order_after;
                      return (
                        <div key={index} className={clsx(
                          "text-xs p-2 rounded-lg border",
                          isPromotion ? "bg-green-500/10 border-green-500/30" : "bg-red-500/10 border-red-500/30"
                        )}>
                          <div className="flex items-center justify-between gap-2">
                            <span className={isPromotion ? "text-green-400" : "text-red-400"}>
                              {isPromotion ? '↑ 晋升' : '↓ 降级'}
                            </span>
                            <span className={theme.textMuted}>
                              {new Date(change.changed_at).toLocaleDateString()}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-center gap-1 sm:gap-2">
                            <span className={clsx("font-medium", theme.text)}>{change.tier_before}</span>
                            <span className={theme.textMuted}>→</span>
                            <span className={clsx("font-bold", isPromotion ? "text-green-400" : "text-red-400")}>{change.tier_after}</span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className={clsx("text-center py-4 text-xs", theme.textMuted)}>
                      暂无段位变化记录
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 mb-6 sm:mb-8">
            <div className={clsx("rounded-xl p-3 sm:p-4 border", theme.cardBg, theme.cardBorder)}>
              <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
                <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-500" />
                <span className={theme.textMuted + " text-xs sm:text-sm"}>段位</span>
              </div>
              <div className={clsx("text-xl sm:text-2xl font-bold truncate", theme.text)}>{getUserTierName(user)}</div>
            </div>
            <div className={clsx("rounded-xl p-3 sm:p-4 border", theme.cardBg, theme.cardBorder)}>
              <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
                <Medal className={clsx("w-4 h-4 sm:w-5 sm:h-5", theme.badgeText)} />
                <span className={theme.textMuted + " text-xs sm:text-sm"}>战力</span>
              </div>
              <div className={clsx("text-xl sm:text-2xl font-bold truncate", theme.badgeText)}>{user.combat_power || 0}</div>
            </div>
            <div className={clsx("rounded-xl p-3 sm:p-4 border", theme.cardBg, theme.cardBorder)}>
              <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
                <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-green-500" />
                <span className={theme.textMuted + " text-xs sm:text-sm"}>胜场</span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-green-400">{playerStats.wins}</div>
            </div>
            <div className={clsx("rounded-xl p-3 sm:p-4 border", theme.cardBg, theme.cardBorder)}>
              <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
                <User className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" />
                <span className={theme.textMuted + " text-xs sm:text-sm"}>负场</span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-red-400">{playerStats.losses}</div>
            </div>
          </div>

          {/* Battle History - Optimized for detail modal */}
          <div className={clsx("rounded-xl border overflow-hidden flex flex-col", theme.cardBg, theme.cardBorder)}>
            <div className={clsx("px-4 sm:px-6 py-3 sm:py-4 border-b", theme.cardBorder)}>
              <h3 className={clsx("text-base sm:text-lg font-bold flex items-center gap-2", theme.text)}>
                <Medal className={clsx("w-4 h-4 sm:w-5 sm:h-5", theme.badgeText)} />
                对战历史 ({history.length} 场)
              </h3>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-8 sm:py-12">
                <div className={clsx("w-6 h-6 sm:w-8 sm:h-8 border-3 rounded-full animate-spin", theme.badgeBg.replace('/20', '/30'), theme.buttonBg)} />
              </div>
            ) : history.length === 0 ? (
              <div className={clsx("text-center py-8 sm:py-12", theme.textMuted, "text-sm sm:text-base")}>
                暂无对战记录
              </div>
            ) : (
              <div className="overflow-y-auto max-h-[30vh] sm:max-h-[40vh]">
                <div className={clsx("divide-y", theme.cardBorder)}>
                  {history.map((match, index) => {
                    const isTeam1Win = match.winner === 'team1';
                    const team1Players = match.teams?.team1 || [];
                    const team2Players = match.teams?.team2 || [];
                    const userInTeam1 = team1Players.some(p => p.id == user.id);
                    const userInTeam2 = team2Players.some(p => p.id == user.id);
                    const userWin = (userInTeam1 && isTeam1Win) || (userInTeam2 && !isTeam1Win);

                    return (
                      <div key={match.id || index} className={clsx(
                        "p-2 sm:p-4 hover:bg-slate-800/20 transition-colors",
                        index % 2 === 0 && "bg-slate-900/20"
                      )}>
                        {/* Match Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2 sm:mb-3">
                          <div className="flex items-center gap-2">
                            <span className={clsx(
                              "text-xs font-bold px-2 py-0.5 rounded",
                              userWin ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"
                            )}>
                              {userWin ? "胜利" : "失败"}
                            </span>
                            <span className="text-xs text-slate-500">
                              {new Date(match.date).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <span className="text-xs text-slate-600 font-medium">
                            {match.type}{match.duration ? ' • ' + (() => { const d = String(match.duration); if (d.includes(':')) { const p = d.split(':'); const h = parseInt(p[0])||0, m = parseInt(p[1])||0, s = parseInt(p[2])||0; return (h ? h+'小时' : '') + (m ? m+'分' : '') + (s ? s+'秒' : ''); } return d + 's'; })() : ''}
                {match.type === '智能结算' && match.powerChange !== undefined && (
                  <span className={clsx("text-xs font-bold px-2 py-0.5 rounded ml-1", match.powerChange > 0 ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400")}>
                    {match.powerChange > 0 ? '+' : ''}{match.powerChange} 战力
                  </span>
                )}
                          </span>
                        </div>

                        {/* Teams vs Display - Responsive Layout */}
                        <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
                          {/* Team 1 - Left Side */}
                          <div className={clsx(
                            "w-full sm:flex-1 flex flex-col gap-1.5 sm:gap-2 p-2 sm:p-3 rounded-lg",
                            isTeam1Win ? "bg-red-500/10 border border-red-500/30" : "bg-slate-800/30 border border-slate-700/30"
                          )}>
                            <div className={clsx(
                              "text-xs font-bold px-2 py-1 rounded text-center",
                              isTeam1Win ? "bg-red-500/20 text-red-400" : "bg-slate-700/50 text-slate-400"
                            )}>
                              红方阵营 {isTeam1Win && <Trophy className="w-3 h-3 inline ml-1" />}
                            </div>
                            <div className="flex flex-col gap-1 sm:gap-1.5">
                              {team1Players.map(p => (
                                <span key={`${p.id}-${p.name}`} className={clsx(
                                  "text-xs px-2 py-1 rounded text-center truncate block",
                                  p.id == user.id ? "ring-2 ring-red-500 bg-red-500/30 text-red-100 font-bold" : "bg-slate-900/50 text-slate-300"
                                )} title={p.name}>
                                  {p.isComputer ? `电脑玩家${String(p.computerIndex || 1).padStart(2, '0')}` : p.name}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* VS - Center */}
                          <div className="flex-shrink-0 my-1 sm:my-0">
                            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-slate-900 border-2 border-slate-700 flex items-center justify-center">
                              <span className="text-xs font-bold text-slate-500">VS</span>
                            </div>
                          </div>

                          {/* Team 2 - Right Side */}
                          <div className={clsx(
                            "w-full sm:flex-1 flex flex-col gap-1.5 sm:gap-2 p-2 sm:p-3 rounded-lg",
                            !isTeam1Win ? "bg-blue-500/10 border border-blue-500/30" : "bg-slate-800/30 border border-slate-700/30"
                          )}>
                            <div className={clsx(
                              "text-xs font-bold px-2 py-1 rounded text-center",
                              !isTeam1Win ? "bg-blue-500/20 text-blue-400" : "bg-slate-700/50 text-slate-400"
                            )}>
                              蓝方阵营 {!isTeam1Win && <Trophy className="w-3 h-3 inline ml-1" />}
                            </div>
                            <div className="flex flex-col gap-1 sm:gap-1.5">
                              {team2Players.map(p => (
                                <span key={`${p.id}-${p.name}`} className={clsx(
                                  "text-xs px-2 py-1 rounded text-center truncate block",
                                  p.id == user.id ? "ring-2 ring-blue-500 bg-blue-500/30 text-blue-100 font-bold" : "bg-slate-900/50 text-slate-300"
                                )} title={p.name}>
                                  {p.isComputer ? `电脑玩家${String(p.computerIndex || 1).padStart(2, '0')}` : p.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

}
