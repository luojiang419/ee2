import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Headphones, LockKeyhole, Mic, MicOff, Plus, Radio, Users, LogOut, UserPlus, X } from "lucide-react";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { MODES, type Voice, type VoiceRoom } from "./useVoice";

export function VoiceLobby({ voice, onClose }: { voice: Voice; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);
  const [creating, setCreating] = useState(false);
  const [joiningRoom, setJoiningRoom] = useState<VoiceRoom>();
  const [search, setSearch] = useState("");
  const { snapshot, selected, busy, state } = voice;
  const current = snapshot.rooms.find(room => room.id === selected?.roomId);
  const available = snapshot.rooms.filter(room => room.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const candidates = snapshot.online.filter(person => !current?.members.some(member => member.id === person.id)
    && person.username.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const joinRoom = (roomId: string) => {
    const room = snapshot.rooms.find(item => item.id === roomId);
    if (room?.visibility === "password" && room.id !== selected?.roomId) setJoiningRoom(room);
    else void voice.act("join", { roomId });
  };
  return createPortal(<dialog ref={dialog} id="voice-room-lobby" className="voice-lobby voice-lobby-fullscreen" aria-label="语音大厅" onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="voice-lobby-body">
    {snapshot.invitations.length > 0 && <div className="voice-invitations" aria-label="收到的语音邀请">{snapshot.invitations.map(invite => <div className="voice-invitation" key={invite.roomId}>
      <UserPlus size={16} /><span><strong>{invite.from}</strong> 邀请你加入 <strong>{invite.roomName}</strong>{selected ? " · 接受后切换房间" : ""}</span>
      <button className="voice-primary" type="button" disabled={busy} onClick={() => joinRoom(invite.roomId)}>接受</button>
      <button type="button" disabled={busy} onClick={() => void voice.act("decline", { roomId: invite.roomId })}>忽略</button>
    </div>)}</div>}
    <div className="voice-lobby-columns">
      <div className="voice-room-browser">
        <div className="voice-section-heading"><h3>房间列表 <span>{snapshot.rooms.length}</span></h3><div className="voice-heading-actions"><button className="voice-primary" type="button" disabled={busy || !voice.userId} onClick={() => setCreating(true)} aria-haspopup="dialog" aria-expanded={creating}><Plus size={15} />创建房间</button><button type="button" disabled={busy} onClick={() => void voice.refreshLobby()}>刷新</button></div></div>
        <label className="voice-search"><span className="sr-only">搜索房间或在线玩家</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索房间或在线玩家" /></label>
        <div className="voice-room-list">{available.map(room => {
          const own = room.id === selected?.roomId;
          const allowed = room.visibility !== "invite" || room.invited;
          const full = room.members.length >= room.capacity;
          return <article key={room.id} className={`voice-room-card${own ? " current" : ""}`}>
            <div className="voice-room-card-heading"><span className="voice-room-symbol">{room.visibility !== "public" ? <LockKeyhole size={18} /> : <Radio size={18} />}</span>
              <div><h4>{room.name}</h4><span>{room.visibility === "invite" ? "仅限邀请" : room.visibility === "password" ? "密码进入" : "大厅可加入"} · {room.members.length}/{room.capacity} 人</span></div>
              <button type="button" className={own ? "" : "voice-primary"} disabled={busy || !voice.userId || own || full || !allowed} onClick={() => joinRoom(room.id)}>
                {own ? "当前房间" : full ? "已满" : !allowed ? "等待邀请" : room.visibility === "password" ? "密码加入" : selected ? "切换加入" : "加入"}</button></div>
            <div className="voice-room-preview">{room.members.slice(0, 5).map(person => <span key={person.id}><PlayerAvatar avatar={person.avatar} name={person.username} />{person.username}</span>)}{room.members.length > 5 && <span>等 {room.members.length} 人</span>}</div>
          </article>;
        })}{!available.length && <div className="voice-empty"><Radio size={30} /><strong>{search ? "没有匹配的房间" : "还没有语音房间"}</strong><span>{search ? "试试其他名称" : "创建房间，邀请伙伴一起加入"}</span></div>}</div>
      </div>
      <aside className="voice-current-room" aria-label="当前语音房间">
        <div className="voice-section-heading"><h3><Headphones size={16} />{current?.name || "我的语音房间"}</h3><div className="voice-heading-actions">{selected && <button type="button" disabled={busy} onClick={() => void voice.act("leave")}><LogOut size={14} />离开</button>}<button type="button" onClick={onClose}><ArrowLeft size={15} />返回启动器</button></div></div>
        {selected ? <>
          <section className="voice-room-module voice-session-module" aria-label="房间通话控制">
          <div className={`voice-connection${state.connected ? " connected" : ""}`}><span className="voice-connection-dot" />{state.connected ? state.transmitting ? "正在发言" : "已连接房间" : state.status}</div>
          <div className="voice-mode-group" role="group" aria-label="房间发言方式">{MODES.map(([mode, label]) => <button key={mode} type="button" aria-pressed={voice.preferences.mode === mode} onClick={() => voice.setMode(mode)}>{mode === "listen" ? <Headphones size={14} /> : mode === "open" ? <Mic size={14} /> : <MicOff size={14} />}{label}</button>)}</div>
          <div className="voice-room-audio-actions"><button type="button" aria-pressed={state.deafened} onClick={() => voice.client.setDeafened(!state.deafened)}>{state.deafened ? "恢复语音" : "全部静音"}</button><button type="button" onClick={() => void voice.client.resumeAudio()}>恢复声音</button></div>
          {state.error && <p className="voice-feedback" role="status">{state.error}</p>}
          </section>
          <section className="voice-room-module voice-member-module" aria-label="房间成员管理">
          <div className="voice-section-heading"><h3><Users size={15} />房间成员 <span>{current?.members.length || 0} 人</span></h3></div>
          <div className="voice-members" aria-label="房间成员">{current?.members.map(person => {
            const speaking = person.id === voice.userId ? state.transmitting : state.speakers.includes(person.username);
            return <div className={`voice-person${speaking ? " speaking" : ""}`} key={person.id}><PlayerAvatar avatar={person.avatar} name={person.username} />
              <span>{person.username}{person.id === voice.userId ? "（我）" : ""}<small>{speaking ? "正在发言" : person.id === current.ownerId ? "房主" : "房间成员"}</small></span>
              {current.ownerId === voice.userId && person.id !== voice.userId && <button type="button" disabled={busy} aria-label={`移出${person.username}`} onClick={() => void voice.act("kick", { userId: person.id })}>移出</button>}</div>;
          })}</div>
          </section>
          <section className="voice-room-module voice-invite-module" aria-label="邀请玩家加入房间">
          <div className="voice-section-heading voice-invite-heading"><h3><Users size={15} />邀请伙伴</h3><button type="button" disabled={busy || !snapshot.teammates.some(person => !current?.members.some(member => member.id === person.id))} onClick={() => void voice.act("invite-team")}>邀请队伍成员</button></div>
          <p className="voice-team-hint">{snapshot.teammates.length ? `已确认 ${snapshot.teammates.length} 位在线队友` : "队伍尚未确认，可从在线玩家中邀请"}</p>
          <div className="voice-online-list" aria-label="可邀请的在线玩家">{candidates.map(person => <div className="voice-person" key={person.id}><PlayerAvatar avatar={person.avatar} name={person.username} /><span>{person.username}</span><button type="button" disabled={busy} aria-label={`邀请${person.username}`} onClick={() => void voice.act("invite", { userId: person.id })}><UserPlus size={13} />邀请</button></div>)}{!candidates.length && <p className="voice-team-hint">暂无可邀请的在线玩家</p>}</div>
          </section>
        </> : <div className="voice-empty"><Headphones size={34} /><strong>尚未加入房间</strong><span>创建房间或接受邀请后开始交流<br />大厅浏览期间不会采集麦克风</span></div>}
      </aside>
    </div>
    <footer className="voice-lobby-footer"><span className="voice-footer-message" role="status" aria-live="polite">{voice.error || voice.notice || (!voice.userId ? "登录后即可创建或加入语音房间" : selected ? "返回启动器不退出通话 · 离开按钮结束房间交流" : "未加入房间时不采集麦克风")}</span><span>最多 16 人 · 按住 T / 实时 / 收听</span></footer>
    </div>
    {creating && <CreateRoomDialog voice={voice} onClose={() => setCreating(false)} />}
    {joiningRoom && <JoinPasswordDialog voice={voice} room={joiningRoom} onClose={() => setJoiningRoom(undefined)} />}
  </dialog>, document.body);
}

function CreateRoomDialog({ voice, onClose }: { voice: Voice; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState("invite");
  const [password, setPassword] = useState("");
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLInputElement>("input")?.focus();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="voice-create-dialog" aria-labelledby="voice-create-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!voice.busy) onClose(); }}>
    <header className="voice-create-dialog-heading"><h2 id="voice-create-title"><Plus size={19} />创建语音房间</h2>
      <button type="button" aria-label="关闭创建房间" disabled={voice.busy} onClick={onClose}><X size={17} /></button></header>
    <form className="voice-create" onSubmit={event => {
      event.preventDefault(); setAttempted(true);
      void voice.act("create", { name, visibility, ...(visibility === "password" ? { password } : {}) }).then(success => { if (success) onClose(); });
    }}>
      <label>房间名称<input autoFocus maxLength={30} value={name} onChange={event => setName(event.target.value)} placeholder="例如：魔改小队" required disabled={voice.busy} /></label>
      <fieldset className="voice-visibility" disabled={voice.busy}><legend>加入方式</legend>{[["invite", "仅限邀请"], ["public", "大厅可加入"], ["password", "密码进入"]].map(([value, label]) => <label key={value}><input type="radio" name="voice-room-visibility" value={value} checked={visibility === value} onChange={() => setVisibility(value)} /><span>{label}</span></label>)}</fieldset>
      {visibility === "password" && <label>房间密码<input type="password" autoComplete="new-password" minLength={4} maxLength={64} value={password} onChange={event => setPassword(event.target.value)} placeholder="设置4至64个字符的房间密码" required disabled={voice.busy} /></label>}
      {voice.selected && <small>创建新房间将先退出当前房间</small>}
      {attempted && voice.error && <p className="voice-feedback" role="alert">{voice.error}</p>}
      <div className="voice-create-dialog-actions"><button type="button" disabled={voice.busy} onClick={onClose}>取消</button>
        <button className="voice-primary" type="submit" disabled={voice.busy || !name.trim() || visibility === "password" && password.length < 4}>{voice.busy ? "正在创建…" : "创建并加入"}</button></div>
    </form>
  </dialog>;
}

function JoinPasswordDialog({ voice, room, onClose }: { voice: Voice; room: VoiceRoom; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState("");
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal(); element.querySelector<HTMLInputElement>("input")?.focus();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="voice-create-dialog" aria-labelledby="voice-password-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!voice.busy) onClose(); }}>
    <header className="voice-create-dialog-heading"><h2 id="voice-password-title"><LockKeyhole size={19} />输入房间密码</h2>
      <button type="button" aria-label="关闭密码输入" disabled={voice.busy} onClick={onClose}><X size={17} /></button></header>
    <form className="voice-create" onSubmit={event => { event.preventDefault(); setAttempted(true);
      void voice.act("join", { roomId: room.id, password }).then(success => { if (success) onClose(); }); }}>
      <p className="voice-password-room">{room.name}</p>
      <label>房间密码<input type="password" autoComplete="off" minLength={4} maxLength={64} value={password} onChange={event => setPassword(event.target.value)} placeholder="输入房间密码" required disabled={voice.busy} /></label>
      {voice.selected && <small>密码验证成功后才切换房间</small>}
      {attempted && voice.error && <p className="voice-feedback" role="alert">{voice.error}</p>}
      <div className="voice-create-dialog-actions"><button type="button" disabled={voice.busy} onClick={onClose}>取消</button>
        <button className="voice-primary" type="submit" disabled={voice.busy || password.length < 4}>{voice.busy ? "正在加入…" : "加入房间"}</button></div>
    </form>
  </dialog>;
}
