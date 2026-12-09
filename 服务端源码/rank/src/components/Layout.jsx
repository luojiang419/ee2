import { useState, useEffect, useRef, useCallback } from 'react';
import { EPOCHS } from '../themes/epochs';
import EraThemePicker from './EraThemePicker';
import WarAtmosphere, { useReducedMotion } from './WarAtmosphere';
import '../themes/war-themes.css';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { Trophy, Swords, ScrollText, Palette, Shield } from 'lucide-react';
import clsx from 'clsx';
import { MatchmakingProvider } from '../contexts/MatchmakingContext';

// 完整的主题配置 - 史诗级RTS动态主题
const THEMES = {
  default: {
    name: '星际风暴',
    icon: '🌌',
    description: '深邃宇宙蓝',
    bg: 'from-slate-900 via-slate-950 to-black',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%234f46e5\' fill-opacity=\'0.05\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")',
    primary: 'blue',
    accent: 'blue',
    text: 'text-slate-100',
    textMuted: 'text-slate-400',
    dockBg: 'bg-slate-900/80',
    dockBorder: 'border-blue-500/30',
    dockGlow: 'shadow-blue-500/20',
    cardBg: 'from-slate-800/90 to-slate-900/90',
    cardBorder: 'border-blue-500/30',
    cardHoverBorder: 'hover:border-blue-400/60',
    cardGlow: 'hover:shadow-blue-500/20',
    buttonBg: 'bg-blue-600',
    buttonHover: 'hover:bg-blue-500',
    badgeBg: 'bg-blue-500/20',
    badgeText: 'text-blue-400',
    glow: 'shadow-blue-500/50',
    gradient: 'from-blue-600 via-purple-600 to-cyan-500'
  },
  obsidian: {
    name: '曜石黑',
    icon: '🖤',
    description: '纯黑曜石质感',
    bg: 'from-black via-slate-950 to-zinc-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'100\' height=\'100\' viewBox=\'0 0 100 100\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noise\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.8\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noise)\' opacity=\'0.08\'/%3E%3C/svg%3E")',
    primary: 'slate',
    accent: 'slate',
    text: 'text-slate-100',
    textMuted: 'text-slate-500',
    dockBg: 'bg-black/90',
    dockBorder: 'border-slate-700/50',
    dockGlow: 'shadow-slate-900/50',
    cardBg: 'from-slate-950/95 to-black/95',
    cardBorder: 'border-slate-800',
    cardHoverBorder: 'hover:border-slate-600',
    cardGlow: 'hover:shadow-slate-800/30',
    buttonBg: 'bg-slate-700',
    buttonHover: 'hover:bg-slate-600',
    badgeBg: 'bg-slate-800/50',
    badgeText: 'text-slate-400',
    glow: 'shadow-slate-700/30',
    gradient: 'from-slate-700 via-gray-600 to-zinc-700'
  },
  emerald: {
    name: '松石绿',
    icon: '💚',
    description: '翡翠玉石光泽',
    bg: 'from-emerald-950 via-teal-950 to-slate-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'80\' height=\'80\' viewBox=\'0 0 80 80\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'%2310b981\' fill-opacity=\'0.08\'%3E%3Cpath d=\'M20 20h20v20H20zM40 40h20v20H40z\'/%3E%3C/g%3E%3C/svg%3E")',
    primary: 'emerald',
    accent: 'emerald',
    text: 'text-emerald-50',
    textMuted: 'text-emerald-300/70',
    dockBg: 'bg-emerald-950/80',
    dockBorder: 'border-emerald-500/30',
    dockGlow: 'shadow-emerald-500/20',
    cardBg: 'from-emerald-900/40 to-teal-950/40',
    cardBorder: 'border-emerald-500/30',
    cardHoverBorder: 'hover:border-emerald-400/60',
    cardGlow: 'hover:shadow-emerald-500/30 hover:shadow-lg',
    buttonBg: 'bg-emerald-600',
    buttonHover: 'hover:bg-emerald-500',
    badgeBg: 'bg-emerald-500/20',
    badgeText: 'text-emerald-400',
    glow: 'shadow-emerald-500/50',
    gradient: 'from-emerald-500 via-teal-500 to-cyan-500'
  },
  desert: {
    name: '沙漠黄',
    icon: '🏜️',
    description: '撒哈拉落日金',
    bg: 'from-amber-950 via-yellow-950 to-stone-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'200\' height=\'200\' viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noise\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.65\' numOctaves=\'3\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noise)\' opacity=\'0.12\'/%3E%3C/svg%3E")',
    primary: 'amber',
    accent: 'amber',
    text: 'text-amber-50',
    textMuted: 'text-amber-200/70',
    dockBg: 'bg-amber-950/80',
    dockBorder: 'border-amber-500/30',
    dockGlow: 'shadow-amber-500/20',
    cardBg: 'from-amber-900/30 to-yellow-950/30',
    cardBorder: 'border-amber-700/40',
    cardHoverBorder: 'hover:border-amber-500/60',
    cardGlow: 'hover:shadow-amber-500/20 hover:shadow-xl',
    buttonBg: 'bg-amber-600',
    buttonHover: 'hover:bg-amber-500',
    badgeBg: 'bg-amber-500/20',
    badgeText: 'text-amber-400',
    glow: 'shadow-amber-500/50',
    gradient: 'from-amber-500 via-yellow-500 to-orange-500'
  },
  crimson: {
    name: '赤红战甲',
    icon: '🔴',
    description: '龙血深红',
    bg: 'from-red-950 via-rose-950 to-slate-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23dc2626\' fill-opacity=\'0.1\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")',
    primary: 'red',
    accent: 'red',
    text: 'text-red-50',
    textMuted: 'text-red-200/70',
    dockBg: 'bg-red-950/80',
    dockBorder: 'border-red-500/30',
    dockGlow: 'shadow-red-500/20',
    cardBg: 'from-red-900/30 to-rose-950/30',
    cardBorder: 'border-red-700/40',
    cardHoverBorder: 'hover:border-red-500/60',
    cardGlow: 'hover:shadow-red-500/30 hover:shadow-xl',
    buttonBg: 'bg-red-600',
    buttonHover: 'hover:bg-red-500',
    badgeBg: 'bg-red-500/20',
    badgeText: 'text-red-400',
    glow: 'shadow-red-500/50',
    gradient: 'from-red-600 via-rose-600 to-pink-600'
  },
  imperial: {
    name: '皇家紫金',
    icon: '👑',
    description: '帝王奢华',
    bg: 'from-purple-950 via-violet-950 to-slate-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'80\' height=\'80\' viewBox=\'0 0 80 80\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'%239333ea\' fill-opacity=\'0.08\'%3E%3Cpath d=\'M40 0l40 40-40 40L0 40 40 0zm0 20L20 40l20 20 20-20-20-20z\'/%3E%3C/g%3E%3C/svg%3E")',
    primary: 'purple',
    accent: 'purple',
    text: 'text-purple-50',
    textMuted: 'text-purple-200/70',
    dockBg: 'bg-purple-950/80',
    dockBorder: 'border-purple-500/30',
    dockGlow: 'shadow-purple-500/20',
    cardBg: 'from-purple-900/30 to-violet-950/30',
    cardBorder: 'border-purple-500/30',
    cardHoverBorder: 'hover:border-purple-400/60',
    cardGlow: 'hover:shadow-purple-500/30 hover:shadow-2xl',
    buttonBg: 'bg-purple-600',
    buttonHover: 'hover:bg-purple-500',
    badgeBg: 'bg-purple-500/20',
    badgeText: 'text-purple-400',
    glow: 'shadow-purple-500/50',
    gradient: 'from-purple-600 via-violet-600 to-fuchsia-600'
  },
  frost: {
    name: '极寒冰霜',
    icon: '❄️',
    description: '北冰洋冰蓝',
    bg: 'from-cyan-950 via-sky-950 to-blue-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'100\' height=\'100\' viewBox=\'0 0 100 100\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath d=\'M50 0L100 50L50 100L0 50Z\' fill=\'%2306b6d4\' fill-opacity=\'0.05\'/%3E%3Cpath d=\'M50 20L80 50L50 80L20 50Z\' fill=\'%2306b6d4\' fill-opacity=\'0.08\'/%3E%3C/svg%3E")',
    primary: 'cyan',
    accent: 'cyan',
    text: 'text-cyan-50',
    textMuted: 'text-cyan-200/70',
    dockBg: 'bg-cyan-950/80',
    dockBorder: 'border-cyan-500/30',
    dockGlow: 'shadow-cyan-500/20',
    cardBg: 'from-cyan-900/30 to-sky-950/30',
    cardBorder: 'border-cyan-500/30',
    cardHoverBorder: 'hover:border-cyan-400/60',
    cardGlow: 'hover:shadow-cyan-400/30 hover:shadow-2xl',
    buttonBg: 'bg-cyan-600',
    buttonHover: 'hover:bg-cyan-500',
    badgeBg: 'bg-cyan-500/20',
    badgeText: 'text-cyan-400',
    glow: 'shadow-cyan-500/50',
    gradient: 'from-cyan-500 via-sky-500 to-blue-500'
  },
  forest: {
    name: '远古森林',
    icon: '🌲',
    description: '精灵之森',
    bg: 'from-green-950 via-lime-950 to-emerald-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'%2316a34a\' fill-opacity=\'0.08\'%3E%3Cpath d=\'M30 0l30 30-30 30L0 30Z\'/%3E%3Cpath d=\'M30 10l20 20-20 20L10 30Z\'/%3E%3C/g%3E%3C/svg%3E")',
    primary: 'green',
    accent: 'green',
    text: 'text-green-50',
    textMuted: 'text-green-200/70',
    dockBg: 'bg-green-950/80',
    dockBorder: 'border-green-500/30',
    dockGlow: 'shadow-green-500/20',
    cardBg: 'from-green-900/30 to-lime-950/30',
    cardBorder: 'border-green-600/40',
    cardHoverBorder: 'hover:border-green-500/60',
    cardGlow: 'hover:shadow-green-500/30 hover:shadow-xl',
    buttonBg: 'bg-green-600',
    buttonHover: 'hover:bg-green-500',
    badgeBg: 'bg-green-500/20',
    badgeText: 'text-green-400',
    glow: 'shadow-green-500/50',
    gradient: 'from-green-600 via-lime-600 to-emerald-600'
  },
  magma: {
    name: '熔岩炼狱',
    icon: '🌋',
    description: '火山炽热',
    bg: 'from-orange-950 via-red-950 to-yellow-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'100\' height=\'100\' viewBox=\'0 0 100 100\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cdefs%3E%3CradialGradient id=\'m\' cx=\'50%25\' cy=\'50%25\' r=\'50%25\'%3E%3Cstop offset=\'0%25\' stop-color=\'%23f97316\' stop-opacity=\'0.15\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23f97316\' stop-opacity=\'0\'/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect width=\'100\' height=\'100\' fill=\'url(%23m)\'/%3E%3C/svg%3E")',
    primary: 'orange',
    accent: 'orange',
    text: 'text-orange-50',
    textMuted: 'text-orange-200/70',
    dockBg: 'bg-orange-950/80',
    dockBorder: 'border-orange-500/30',
    dockGlow: 'shadow-orange-500/30',
    cardBg: 'from-orange-900/40 to-red-950/40',
    cardBorder: 'border-orange-600/40',
    cardHoverBorder: 'hover:border-orange-500/70',
    cardGlow: 'hover:shadow-orange-500/40 hover:shadow-2xl',
    buttonBg: 'bg-orange-600',
    buttonHover: 'hover:bg-orange-500',
    badgeBg: 'bg-orange-500/20',
    badgeText: 'text-orange-400',
    glow: 'shadow-orange-500/50',
    gradient: 'from-orange-600 via-red-600 to-yellow-500'
  },
  twilight: {
    name: '暮光之城',
    icon: '🌆',
    description: '黄昏霞光',
    bg: 'from-indigo-950 via-purple-950 to-slate-950',
    bgTexture: 'url("data:image/svg+xml,%3Csvg width=\'200\' height=\'200\' viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cdefs%3E%3ClinearGradient id=\'t\' x1=\'0%25\' y1=\'0%25\' x2=\'100%25\' y2=\'100%25\'%3E%3Cstop offset=\'0%25\' stop-color=\'%236366f1\' stop-opacity=\'0.1\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%23ec4899\' stop-opacity=\'0.1\'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width=\'100%25\' height=\'100%25\' fill=\'url(%23t)\'/%3E%3C/svg%3E")',
    primary: 'indigo',
    accent: 'indigo',
    text: 'text-indigo-50',
    textMuted: 'text-indigo-200/70',
    dockBg: 'bg-indigo-950/80',
    dockBorder: 'border-indigo-500/30',
    dockGlow: 'shadow-indigo-500/20',
    cardBg: 'from-indigo-900/30 to-purple-950/30',
    cardBorder: 'border-indigo-500/30',
    cardHoverBorder: 'hover:border-indigo-400/60',
    cardGlow: 'hover:shadow-indigo-500/30 hover:shadow-2xl',
    buttonBg: 'bg-indigo-600',
    buttonHover: 'hover:bg-indigo-500',
    badgeBg: 'bg-indigo-500/20',
    badgeText: 'text-indigo-400',
    glow: 'shadow-indigo-500/50',
    gradient: 'from-indigo-600 via-purple-600 to-pink-500'
  }
};

