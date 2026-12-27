import MatchPoints from './MatchPoints';
import { pointsLabel } from './matchPointsModel';
// 复用天梯站 PlayerProfile 五视图；仅适配原生请求、返回入口与账户内容。
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Award, ChartNoAxesCombined, Crosshair, ScrollText, Shield, Swords } from 'lucide-react';
import { fetchPlayerArchive } from '../../lib/tauri';
import { dimensions, metrics, number, format, date, duration, mode, result, summarize, xpTimeline } from './playerProfileModel';
import './PlayerProfile.css';
import { aiDifficultyLabel } from '../../lib/ai-difficulty';

const views = [ ['overview', '战力总览', Shield], ['match', '单局复盘', ScrollText], ['skills', '能力画像', Crosshair], ['rating', '积分轨迹', ChartNoAxesCombined], ['titles', '战斗头衔', Award] ];
const avatarUrl = avatar => avatar ? (/^https?:\/\//i.test(avatar) ? avatar : `http://115.231.35.105:3001${avatar.startsWith('/') ? '' : '/'}${avatar}`) : null;
function Progress({ value, xp = false }) { return <div className={`progress ${xp ? 'xp' : ''}`}><i style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} /></div>; }
function Empty({ title = '帝国征程，等待第一场记录', children }) { return <div className="profile-empty"><Shield size={32} /><h3>{title}</h3><p>{children || '完成对局并同步赛后数据后，这里将呈现属于这位玩家的战斗历程。'}</p></div>; }
export function MatchRoster({ participants = [], match = {} }) {
  if (!participants.length) return null;
  let computerIndex = 0;
  const roster = participants.map(participant => ({
    ...participant,
    label: participant.isComputer ? `电脑玩家${String(++computerIndex).padStart(2, '0')} · ${aiDifficultyLabel(participant.aiDifficulty, '难度未记录')}` : participant.gameName
  }));
  const active = roster.filter(player => !player.isObserver);
  const teamIds = [...new Set(active.map(player => String(player.teamId ?? '')))];
  const ownTeam = String(match.teamId ?? '');
  // 服务端历史战报将胜方写入 team1（红方），败方写入 team2（蓝方）。
  const winner = !match.isObserver && ownTeam && teamIds.includes(ownTeam)
    ? match.result === 'win' ? ownTeam
      : match.result === 'loss' && teamIds.length === 2 ? teamIds.find(id => id !== ownTeam && id !== '') : null
    : null;
  const teams = teamIds.map(teamId => ({
    teamId,
    outcome: winner != null ? teamId === winner ? 'win' : 'loss' : match.result === 'draw' ? 'draw' : 'unknown',
    members: active.filter(player => String(player.teamId ?? '') === teamId)
  })).sort((a, b) => Number(b.outcome === 'win') - Number(a.outcome === 'win') || a.teamId.localeCompare(b.teamId, 'zh-CN', { numeric: true }));
  const observers = roster.filter(player => player.isObserver);
  const members = players => players.map(player => <b key={`${player.slot}-${player.gameName}`} className={player.isComputer ? 'computer' : ''}>{player.label}{player.isComputer && <small>电脑</small>}</b>);
  return <div className="match-roster panel">
    <div className="panel-title"><h3>本局参战名单</h3><span className="status-chip">{roster.length} 名参与者</span></div>
    <div className="match-roster-teams">{teams.map((team, index) => <div className={`match-roster-team ${index === 0 ? 'red' : 'blue'} ${team.outcome}`} key={team.teamId}>
      <header><span>{index === 0 ? '红方' : '蓝方'}阵营 · 队伍 {team.teamId || '?'}</span><span className="roster-outcome">{({ win: '胜利', loss: '落败', draw: '平局', unknown: '结果待确认' })[team.outcome]}</span></header>
      {members(team.members)}
    </div>)}</div>
    {observers.length > 0 && <div className="match-roster-observers"><span>观战者</span>{members(observers)}</div>}
  </div>;
}
function Radar({ items }) {
  const point = (i, value, radius = 90) => { const angle = -Math.PI / 2 + i * Math.PI / 3; return [160 + Math.cos(angle) * radius * value / 100, 130 + Math.sin(angle) * radius * value / 100]; };
  const complete = items.length === 6 && items.every(item => item.score != null);
  return <svg viewBox="0 0 320 260" role="img" aria-label="六维能力雷达图，未采集维度不计作零分">
    {[25, 50, 75, 100].map(value => <polygon key={value} className="grid-line" points={dimensions.map((_, i) => point(i, value).join(',')).join(' ')} />)}
    {items.map((item, i) => <g key={item.key}><line className="axis-line" x1="160" y1="130" x2={point(i, 100)[0]} y2={point(i, 100)[1]} /><text className="svg-label" x={point(i, 100, 120)[0]} y={point(i, 100, 113)[1]} textAnchor="middle">{item.label}</text><text className="svg-value" x={point(i, 100, 120)[0]} y={point(i, 100, 113)[1] + 15} textAnchor="middle">{item.score == null ? '待采集' : item.score}</text></g>)}
    {complete && <polygon className="radar-fill" points={items.map((item, i) => point(i, item.score).join(',')).join(' ')} />}
    {items.map((item, i) => item.score != null && <circle key={item.key} cx={point(i, item.score)[0]} cy={point(i, item.score)[1]} r="4" fill={item.color}><title>{item.label}：{item.score}</title></circle>)}
    {!items.some(item => item.score != null) && <text x="160" y="135" textAnchor="middle" className="svg-label">等待能力样本</text>}
  </svg>;
}
function AbilityCards({ items }) { return <div className="ability-grid">{items.map(item => <article className="ability-card panel" key={item.key} style={{ '--accent': item.color }}><header><h3>{item.label}</h3><strong>{format(item.score)}</strong></header><p>{item.description}</p><Progress value={item.score} /><small>{item.sampleCount ? `${item.sampleCount} 场样本 · 均值 ${format(item.value)}` : '等待可信赛后数据'}</small></article>)}</div>; }
function CivilizationPreferences({ preferences }) {
  const [scope, setScope] = useState('all');
  const stats = preferences?.[scope];
  return <article className="panel civilization-preferences"><div className="panel-title"><h3>文明倾向</h3><label className="select-wrap">文明统计范围<select value={scope} onChange={event => setScope(event.target.value)}><option value="all">全部已归档对局</option><option value="recent">最近20场</option></select></label></div>
    <h3>{stats?.tendency || '尚无文明样本'}</h3><p className="profile-help">已确认文明 {stats?.knownGames || 0} 场 · 未确认 {stats?.unknownGames || 0} 场 · 覆盖率 {stats?.coverage || 0}%</p>
    <div className="stat-list">{(stats?.distribution || []).map(civ => <div key={civ.key}><div className="stat-row"><span>{civ.name}</span><strong>{civ.games} 场 · {civ.share}%</strong></div><Progress value={civ.share} /></div>)}</div>
    <p className="profile-help">{preferences?.note || '每局记录实际使用文明，积累样本后归纳使用倾向。'}</p></article>;
}
function XpChart({ matches }) {
  const points = xpTimeline(matches);
  if (!points.length) return <Empty title="成长曲线尚未形成">历史战报保留在复盘中；可信对局同步后，逐场记录累计经验。</Empty>;
  const maximum = Math.max(500, ...points.map(item => item.xp));
  const xy = (item, i) => [55 + (points.length === 1 ? 0 : i / (points.length - 1) * 780), 235 - item.xp / maximum * 195];
  return <svg viewBox="0 0 900 280" role="img" aria-label="可信对局累计经验曲线">{[0, .25, .5, .75, 1].map(ratio => <g key={ratio}><line className="chart-grid" x1="55" x2="835" y1={235 - ratio * 195} y2={235 - ratio * 195} /><text className="svg-label" x="5" y={239 - ratio * 195}>{Math.round(maximum * ratio)}</text></g>)}<polyline className="chart-line" points={points.map((item, i) => xy(item, i).join(',')).join(' ')} />{points.map((item, i) => <circle key={item.fingerprint} className="chart-point" cx={xy(item, i)[0]} cy={xy(item, i)[1]} r="4"><title>{date(item.observedAt)} · {item.xp} XP</title></circle>)}<text x="55" y="267" className="svg-label">首场可信记录</text><text x="835" y="267" textAnchor="end" className="svg-label">最近一场 · {format(points.at(-1).xp)} XP</text></svg>;
}

