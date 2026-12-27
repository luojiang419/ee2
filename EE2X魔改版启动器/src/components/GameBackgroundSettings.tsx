import {useEffect, useRef, useState} from 'react';
import {listen} from '@tauri-apps/api/event';
import {LoaderCircle} from 'lucide-react';
import {
  applyGameBackground, isBackgroundImage, loadGameBackgroundSettings, pickGameBackgroundMedia, prepareGameBackgroundTools,
  restoreGameBackground, type GameBackgroundProgress, type GameBackgroundSettings as Settings,
  type GameBackgroundTarget, inspectBackgroundVideo, setGameStartupAnimation, type BackgroundVideoInfo, type VideoEdit
} from '../lib/game-background';
import {BackgroundVideoEditor, defaultVideoEdit, videoTime} from './BackgroundVideoEditor';
import './game-background-settings.css';

const titles: Record<GameBackgroundTarget, string> = {startup: '游戏启动画面', menu: '游戏菜单背景'};
const filename = (value: string) => value.split(/[\\/]/).pop() || value;

export function GameBackgroundSettings({gameDir}: {gameDir: string}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selected, setSelected] = useState<Record<GameBackgroundTarget, string>>({startup: '', menu: ''});
  const [duration, setDuration] = useState<Record<GameBackgroundTarget, number>>({startup: 5, menu: 10});
  const [clips, setClips] = useState<Partial<Record<GameBackgroundTarget, {info: BackgroundVideoInfo; edit: VideoEdit}>>>({});
  const [editor, setEditor] = useState<{target: GameBackgroundTarget; info: BackgroundVideoInfo; initial?: VideoEdit} | null>(null);
  const [busy, setBusy] = useState<GameBackgroundTarget | 'tools' | 'loading' | 'video' | 'startup-toggle' | ''>('loading');
  const [licenseAccepted, setLicenseAccepted] = useState(false);
  const [progress, setProgress] = useState<GameBackgroundProgress | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  const operation = useRef(false);
  const revision = useRef(0);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    revision.current += 1;
    setSettings(null); setError(''); setNotice(''); setSelected({startup: '', menu: ''}); setClips({}); setEditor(null); setBusy('loading');
    void loadGameBackgroundSettings().then(value => {if (active) setSettings(value);})
      .catch(reason => {if (active) setError(String(reason));}).finally(() => {if (active) setBusy('');});
    return () => {active = false; mounted.current = false;};
  }, [gameDir]);
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let active = true;
    const subscription = listen<GameBackgroundProgress>('game-background-progress', ({payload}) => {
      if (active) setProgress(payload);
    });
    void subscription.catch(reason => {if (active) setError(`无法接收转换进度：${String(reason)}`);});
    return () => {active = false; void subscription.then(stop => stop()).catch(() => {});};
  }, []);
  async function choose(target: GameBackgroundTarget) {
    if (operation.current) return;
    const version = revision.current;
    operation.current = true;
    setError(''); setNotice('');
    try {
      const path = await pickGameBackgroundMedia();
      if (!path || !mounted.current || version !== revision.current) return;
      if (isBackgroundImage(path)) {
        setSelected(current => ({...current, [target]: path}));
        setClips(current => ({...current, [target]: undefined}));
      } else {
        setBusy('video');
        const info = await inspectBackgroundVideo(path);
        if (mounted.current && version === revision.current) setEditor({target, info});
      }
    } catch (reason) {if (mounted.current && version === revision.current) setError(String(reason));}
    finally {operation.current = false; if (mounted.current && version === revision.current) setBusy('');}
  }
  async function toggleStartup(enabled: boolean) {
    if (operation.current) return;
    const version = revision.current;
    operation.current = true; setBusy('startup-toggle'); setError(''); setNotice('');
    try {
      const value = await setGameStartupAnimation(enabled);
      if (mounted.current && version === revision.current) {setSettings(value); setNotice(`游戏启动视频已${enabled ? '开启' : '关闭'}，下次启动游戏生效。`);}
    } catch (reason) {if (mounted.current && version === revision.current) setError(String(reason));}
    finally {operation.current = false; if (mounted.current && version === revision.current) setBusy('');}
  }
  async function perform(target: GameBackgroundTarget, restore = false) {
    if (operation.current) return;
    const version = revision.current;
    operation.current = true; setBusy(target); setError(''); setNotice('');
    setProgress({target, stage: 'preparing', percent: 0, message: restore ? '正在恢复原版…' : '正在准备转换工具…'});
    try {
      const value = restore ? await restoreGameBackground(target) : await applyGameBackground(target, selected[target], duration[target], clips[target]?.edit);
      if (!mounted.current || version !== revision.current) return;
      setSettings(value);
      setSelected(current => ({...current, [target]: ''}));
      setClips(current => ({...current, [target]: undefined}));
      setNotice(`${titles[target]}${restore ? '已恢复原版' : '已应用'}，下次启动游戏生效。`);
    } catch (reason) {if (mounted.current && version === revision.current) setError(String(reason));}
    finally {operation.current = false; if (mounted.current && version === revision.current) {setBusy(''); setProgress(null);}}
  }
  async function prepareTools() {
    if (operation.current || !licenseAccepted) return;
    const version = revision.current;
    operation.current = true; setBusy('tools'); setError(''); setNotice('');
    setProgress({target: 'tools', stage: 'preparing', percent: 0, message: '正在准备视频转换工具…'});
    try {
      const value = await prepareGameBackgroundTools();
      if (mounted.current && version === revision.current) {setSettings(value); setNotice('转换工具已就绪，可以应用喜欢的图片或视频。');}
    } catch (reason) {if (mounted.current && version === revision.current) setError(String(reason));}
    finally {operation.current = false; if (mounted.current && version === revision.current) {setBusy(''); setProgress(null);}}
  }
  const toolsReady = !!settings?.tools.ffmpegAvailable && !!settings?.tools.binkEncoderAvailable && !!settings?.tools.licenseAccepted;
  return <div className="settings-section glass-lite game-background-settings" aria-busy={!!busy}>
    <div className="settings-section-header"><div><div className="section-title">背景设置</div>
      <p className="section-subtitle">选择喜欢的图片或视频，替换游戏里的启动画面和菜单背景。</p></div></div>
    <p className="game-background-help">请先退出游戏。应用前自动备份，随时可以恢复原版；图片会转换成静态画面视频。</p>
    {busy === 'loading' && <p role="status">正在读取游戏背景…</p>}
    {busy === 'video' && <p role="status" className="game-background-help">正在读取视频时长和画面…</p>}
    {settings && !toolsReady && <div className="game-background-tool-setup">
      <strong>首次使用：准备视频转换工具</strong>
      <p className="game-background-help">缺少的工具将从魔塔自动补齐，首次完整下载约 36.5 MB，已准备的工具会复用。RAD 工具仅供个人非商业用途，商业使用须另行获得许可，工具禁止再分发。</p>
      <label className="game-background-license"><input type="checkbox" checked={licenseAccepted} disabled={!!busy} onChange={event => setLicenseAccepted(event.target.checked)}/><span>我已阅读并同意 <a href="https://www.radgametools.com/bnkdown.htm" target="_blank" rel="noreferrer">RAD 工具许可</a>，并会遵守使用限制</span></label>
      <button className="mini-action" disabled={!!busy || !licenseAccepted} onClick={() => void prepareTools()} type="button">下载并准备转换工具</button>
      {busy === 'tools' && progress && <div className="game-background-progress" role="status" aria-live="polite"><span>{progress.message}</span><progress max={100} value={Math.max(0, Math.min(100, progress.percent))}/></div>}
    </div>}
    {settings && <div className="game-background-grid">{(['startup', 'menu'] as const).map(target => {
      const item = settings[target], path = selected[target];
      return <section className="game-background-card" key={target} aria-label={titles[target]}>
        <div className="game-background-heading"><h3>{titles[target]}</h3><span>{item.customized ? '已自定义' : '游戏原版'}</span></div>
        {target === 'startup' && <div className={`game-background-startup-switch ${settings.startupAnimationEnabled ? 'is-enabled' : ''}`}>
          <div className="game-background-switch-copy"><strong>播放游戏启动视频</strong><p id="game-startup-video-help" className="game-background-help">关闭后跳过启动影片，直接进入菜单。</p></div>
          <div className="game-background-switch-control"><span className="game-background-switch-state" role="status" aria-live="polite">{busy === 'startup-toggle' ? '正在保存' : settings.startupAnimationEnabled ? '已开启' : '已关闭'}</span>
            <button type="button" role="switch" aria-label="播放游戏启动视频" aria-describedby="game-startup-video-help" aria-checked={settings.startupAnimationEnabled} aria-busy={busy === 'startup-toggle'} disabled={!!busy} className={`game-background-switch ${settings.startupAnimationEnabled ? 'is-on' : ''}`} onClick={() => void toggleStartup(!settings.startupAnimationEnabled)}>
              <span className="game-background-switch-thumb" aria-hidden="true">{busy === 'startup-toggle' && <LoaderCircle size={12}/>}</span>
            </button></div></div>}
        <p className="game-background-description">{target === 'startup' ? '开关独立控制是否播放，更换或关闭时保留已设置的视频。' : '在游戏主菜单中循环播放。'}</p>
        <p className="game-background-current" title={item.sourceName || item.relativePath}>当前：{item.customized ? item.sourceName || '自定义背景' : item.available ? '游戏原版' : '未找到原版资源'}</p>
        <div className="game-background-file"><button className="mini-action mini-secondary" disabled={!!busy} onClick={() => void choose(target)} type="button">选择图片或视频</button>
          <span title={path}>{path ? filename(path) : '尚未选择文件'}</span></div>
        {clips[target] && <div className="game-background-clip-summary"><span>截取 {videoTime(clips[target]!.edit.inPoint)} — {videoTime(clips[target]!.edit.outPoint)} · 缩放 {Math.round(clips[target]!.edit.zoom * 100)}%</span>
          <button className="mini-action mini-secondary" disabled={!!busy} type="button" onClick={() => setEditor({target, info: clips[target]!.info, initial: clips[target]!.edit})}>重新裁剪</button></div>}
        {path && isBackgroundImage(path) && <label className="game-background-duration">画面时长
          <select aria-label={`${titles[target]}图片时长`} value={duration[target]} disabled={!!busy} onChange={event => setDuration(current => ({...current, [target]: Number(event.target.value)}))}>
            {[3, 5, 10, 15, 30].map(seconds => <option key={seconds} value={seconds}>{seconds} 秒</option>)}
          </select>{target === 'menu' && <small>循环播放</small>}</label>}
        <div className="game-background-actions"><button className="mini-action" disabled={!!busy || !path || !item.available || !toolsReady} onClick={() => void perform(target)} type="button">应用{target === 'startup' ? '启动画面' : '菜单背景'}</button>
          <button className="mini-action mini-secondary" disabled={!!busy || !item.backupAvailable} onClick={() => void perform(target, true)} type="button">恢复原版</button></div>
        {busy === target && progress && <div className="game-background-progress" role="status" aria-live="polite"><span>{progress.message}</span><progress max={100} value={Math.max(0, Math.min(100, progress.percent))}/></div>}
      </section>;
    })}</div>}
    {settings && <p className="game-background-help">首次应用会准备视频转换工具，可能需要一些时间。{settings.tools.message}</p>}
    {notice && <p className="game-background-notice" role="status">{notice}</p>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {editor && <BackgroundVideoEditor key={`${editor.target}:${editor.info.sourcePath}`} info={editor.info} initial={editor.initial ?? defaultVideoEdit(editor.info.duration)} onCancel={() => setEditor(null)}
      onConfirm={edit => {setSelected(current => ({...current, [editor.target]: editor.info.sourcePath})); setClips(current => ({...current, [editor.target]: {info: editor.info, edit}})); setEditor(null);}}/>}
  </div>;
}
