import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { Swords, Clock3, Radio, Trophy, UserRound, Bot } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import api from '../api/axios';
import BattlePlayerDialog from '../components/BattlePlayerDialog';
import { battlePlayerId, battleAvatarUrl } from './battlePlayer';
import './BattleReport.css';

import { assignLiveTeams, fetchBattleSection, formatDuration, formatReportDate, sessionElapsed, sortReports } from './battleReportModel';

function splitHistoryRoster(match) {
  const redTeam = match.teams?.team1 || [];
  const blueTeam = match.teams?.team2 || [];
  const observers = [...(match.observers || []), ...redTeam.filter(player => player.isObserver), ...blueTeam.filter(player => player.isObserver)];
  return {
    redTeam: redTeam.filter(player => !player.isObserver),
    blueTeam: blueTeam.filter(player => !player.isObserver),
    observers
  };
}

function PlayerBadge({ player, tone, onOpen, avatars }) {
  const id = battlePlayerId(player);
  const accountName = player.isComputer ? '电脑玩家' : player.accountName || '账号未确认';
  const source = battleAvatarUrl(player.avatar || (id && avatars[id]));
  const [failedSource, setFailedSource] = useState(null);
  const Tag = id ? 'button' : 'span';
  return <Tag className={`battle-player-card ${id ? 'battle-player-link' : ''} ${tone}`} {...(id ? { type: 'button', onClick: () => onOpen({ id, name: player.accountName || player.name || '玩家' }), 'aria-label': `查看${player.accountName || player.name || '玩家'}的玩家详情`, 'aria-haspopup': 'dialog' } : { title: player.isComputer ? '电脑玩家没有用户档案' : '尚未关联到注册用户' })}>
    <span className="battle-player-avatar" aria-hidden="true">{source && failedSource !== source ? <img src={source} alt="" loading="lazy" decoding="async" onError={() => setFailedSource(source)} /> : player.isComputer ? <Bot size={19} /> : <UserRound size={19} />}</span>
    <span className="battle-player-copy"><span className="battle-player-account" title="注册账号">{accountName}</span><span className="battle-player-game" title="游戏名称">{player.name || '游戏名称未知'}</span></span>
  </Tag>;
}