const ALL_THEMES = { ...THEMES };
for (const epoch of EPOCHS) {
  ALL_THEMES[epoch.id] = {
    ...THEMES.obsidian, ...epoch, icon: String(epoch.number).padStart(2, '0'),
    description: epoch.subtitle, accent: 'amber',
    text: 'text-slate-100', textMuted: 'text-slate-300',
    cardBg: 'from-slate-950/85 to-slate-900/80', cardBorder: 'border-slate-600/40',
    badgeBg: 'bg-slate-700/50', badgeText: 'text-slate-100',
    buttonBg: 'bg-slate-700', buttonHover: 'hover:bg-slate-600',
    gradient: 'from-amber-200 via-amber-500 to-stone-500'
  };
}
const SECTIONS = {
  leaderboard: { eyebrow: 'HALL OF HONOR', title: '荣耀殿堂', subtitle: '以战绩铸就声望，以实力书写传奇。', mark: 'I' },
  matchmaking: { eyebrow: 'WAR COUNCIL', title: '战争议会', subtitle: '集结战友，部署阵容，奔赴下一场战役。', mark: 'II' },
  battle: { eyebrow: 'BATTLE CHRONICLES', title: '战役纪事', subtitle: '前线仍在交锋，历史铭记每一次胜负。', mark: 'III' },
  profile: { eyebrow: 'COMMANDER DOSSIER', title: '统帅档案', subtitle: '从每一场战斗中，见证一位统帅的成长。', mark: 'IV' }
};