export default function PlayerProfile({ userId, onClose, accountContent, securityContent }) {
  const id = userId;
  const [view, setView] = useState('match');
  const mainRef = useRef(null);
  useEffect(() => { if (mainRef.current) mainRef.current.scrollTop = 0; }, [view]);
  const navigation = [...views, ['account', '账户资料', Shield], ['security', '账户安全', Shield]];
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState(null);
  const [range, setRange] = useState('all');
  const [filter, setFilter] = useState('all');
  const [brokenAvatar, setBrokenAvatar] = useState(false);
  useEffect(() => {
    let active = true;

    setProfile(null); setError(''); setSelected(null); setRange('all'); setFilter('all'); setBrokenAvatar(false);
    fetchPlayerArchive().then(data => {
      if (active) { setProfile(data); setSelected(data.matches?.[0]?.fingerprint || null); }
    }).catch(error => { if (active) setError(String(error.message || error)); });
    return () => { active = false; };
  }, [id, retry]);
  const jump = next => setView(next);
  if (!profile) return <div className="commander-profile archive-unavailable">
    <header className="topbar"><button className="profile-return" onClick={onClose}><ArrowLeft size={17} />返回启动器</button><button className="archive-close" aria-label="关闭用户详情" onClick={onClose}>×</button></header>
    <div className="workspace"><aside className="sidebar"><nav aria-label="玩家档案导航">{navigation.map(([key, label, Icon]) => <button className={`nav-item ${view === key ? 'active' : ''}`} key={key} onClick={() => jump(key)}><Icon size={18} />{label}</button>)}</nav></aside>
    <main className="profile-main" ref={mainRef}>{view === 'security' ? securityContent : view === 'account' ? accountContent : <div className="profile-empty" role="status"><Shield size={42} /><h1>{error || '正在整理玩家档案…'}</h1><p>魔改档案 · PLAYER {id > 0 ? id : '身份待确认'}</p>{error && <button className="wide-action" onClick={() => setRetry(value => value + 1)}>重新加载</button>}</div>}</main></div>
  </div>;
  const { user, growth, matches = [] } = profile;
  const allItems = dimensions.map(([key, label, , , color, description]) => ({ key, label, color, description, score: null, sampleCount: 0, ...growth.dimensions?.find(item => item.key === key) }));
  const trusted = matches.filter(item => item.mode !== 'legacy' && item.verification !== 'legacy');
  const items = range === 'recent' ? summarize(trusted.slice(0, 20)) : allItems;
  const current = matches.find(item => item.fingerprint === selected) || matches[0];
  const best = [...allItems].filter(item => item.score != null).sort((a, b) => b.score - a.score)[0];
  const games = (number(user.rankWins) || 0) + (number(user.rankLosses) || 0);
  const xp = number(growth.xp) || 0;
  const nextXp = (Math.floor(xp / 500) + 1) * 500;
  const coverage = range === 'recent' ? Math.round(items.filter(item => item.score != null).length / 6 * 100) : growth.coverage;
  const visibleTitles = filter === 'all' ? allItems : allItems.filter(item => item.key === filter);
  return <div className="commander-profile">
    <header className="topbar"><button className="profile-return" onClick={onClose}><ArrowLeft size={17} /><span>返回启动器</span></button><div className="brand"><span className="brand-mark">II</span><div><strong>魔改 · 玩家档案</strong><small>EMPIRE COMMANDER</small></div></div><div className="archive-actions"><span className="archive-id">档案 #{user.id}</span><button className="archive-close" aria-label="关闭用户详情" onClick={onClose}>×</button></div></header>
    <div className="workspace"><aside className="sidebar"><div><div className="commander-identity">{avatarUrl(user.avatar) && !brokenAvatar ? <img src={avatarUrl(user.avatar)} alt={`${user.username}的头像`} onError={() => setBrokenAvatar(true)} /> : <div className="avatar-fallback">{user.username?.slice(0, 1) || '远'}</div>}<h2>{user.username}</h2><span>Lv.{growth.level || 1} · {growth.title}</span></div><nav aria-label="玩家档案导航">{navigation.map(([key, label, Icon]) => <button key={key} className={`nav-item ${view === key ? 'active' : ''}`} aria-current={view === key ? 'page' : undefined} onClick={() => jump(key)}><Icon size={18} /><span>{label}</span></button>)}</nav></div></aside>
    <div className="profile-main" ref={mainRef}><section className="view active" key={view} aria-label={navigation.find(([key]) => key === view)[1]}>
      {view !== 'security' && view !== 'account' && <div className="page-head"><div><p className="eyebrow">{navigation.find(([key]) => key === view)[1]} / COMMANDER ARCHIVE</p><h1>{({ overview: `${user.username}的帝国征程`, match: '每一场交锋，都值得回看', skills: '看见胜负之外的长期能力', rating: '记录竞技实力与成长足迹', titles: '让每一种可靠打法都有名字' })[view]}</h1><p>{({ overview: '竞技实力、成长积累与战斗风格，汇聚于这一份专属档案。', match: '保留每场已存档的战报，逐项查看表现与数据来源。', skills: '六个已接入的能力维度，依据可信赛后样本形成画像。', rating: '天梯战力与成长经验分别记录，按实际结算口径展示。', titles: '沿着真实对局积累专精，让成长留下可见的印记。' })[view]}</p></div>{(view === 'overview' || view === 'skills') && <label className="select-wrap">能力统计范围<select value={range} onChange={event => setRange(event.target.value)}><option value="all">全部可信对局</option><option value="recent">最近 20 场可信对局</option></select></label>}{view === 'titles' && <label className="select-wrap">路径筛选<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">全部路径</option>{allItems.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>}</div>}
      {view === 'account' && accountContent}
      {view === 'security' && securityContent}
      {view === 'overview' && <>
        <div className="hero-grid"><article className="identity-panel panel"><div className="rank-emblem"><Shield size={44} /></div><div className="identity-copy"><span className="muted">竞技段位</span><h2>{user.tier || '未定级'}</h2><div className="rating-line"><strong>{format(user.combatPower)}</strong><span>战力</span></div><small>{user.rankWins || 0} 胜 · {user.rankLosses || 0} 负 · {games ? `${Math.round((user.rankWins || 0) / games * 100)}% 胜率` : '等待首场竞技记录'}</small></div><div className="level-block"><span>魔改等级 {growth.level || 1}</span><strong>{format(xp)} / {format(nextXp)} XP</strong><Progress xp value={xp % 500 / 5} /><small>再积累 {format(nextXp - xp)} XP 升级</small></div></article><article className="power-panel panel"><div className="power-score"><span>综合成长</span><strong>{format(growth.composite)}</strong><small>{growth.composite == null ? '等待可信样本' : '全部可信对局汇总'}</small></div><div className="radar-wrap"><Radar items={items} /></div><div className="specialty"><span>当前战斗头衔</span><strong>{growth.title}</strong><small>{best ? `${best.label} ${best.score} · ${best.sampleCount} 场样本` : '第一场可信对局，将点亮能力画像'}</small></div></article></div>
        <div className="section-row"><div><h2>六维能力</h2><p>能力覆盖 {format(coverage)}% · 缺失数据保留待采集状态</p></div><button className="text-action" onClick={() => jump('skills')}>完整画像 →</button></div><AbilityCards items={items} />
        <div className="lower-grid"><article className="panel recent-match"><div className="panel-title"><div><span className="muted">最近一局</span><h3>{current ? `${mode(matches[0])} · ${duration(matches[0].durationSeconds)}` : '战斗履历'}</h3></div>{matches[0] && <span className={`result ${matches[0].result}`}>{result(matches[0])}</span>}</div>{matches[0] ? <><div className="match-score"><div><span className="player-dot green" /><strong>{matches[0].gameName || user.username}</strong><b>{format(matches[0].values?.totalScore)}</b></div></div><p className="muted">{date(matches[0].observedAt)}</p><MatchPoints match={matches[0]} compact /><div className="match-tags">{[['militaryScore', '军事'], ['economyScore', '经济'], ['imperialScore', '帝国']].map(([key, label]) => <span key={key}>{label} {format(matches[0].values?.[key])}</span>)}</div><button className="wide-action" onClick={() => { setSelected(matches[0].fingerprint); jump('match'); }}>打开赛后复盘</button></> : <Empty />}</article><article className="panel growth-focus"><div className="panel-title"><div><span className="muted">下一步成长</span><h3>{growth.games < 5 ? '建立属于自己的能力画像' : '让你的专精继续生长'}</h3></div><span className="goal-ring">{Math.min(5, growth.games)} / 5</span></div><p>{growth.games < 5 ? '完成并同步可信对局，积累 5 场后开启正式头衔评定。历史战报仍可随时复盘。' : `${best?.label || '领域能力'}是当前值得关注的方向。结合单局数据持续复盘，逐步提升表现。`}</p><div className="goal-row"><span>正式头衔评定样本</span><b>{growth.games} / 5 场</b></div><Progress value={growth.games / 5 * 100} /><small>每 500 XP 提升一级 · 已记录 {matches.length} 场战报</small><button className="wide-action" onClick={() => jump('titles')}>查看战斗头衔</button></article></div>
        <CivilizationPreferences preferences={profile.civilizationPreferences} />
      </>}
      {view === 'match' && <>{matches.length ? <>
        <div className="match-picker"><label className="select-wrap">选择战报 · 共 {matches.length} 场<select value={current.fingerprint} onChange={event => setSelected(event.target.value)}>{matches.map(item => <option key={item.fingerprint} value={item.fingerprint}>{date(item.observedAt)} · {result(item)} · {mode(item)} · {pointsLabel(item)}</option>)}</select></label></div>
        <div className="match-banner panel"><div><span className={`result ${current.result}`}>{result(current)}</span><h2>{current.gameName || user.username}</h2><p>{mode(current)} · {date(current.observedAt)} · 文明：{current.civilization?.name || "文明未记录"}</p></div><div className="match-duration"><Swords size={26} /><strong>{duration(current.durationSeconds)}</strong><span>本局时长</span></div><div className="team-proof"><strong>{current.mode === 'legacy' ? '历史存档' : '可信记录'}</strong><span>{current.mode === 'legacy' ? '保留原始战报，不计成长样本' : '已进入玩家成长统计'}</span></div></div>
        <MatchPoints match={current} /><MatchRoster participants={current.participants} match={current} />
        <div className="score-grid">{metrics.filter(([key]) => ['gameScore', 'militaryScore', 'economyScore', 'imperialScore', 'totalScore'].includes(key)).map(([key, label]) => <article className="score-card panel" key={key}><span>{label}</span><strong>{format(current.values?.[key])}</strong><small className="muted">{number(current.values?.[key]) == null ? '本局未采集' : '赛后记录'}</small></article>)}</div>
        <div className="detail-grid"><article className="panel"><div className="panel-title"><h3>本局详细数据</h3><span className="status-chip">{current.mode === 'legacy' ? '历史字段' : '已确认样本'}</span></div><div className="stat-list">{metrics.map(([key, label]) => <div className="stat-row" key={key}><span>{label}</span><strong>{number(current.values?.[key]) == null ? '待采集' : format(current.values[key])}</strong></div>)}</div></article><article className="panel"><div className="panel-title"><div><span className="muted">复盘结论</span><h3>理解本局表现</h3></div></div><div className="insight good"><b>赛果</b><p>{result(current)} · {mode(current)}。赛果以记录为准，不通过总分推断胜负。</p></div><div className="insight warn"><b>覆盖</b><p>已记录 {metrics.filter(([key]) => number(current.values?.[key]) != null).length} / {metrics.length} 项指标。缺失字段保持待采集，后续新对局将随采集能力补全。</p></div><div className="insight neutral"><b>复盘建议</b><p>结合军事、经济和帝国得分查看投入方向，再关注资源消耗和领土变化。仅凭总分无法判断作战效率。</p></div><div className="insight neutral"><b>评价边界</b><p>阵亡单位不等于杀敌数；旧战报不生成操作频率或成长经验。</p></div></article></div>
      </> : <article className="panel"><Empty /></article>}</>}
      {view === 'skills' && <><div className="skills-layout"><article className="panel radar-card"><Radar items={items} /><div className="radar-legend"><span><i className="you" />玩家能力 · {range === 'recent' ? '最近 20 场' : '全部可信样本'}</span></div><p className="profile-help">完整六维采集后连接雷达面；缺失维度不作为零分。</p></article><div className="skill-details">{items.map(item => <article className="panel skill-row" key={item.key} style={{ '--accent': item.color }}><div><h3>{item.label}</h3><p>{item.sampleCount} 场有效样本</p></div><div className="skill-bars"><Progress value={item.score} /><span>{item.value == null ? '尚无可信数据' : `原始均值 ${format(item.value)}`} · {item.description}</span></div><strong>{format(item.score)}</strong></article>)}</div></div><article className="panel methodology"><h3>这份能力画像如何形成</h3><div className="formula"><span><b>{growth.ruleVersion}</b>当前成长规则</span><span><b>{coverage}%</b>维度覆盖</span><span><b>{range === 'recent' ? Math.min(20, trusted.length) : growth.games}</b>可信对局</span><span><b>{growth.composite == null ? '—' : growth.composite}</b>全历史综合成长</span></div><p>当前分维按已采集指标与固定目标值计算；综合成长取已有维度均值，尚非同段位百分位。天梯战力独立结算，低覆盖率不代表完整战斗实力。</p></article></>}
      {view === 'rating' && <><div className="metric-row"><article className="metric panel"><span>当前天梯战力</span><strong>{format(user.combatPower)}</strong><small>{user.tier || '未定级'}</small></article><article className="metric panel"><span>竞技胜率</span><strong>{games ? `${Math.round((user.rankWins || 0) / games * 100)}%` : '—'}</strong><small>{user.rankWins || 0} 胜 · {user.rankLosses || 0} 负</small></article><article className="metric panel"><span>可信成长对局</span><strong>{growth.games}</strong><small>历史战报 {matches.length - trusted.length} 场</small></article><article className="metric panel"><span>成长等级</span><strong>Lv.{growth.level || 1}</strong><small>累计 {format(xp)} XP</small></article></div><article className="panel chart-panel"><div className="panel-title"><div><span className="muted">逐场成长记录</span><h3>累计经验变化</h3></div><span className="season-pill">XP · 可信对局</span></div><XpChart matches={matches} /></article><div className="rating-explain"><article className="panel"><h3>成长经验如何累计</h3><div className="calc-row"><span>有效时长</span><b>每分钟 4 XP</b></div><div className="calc-row"><span>时长经验上限</span><b>160 XP / 场</b></div><div className="calc-row"><span>胜利奖励</span><b>+40 XP</b></div><div className="calc-row total"><span>下一级还需</span><b>{format(nextXp - xp)} XP</b></div><small>规则 {growth.ruleVersion} · 仅可信对局参与成长统计。</small></article><article className="panel"><h3>竞技积分记录</h3><p className="profile-help">每场积分变化、结算前后积分可在单局复盘查看。天梯积分与混战独立积分分别展示，以实际结算记录为准。</p><ul className="check-list"><li className="done">当前战力来自玩家账号</li><li className="done">历史战报可逐场查看</li><li className="done">逐场积分变化已接入</li><li>缺少结算记录时显示待确认</li></ul></article></div></>}
      {view === 'titles' && <><article className="equipped panel"><div className="title-seal"><Award size={28} /></div><div><span className="muted">当前展示头衔</span><h2>{growth.title}</h2><p>{best ? `${best.label}是当前最高分维方向` : '从第一场可信对局开始，积累自己的战斗风格'}</p></div><div className="equip-stats"><span>最高分维<strong>{format(best?.score)}</strong></span><span>可信样本<strong>{growth.games} 场</strong></span><span>评定状态<strong>{growth.games < 5 ? '积累中' : '已评定'}</strong></span></div></article><div className="title-paths">{visibleTitles.map(item => <article className="title-card panel" key={item.key} data-glyph={item.label.slice(0, 1)} style={{ '--accent': item.color }}><header><h3>{item.label}路径</h3><span className="path-score">{format(item.score)} / 100</span></header><div className="title-stage"><span className="mini-seal">{item.label.slice(0, 1)}</span><div><strong>{growth.games < 5 || item.score == null ? '见习 · 等待评定' : item.score >= 80 ? `${item.label}大师` : item.score >= 55 ? `${item.label}先锋` : '战场历练者'}</strong><small>{item.sampleCount} 场领域样本 · {item.description}</small></div></div><div className="next-title">{growth.games < 5 ? '正式评定：至少 5 场可信对局' : item.score == null ? '等待该领域数据' : item.score < 55 ? '先锋目标：55 分' : item.score < 80 ? '大师目标：80 分' : '大师分数已达标'}<b>{growth.games < 5 ? `${growth.games}/5` : format(item.score)}</b></div><Progress value={growth.games < 5 ? growth.games / 5 * 100 : item.score} /><small className="profile-help">领域进度用于说明；实际展示头衔以服务器授予为准。</small></article>)}</div><article className="panel title-rules"><h3>当前授予规则</h3><div><span><b>5 场</b>开始正式头衔评定</span><span><b>55 分</b>最高分维达到先锋条件</span><span><b>80 分</b>最高分维达到大师条件</span><span><b>真实样本</b>历史战报不参与授予</span></div></article></>}
      {view !== 'account' && view !== 'security' && <div className="data-note"><b>档案说明</b><span>{view === 'overview' ? '各位玩家均有独立档案；昵称和战绩按用户 ID 关联。' : '所有展示以已存档的真实数据为依据。'} {(growth.missing || []).join('；')}</span></div>}
    </section></div></div>
  </div>;
}