export default function BattleReport() {
  const { theme } = useOutletContext();
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [avatars, setAvatars] = useState({});
  const avatarRequests = useRef(new Set());
  const closePlayer = useCallback(() => setSelectedPlayer(null), []);
  const [sessions, setSessions] = useState([]);
  const [history, setHistory] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [visibleCount, setVisibleCount] = useState(20);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({ live: '', history: '' });

  useEffect(() => {
    let active = true;
    let timer;
    const controller = new AbortController();
    const load = async () => {
      const [live, reports] = await Promise.allSettled([
        fetchBattleSection(api, '/live-match/sessions', 'sessions', controller.signal),
        fetchBattleSection(api, '/admin/history', 'matches', controller.signal)
      ]);
      if (!active) return;
      // 各区独立更新；请求失败不抹掉上次成功数据，也不冒充空列表。
      if (live.status === 'fulfilled') setSessions(live.value);
      if (reports.status === 'fulfilled') setHistory(sortReports(reports.value));
      setErrors({
        live: live.status === 'rejected' ? '进行中对局同步失败，暂时无法确认实时状态；保留上次数据，将自动重试。' : '',
        history: reports.status === 'rejected' ? '历史战报同步失败；保留上次数据，将自动重试。' : ''
      });
      setLoading(false);
      timer = window.setTimeout(load, 10_000);
    };
    void load();
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); window.clearInterval(clock); };
  }, []);

  const liveAvatarIds = useMemo(() => {
    const players = [...sessions.flatMap(session => session.players || []), ...history.slice(0, visibleCount).flatMap(match => [...Object.values(match.teams || {}).flat(), ...(match.observers || [])])];
    return [...new Set(players.filter(player => !player.avatar).map(battlePlayerId).filter(Boolean))].sort().join(',');
  }, [sessions, history, visibleCount]);
  // 仅为当前可见、明确账号且缺少头像的卡片补取头像；去重缓存，不下载整个用户目录。
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const pending = [];
    const completed = new Set();
    for (const id of liveAvatarIds.split(',').filter(Boolean)) {
      if (avatarRequests.current.has(id)) continue;
      avatarRequests.current.add(id); pending.push(id);
      api.get(`/players/${id}/profile`, { signal: controller.signal }).then(({ data }) => {
        completed.add(id);
        if (active) setAvatars(value => ({ ...value, [id]: data.user?.avatar || '' }));
      }).catch(() => { avatarRequests.current.delete(id); });
    }
    return () => { active = false; controller.abort(); pending.forEach(id => { if (!completed.has(id)) avatarRequests.current.delete(id); }); };
  }, [liveAvatarIds]);

  const live = useMemo(() => sessions.map(session => ({ ...session, elapsed: sessionElapsed(session, now) })), [sessions, now]);
  return <div className="space-y-5 pb-8">
    <div className="flex items-center gap-3"><Radio className="text-red-400 animate-pulse" /><div><h1 className={`text-xl font-bold ${theme.text}`}>战报</h1><p className={theme.textMuted}>正在进行的战斗与历史记录</p></div></div>
    <section className={`war-live-panel border rounded-lg p-4 bg-gradient-to-br ${theme.cardBg} ${theme.cardBorder}`}>
      <div className="flex items-center gap-2 mb-3 text-red-300 font-bold"><Swords size={18} /> 正在进行 ({live.length})</div>
      {errors.live && <p role="alert" className="mb-3 text-sm text-amber-300">{errors.live}</p>}
      {loading ? <p className={theme.textMuted}>正在同步进行中对局...</p> : live.length === 0 ? (!errors.live && <p className={theme.textMuted}>当前没有可确认的进行中战斗</p>) : live.map((session, roomIndex) => {
        const { redTeam, blueTeam, observers, extraTeams } = assignLiveTeams(session.players || []);
        return <article key={session.sessionKey} data-session-key={session.sessionKey} className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950/35 mb-3 last:mb-0">
          <header className="flex items-center justify-between gap-3 border-b border-slate-700/70 px-3 py-2">
            <span className="text-sm font-bold text-slate-200">房间 {roomIndex + 1}</span>
            <span className="inline-flex items-center gap-1 font-mono text-sm text-slate-100"><Clock3 size={15} className="text-red-400" />{formatDuration(session.elapsed)}</span>
          </header>
          <div className="grid grid-cols-1 items-stretch gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_48px_minmax(0,1fr)]">
            <div className="rounded-md border border-red-500/35 bg-red-500/10 p-3">
              <div className="mb-2 text-xs font-bold text-red-300">红方</div>
              <div className="flex flex-wrap gap-1.5">{redTeam.length ? redTeam.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-red-300/15" />) : <span className="text-sm text-slate-500">暂无队员</span>}</div>
            </div>
            <div className="flex items-center justify-center py-1 sm:py-0"><span className="grid h-12 w-12 place-items-center rounded-full border border-slate-500 bg-slate-900 font-bold text-slate-200 shadow-inner shadow-slate-950">VS</span></div>
            <div className="rounded-md border border-blue-500/35 bg-blue-500/10 p-3">
              <div className="mb-2 text-xs font-bold text-blue-300">蓝方</div>
              <div className="flex flex-wrap gap-1.5">{blueTeam.length ? blueTeam.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-blue-300/15" />) : <span className="text-sm text-slate-500">暂无队员</span>}</div>
            </div>
          </div>
          {extraTeams.map(([teamId, members]) => <div key={teamId} className="mx-3 mb-3 rounded-md border border-slate-600 bg-slate-800/30 p-3">
            <div className="mb-2 text-xs font-bold text-slate-300">{teamId ? `队伍 ${teamId}（游戏队伍编号）` : '队伍未确认'}</div>
            <div className="flex flex-wrap gap-1.5">{members.map(player => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={player.slot} player={player} tone="border-slate-500/30" />)}</div>
          </div>)}
          {observers.length > 0 && <div className="border-t border-slate-700/70 px-3 py-2"><div className="mb-1.5 text-xs font-bold text-slate-400">观战者</div><div className="flex flex-wrap gap-1.5">{observers.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-slate-500/30" />)}</div></div>}
        </article>;
      })}
    </section>
    <section className={`war-history-panel border rounded-lg p-4 bg-gradient-to-br ${theme.cardBg} ${theme.cardBorder}`}>
      <h2 className={`font-bold mb-3 ${theme.text}`}>历史战报（{history.length}）</h2>
      {errors.history && <p role="alert" className="mb-3 text-sm text-amber-300">{errors.history}</p>}
      {loading && <p className={theme.textMuted}>正在同步历史战报...</p>}
      {!loading && !errors.history && history.length === 0 && <p className={theme.textMuted}>暂无历史战报</p>}
      <div className="space-y-3">
        {history.slice(0, visibleCount).map(match => {
          const { redTeam, blueTeam, observers } = splitHistoryRoster(match);
          const redWon = match.winner === 'team1';
          const blueWon = match.winner === 'team2';
          return <article className="overflow-hidden rounded-lg border border-slate-700/80 bg-slate-950/35" key={match.id} data-match-id={match.id}>
            <header className="flex items-center justify-between gap-3 border-b border-slate-700/70 px-3 py-2 text-xs text-slate-400">
              <span>{formatReportDate(match.date)} · {match.type || '对局'}</span>
              <span className="inline-flex items-center gap-1 font-mono"><Clock3 size={13} />{formatDuration(match.duration)}</span>
            </header>
            <div className="grid grid-cols-1 items-stretch gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_48px_minmax(0,1fr)]">
              <div className={`rounded-md border p-3 ${redWon ? 'border-red-400/45 bg-red-500/12' : 'border-red-500/20 bg-red-500/5'}`}>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs font-bold text-red-300"><span>红方</span>{redWon && <span className="inline-flex items-center gap-1 text-amber-300"><Trophy size={13} />胜利</span>}</div>
                <div className="flex flex-wrap gap-1.5">{redTeam.length ? redTeam.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-red-300/15" />) : <span className="text-sm text-slate-500">暂无队员</span>}</div>
              </div>
              <div className="flex items-center justify-center py-1 sm:py-0"><span className="grid h-12 w-12 place-items-center rounded-full border border-slate-500 bg-slate-900 font-bold text-slate-200 shadow-inner shadow-slate-950">VS</span></div>
              <div className={`rounded-md border p-3 ${blueWon ? 'border-blue-400/45 bg-blue-500/12' : 'border-blue-500/20 bg-blue-500/5'}`}>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs font-bold text-blue-300"><span>蓝方</span>{blueWon && <span className="inline-flex items-center gap-1 text-amber-300"><Trophy size={13} />胜利</span>}</div>
                <div className="flex flex-wrap gap-1.5">{blueTeam.length ? blueTeam.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-blue-300/15" />) : <span className="text-sm text-slate-500">暂无队员</span>}</div>
              </div>
            </div>
            {observers.length > 0 && <div className="border-t border-slate-700/70 px-3 py-2"><div className="mb-1.5 text-xs font-bold text-slate-400">观战者</div><div className="flex flex-wrap gap-1.5">{observers.map((player, index) => <PlayerBadge onOpen={setSelectedPlayer} avatars={avatars} key={`${player.id ?? player.name ?? player.slot}-${index}`} player={player} tone="border-slate-500/30" />)}</div></div>}
          </article>;
        })}
      </div>
      {history.length > visibleCount && <button type="button" className="mt-4 rounded border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700" onClick={() => setVisibleCount(count => count + 20)}>加载更多（已显示 {Math.min(visibleCount, history.length)} / {history.length}）</button>}
    </section>
    {selectedPlayer && <BattlePlayerDialog player={selectedPlayer} onClose={closePlayer} />}
  </div>;
}
