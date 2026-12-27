import {forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {listen, type UnlistenFn} from '@tauri-apps/api/event';
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {open} from '@tauri-apps/plugin-dialog';
import {AudioLines, Check, CircleAlert, Headphones, LoaderCircle, Music2, Pause, Play, Plus, RefreshCw, RotateCcw, Search, Trash2, UploadCloud, Volume2} from 'lucide-react';
import './audio-settings.css';

export type AudioValues = {
  musicOn: boolean;
  ambientOn: boolean;
  readonly musicVolume: number;
  readonly soundVolume: number;
  voiceChatEnabled: boolean;
  voiceChatAutoMute: boolean;
  voiceChatVolume: number;
  voiceChatGain: number;
  userMusicEnabled: boolean;
  userMusicOnStartup: boolean;
};
export type GameMusicTrack = {
  id: string;
  title: string;
  fileName: string;
  duration: number;
  bytes: number;
  sampleRate: number;
  bitRate: number;
  converted: boolean;
  importedAt: string;
  origin: string;
  enabled: boolean;
  removed: boolean;
  codec?: string;
  format?: string;
  sourceName?: string;
};
export type GameAudioSnapshot = {
  values: AudioValues;
  tracks: GameMusicTrack[];
  revision: string;
  settingsPath: string;
  libraryPath: string;
  usingManagedDirectory: boolean;
  gameRunning: boolean;
  toolsReady: boolean;
  playlistPending: boolean;
  enabledCount: number;
  removedCount: number;
};
type ImportError = {name: string; message: string};
type ImportResult = {snapshot: GameAudioSnapshot; imported: string[]; errors: ImportError[]};
type AudioProgress = {stage: string; percent: number; message: string; fileName?: string};
export type AudioSaveState = {ready: boolean; pending: boolean; busy: boolean};
export type AudioSettingsHandle = {save: () => Promise<void>};
type AudioSettingsProps = {onSaveStateChange: (state: AudioSaveState) => void; voiceSettings?: ReactNode};
type EditableAudioValues = Omit<AudioValues, 'musicVolume' | 'soundVolume'>;
type VolumeKey = 'voiceChatVolume' | 'voiceChatGain';
type ToggleKey = 'musicOn' | 'ambientOn' | 'voiceChatEnabled' | 'voiceChatAutoMute' | 'userMusicEnabled' | 'userMusicOnStartup';
type MusicSource = 'all' | 'game' | 'existing' | 'imported' | 'removed';

const keys: (keyof EditableAudioValues)[] = ['musicOn', 'ambientOn', 'voiceChatEnabled', 'voiceChatAutoMute', 'voiceChatVolume', 'voiceChatGain', 'userMusicEnabled', 'userMusicOnStartup'];
const native = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
function sameValue(a: number | boolean, b: number | boolean) { return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.000001 : a === b; }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
function duration(seconds: number) {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  return total >= 3600 ? `${Math.floor(total / 3600)}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` : `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
function size(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; }
function originLabel(origin: string) { return ({game: '游戏原声', existing: '已有音乐', imported: '我添加的'})[origin] || '已有音乐'; }
function quality(track: GameMusicTrack) {
  if (!(track.bitRate > 0 || track.sampleRate > 0)) return '加入后验证格式';
  const extension = track.fileName.split('.').pop()?.toUpperCase() || '音频';
  return [track.codec?.toUpperCase() || track.format || extension, track.bitRate > 0 ? `${Math.round(track.bitRate / 1000)} kbps` : '', track.sampleRate > 0 ? `${Number((track.sampleRate / 1000).toFixed(1))} kHz` : ''].filter(Boolean).join(' · ');
}
function audioType(bytes: ArrayBuffer) {
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12));
  const text = (start: number, end: number) => String.fromCharCode(...header.subarray(start, end));
  if (text(0, 3) === 'ID3') return 'audio/mpeg';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'audio/wav';
  if (text(0, 4) === 'fLaC') return 'audio/flac';
  if (text(0, 4) === 'OggS') return 'audio/ogg';
  if (text(4, 8) === 'ftyp') return 'audio/mp4';
  if (header[0] === 255 && (header[1] & 224) === 224) return (header[1] & 6) === 0 ? 'audio/aac' : 'audio/mpeg';
  return 'application/octet-stream';
}

export const AudioSettings = forwardRef<AudioSettingsHandle, AudioSettingsProps>(function AudioSettings({onSaveStateChange, voiceSettings}, ref) {
  const [snapshot, setSnapshot] = useState<GameAudioSnapshot | null>(null);
  const [draft, setDraft] = useState<AudioValues | null>(null);
  const [busy, setBusy] = useState<'loading' | 'saving' | 'picking' | 'importing' | 'deleting' | 'selecting' | ''>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pickerNotice, setPickerNotice] = useState('');
  const [importErrors, setImportErrors] = useState<ImportError[]>([]);
  const [progress, setProgress] = useState<AudioProgress | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<{id: string; title: string; url: string} | null>(null);
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<MusicSource>('all');
  const snapshotRef = useRef<GameAudioSnapshot | null>(null);
  const draftRef = useRef<AudioValues | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const dropZone = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const previewRef = useRef<{id: string; title: string; url: string} | null>(null);
  const previewSequence = useRef(0);
  const playRequested = useRef(false);
  const importingRef = useRef<(paths: string[]) => Promise<void>>(async () => {});

  const libraryPending = Boolean(snapshot?.playlistPending);
  const pending = useMemo(() => Boolean(snapshot && draft && (keys.some(key => !sameValue(draft[key], snapshot.values[key])) || libraryPending)), [snapshot, draft, libraryPending]);
  const locked = Boolean(busy) || Boolean(snapshot?.gameRunning);
  const activeTrackCount = snapshot?.tracks.filter(track => !track.removed).length || 0;
  const enabledCount = snapshot?.enabledCount || 0;
  const visibleTracks = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return (snapshot?.tracks || []).filter(track => source === 'removed' ? track.removed : !track.removed && (source === 'all' || track.origin === source))
      .filter(track => !term || [track.title, track.fileName, track.sourceName || '', originLabel(track.origin)].some(value => value.toLocaleLowerCase().includes(term)));
  }, [snapshot, query, source]);
  const includeIds = visibleTracks.filter(track => !track.enabled || track.removed).map(track => track.id);
  const excludeIds = visibleTracks.filter(track => track.enabled && !track.removed).map(track => track.id);

  useEffect(() => { onSaveStateChange({ready: Boolean(snapshot) && !snapshot?.gameRunning, pending, busy: Boolean(busy)}); }, [snapshot, pending, busy, onSaveStateChange]);

  const acceptSnapshot = useCallback((next: GameAudioSnapshot, preserveDraft = false, overrides: Partial<EditableAudioValues> = {}) => {
    const previous = snapshotRef.current;
    const current = draftRef.current;
    const changed: Partial<EditableAudioValues> = {};
    if (preserveDraft && previous && current) {
      for (const key of keys) if (!sameValue(current[key], previous.values[key])) Object.assign(changed, {[key]: current[key]});
    }
    const nextDraft = {...next.values, ...changed, ...overrides};
    snapshotRef.current = next;
    draftRef.current = nextDraft;
    setSnapshot(next);
    setDraft(nextDraft);
  }, []);

  const stopPreview = useCallback(() => {
    previewSequence.current += 1;
    playRequested.current = false;
    audio.current?.pause();
    if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
    previewRef.current = null;
    if (mounted.current) { setPreview(null); setPreviewLoading(null); setPlaying(false); }
  }, []);

  const load = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy('loading'); setError('');
    try {
      if (!native) throw new Error('请在桌面启动器中管理游戏声音和音乐。');
      const result = await invoke<GameAudioSnapshot>('load_game_audio_settings');
      if (!mounted.current) return;
      acceptSnapshot(result);
      setNotice('已读取游戏声音设置');
    } catch (reason) { if (mounted.current) setError(errorText(reason)); }
    finally { busyRef.current = false; if (mounted.current) setBusy(''); }
  }, [acceptSnapshot]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; stopPreview(); };
  }, [load, stopPreview]);

  const update = useCallback(<K extends keyof EditableAudioValues>(key: K, value: EditableAudioValues[K]) => {
    if (busyRef.current || snapshotRef.current?.gameRunning || !draftRef.current) return;
    const next = {...draftRef.current, [key]: value};
    draftRef.current = next; setDraft(next); setError('');
  }, []);

  const save = useCallback(async () => {
    const current = snapshotRef.current;
    const values = draftRef.current;
    if (!current || !values || busyRef.current || current.gameRunning) return;
    busyRef.current = true; setBusy('saving'); setError('');
    try {
      const result = await invoke<GameAudioSnapshot>('save_game_audio_settings', {request: {values, revision: current.revision}});
      if (mounted.current) { acceptSnapshot(result); setNotice('声音设置已保存，重启游戏后生效'); }
    } catch (reason) { if (mounted.current) setError(errorText(reason)); }
    finally { busyRef.current = false; if (mounted.current) setBusy(''); }
  }, [acceptSnapshot]);
  useImperativeHandle(ref, () => ({save}), [save]);

  const importPaths = useCallback(async (inputPaths: string[]) => {
    const current = snapshotRef.current;
    const paths = Array.from(new Set(inputPaths.filter(path => typeof path === 'string' && path.trim())));
    if (!paths.length || !current || busyRef.current || current.gameRunning) return;
    busyRef.current = true; setBusy('importing'); setError(''); setPickerNotice(''); setImportErrors([]); setDragging(false);
    setProgress({stage: 'preparing', percent: 0, message: '正在准备音乐…'});
    try {
      const result = await invoke<ImportResult>('import_game_music', {request: {paths, revision: current.revision}});
      if (!mounted.current) return;
      acceptSnapshot(result.snapshot, true, result.imported.length ? {userMusicEnabled: true, userMusicOnStartup: true} : {});
      if (result.imported.length) { setSource('imported'); setQuery(''); }
      setImportErrors(result.errors);
      setNotice(result.imported.length ? `已添加 ${result.imported.length} 首音乐，保存设置后将在游戏中使用` : result.errors.length ? '未添加音乐，请检查下方文件提示' : '这些音乐已在列表中');
    } catch (reason) { if (mounted.current) setError(errorText(reason)); }
    finally { busyRef.current = false; if (mounted.current) { setBusy(''); setProgress(null); } }
  }, [acceptSnapshot]);
  importingRef.current = importPaths;

  const pickFiles = useCallback(async () => {
    if (busyRef.current || snapshotRef.current?.gameRunning || !snapshotRef.current) return;
    busyRef.current = true; setBusy('picking'); setError(''); setPickerNotice('正在打开音乐文件选择窗口…');
    let selected: string[] = [];
    try {
      await getCurrentWindow().setFocus();
      const result = await open({multiple: true, directory: false, title: '添加音乐文件'});
      selected = typeof result === 'string' ? [result] : result || [];
      if (!selected.length && mounted.current) setPickerNotice('已取消添加音乐');
    } catch (reason) { if (mounted.current) { setError(errorText(reason)); setPickerNotice(`无法打开音乐选择窗口：${errorText(reason)}`); } }
    finally { busyRef.current = false; if (mounted.current) setBusy(''); }
    if (selected.length && mounted.current) await importPaths(selected);
  }, [importPaths]);

  useEffect(() => {
    if (!native) return;
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const register = (promise: Promise<UnlistenFn>) => {
      void promise.then(unlisten => disposed ? unlisten() : unlisteners.push(unlisten)).catch(() => {});
    };
    register(listen<AudioProgress>('game-audio-progress', event => {
      if (!disposed && busyRef.current) setProgress(event.payload);
    }));
    const withinDropZone = (x: number, y: number) => {
      const bounds = dropZone.current?.getBoundingClientRect();
      if (!bounds) return false;
      const scale = window.devicePixelRatio || 1;
      const left = x / scale, top = y / scale;
      return left >= bounds.left && left <= bounds.right && top >= bounds.top && top <= bounds.bottom;
    };
    register(getCurrentWebviewWindow().onDragDropEvent(event => {
      if (disposed) return;
      const payload = event.payload;
      if (payload.type === 'leave') { setDragging(false); return; }
      const inside = withinDropZone(payload.position.x, payload.position.y);
      const enabled = !busyRef.current && Boolean(snapshotRef.current) && !snapshotRef.current?.gameRunning;
      setDragging(inside && enabled && payload.type !== 'drop');
      if (payload.type === 'drop' && inside && enabled) void importingRef.current(payload.paths);
    }));
    return () => { disposed = true; for (const unlisten of unlisteners) unlisten(); };
  }, []);

  const deleteTrack = useCallback(async (track: GameMusicTrack) => {
    const current = snapshotRef.current;
    if (!current || busyRef.current || current.gameRunning) return;
    busyRef.current = true; setBusy('deleting'); setError('');
    if (previewRef.current?.id === track.id) stopPreview();
    try {
      const result = await invoke<GameAudioSnapshot>('delete_game_music', {request: {id: track.id, revision: current.revision}});
      if (!mounted.current) return;
      const overrides = result.enabledCount > 0 ? {} : {userMusicEnabled: result.values.userMusicEnabled, userMusicOnStartup: result.values.userMusicOnStartup};
      acceptSnapshot(result, true, overrides);
      setNotice(`已从列表移除“${track.title}”，原曲和源文件保留，可在“已移除”中重新加入`);
    } catch (reason) { if (mounted.current) setError(errorText(reason)); }
    finally { busyRef.current = false; if (mounted.current) setBusy(''); }
  }, [acceptSnapshot, stopPreview]);

  const setTracksEnabled = useCallback(async (ids: string[], enabled: boolean) => {
    const current = snapshotRef.current;
    if (!ids.length || !current || busyRef.current || current.gameRunning) return;
    busyRef.current = true; setBusy('selecting'); setError('');
    try {
      const result = await invoke<GameAudioSnapshot>('set_game_music_enabled', {request: {ids, enabled, revision: current.revision}});
      if (!mounted.current) return;
      const overrides = enabled ? {userMusicEnabled: true, userMusicOnStartup: true} : result.enabledCount > 0 ? {} : {userMusicEnabled: result.values.userMusicEnabled, userMusicOnStartup: result.values.userMusicOnStartup};
      acceptSnapshot(result, true, overrides);
      setNotice(enabled ? `已将 ${ids.length} 首音乐加入自选歌单，保存后应用` : `已将 ${ids.length} 首音乐排除，保存后应用`);
    } catch (reason) { if (mounted.current) setError(errorText(reason)); }
    finally { busyRef.current = false; if (mounted.current) setBusy(''); }
  }, [acceptSnapshot]);

  const previewTrack = useCallback(async (track: GameMusicTrack) => {
    if (previewRef.current?.id === track.id && audio.current) {
      if (!audio.current.paused) audio.current.pause();
      else void audio.current.play().catch(() => setNotice('请使用下方播放器的播放按钮继续试听'));
      return;
    }
    stopPreview();
    const sequence = previewSequence.current;
    setPreviewLoading(track.id); setError('');
    try {
      const bytes = await invoke<ArrayBuffer>('read_game_music', {id: track.id});
      if (!mounted.current || sequence !== previewSequence.current) return;
      const next = {id: track.id, title: track.title, url: URL.createObjectURL(new Blob([bytes], {type: audioType(bytes)}))};
      previewRef.current = next; playRequested.current = true; setPreview(next);
    } catch (reason) { if (mounted.current && sequence === previewSequence.current) setError(errorText(reason)); }
    finally { if (mounted.current && sequence === previewSequence.current) setPreviewLoading(null); }
  }, [stopPreview]);

  const renderToggle = (key: ToggleKey, label: string, description?: string, disabled = false) => draft && <label className={`audio-toggle-row ${disabled ? 'is-disabled' : ''}`}>
    <span><strong>{label}</strong>{description && <small>{description}</small>}</span>
    <input type="checkbox" checked={draft[key]} disabled={locked || disabled} onChange={event => update(key, event.target.checked)} aria-label={label}/>
    <span className="audio-toggle-visual" aria-hidden="true"/>
  </label>;
  const renderVolume = (key: VolumeKey, label: string, disabled = false) => draft && <label className={`audio-volume ${disabled ? 'is-disabled' : ''}`}>
    <span><strong>{label}</strong><output>{Math.round(draft[key] * 100)}%</output></span>
    <input type="range" min={0} max={100} step={1} value={Math.round(draft[key] * 100)} disabled={locked || disabled} onChange={event => update(key, Number(event.target.value) / 100)} aria-label={label}/>
  </label>;

  const legacyVoiceControls = draft && <div className="audio-voice-controls">
          {renderToggle('voiceChatEnabled', '启用语音聊天')}
          {renderToggle('voiceChatAutoMute', '自动静音', undefined, !draft.voiceChatEnabled)}
          {renderVolume('voiceChatVolume', '语音聊天音量', !draft.voiceChatEnabled)}
          {renderVolume('voiceChatGain', '麦克风输入增益', !draft.voiceChatEnabled)}
          </div>;

  return <div className="audio-settings audio-compact">
    {snapshot?.gameRunning && <div className="audio-message audio-message-warning" role="status"><CircleAlert size={17}/><span>请先退出游戏，再保存声音设置或管理音乐。退出后点击“重新读取”。</span></div>}
    {error && <div className="audio-message audio-message-error" role="alert"><CircleAlert size={17}/><span>{error}</span>{!snapshot && <button type="button" onClick={() => void load()} disabled={Boolean(busy)}>重新读取</button>}</div>}
    {!snapshot && busy === 'loading' && <div className="audio-loading"><LoaderCircle className="audio-spin" size={20}/>正在读取游戏声音设置…</div>}
    {snapshot && draft && <>
      <div className="audio-options-grid">
        <section className="audio-section audio-ambience-section glass-lite" aria-label="音乐与环境">
          <header><span className="audio-section-icon"><Volume2 size={20}/></span><div><h3>音乐与环境</h3><p>选择游戏配乐与场景氛围声。</p></div></header>
          {renderToggle('musicOn', '播放游戏音乐')}
          {renderToggle('ambientOn', '播放环境音', '风声、水声等场景氛围音')}
        </section>
        <section className="audio-section audio-voice-section glass-lite" aria-label={voiceSettings ? '语音交流' : '语音聊天'}>
          <header><span className="audio-section-icon"><AudioLines size={20}/></span><div><h3>{voiceSettings ? '语音交流' : '语音聊天'}</h3><p>控制队友语音和你的麦克风输入。</p></div></header>
          {voiceSettings}
          {voiceSettings ? <details className="voice-legacy-options"><summary>游戏原生语音选项</summary>{legacyVoiceControls}</details> : legacyVoiceControls}
        </section>
      </div>
      <section className="audio-section audio-library glass-lite" aria-label="音乐列表">
        <div className="audio-library-heading"><header><span className="audio-section-icon"><Music2 size={21}/></span><div><h3>音乐列表 <span className="audio-count">{activeTrackCount}</span></h3><p>游戏原声、已有音乐和新添加曲目，统一选择自选歌单。</p></div></header><div className="audio-library-heading-actions"><span className="audio-library-summary">已加入 {enabledCount} 首 / 共 {activeTrackCount} 首</span><button className="mini-action mini-secondary audio-refresh" type="button" disabled={Boolean(busy)} onClick={() => void load()}><RefreshCw size={14}/>重新读取</button></div></div>
        <div className="audio-library-preferences">
          {renderToggle('userMusicEnabled', '使用自选音乐')}
          {renderToggle('userMusicOnStartup', '开局自动播放', undefined, !draft.userMusicEnabled)}
        </div>
        <div ref={dropZone} className={`audio-drop-zone ${dragging ? 'is-dragging' : ''} ${locked ? 'is-disabled' : ''}`} role="region" aria-label="音乐导入区"
            tabIndex={locked ? -1 : 0} aria-disabled={locked} title="点击选择音乐文件，也可将文件拖到这里"
            onClick={() => { if (!locked) void pickFiles(); }}
            onKeyDown={event => { if (event.target === event.currentTarget && !locked && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); void pickFiles(); } }}
          onDragOver={event => { event.preventDefault(); if (!locked) { event.dataTransfer.dropEffect = 'copy'; setDragging(true); } }}
          onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
          onDrop={event => {
            event.preventDefault(); setDragging(false);
            if (locked) return;
            const paths = Array.from(event.dataTransfer.files).map(file => (file as File & {path?: string}).path || '').filter(Boolean);
            if (paths.length) void importPaths(paths);
            else setNotice('请使用“添加音乐”选择文件，或从文件管理器拖入音乐');
          }}>
          <span className="audio-drop-icon">{busy === 'importing' ? <LoaderCircle className="audio-spin" size={26}/> : <UploadCloud size={28}/>}</span>
          <div className="audio-drop-copy"><strong>{dragging ? '松开鼠标，添加到音乐列表' : busy === 'importing' ? '正在整理音乐…' : busy === 'picking' ? '请选择音乐文件…' : '点击选择音乐，或将文件拖到这里'}</strong><span>支持多选导入，自动适配游戏播放格式</span></div>
          <button type="button" className="mini-action audio-add" disabled={locked} onClick={event => { event.stopPropagation(); void pickFiles(); }}><Plus size={17}/>{busy === 'picking' ? '选择文件中…' : '添加音乐'}</button>
        </div>
          {pickerNotice && <p className="audio-picker-status" role="status">{pickerNotice}</p>}
        {busy === 'importing' && progress && <div className="audio-import-progress" role="status"><div><span>{progress.message}</span><span>{Math.round(Math.max(0, Math.min(100, progress.percent)))}%</span></div>{progress.fileName && <small>{progress.fileName}</small>}<progress max={100} value={Math.max(0, Math.min(100, progress.percent))}/></div>}
        <p className="audio-quality-note">开关仅控制自选歌单；启用自选音乐并保存后应用。移除只隐藏列表记录，原游戏配乐和源文件均保留。</p>
        <div className="audio-library-toolbar">
          <label className="audio-library-search"><Search size={16}/><input type="search" aria-label="搜索音乐" placeholder="搜索曲名或文件名…" value={query} onChange={event => setQuery(event.target.value)}/>{query && <button type="button" aria-label="清除音乐搜索" onClick={() => setQuery('')}>×</button>}</label>
          <select aria-label="音乐来源筛选" value={source} onChange={event => setSource(event.target.value as MusicSource)}>
            <option value="all">全部音乐 ({activeTrackCount})</option>
            <option value="game">游戏原声 ({snapshot.tracks.filter(track => track.origin === 'game' && !track.removed).length})</option>
            <option value="existing">已有音乐 ({snapshot.tracks.filter(track => track.origin === 'existing' && !track.removed).length})</option>
            <option value="imported">我添加的 ({snapshot.tracks.filter(track => track.origin === 'imported' && !track.removed).length})</option>
            <option value="removed">已移除 ({snapshot.removedCount})</option>
          </select>
        </div>
        <div className="audio-selection-actions"><span>当前筛选 {visibleTracks.length} 首</span><div><button type="button" disabled={locked || !includeIds.length} onClick={() => void setTracksEnabled(includeIds, true)}>{source === 'removed' ? '全部重新加入' : '全部加入'}</button><button type="button" disabled={locked || !excludeIds.length} onClick={() => void setTracksEnabled(excludeIds, false)}>全部排除</button></div></div>
        {importErrors.length > 0 && <div className="audio-import-errors" role="alert"><strong>以下文件未能添加</strong><ul>{importErrors.map((item, index) => <li key={`${item.name}-${index}`}><span>{item.name}</span><small>{item.message}</small></li>)}</ul></div>}
        <div className="audio-track-list" aria-label="可管理音乐列表">
          {visibleTracks.map((track, index) => <article className={`audio-track-card ${preview?.id === track.id ? 'is-previewing' : ''} ${track.enabled && !track.removed ? 'is-included' : ''} ${track.removed ? 'is-removed' : ''}`} key={track.id} data-track-id={track.id} data-origin={track.origin}>
            <span className="audio-track-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="audio-track-art" aria-hidden="true"><Music2 size={20}/></span>
            <div className="audio-track-copy"><div className="audio-track-title"><h4 title={track.title}>{track.title}</h4><span className="audio-source-badge">{originLabel(track.origin)}</span>{track.removed && <span className="audio-removed-badge">已移除</span>}</div><p>{[track.duration > 0 ? duration(track.duration) : '', quality(track), track.bytes > 0 ? size(track.bytes) : '', track.origin === 'imported' && !track.converted ? '保留原音质' : ''].filter(Boolean).join(' · ')}</p></div>
            <div className="audio-track-actions"><button type="button" className="audio-track-play" aria-label={`${preview?.id === track.id && playing ? '暂停' : '试听'}${track.title}`} title={track.removed ? '重新加入后可试听' : preview?.id === track.id && playing ? '暂停试听' : '试听音乐'} disabled={Boolean(busy) || previewLoading === track.id || track.removed} onClick={() => void previewTrack(track)}>{previewLoading === track.id ? <LoaderCircle size={17} className="audio-spin"/> : preview?.id === track.id && playing ? <Pause size={17}/> : <Play size={17}/>}</button>{track.removed ? <button type="button" className="audio-track-restore" aria-label={`重新加入${track.title}`} disabled={locked} onClick={() => void setTracksEnabled([track.id], true)}><RotateCcw size={16}/><span>重新加入</span></button> : <><label className="audio-track-include" title={track.enabled ? '关闭开关，将此曲排除出自选歌单' : '加入自选歌单，保存后应用'}><span>{track.enabled ? '已加入' : '未加入'}</span><input type="checkbox" aria-label={`加入播放列表：${track.title}`} checked={track.enabled} disabled={locked} onChange={event => void setTracksEnabled([track.id], event.target.checked)}/><span className="audio-toggle-visual" aria-hidden="true"/></label><button type="button" className="audio-track-delete" aria-label={`移除${track.title}`} title="从列表移除，保留原曲和源文件" disabled={locked} onClick={() => void deleteTrack(track)}><Trash2 size={17}/><span>移除</span></button></>}</div>
          </article>)}
          {!visibleTracks.length && <div className="audio-library-empty"><Music2 size={24}/><span>{source === 'removed' ? '没有已移除音乐' : query || source !== 'all' ? '没有匹配的音乐' : '暂未找到音乐'}</span><small>{query || source !== 'all' ? '试试其他名称或来源筛选。' : '点击“重新读取”扫描现有音乐，也可拖入歌曲或点击“添加音乐”。'}</small></div>}
        </div>
        {preview && <div className="audio-preview"><div><span><Headphones size={15}/>正在试听：{preview.title}</span><button type="button" onClick={stopPreview}>关闭试听</button></div><audio ref={audio} src={preview.url} controls preload="metadata" aria-label={`试听播放器：${preview.title}`} onLoadedData={() => { if (playRequested.current) { playRequested.current = false; void audio.current?.play().catch(() => setNotice('请使用播放器中的播放按钮继续试听')); } }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setError('这首音乐暂时无法试听，请重新添加后再试')}/></div>}
      </section>
      <div className="audio-save-status" aria-live="polite"><Check size={16}/><span>{busy === 'saving' ? '正在保存声音设置…' : busy === 'deleting' ? '正在移除音乐…' : busy === 'selecting' ? '正在更新播放列表…' : libraryPending ? '播放列表有修改，点击顶部“保存设置”应用' : pending ? '声音设置有修改，点击顶部“保存设置”应用' : notice || '当前声音设置已保存'}</span></div>
    </>}
  </div>;
});
