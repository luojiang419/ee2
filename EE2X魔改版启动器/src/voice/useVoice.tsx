import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "../lib/tauri";
import { VoiceClient, type VoiceGrant, type VoiceMembership, type VoiceMode, type VoiceState } from "./VoiceClient";
import "./voice.css";

const PREFERENCES_KEY = "ee2x.voice.preferences.v1";
export const MODES = [["ptt", "按键 T"], ["open", "实时"], ["listen", "收听"]] as const;
type Preferences = { enabled: boolean; mode: VoiceMode };
export interface VoicePerson { id: number; username: string; avatar: string }
export interface VoiceRoom { id: string; name: string; ownerId: number; visibility: "public" | "invite" | "password"; capacity: number; members: VoicePerson[]; invited: boolean }
export interface VoiceSnapshot {
  protocol: "rooms-v2"; rooms: VoiceRoom[]; current: VoiceMembership | null;
  invitations: { roomId: string; roomName: string; from: string; expiresAt: number }[];
  online: VoicePerson[]; teammates: VoicePerson[];
}
const EMPTY: VoiceSnapshot = { protocol: "rooms-v2", rooms: [], current: null, invitations: [], online: [], teammates: [] };
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || "null");
    return { enabled: typeof value?.enabled === "boolean" ? value.enabled : true,
      mode: MODES.some(([mode]) => mode === value?.mode) ? value.mode : "ptt" };
  } catch { return { enabled: true, mode: "ptt" }; }
}
async function request<T>(payload: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime) throw new Error("请在启动器中使用语音房间");
  return invoke<T>("voice_rooms", { payload });
}