export default function Layout() {
  const location = useLocation();
  const [currentTheme, setCurrentTheme] = useState(() => {
    try { const saved = localStorage.getItem('rank-theme'); return saved && ALL_THEMES[saved] ? saved : 'epoch-medieval'; }
    catch { return 'epoch-medieval'; }
  });
  const [showThemeSelector, setShowThemeSelector] = useState(false);
  const [motion, setMotion] = useState(() => {
    try { return localStorage.getItem('rank-motion') !== 'off'; } catch { return true; }
  });
  const reduced = useReducedMotion();
  const motionActive = motion && !reduced;
  useEffect(() => { try { localStorage.setItem('rank-motion', motion ? 'on' : 'off'); } catch { /* 存储不可用时仍保持本次设置。 */ } }, [motion]);
  const [autoTheme, setAutoTheme] = useState(() => {
    try { return localStorage.getItem('rank-auto-theme') !== 'off'; } catch { return true; }
  });
  const [previousTheme, setPreviousTheme] = useState(null);
  const selectionRequest = useRef(0);
  const changeTheme = useCallback(async id => {
    const request = ++selectionRequest.current;
    const next = ALL_THEMES[id];
    if (!next || id === currentTheme) return;
    if (next.image) {
      const image = new Image();
      image.src = next.image;
      try { await image.decode(); } catch { return; }
    }
    if (request !== selectionRequest.current) return;
    setPreviousTheme(reduced ? null : ALL_THEMES[currentTheme]);
    setCurrentTheme(id);
  }, [currentTheme, reduced]);
  useEffect(() => () => { selectionRequest.current += 1; }, [changeTheme]);
  useEffect(() => {
    if (!previousTheme) return;
    const timer = setTimeout(() => setPreviousTheme(null), 1400);
    return () => clearTimeout(timer);
  }, [previousTheme, currentTheme]);
  useEffect(() => {
    try { localStorage.setItem('rank-auto-theme', autoTheme ? 'on' : 'off'); } catch { /* 保留会话设置。 */ }
    if (!autoTheme || reduced || showThemeSelector) return;
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => {
        const index = EPOCHS.findIndex(epoch => epoch.id === currentTheme);
        changeTheme(EPOCHS[(index + 1) % EPOCHS.length].id);
      }, 30000);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', schedule); };
  }, [autoTheme, reduced, showThemeSelector, currentTheme, changeTheme]);
  const theme = ALL_THEMES[currentTheme];
  const section = location.pathname.startsWith('/players/') ? 'profile' : location.pathname.startsWith('/matchmaking') ? 'matchmaking' : location.pathname.startsWith('/battle-report') ? 'battle' : 'leaderboard';
  const heading = SECTIONS[section];
  useEffect(() => { try { localStorage.setItem('rank-theme', currentTheme); } catch { /* 无存储时本次会话仍可切换。 */ } }, [currentTheme]);
  return <MatchmakingProvider>
    <div className={`war-shell ${theme.image ? 'war-era' : 'war-classic'} ${theme.text}`} data-section={section} data-theme={currentTheme} data-motion={motionActive ? 'on' : 'off'} style={{ '--era-accent': theme.color || '#cbb68a' }}>
      <div className="war-scene"><WarAtmosphere theme={theme} enabled={motionActive} /></div>
      {previousTheme && <div key={currentTheme} className="war-scene war-scene-outgoing"><WarAtmosphere theme={previousTheme} enabled={motionActive} /></div>}
      <main className="war-main">
        <header className="war-masthead">
          <div className="war-section-seal" aria-hidden="true">{heading.mark}</div>
          <div className="war-heading"><div className="war-eyebrow">EE2X <span>/</span> {heading.eyebrow}</div><h1>{heading.title}</h1><p>{heading.subtitle}</p></div>
          <button className="war-current-era" onClick={() => setShowThemeSelector(true)} aria-label={`更换时代主题，当前${theme.name}`}><span>{theme.chapter || 'CLASSIC THEME'}</span><strong>{theme.name}</strong><small>{theme.subtitle || theme.description} <span aria-hidden="true">↗</span></small></button>
          <button className="war-motion-toggle" aria-label="动态效果" aria-pressed={motionActive} disabled={reduced} title={reduced ? '系统已开启减少动态效果，背景保持静止' : '切换背景动态效果'} onClick={() => setMotion(value => !value)}><span aria-hidden="true">{motionActive ? '◉' : '○'}</span>{reduced ? '系统静止' : motionActive ? '动态开启' : '动态关闭'}</button>
        </header>
        <div className="war-content custom-scrollbar"><div className="war-outlet"><Outlet context={{ theme }} /></div></div>
      </main>
      <nav className="war-dock" aria-label="主导航">
        <Link className="war-wordmark" to="/" aria-label="EE2X 首页"><Shield size={22} /><span>EE2X<small>帝国远航</small></span></Link>
        <div className="war-dock-menu">
        <NavItem to="/" icon={Trophy} label="天梯排行" current={section === 'leaderboard'} />
        <NavItem to="/matchmaking" icon={Swords} label="对战匹配" current={section === 'matchmaking'} />
        <NavItem to="/battle-report" icon={ScrollText} label="历史战报" current={section === 'battle'} />
        <button className="war-nav-item" onClick={() => setShowThemeSelector(true)} aria-label="选择时代主题" aria-haspopup="dialog" aria-expanded={showThemeSelector}><Palette size={18} /><span>时代主题</span></button>
        </div>
      </nav>
      {showThemeSelector && <EraThemePicker epochs={EPOCHS} classicThemes={THEMES} currentTheme={currentTheme} autoTheme={autoTheme} onAutoThemeChange={() => setAutoTheme(value => !value)} reduced={reduced} onClose={() => setShowThemeSelector(false)} onSelect={id => { setAutoTheme(false); changeTheme(id); setShowThemeSelector(false); }} />}
    </div>
  </MatchmakingProvider>;
}
function NavItem({ to, icon: Icon, label, current }) {
  return <Link to={to} className={clsx('war-nav-item', current && 'active')} aria-current={current ? 'page' : undefined}><Icon size={18} /><span>{label}</span></Link>;
}
