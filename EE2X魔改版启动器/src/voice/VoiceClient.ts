import { Room, RoomEvent, Track, createLocalAudioTrack, type LocalAudioTrack, type RemoteTrack, type RemoteParticipant } from "livekit-client";

export type VoiceMode = "ptt" | "open" | "listen";
export interface VoiceMembership { roomId: string; membershipId: string }
export interface VoiceGrant extends VoiceMembership { protocol: "rooms-v2"; room: string; label: string; kind: "room"; url: string; token: string }
export interface VoiceTransport { authorize(leave: boolean, membership: VoiceMembership): Promise<VoiceGrant>; arm(enabled: boolean): Promise<unknown> }
export interface VoiceState {
  enabled: boolean; connected: boolean; transmitting: boolean; mode: VoiceMode;
  status: string; channel: string; error: string; deafened: boolean; speakers: string[];
}
const PLAYBACK_ERROR = "请点击“恢复声音”允许扬声器播放";
const INITIAL: VoiceState = { enabled: false, connected: false, transmitting: false, mode: "ptt",
  status: "语音已关闭", channel: "", error: "", deafened: false, speakers: [] };
export const CAPTURE = { deviceId: "default", echoCancellation: true, noiseSuppression: true,
  autoGainControl: true, channelCount: 1, sampleRate: 48000 };

// 始终挂载在App根部，不随首页、设置或模型休眠而销毁。
export class VoiceClient {
  state = { ...INITIAL };
  room?: Room;
  private mic?: LocalAudioTrack;
  private channel?: VoiceGrant;
  private generation = 0;
  private membership?: VoiceMembership;
  private refreshGeneration = -1;
  private renewGeneration = -1;
  private refreshing = false;
  private renewing = false;
  private joiningRoom?: string;
  private joiningKind?: VoiceGrant["kind"];
  private syncingMic?: LocalAudioTrack;
  private playbackBlocked = false;
  private pressed = false;
  private inputAt = 0;
  private authorizedAt = 0;
  private timer?: ReturnType<typeof setInterval>;
  private guard?: ReturnType<typeof setInterval>;
  private audio = new Map<string, { track: RemoteTrack; element: HTMLMediaElement }>();
  // 每条音轨独立差分，退房或换麦时保留已经收发的字节。
  private mediaTotals: [number, number] = [0, 0];
  private statsByTrack = new WeakMap<object, Map<string, number>>();
  private pendingStats = new WeakSet<object>();