export function useVoice(userId?: number) {
  const [preferences, setPreferences] = useState(readPreferences);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<VoiceState>({ enabled: false, connected: false, transmitting: false,
    mode: preferences.mode, status: "尚未加入语音房间", channel: "", error: "", deafened: false, speakers: [] });
  const [snapshot, setSnapshot] = useState<VoiceSnapshot>(EMPTY);
  const [selected, setSelected] = useState<VoiceMembership>();
  const selection = useRef<VoiceMembership>();
  const currentUser = useRef(userId); currentUser.current = userId;
  const revision = useRef(0), busyRef = useRef(false), listSequence = useRef(0);
  const [lobbyError, setLobbyError] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const client = useRef<VoiceClient>();
  if (!client.current) client.current = new VoiceClient({
    authorize: (leave, membership) => invoke<VoiceGrant>("voice_session", { leave, ...membership }),
    arm: enabled => invoke("voice_set_enabled", { enabled })
  }, setState, isTauriRuntime);
  const setMode = (mode: VoiceMode) => setPreferences(current => ({ ...current, mode }));
  async function refreshLobby() {
    if (!userId || busyRef.current) return;
    const version = revision.current, sequence = ++listSequence.current;
    try {
      const next = await request<VoiceSnapshot>({ action: "list" });
      if (currentUser.current !== userId || version !== revision.current || sequence !== listSequence.current) return;
      if (next.protocol !== "rooms-v2") throw new Error("语音服务器尚未升级为独立房间");
      setSnapshot(next); setLobbyError("");
      const own = selection.current;
      if (own && (own.roomId !== next.current?.roomId || own.membershipId !== next.current?.membershipId)) {
        selection.current = undefined; setSelected(undefined); void client.current!.stop();
        setNotice("已离开房间，或成员权限已失效。请选择房间重新加入。");
      }
    } catch (failure) { if (currentUser.current === userId && version === revision.current && sequence === listSequence.current) setLobbyError(failure instanceof Error ? failure.message : String(failure)); }
  }
  async function act(action: string, fields: Record<string, unknown> = {}) {
    if (!userId || busyRef.current) return false;
    busyRef.current = true; setBusy(true); setError(""); setNotice("");
    const actionRevision = ++revision.current;
    const previous = selection.current;
    try {
      if (action === "leave") {
        selection.current = undefined; setSelected(undefined);
        await client.current!.stop();
      }
      if (currentUser.current !== userId || actionRevision !== revision.current) return false;
      // stop已使用旧成员凭据退出；显式leave重复发送同一凭据是幂等的。
      const result = await request<VoiceMembership & { invited?: number }>({ action, ...previous, ...fields });
      if (currentUser.current !== userId || actionRevision !== revision.current) {
        if ((action === "create" || action === "join") && result.roomId && result.membershipId)
          void request({ action: "leave", roomId: result.roomId, membershipId: result.membershipId }).catch(() => {});
        return false;
      }
      if (action === "create" || action === "join") {
        if (!/^[a-f0-9-]{36}$/.test(result.roomId || "") || !/^[a-f0-9-]{36}$/.test(result.membershipId || ""))
          throw new Error("语音服务器尚未升级为独立房间，已阻止连接");
        selection.current = undefined; setSelected(undefined);
        await client.current!.stop();
        if (currentUser.current !== userId || actionRevision !== revision.current) {
          void request({ action: "leave", roomId: result.roomId, membershipId: result.membershipId }).catch(() => {});
          return false;
        }
        selection.current = result; setSelected(result);
        setPreferences(current => ({ ...current, enabled: true }));
      } else if (action === "invite" || action === "invite-team") {
        setNotice(result.invited ? `已发送 ${result.invited} 份邀请，等待玩家接受` : "没有新的可邀请成员，已发送的邀请仍然有效");
      }
      return true;
    } catch (failure) { if (currentUser.current === userId && actionRevision === revision.current) setError(failure instanceof Error ? failure.message : String(failure)); return false; }
    finally {
      if (currentUser.current === userId && actionRevision === revision.current) { busyRef.current = false; setBusy(false); await refreshLobby(); }
    }
  }
  useEffect(() => {
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences)); } catch { /* 本次仍可使用。 */ }
    const engine = client.current!;
    engine.setMode(preferences.mode);
    if (userId && preferences.enabled && selected) void engine.start(selected);
    else void engine.stop();
  }, [userId, preferences, selected]);
  useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout>;
    const poll = async () => { if (disposed) return; await refreshLobby(); if (!disposed) timer = setTimeout(poll, 3000); };
    setSnapshot(EMPTY); setError(""); setLobbyError(""); setNotice("");
    busyRef.current = false; setBusy(false);
    selection.current = undefined; setSelected(undefined); ++revision.current;
    void poll();
    return () => { disposed = true; clearTimeout(timer); ++revision.current; };
  }, [userId]);
  useEffect(() => {
    const engine = client.current!;
    let disposed = false, pagePressed = false;
    const input = isTauriRuntime ? listen<{ pressed: boolean; inGame: boolean; phase: string }>("voice-input", ({ payload }) => {
      if (!disposed) engine.input(payload.inGame ? payload.pressed : document.hasFocus() && pagePressed, payload.phase);
    }) : Promise.resolve(() => {});
    const key = (event: KeyboardEvent) => {
      if (event.code !== "KeyT") return;
      if (event.type === "keyup") { pagePressed = false; engine.input(false); return; }
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement;
      if (target?.closest("input,textarea,select,[contenteditable=true]")) return;
      pagePressed = true; engine.input(true);
    };
    const release = () => { pagePressed = false; engine.input(false); };
    window.addEventListener("keydown", key); window.addEventListener("keyup", key); window.addEventListener("blur", release);
    return () => { disposed = true; void input.then(unlisten => unlisten()); void engine.stop();
      window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); window.removeEventListener("blur", release); };
  }, [userId]);
  return { state, preferences, client: client.current, triggerRef, setMode,
    snapshot, selected, busy, error: error || lobbyError, notice, act, refreshLobby, userId,
    setEnabled: (enabled: boolean) => {
      setPreferences(current => ({ ...current, enabled }));
      if (!enabled) { ++revision.current; busyRef.current = false; setBusy(false); selection.current = undefined; setSelected(undefined); void client.current!.stop(); }
    } };
}
export type Voice = ReturnType<typeof useVoice>;

export function VoiceSettings({ voice }: { voice: Voice }) {
  return <div className="voice-settings">
    <label className="audio-toggle-row"><span><strong>开启语音交流</strong><small>主动加入房间后交流，关闭时退出当前房间</small></span>
      <input type="checkbox" checked={voice.preferences.enabled} onChange={event => voice.setEnabled(event.target.checked)} /><span className="audio-toggle-visual" aria-hidden="true" /></label>
    <div className="voice-settings-mode-label">交流模式</div>
    <div className="voice-mode-group" role="group" aria-label="交流模式">
      {MODES.map(([mode, label]) => <button key={mode} type="button" aria-pressed={voice.preferences.mode === mode} onClick={() => voice.setMode(mode)}>{label}</button>)}
    </div>
    <p className="voice-settings-hint">{!voice.preferences.enabled ? "语音已关闭" : voice.state.channel || "在首页语音大厅创建或加入房间"} · 更改立即生效并自动保存</p>
  </div>;
}
