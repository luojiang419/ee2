import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {backgroundMediaUrl, previewBackgroundVideoFrame, type BackgroundVideoInfo, type VideoEdit} from '../lib/game-background';
import './background-video-editor.css';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const videoTime = (value: number) => {
  const time = Math.max(0, value), hours = Math.floor(time / 3600), minutes = Math.floor(time / 60) % 60;
  return `${hours ? `${hours}:` : ''}${String(minutes).padStart(2, '0')}:${(time % 60).toFixed(2).padStart(5, '0')}`;
};
export const defaultVideoEdit = (duration: number): VideoEdit => ({inPoint: 0, outPoint: Math.min(30, duration), zoom: 1, positionX: .5, positionY: .5});
export function videoCrop(info: BackgroundVideoInfo, edit: VideoEdit) {
  const base = Math.min(info.width, info.height * 16 / 9);
  const width = Math.min(Math.floor(info.width / 2) * 2, Math.max(2, Math.floor(base / edit.zoom / 2) * 2));
  const height = Math.min(Math.floor(info.height / 2) * 2, Math.max(2, Math.floor(base * 9 / 16 / edit.zoom / 2) * 2));
  return {width, height, x: Math.floor((info.width - width) * edit.positionX / 2) * 2, y: Math.floor((info.height - height) * edit.positionY / 2) * 2};
}