  mediaBytes(): [number, number] {
    const tracks = [...this.audio.values()].map(item => item.track);
    for (const track of [this.mic, ...tracks]) {
      if (!track || this.pendingStats.has(track)) continue;
      this.pendingStats.add(track);
      void track.getRTCStatsReport().then(report => {
        const previous = this.statsByTrack.get(track) ?? new Map<string, number>();
        report?.forEach(row => {
          if (row.type !== "outbound-rtp" && row.type !== "inbound-rtp") return;
          const side = row.type === "outbound-rtp" ? 0 : 1;
          const bytes = side === 0 ? row.bytesSent : row.bytesReceived;
          if (!Number.isFinite(bytes)) return;
          const last = previous.get(row.id) ?? 0;
          this.mediaTotals[side] += bytes >= last ? bytes - last : bytes;
          previous.set(row.id, bytes);
        });
        this.statsByTrack.set(track, previous);
      }).catch(() => {}).finally(() => this.pendingStats.delete(track));
    }
    return this.mediaTotals;
  }
  private pendingLeave: Promise<unknown> = Promise.resolve();
  private cancelMicrophone?: () => void;
  constructor(private transport: VoiceTransport, private changed: (state: VoiceState) => void, private native = false) {}
  private update(patch: Partial<VoiceState>) { this.state = { ...this.state, ...patch }; this.changed(this.state); }
  async start(membership: VoiceMembership) {
    if (!membership?.roomId || !membership.membershipId) return;
    if (this.state.enabled) return;
    this.membership = { ...membership };
    const generation = ++this.generation;
    this.update({ enabled: true, status: "正在连接语音…", error: "" });
    await this.pendingLeave;
    if (generation !== this.generation) return;
    try {
      await this.transport.arm(true);
      if (generation !== this.generation) { if (!this.state.enabled) await this.transport.arm(false); return; }
      this.timer = setInterval(() => void (this.refreshing ? this.renewWhileJoining() : this.refresh()), 2000);
      this.guard = setInterval(() => {
        if (this.native && Date.now() - this.inputAt > 1500) this.pressed = false;
        if (Date.now() - this.authorizedAt > 6000) this.disconnectMedia();
        this.gate();
      }, 250);
      await this.refresh();
    } catch (error) {
      if (generation !== this.generation) return;
      await this.stop(); this.update({ error: String(error) });
    }
  }
  async stop() {
    if (!this.state.enabled && !this.membership) { await this.pendingLeave; return; }
    const wasEnabled = this.state.enabled;
    const membership = this.membership;
    this.membership = undefined;
    ++this.generation;
    clearInterval(this.timer); clearInterval(this.guard);
    this.pressed = false;
    this.disconnectMedia();
    this.update({ enabled: false, status: "语音已关闭", error: "" });
    this.pendingLeave = wasEnabled && membership ? Promise.allSettled([this.transport.arm(false), this.transport.authorize(true, membership)]) : Promise.resolve();
    await this.pendingLeave;
  }
  input(pressed: boolean, phase?: string) {
    this.pressed = pressed;
    if (phase !== undefined) this.inputAt = Date.now();
    // 场景采样仅保障原生T键心跳，不再决定房间或收听权限。
    this.gate();
  }
  private phaseAllows(kind: VoiceGrant["kind"]) {
    return kind === "room" && Boolean(this.membership);
  }
  private validGrant(grant: VoiceGrant, membership: VoiceMembership) {
    return grant.protocol === "rooms-v2" && grant.kind === "room" && grant.roomId === membership.roomId
      && grant.membershipId === membership.membershipId && grant.room === `ee2x-room-${membership.roomId}`;
  }
  setMode(mode: VoiceMode) { this.pressed = false; this.update({ mode }); if (mode === "listen") this.cancelMicrophone?.(); this.gate(); void this.refresh(); }
  private listening() { return this.state.mode === "listen"; }
  setDeafened(deafened: boolean) {
    for (const { element } of this.audio.values()) element.muted = deafened;
    this.update({ deafened }); this.gate();
  }
  async resumeAudio() {
    const room = this.room;
    if (!room) return;
    // SDK的startAudio会取消元素静音；全部静音时不能调用，避免短暂外放。
    if (this.state.deafened) return;
    try {
      await room.startAudio();
      if (this.room === room) this.playbackStatus(room, true);
    } catch {
      if (this.room === room) this.playbackStatus(room, false);
    } finally {
      if (this.room === room) for (const { element } of this.audio.values()) element.muted = this.state.deafened;
    }
  }
  private playbackStatus(room: Room, playing: boolean) {
    if (this.room !== room) return;
    this.playbackBlocked = !playing;
    this.update({ error: playing ? (this.state.error === PLAYBACK_ERROR ? "" : this.state.error) : PLAYBACK_ERROR });
  }
  private async renewWhileJoining() {
    if (!this.state.enabled || !this.membership || !this.joiningRoom || this.renewGeneration === this.generation) return;
    this.renewing = true;
    const generation = this.generation;
    this.renewGeneration = generation;
    const membership = this.membership;
    const expectedRoom = this.joiningRoom;
    try {
      const grant = await this.transport.authorize(false, membership);
      if (generation !== this.generation) return;
      if ((this.joiningRoom || this.channel?.room) !== expectedRoom) return;
      if (!this.validGrant(grant, membership) || grant.room !== expectedRoom) {
        this.disconnectMedia(); this.update({ status: "房间授权已失效，请重新加入" }); return;
      }
      this.authorizedAt = Date.now();
    } catch (error) {
      if (generation === this.generation && (this.joiningRoom || this.channel?.room) === expectedRoom) {
        this.disconnectMedia(); this.update({ error: String(error) });
      }
    } finally { if (this.renewGeneration === generation) { this.renewing = false; this.renewGeneration = -1; } }
  }
  private gate() {
    const enabled = Boolean(this.mic && this.state.enabled && this.state.connected && !this.state.deafened
      && this.channel && this.phaseAllows(this.channel.kind) && Date.now() - this.authorizedAt < 6000
      && (this.state.mode === "open" || this.state.mode === "ptt" && this.pressed));
    // 同步硬闸门：松键/切房无须等待网络mute消息。DTX压缩零音频，不监听自身轨道。
    if (this.mic) this.mic.mediaStreamTrack.enabled = enabled;
    if (this.state.transmitting !== enabled) this.update({ transmitting: enabled });
    // 同步SDK静音状态，保证默认设备自动切换或轨道重建仍继承静音。
    // 硬闸门先执行；异步mute完成后再按最新按键状态校正，避免旧请求重开麦。
    const mic = this.mic;
    if (mic && mic.isMuted === enabled && this.syncingMic !== mic) {
      this.syncingMic = mic;
      void (enabled ? mic.unmute() : mic.mute()).then(() => {
        if (this.syncingMic === mic) this.syncingMic = undefined;
        if (this.mic === mic) this.gate();
      }, () => {
        if (this.syncingMic === mic) this.syncingMic = undefined;
        if (this.mic !== mic) return;
        this.disconnectMedia(); this.update({ error: "麦克风状态同步失败，正在重新连接" });
      });
    }
  }
  private detach(key: string) {
    const entry = this.audio.get(key);
    if (!entry) return;
    entry.element.pause(); entry.track.detach(entry.element);
    entry.element.srcObject = null; entry.element.remove(); this.audio.delete(key);
  }
  private attach(room: Room, track: RemoteTrack, participant: RemoteParticipant) {
    // 播放器仅接收当前房间的其他参与者；本机麦克风永不接入扬声器。
    if (this.room !== room || track.kind !== Track.Kind.Audio || participant.isLocal
      || participant.identity === room.localParticipant.identity
      || room.remoteParticipants.get(participant.identity) !== participant
      || ![...participant.audioTrackPublications.values()].some(pub => pub.track === track)
      || track.mediaStreamTrack.id === this.mic?.mediaStreamTrack.id) return;
    const kind = this.channel?.kind || this.joiningKind;
    if (!kind || !this.phaseAllows(kind)) return;
    const key = track.sid || track.mediaStreamTrack.id;
    this.detach(key);
    const element = track.attach(); element.muted = this.state.deafened;
    element.dataset.ee2xVoice = "remote"; element.style.display = "none";
    document.body.appendChild(element); this.audio.set(key, { track, element });
    void element.play().catch(() => {
      if (this.room === room && this.audio.get(key)?.element === element) this.playbackStatus(room, false);
    });
  }
  private disconnectMedia() {
    this.cancelMicrophone?.();
    this.syncingMic = undefined; this.playbackBlocked = false;
    if (this.mic) { this.mic.mediaStreamTrack.enabled = false; this.mic.stop(); this.mic = undefined; }
    const room = this.room; this.room = undefined; this.channel = undefined; this.joiningRoom = undefined; this.joiningKind = undefined;
    if (room) { room.removeAllListeners(); void room.disconnect().catch(() => {}); }
    for (const key of this.audio.keys()) this.detach(key);
    this.update({ connected: false, transmitting: false, channel: "", speakers: [] });
  }
  private async acquireMicrophone() {
    let cancelled = false;
    let cancel!: () => void;
    const cancellation = new Promise<undefined>(resolve => { cancel = () => { cancelled = true; resolve(undefined); }; });
    this.cancelMicrophone = cancel;
    const capture = createLocalAudioTrack(CAPTURE).then(mic => {
      if (cancelled) { mic.stop(); return undefined; }
      return mic;
    });
    try { return await Promise.race([capture, cancellation]); }
    finally { if (this.cancelMicrophone === cancel) this.cancelMicrophone = undefined; }
  }
  async refresh() {
    if (!this.state.enabled || !this.membership || this.refreshGeneration === this.generation) return;
    this.refreshing = true;
    const generation = this.generation;
    this.refreshGeneration = generation;
    const membership = this.membership;
    let sessionRoom: Room | undefined;
    try {
      const channel = await this.transport.authorize(false, membership);
      if (generation !== this.generation) return;
      if (!this.validGrant(channel, membership)) throw new Error("房间授权不匹配，已阻止语音连接");
      this.authorizedAt = Date.now();
      if (!this.phaseAllows(channel.kind)) { this.disconnectMedia(); this.update({ status: "房间授权无效，请重新加入" }); return; }
      if (this.channel?.room !== channel.room || !this.room) {
        this.disconnectMedia();
        this.joiningRoom = channel.room;
        this.joiningKind = channel.kind;
        const room = new Room({ audioCaptureDefaults: CAPTURE,
          publishDefaults: { audioPreset: { maxBitrate: 24000 }, dtx: true, red: true, forceStereo: false,
            stopMicTrackOnMute: false }, disconnectOnPageLeave: true });
        this.room = room; sessionRoom = room;
        room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => this.attach(room, track, participant));
        room.on(RoomEvent.TrackUnsubscribed, track => {
          const key = track.sid || track.mediaStreamTrack.id;
          if (this.audio.get(key)?.track === track) this.detach(key);
        });
        room.on(RoomEvent.AudioPlaybackStatusChanged, playing => this.playbackStatus(room, playing));
        room.on(RoomEvent.ActiveSpeakersChanged, speakers => {
          if (this.room === room) this.update({ speakers: speakers.filter(p => !p.isLocal && p.identity !== room.localParticipant.identity).map(p => p.name || p.identity) });
        });
        // 自动重连期间断开发送；重新取得服务器授权后再建立会话。
        room.on(RoomEvent.Reconnecting, () => { if (this.room === room) { this.disconnectMedia(); this.update({ status: "语音断开，正在重新确认房间" }); } });
        room.on(RoomEvent.Disconnected, () => { if (this.room === room) this.disconnectMedia(); });
        await room.connect(channel.url, channel.token, { autoSubscribe: true, peerConnectionTimeout: 20000 });
        if (generation !== this.generation || this.room !== room || !this.phaseAllows(channel.kind)) { await room.disconnect(); return; }
        this.channel = channel;
        await this.resumeAudio();
      }
      const room = this.room;
      if (!room || generation !== this.generation) return;
      sessionRoom = room;
      if (this.state.mode === "listen" && this.mic) {
        const mic = this.mic; this.mic = undefined;
        mic.mediaStreamTrack.enabled = false; mic.stop();
        await room.localParticipant.unpublishTrack(mic);
      } else if (this.state.mode !== "listen" && !this.mic) {
        this.update({ status: "等待麦克风响应，可切换收听" });
        const mic = await this.acquireMicrophone();
        if (mic) {
          mic.mediaStreamTrack.enabled = false;
          try { await mic.mute(); } catch (error) { mic.stop(); throw error; }
          if (generation !== this.generation || this.room !== room || this.listening()) { mic.stop(); return; }
          this.mic = mic;
          mic.mediaStreamTrack.onended = () => { if (this.mic !== mic) return; this.disconnectMedia(); this.update({ error: "麦克风已断开，正在重新连接系统默认设备" }); };
          await room.localParticipant.publishTrack(mic, { source: Track.Source.Microphone });
        }
      }
      if (generation !== this.generation || this.room !== room) return;
      this.update({ connected: true, channel: channel.label, status: this.state.mode === "ptt" ? "按住 T 说话" : this.state.mode === "open" ? "实时通话" : "仅收听", error: this.playbackBlocked ? PLAYBACK_ERROR : "" });
      this.gate();
    } catch (error) {
      if (generation !== this.generation || sessionRoom && this.room !== sessionRoom) return;
      this.disconnectMedia();
      this.update({ status: "等待语音连接", error: error instanceof Error ? error.message : String(error) });
    } finally { if (this.refreshGeneration === generation) { this.refreshing = false; this.refreshGeneration = -1; this.joiningRoom = undefined; this.joiningKind = undefined; } }
  }
}
