import type { LiveMatchSession } from "../lib/types";
import { channelDelayed, initialLobbyState, retryDelay, updateLobby, type LobbySnapshot } from "../lib/lobby-sync";
import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../lib/tauri";
import { LobbyRoomDetails } from "./LobbyRoomDetails";
import { aiDifficultyLabel } from "../lib/ai-difficulty";
import { PlayerAvatar } from "./PlayerAvatar";

// Measure the actual available area, including window resizing.
export function RoomBoard({ children, largeRooms }: { children: ReactNode; largeRooms: boolean }) {
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const resize = () => element.style.setProperty("--room-row-height", `${Math.max(1, (element.clientHeight - 10) / 2)}px`);
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, []);
  return <div ref={grid} className={`lobby-fullscreen-grid${largeRooms ? " lobby-fullscreen-grid-large" : ""}`}>
    {Children.toArray(children).map(child => <FittedRoom key={(child as { key?: string }).key}>{child}</FittedRoom>)}
  </div>;
}

function FittedRoom({ children }: { children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!slot.current || !content.current) return;
    const outer = slot.current, inner = content.current;
    const fit = () => {
      // Keep the card full width while fitting all content; search for the largest readable scale.
      const available = outer.clientHeight - 2;
      const fits = (scale: number) => {
        inner.style.width = `${outer.clientWidth / scale}px`;
        return inner.scrollHeight * scale <= available;
      };
      let scale = 1;
      if (!fits(1)) {
        let low = 0.1, high = 1;
        for (let attempt = 0; attempt < 9; attempt++) {
          const middle = (low + high) / 2;
          if (fits(middle)) low = middle; else high = middle;
        }
        scale = low;
      }
      inner.style.width = `${outer.clientWidth / scale}px`;
      inner.style.transform = `scale(${scale})`;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(inner);
    fit();
    return () => observer.disconnect();
  }, []);
  return <div ref={slot} className="lobby-board-slot"><div ref={content} className="lobby-board-content">{children}</div></div>;
}

export function LobbyRooms({ backgroundImageSrc, renderLiveSessions }: { backgroundImageSrc: string; renderLiveSessions: (sessions: LiveMatchSession[]) => ReactNode }) {
  const [data, setData] = useState(initialLobbyState);
  const [expanded, setExpanded] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (expanded) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [expanded]);
  useEffect(() => {
    let disposed = false, running = false, timer = 0;
    let current = initialLobbyState();
    const poll = async () => {
      clearTimeout(timer);
      if (disposed || running || document.hidden) return;
      running = true;
      try {
        if (!isTauriRuntime) throw new Error("请在启动器中查看真实游戏大厅");
        const next = await invoke<LobbySnapshot>("fetch_lobby_rooms");
        if (!disposed) {
          current = updateLobby(current, next, Date.now());
          setData(current);
        }
      } catch {
        if (!disposed) {
          current = updateLobby(current, null, Date.now());
          setData(current);
        }
      } finally {
        running = false;
        if (!disposed) { timer = window.setTimeout(poll, retryDelay(current)); }
      }
    };
    const visibility = () => { if (document.hidden) clearTimeout(timer); else void poll(); };
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => { disposed = true; clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  const staleCount = data.rooms.filter(room => room.stale).length + data.liveSessions.filter(session => session.stale).length;
  const subtitle = `${data.rooms.filter(room => !room.stale).length} 个等待房间 · ${data.liveSessions.filter(session => !session.stale).length} 场战斗${staleCount ? ` · ${staleCount} 个状态待确认` : ""}`;
  const runtimeNotice = !isTauriRuntime
    ? <div style={{ color: "#a9b5bc", fontSize: 12, lineHeight: "18px", padding: "6px 0", flexShrink: 0 }}>请在启动器中查看真实游戏大厅</div>
    : null;
  const rooms = <>

      {data.rooms.map(room => <article key={room.id} style={{ border: "1px solid rgba(124,163,144,.25)", borderRadius: 12, padding: 12, background: "rgba(18,32,26,.55)", opacity: room.stale ? .65 : 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, justifyContent: "space-between" }}>
          <strong style={{ overflowWrap: "anywhere", fontSize: 14 }}>{room.name}</strong>
          <span style={{ fontSize: 11, whiteSpace: "nowrap", color: room.stale || room.detailsStale ? "#fbbf24" : "#9ed3b9" }}>{room.detailsStale ? "详情待更新" : room.stale || channelDelayed(data.waiting, Date.now()) ? "数据待更新" : "等待开局"}</span>
        </div>
          <LobbyRoomDetails details={room.details ? room : null}
            membersKnown={room.details} staleDetails={room.detailsStale || room.stale}
            humans={room.members.filter(m => m.kind === "human").length}
            computers={room.members.filter(m => m.kind === "computer").length}
            observers={room.members.filter(m => m.kind === "observer").length} />
        {room.details ? <>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{room.members.map(m => <span className="battle-player-chip" key={m.slot}><PlayerAvatar avatar={m.avatar} name={m.name} isComputer={m.kind === "computer"} /><span>{m.name}{m.kind === "computer" ? ` · AI · ${aiDifficultyLabel(m.aiDifficulty)}` : m.kind === "observer" ? " · 观战" : ""}</span></span>)}</div>
        </> : null}
      </article>)}
      {renderLiveSessions(data?.liveSessions ?? [])}
      {data.rooms.length === 0 && !data.liveSessions.length && <div className="board-empty">{data.waiting.lastSuccess && data.live.lastSuccess && !data.waiting.failures && !data.live.failures ? "当前没有等待房间或进行中的对局" : "等待完整大厅数据，正在自动同步"}</div>}
  </>;
  return <>
    <div className="board-header">
      <div><div className="section-title">游戏大厅</div><div className="section-subtitle">{subtitle}</div></div>
      <button className="text-button" type="button" aria-haspopup="dialog" onClick={() => setExpanded(true)}>全部房间</button>
    </div>
    {runtimeNotice}
    <div className="lobby-room-list">{!expanded && rooms}</div>
    {createPortal(<dialog ref={dialogRef} className="lobby-fullscreen" aria-labelledby="lobby-fullscreen-title" onCancel={() => setExpanded(false)} onClose={() => setExpanded(false)}>
      {backgroundImageSrc && <img alt="" className="lobby-fullscreen-background" src={backgroundImageSrc} />}
      <header className="lobby-fullscreen-header">
        <div><div className="lobby-fullscreen-eyebrow">EE2X · 魔改联机大厅</div><h1 id="lobby-fullscreen-title">全部房间</h1><div className="section-subtitle">{subtitle}</div></div>
        <button type="button" className="mini-action mini-secondary" autoFocus onClick={() => setExpanded(false)}>关闭看板 <span aria-hidden="true">×</span></button>
      </header>
      {runtimeNotice}
      {expanded && <RoomBoard largeRooms={Boolean(data?.rooms.some(room => room.members.filter(member => member.kind !== "observer").length >= 10) || data?.liveSessions?.some(session => session.players.filter(player => !player.isObserver).length >= 10))}>{rooms.props.children}</RoomBoard>}
      <footer className="lobby-fullscreen-footer"><span>等待房间与进行中的对局 · 自动同步</span><span>Esc 返回大厅</span></footer>
    </dialog>, document.body)}
  </>;
}