export function BackgroundVideoEditor({info, initial, onCancel, onConfirm}: {
  info: BackgroundVideoInfo; initial?: VideoEdit; onCancel: () => void; onConfirm: (edit: VideoEdit) => void;
}) {
  const [edit, setEdit] = useState(initial ?? defaultVideoEdit(info.duration));
  const [time, setTime] = useState(initial?.inPoint ?? 0);
  const [playing, setPlaying] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [frame, setFrame] = useState('');
  const [frameBusy, setFrameBusy] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const drag = useRef<{id: number; x: number; y: number; panX: number; panY: number} | null>(null);
  const previewQueue = useRef<Promise<unknown>>(Promise.resolve());
  const crop = videoCrop(info, edit);
  const percent = (value: number) => value / info.duration * 100;
  const mediaStyle = {width: `${info.width / crop.width * 100}%`, height: `${info.height / crop.height * 100}%`,
    left: `${-crop.x / crop.width * 100}%`, top: `${-crop.y / crop.height * 100}%`};
  const valid = edit.outPoint - edit.inPoint >= .1 - 1e-8 && edit.outPoint - edit.inPoint <= 180 + 1e-8;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; dialog.current?.focus();
    return () => {document.body.style.overflow = overflow; previous?.focus();};
  }, []);
  useEffect(() => {
    if (!fallback) return;
    let active = true;
    setFrameBusy(true); setError('');
    const timer = window.setTimeout(() => {
      void (async () => {
        // 连续拖动时只处理最后位置，避免同时启动多个视频解码进程。
        await previewQueue.current.catch(() => {});
        if (!active) return;
        const request = previewBackgroundVideoFrame(info.sourcePath, time);
        previewQueue.current = request;
        try {const url = await request; if (active) setFrame(url);}
        catch (reason) {if (active) setError(`预览失败：${String(reason)}`);}
        finally {if (active) setFrameBusy(false);}
      })();
    }, 220);
    return () => {active = false; window.clearTimeout(timer);};
  }, [fallback, info.sourcePath, time]);

  function seek(value: number) {
    const next = clamp(value, 0, Math.max(0, info.duration - .001)); setTime(next);
    if (video.current && !fallback) {
      try {video.current.currentTime = next;} catch { /* 元数据加载后再定位。 */ }
    }
  }
  function setIn(value: number) {
    if (!Number.isFinite(value)) return;
    const start = clamp(value, 0, info.duration - .1);
    setEdit(current => ({...current, inPoint: start, outPoint: Math.min(info.duration, Math.max(start + .1, Math.min(current.outPoint, start + 180)))}));
    seek(start);
  }
  function setOut(value: number) {
    if (!Number.isFinite(value)) return;
    const end = clamp(value, .1, info.duration);
    setEdit(current => ({...current, outPoint: end, inPoint: Math.max(0, Math.min(end - .1, Math.max(current.inPoint, end - 180)))}));
    seek(Math.max(0, end - 1 / 24));
  }
  async function togglePlayback() {
    if (!video.current || fallback) return;
    if (!video.current.paused) {video.current.pause(); return;}
    if (time < edit.inPoint || time >= edit.outPoint - .02) seek(edit.inPoint);
    try {await video.current.play(); setError('');} catch (reason) {setError(`无法播放预览：${String(reason)}`);}
  }
  return createPortal(<div className="background-editor-overlay">
    <div className="background-video-editor" role="dialog" aria-modal="true" aria-labelledby="background-editor-title" tabIndex={-1} ref={dialog}
      onKeyDown={event => {
        if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); onCancel();}
        if (event.key === 'Tab') {
          const fields = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []);
          const first = fields[0], last = fields[fields.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {event.preventDefault(); last?.focus();}
          else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
        }
      }}>
      <header className="background-editor-header"><div><h2 id="background-editor-title">裁剪背景视频</h2>
        <p title={info.sourcePath}>{info.sourcePath.split(/[\\/]/).pop()} · {info.width} × {info.height} · {videoTime(info.duration)}</p></div>
        <button type="button" className="mini-action mini-secondary" onClick={onCancel} aria-label="关闭视频裁剪">关闭</button></header>
      <div className="background-editor-body">
        <div className="background-editor-preview">
          <div className="background-crop-frame" aria-label="视频16比9取景框，可拖动画面调整位置"
            onPointerDown={event => {if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY, panX: edit.positionX, panY: edit.positionY};}}
            onPointerMove={event => {
              const start = drag.current; if (!start || start.id !== event.pointerId) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              const overflowX = bounds.width * (info.width / crop.width - 1), overflowY = bounds.height * (info.height / crop.height - 1);
              setEdit(current => ({...current, positionX: overflowX > 0 ? clamp(start.panX - (event.clientX - start.x) / overflowX, 0, 1) : .5,
                positionY: overflowY > 0 ? clamp(start.panY - (event.clientY - start.y) / overflowY, 0, 1) : .5}));
            }} onPointerUp={() => {drag.current = null;}} onPointerCancel={() => {drag.current = null;}}>
            {fallback ? frame && <img src={frame} alt="当前时间点视频画面" style={mediaStyle} draggable={false}/> :
              <video ref={video} src={backgroundMediaUrl(info.sourcePath)} style={mediaStyle} muted playsInline preload="metadata" aria-label="背景视频裁剪预览"
                onLoadedMetadata={() => seek(edit.inPoint)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onError={() => {setFallback(true); setPlaying(false);}}
                onTimeUpdate={event => {const element = event.currentTarget;
                  if (!element.paused && element.currentTime >= edit.outPoint - .015) element.currentTime = edit.inPoint;
                  setTime(element.currentTime);}} onEnded={() => setPlaying(false)}/>} 
            <div className="background-crop-grid" aria-hidden="true"/><span className="background-crop-badge">16:9</span>
            {fallback && frameBusy && <span className="background-frame-loading" role="status">正在读取画面…</span>}
          </div>
          <p className="background-editor-hint">拖动画面调整取景；框内画面将作为最终背景。{fallback ? '此格式使用逐帧预览，可拖动时间轴查看。' : '播放时循环预览选定片段，预览静音。'}</p>
          <div className="background-playback-controls"><button type="button" className="mini-action mini-secondary" disabled={fallback} onClick={() => void togglePlayback()}>{playing ? '暂停预览' : '播放片段'}</button>
            <output aria-label="当前预览时间">{videoTime(time)}</output><label className="background-seek-label">预览位置<input type="range" aria-label="视频预览位置" min={0} max={info.duration} step={.01} value={time} onChange={event => seek(Number(event.target.value))}/></label></div>
          <div className="background-timeline" aria-label="视频裁剪时间轴">
            <div className="background-timeline-track"><div className="background-timeline-selection" style={{left: `${percent(edit.inPoint)}%`, width: `${percent(edit.outPoint - edit.inPoint)}%`}}/>
              <span className="background-timeline-playhead" style={{left: `${percent(time)}%`}}/>
              <input className="background-timeline-in" type="range" aria-label="时间轴入点" title="上方蓝色手柄：调整入点" min={0} max={info.duration} step={.01} value={edit.inPoint} onChange={event => setIn(Number(event.target.value))}/>
              <input className="background-timeline-out" type="range" aria-label="时间轴出点" title="下方绿色手柄：调整出点" min={0} max={info.duration} step={.01} value={edit.outPoint} onChange={event => setOut(Number(event.target.value))}/>
            </div><div className="background-timeline-scale"><span>00:00</span><span>选中 {videoTime(edit.inPoint)} — {videoTime(edit.outPoint)}</span><span>{videoTime(info.duration)}</span></div>
          </div>
        </div>
        <aside className="background-editor-controls">
          <div className="background-editor-control-heading">画面取景</div>
          <label>缩放 <output>{Math.round(edit.zoom * 100)}%</output><input aria-label="视频画面缩放" type="range" min={1} max={4} step={.01} value={edit.zoom} onChange={event => setEdit(current => ({...current, zoom: Number(event.target.value)}))}/></label>
          <label>水平位置 <output>{Math.round(edit.positionX * 100)}%</output><input aria-label="视频水平位置" type="range" min={0} max={1} step={.001} value={edit.positionX} onChange={event => setEdit(current => ({...current, positionX: Number(event.target.value)}))}/></label>
          <label>垂直位置 <output>{Math.round(edit.positionY * 100)}%</output><input aria-label="视频垂直位置" type="range" min={0} max={1} step={.001} value={edit.positionY} onChange={event => setEdit(current => ({...current, positionY: Number(event.target.value)}))}/></label>
          <button type="button" className="mini-action mini-secondary" onClick={() => setEdit(current => ({...current, zoom: 1, positionX: .5, positionY: .5}))}>重置取景</button>
          <div className="background-editor-control-heading">截取片段</div>
          <label>入点（秒）<input aria-label="视频入点秒数" type="number" min={0} max={info.duration - .1} step={.01} value={Number(edit.inPoint.toFixed(2))} onChange={event => setIn(Number(event.target.value))}/></label>
          <button type="button" className="mini-action mini-secondary" onClick={() => setIn(time)}>将当前位置设为入点</button>
          <label>出点（秒）<input aria-label="视频出点秒数" type="number" min={.1} max={info.duration} step={.01} value={Number(edit.outPoint.toFixed(2))} onChange={event => setOut(Number(event.target.value))}/></label>
          <button type="button" className="mini-action mini-secondary" onClick={() => setOut(time)}>将当前位置设为出点</button>
          <p className="background-editor-hint">成片 {Number((edit.outPoint - edit.inPoint).toFixed(2))} 秒，支持截取 0.1–180 秒。源视频可以更长。</p>
        </aside>
      </div>
      {error && <p className="background-editor-error" role="alert">{error}</p>}
      <footer className="background-editor-footer"><span>输出 1280 × 720 · 24 fps</span><div><button type="button" className="mini-action mini-secondary" onClick={onCancel}>取消</button>
        <button type="button" className="mini-action" disabled={!valid} onClick={() => onConfirm(edit)}>使用此片段</button></div></footer>
    </div>
  </div>, document.body);
}
