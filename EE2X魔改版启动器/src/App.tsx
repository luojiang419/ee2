import { EditionBadge, EditionCards } from "./EditionCards";
import SettlementVision from "./components/SettlementVision";
import { openMatchmaking } from "./lib/tauri";
import { installerBytes } from "./lib/tauri";
import { rates, trafficSample, trafficLabels, type Pair, type Sample } from "./lib/traffic";
import { useVoice, VoiceSettings } from "./voice/useVoice";
import { VoiceLobby } from "./voice/VoiceLobby";
import { ArrowLeftRight, Headset, Settings } from "lucide-react";
import { HotkeySettings, type HotkeySettingsHandle, type HotkeySaveState } from "./hotkeys/HotkeySettings";
import { AudioSettings, type AudioSettingsHandle, type AudioSaveState } from "./audio/AudioSettings";
import type {ModelMedia} from "./model-library/ModelExperience";
import {GameBackgroundSettings} from './components/GameBackgroundSettings';
import {PluginSettings} from './components/PluginSettings';
import { LobbyRooms } from "./components/LobbyRooms";
import { LobbyRoomDetails } from "./components/LobbyRoomDetails";
import { stabilizeLiveSessions } from "./lib/live-session-order";
import { singleFlight } from "./lib/single-flight";
import { liveMatchLayout } from "./lib/live-match-layout";
import { BattlePlayerName } from "./components/BattlePlayerName";
import { PlayerAvatar } from "./components/PlayerAvatar";
import { getAvatarUrl } from "./lib/avatar";
import PlayerProfile from "./components/player-profile/PlayerProfile";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { type CSSProperties, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import {
  authLogin,
  authLogout,
  authRegister,
  authSetAutoLogin,
  authStartup,
  bootstrapState,
  changePassword,
  checkLauncherInstallerUpdate,
  checkUpdates,
  downloadLauncherInstallerUpdate,
  ensureNetwork,
  fetchBattleReports,
  fetchIdentityHistory,
  fetchOnlinePlayers,
  fetchPlayerArchive,
  getAutostartEnabled,
  getLauncherInstallerUpdateState,
  getProfile,
  installLauncherInstallerUpdate,
  importGameUpdateSource,
  isTauriRuntime,
  isIsolatedEnvironment,
  loadGameDisplaySettings,
  listenUpdateStatus,
  networkStatus,
  openConfigDirectory,
  openRankings,
  openLiveLobby,
  openRecordingEditor,
  pickBackgroundMedia,
  pickGameDirectoryDialog,
  pickRecordingDirectoryDialog,
  reportOnline,
  recordingContent,
  recordingStatus,
  resolveRecordingVideoSource,
  resolveBackgroundSource,
  runUpdate,
  saveConfig,
  saveGameDisplaySettings,
  saveRecordingConfig,
  setAutostartEnabled as saveAutostartEnabled,
  selectEdition,
  setGameDirectory,
  startGame,
  stopNetwork,
  updateAvatar
} from "./lib/tauri";
import type { GameDisplaySettings } from "./lib/tauri";
import type {
  AppConfig,
  Edition,
  BattleReportPayload,
  BootstrapState,
  IdentityHistory,
  CloseAction,
  LauncherInstallerUpdateState,
  NetworkSnapshot,
  OnlinePlayer,
  PageId,
  RecordingContentItem,
  RecordingDisplay,
  RecordingStatus,
  RegisterPayload,
  UpdateCheckResult,
  UpdateRunResult,
  UpdateStatusEvent,
  UserProfile,
  UserSession,
  StartupAuthResult
} from "./lib/types";

const MODEL_EXPERIENCE_ENABLED = true; // 主项目统一包含背景库和武备库。
const ModelExperience = MODEL_EXPERIENCE_ENABLED ? lazy(()=>import("./model-library/ModelExperience")) : null;

const RESOLUTION_OPTIONS = [
  "960x540",
  "1024x768",
  "1280x720",
  "1280x800",
  "1366x768",
  "1600x900",
  "1920x1080"
];
const GAME_RESOLUTION_GROUPS = [
  "自动检测（推荐）", "4096×2304", "3840×2160", "3200×1800", "2560×1440",
  "2048×1152", "1920×1080 / 1600×900 / 1360×768 / 1280×720",
  "3840×2400", "2880×1800", "2560×1600", "2304×1440", "2048×1280",
  "1920×1200 / 1680×1050 / 1440×900 / 1280×800 / 1152×720",
  "3200×2400", "2560×1920", "2048×1536", "1856×1392",
  "1600×1200 / 1440×1080 / 1400×1050",
  "1280×1024 / 1280×960 / 1152×864 / 1024×768 / 800×600",
  "2560×1700 / 2160×1440 / 1440×960 / 1280×854 / 1152×768",
  "2560×2048 / 1800×1440 / 1600×1024 / 1600×768 / 1280×768",
  "1920×1080 / 1280×1024 / 1600×900 / 1366×768 / 1024×768 / 800×600（通用）"
];
const RECORDING_CAPTURE_METHOD_OPTIONS = ["Auto", "DXGI", "WGC"] as const;
const RECORDING_PLAYBACK_RATE_OPTIONS = [1, 1.5, 2, 2.5, 3] as const;

// 更新服务器异常时可临时开启；正常发布必须保持关闭以执行启动时强制更新。
// 独立界面适配副本跳过强制更新；正式启动器保持原有规则。
const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = !isTauriRuntime;

const APP_DESIGN_WIDTH = 1600;
const APP_DESIGN_HEIGHT = 960;
type OnboardingStep = "pickGameDir" | "auth" | null;
type FirstRunWizardStep = "pickDir" | "update" | "auth" | null;
type AuthMode = "login" | "register";
type StartupUpdateState = "checking" | "updating" | "error" | null;
type HomePanelTab = "players" | "battle" | "lobby";
type SettingsTab = "gameBackground" | "hotkeys" | "recording" | "basic" | "display" | "audio" | "live" | "plugins" | "settlement";

const SETTINGS_DESCRIPTIONS: Record<SettingsTab, string> = {
  settlement: "管理截图识别和战报结算",
  basic: "管理游戏目录、启动方式与联机偏好",
  display: "调整游戏显示、背景类型与模型预览",
  gameBackground: "更换游戏内启动画面和主菜单循环背景，支持视频裁剪与恢复原版",
  audio: "调整游戏声音，添加自己的音乐并自动整理为兼容格式",
  hotkeys: "按游戏分类搜索与改键，保存时同步配置和快捷键文档",
  plugins: "管理可选插件，插件设置会自动保存",
  recording: "配置录像目录、录制快捷键与录像方式",
  live: "管理战况直播与沙盘显示"
};

const emptyNetwork: NetworkSnapshot = {
  connected: false,
  status: "未连接",
  mode: "TUN",
  virtualIp: "",
  adapterName: "",
  txTotalBytes: null,
  rxTotalBytes: null,
  txFallbackBps: null,
  rxFallbackBps: null
};

function formatBytesPerSec(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(2)} MiB/s`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB/s`;
  }
  return `${Math.round(bytes)} B/s`;
}

function formatDurationFrom(startIso: string, now: number) {
  const start = Date.parse(startIso);
  if (Number.isNaN(start)) {
    return "--:--:--";
  }
  const total = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(total / 3600)
    .toString()
    .padStart(2, "0");
  const minutes = Math.floor((total % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(total % 60)
    .toString()
    .padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

function formatBytes(bytes: number | null) {
  if (bytes == null || bytes <= 0) {
    return "-";
  }
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

function formatRecordingDuration(value: string) {
  if (!value) {
    return "--:--";
  }
  const match = value.match(/(?:(\d+)\.)?(\d{1,2}):(\d{2}):(\d{2})/);
  if (!match) {
    return value;
  }
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2]) + days * 24;
  const minutes = match[3];
  const seconds = match[4];
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

function formatRecordingDate(value: string) {
  if (!value) {
    return "-";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function formatRecordingType(type: string) {
  if (type === "Highlight") {
    return "高光";
  }
  if (type === "Clip") {
    return "片段";
  }
  if (type === "Buffer") {
    return "回放缓存";
  }
  if (type === "Session") {
    return "整局";
  }
  return type || "录像";
}

function formatHotkey(keys: number[]) {
  if (!keys.length) {
    return "F9";
  }
  const names: Record<number, string> = {
    16: "Shift",
    17: "Ctrl",
    18: "Alt",
    91: "Win",
    93: "Win",
    120: "F9",
    121: "F10",
    122: "F11",
    123: "F12"
  };
  return keys
    .map((key) => {
      if (names[key]) {
        return names[key];
      }
      if (key >= 112 && key <= 123) {
        return `F${key - 111}`;
      }
      if ((key >= 65 && key <= 90) || (key >= 48 && key <= 57)) {
        return String.fromCharCode(key);
      }
      return `Key${key}`;
    })
    .join(" + ");
}

function hotkeyFromKeyboardEvent(event: KeyboardEvent) {
  const keyCode = event.keyCode || event.which;
  const modifiers: number[] = [];
  if (event.ctrlKey && keyCode !== 17) {
    modifiers.push(17);
  }
  if (event.shiftKey && keyCode !== 16) {
    modifiers.push(16);
  }
  if (event.altKey && keyCode !== 18) {
    modifiers.push(18);
  }
  if (event.metaKey && keyCode !== 91 && keyCode !== 93) {
    modifiers.push(91);
  }
  const isModifierOnly = [16, 17, 18, 91, 93].includes(keyCode);
  return isModifierOnly ? [keyCode] : [...modifiers, keyCode];
}

function formatRecordingDisplayLabel(display: RecordingDisplay) {
  const badges = [
    display.isPrimary ? "主显示器" : "",
    display.isHdr ? "HDR" : ""
  ].filter(Boolean);
  return badges.length > 0
    ? `${display.deviceName}（${badges.join(" / ")}）`
    : display.deviceName;
}

function formatUpdateDate(value: string) {
  if (!value) {
    return "-";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatBattleReportDate(value: number | string) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }
  const raw =
    typeof value === "number"
      ? value
      : /^\d+$/.test(String(value).trim())
        ? Number(value)
        : value;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function formatBattleReportDuration(value: number | string) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const totalSeconds = Math.max(0, Math.floor(value));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60)
      .toString()
      .padStart(2, "0");
    const seconds = Math.floor(totalSeconds % 60)
      .toString()
      .padStart(2, "0");
    return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
  }
  const normalized = String(value ?? "").trim();
  return normalized || "-";
}

function resolveBattleReportSortTime(value: number | string) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const normalized = String(value ?? "").trim();
  if (!normalized) {
    return 0;
  }
  if (/^\d+$/.test(normalized)) {
    return Number(normalized);
  }
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function sortOnlinePlayers(players: OnlinePlayer[], currentUsername = "") {
  return [...players].sort((a, b) => {
    void currentUsername;
    const statusPriority = { "大厅": 0, "房间内": 1, "在线": 2, "游戏中": 3, "人机局": 3, "状态待确认": 4 } as const;
    const statusOrder = (statusPriority[a.launcherStatus] ?? 4) - (statusPriority[b.launcherStatus] ?? 4);
    return statusOrder || a.username.localeCompare(b.username, "zh-CN");
  });
}

function createLauncherInstallerUpdateState(): LauncherInstallerUpdateState {
  return {
    status: "idle",
    currentVersion: "",
    availableVersion: "",
    notes: "",
    pubDate: "",
    progress: 0,
    downloadedBytes: 0,
    totalBytes: null,
    message: "尚未检查启动器安装包更新。",
    errorMessage: ""
  };
}

function resolveLauncherInstallerStatusLabel(update: LauncherInstallerUpdateState) {
  switch (update.status) {
    case "checking":
      return "检查中";
    case "downloading":
      return `下载中 ${Math.round(update.progress)}%`;
    case "ready":
      return "已下载待安装";
    case "installing":
      return "安装中";
    case "done":
      return "安装完成";
    case "error":
      return "更新失败";
    default:
      return update.availableVersion ? "待处理" : "已是最新";
  }
}

function playerEdition(player: OnlinePlayer) {
  if (player.gameEdition === "mod" || player.gameEdition === "yuanhang") return player.gameEdition;
  // 兼容只返回游戏版本文本的旧服务。
  const value = player.gameVersion?.trim() || "";
  if (/^(?:魔改版|远航魔改版|v?2\.\d+\.\d+$)/.test(value)) return "mod";
  if (/^(?:远航版|v?8\.\d+\.\d+$)/.test(value)) return "yuanhang";
  return null;
}

function PlayerEdition({ player, local }: { player: OnlinePlayer; local?: Edition | "" }) {
  const edition = local || playerEdition(player);
  return <span className="players-edition">
    {edition ? <span className={"edition-tag " + edition}>{edition === "mod" ? "魔改" : "远航"}</span> : "未上报"}
  </span>;
}

function computeWinRate(player: OnlinePlayer) {
  const total = player.wins + player.losses;
  if (total <= 0) {
    return "0%";
  }
  return `${Math.round((player.wins / total) * 100)}%`;
}

function formatProfileDate(value: string | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

export default function App() {
  const [modelMedia,setModelMedia]=useState<ModelMedia|null>(null);
  const [modelDockHost,setModelDockHost]=useState<HTMLDivElement|null>(null);
  const [modelControlsHost,setModelControlsHost]=useState<HTMLDivElement|null>(null);
  const [modelSettingsHost,setModelSettingsHost]=useState<HTMLDivElement|null>(null);
  const [modelSettingsPreviewHost,setModelSettingsPreviewHost]=useState<HTMLDivElement|null>(null);
  const [activePage, setActivePage] = useState<PageId>("home");
  const [boot, setBoot] = useState<BootstrapState | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [session, setSession] = useState<UserSession | null>(null);
  const voice = useVoice(session?.userId);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [identityHistory, setIdentityHistory] = useState<IdentityHistory | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [players, setPlayers] = useState<OnlinePlayer[]>([]);
  const [homePanelTab, setHomePanelTab] = useState<HomePanelTab>("players");
  const [editionChoice, setEditionChoice] = useState<Edition>("mod");
  const [editionOpen, setEditionOpen] = useState(false);
  const [editionError, setEditionError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [voiceLobbyOpen, setVoiceLobbyOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("basic");
  const [isolatedRun, setIsolatedRun] = useState(false);
  useEffect(() => {
    let active = true;
    void isIsolatedEnvironment().then(value => { if (active) setIsolatedRun(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const hotkeySettingsRef = useRef<HotkeySettingsHandle>(null);
  const audioSettingsRef = useRef<AudioSettingsHandle>(null);
  const [audioSaveState, setAudioSaveState] = useState<AudioSaveState>({ ready: false, pending: false, busy: false });
  const [hotkeySaveState, setHotkeySaveState] = useState<HotkeySaveState>({ ready: false, pending: false, busy: false });
  const [gameDisplaySettings, setGameDisplaySettings] = useState<GameDisplaySettings | null>(null);
  const [gameDisplayLoading, setGameDisplayLoading] = useState(false);

  useEffect(() => {
    if (activePage === "settings") setSettingsTab("basic");
  }, [activePage]);
  const [battleReportState, setBattleReportState] = useState<BattleReportPayload>({
    matches: [],
    tierChanges: [],
    reports: [],
    liveSessions: []
  });
  const [battleReportsLoading, setBattleReportsLoading] = useState(false);
  const [battleReportError, setBattleReportError] = useState("");
  const battleReportReadRef = useRef(singleFlight(fetchBattleReports));
  const [visibleBattleReportCount, setVisibleBattleReportCount] = useState(10);
  const [recordingStatusState, setRecordingStatusState] = useState<RecordingStatus | null>(null);
  const [recordingItems, setRecordingItems] = useState<RecordingContentItem[]>([]);
  const [recordingLoading, setRecordingLoading] = useState(false);
  const [recordingHotkeyCapturing, setRecordingHotkeyCapturing] = useState(false);
  const [selectedRecording, setSelectedRecording] = useState<RecordingContentItem | null>(null);
  const [recordingPlaybackRate, setRecordingPlaybackRate] = useState<number>(1);
  const [network, setNetwork] = useState<NetworkSnapshot>(emptyNetwork);
  const [txSpeed, setTxSpeed] = useState(0);
  const [rxSpeed, setRxSpeed] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateEvents, setUpdateEvents] = useState<UpdateStatusEvent[]>([]);
  const [updateRunning, setUpdateRunning] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const updateCheckCountRef = useRef(0);
  const [updateResult, setUpdateResult] = useState<UpdateRunResult | null>(null);
  const [updateProgressModalOpen, setUpdateProgressModalOpen] = useState(false);
  const [updateLogModalOpen, setUpdateLogModalOpen] = useState(false);
  const [launcherInstallerUpdate, setLauncherInstallerUpdate] =
    useState<LauncherInstallerUpdateState>(createLauncherInstallerUpdateState);
  const [launcherInstallerBusy, setLauncherInstallerBusy] = useState(false);
  const [launcherInstallerForceMode, setLauncherInstallerForceMode] = useState(false);
  const [launcherInstallerPromptDeferred, setLauncherInstallerPromptDeferred] = useState(false);
  const [firstRunWizardStep, setFirstRunWizardStep] = useState<FirstRunWizardStep>(null);
  const [startupUpdateState, setStartupUpdateState] = useState<StartupUpdateState>(null);
  const [startupUpdateError, setStartupUpdateError] = useState("");
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authMessage, setAuthMessage] = useState("");
  const [rememberedAccount, setRememberedAccount] = useState<Pick<StartupAuthResult, "username" | "avatar" | "autoLogin"> | null>(null);
  const [startupAuthBusy, setStartupAuthBusy] = useState(true);
  const [loginNotice, setLoginNotice] = useState("");
  const [rememberPassword, setRememberPassword] = useState(true);
  const [autoLoginOnStart, setAutoLoginOnStart] = useState(false);
  const [savedPreferenceBusy, setSavedPreferenceBusy] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartInitialEnabled, setAutostartInitialEnabled] = useState<boolean | null>(null);
  const [autostartReady, setAutostartReady] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileActionBusy, setProfileActionBusy] = useState(false);
  const [profileActionMessage, setProfileActionMessage] = useState("");
  const [profileActionError, setProfileActionError] = useState("");
  const [profileAvatarPreview, setProfileAvatarPreview] = useState("");
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [showProfilePasswords, setShowProfilePasswords] = useState(false);
  const [busyMessage, setBusyMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [loginForm, setLoginForm] = useState({ username: "", password: "" });
  const [registerForm, setRegisterForm] = useState({ username: "", password: "", avatar: "" });
  const [uiScale, setUiScale] = useState(() => {
    if (typeof window === "undefined") {
      return 1;
    }
    return Math.min(
      window.innerWidth / APP_DESIGN_WIDTH,
      window.innerHeight / APP_DESIGN_HEIGHT
    );
  });

  const startupUpdateCheckedRef = useRef(false);
  const authRequestInFlightRef = useRef(false);
  const lastUpdateErrorRef = useRef("");
  const launcherInstallerBootstrapStartedRef = useRef(false);
  const launcherInstallerAutoInstallRequestedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const speedRef = useRef<Sample>();
  const updateBytes = useRef(0);
  const [speedRows, setSpeedRows] = useState<Pair[]>([]);
  const networkPollInFlightRef = useRef(false);
  const reportRef = useRef(0);
  const lastMinimizedRef = useRef(false);
  const registerAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const profileAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const recordingPlayerRef = useRef<HTMLDivElement | null>(null);
  const recordingVideoRef = useRef<HTMLVideoElement | null>(null);
  const recordingFullscreenRef = useRef(false);

  const boardPlayers = useMemo(() => {
    return sortOnlinePlayers(players, session?.username);
  }, [players, session?.username]);
  const sortedBattleMatches = useMemo(
    () =>
      [...battleReportState.matches]
        .sort((a, b) => resolveBattleReportSortTime(b.date) - resolveBattleReportSortTime(a.date)),
    [battleReportState.matches]
  );
  const homeBattleMatches = useMemo(
    () => sortedBattleMatches.slice(0, visibleBattleReportCount),
    [sortedBattleMatches, visibleBattleReportCount]
  );
  const homeBattleAnnouncements = useMemo(
    () =>
      [...battleReportState.reports]
        .sort(
          (a, b) =>
            resolveBattleReportSortTime(b.createdAt) - resolveBattleReportSortTime(a.createdAt)
        )
        .slice(0, 2),
    [battleReportState.reports]
  );
  const homeRecordingItems = useMemo(() => recordingItems.slice(0, 8), [recordingItems]);
  const sessionItems = useMemo(
    () => recordingItems.filter((item) => item.type === "Session").slice(0, 6),
    [recordingItems]
  );
  function resolveOnboardingStep(nextBoot: BootstrapState | null, nextSession: UserSession | null): OnboardingStep {
    if (!nextBoot) {
      return null;
    }
    // gamePath.valid 为 false 时，额外检查 config 中是否已有 gameDir，
    // 防止因路径格式差异（如尾斜杠）导致的假阴性重复弹出选目录
    if (!nextBoot.gamePath.valid && !nextBoot.config.gameDir) {
      return "pickGameDir";
    }
    if (!nextSession) {
      return "auth";
    }
    return null;
  }

  function resolveFirstRunWizardStep(
    nextBoot: BootstrapState | null,
    nextSession: UserSession | null
  ): FirstRunWizardStep {
    if (!nextBoot) {
      return null;
    }
    if (nextBoot.bundled && (!nextBoot.config.edition || !nextBoot.gamePath.valid)) return "pickDir";
    if (nextBoot.config.setupPendingAuth && !nextSession) {
      return "auth";
    }
    if (nextBoot.config.setupCompleted) {
      return null;
    }
    if (!nextBoot.gamePath.valid) {
      return "pickDir";
    }
    return "update";
  }

  function hasPendingGameUpdate(info: UpdateCheckResult | null) {
    return Boolean(info && info.hasGameUpdate);
  }

  function resolveAuthTabClass(mode: AuthMode, current: AuthMode) {
    return current === mode ? "auth-tab auth-tab-active" : "auth-tab auth-tab-inactive";
  }

  function parsePreferredResolution(value: string) {
    const [widthText, heightText] = value.split("x");
    const width = Number(widthText);
    const height = Number(heightText);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return null;
    }
    return { width, height };
  }

  async function applyPreferredResolutionToWindow(value: string) {
    if (!isTauriRuntime) {
      return;
    }
    const parsed = parsePreferredResolution(value);
    if (!parsed) {
      return;
    }
    const currentWindow = getCurrentWindow();
    await currentWindow.setSize(new LogicalSize(parsed.width, parsed.height));
    await currentWindow.center();
  }

  function resetRegisterForm() {
    setRegisterForm({ username: "", password: "", avatar: "" });
    if (registerAvatarInputRef.current) {
      registerAvatarInputRef.current.value = "";
    }
  }

  async function fileToDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(reader.error ?? new Error("读取头像失败"));
      reader.readAsDataURL(file);
    });
  }

  async function refreshBootstrap() {
    const payload = await bootstrapState();
    const nextFirstRunWizardStep = resolveFirstRunWizardStep(payload, payload.user);
    const nextOnboardingStep =
      nextFirstRunWizardStep === null
        ? resolveOnboardingStep(payload, payload.user)
        : null;
    setBoot(payload);
    setConfig(payload.config);
    setSession(payload.user);
    setFirstRunWizardStep(nextFirstRunWizardStep);
    if (nextOnboardingStep === "auth") {
      setAuthMode("login");
    }
    setOnboardingStep(nextOnboardingStep);
    return payload;
  }

  // 登录信息可能保留旧头像；首页直接从与详情页相同的档案同步。
  useEffect(() => {
    if (!session || session.userId <= 0) return;
    let active = true;
    const { userId, token, avatar: previousAvatar } = session;
    void fetchPlayerArchive().then((payload) => {
      const archive = payload as { user?: { id?: number; avatar?: unknown } };
      if (!active || archive.user?.id !== userId || typeof archive.user.avatar !== "string") return;
      const avatar = archive.user.avatar;
      setSession((current) => current && current.userId === userId && current.token === token
        && current.avatar === previousAvatar && current.avatar !== avatar
        ? { ...current, avatar } : current);
    }).catch((error) => console.warn("同步档案头像失败", error));
    return () => { active = false; };
  }, [session?.userId, session?.token]);

  async function refreshProfile() {
    setProfileLoading(true);
    try {
      const [nextProfile, nextIdentityHistory] = await Promise.all([
        getProfile(),
        fetchIdentityHistory().catch(() => null)
      ]);
      setProfile(nextProfile);
      setIdentityHistory(nextIdentityHistory);
      return nextProfile;
    } catch (error) {
      throw error;
    } finally {
      setProfileLoading(false);
    }
  }

  function isAuthInvalidError(error: unknown) {
    return String(error).startsWith("AUTH_INVALID:");
  }

  async function clearInvalidSession() {
    try {
      await authLogout();
    } catch {
      // ignore remote/logout transport failure; local session still needs clearing
    }
    setErrorMessage("登录状态已失效，请重新登录。");
    setProfile(null);
    setIdentityHistory(null);
    setSession(null);
    setProfileOpen(false);
    setNetwork(emptyNetwork);
    setTxSpeed(0);
    setRxSpeed(0);
    setAuthMode("login");
    await refreshBootstrap();
  }

  const playersLoadingRef = useRef(false);

  async function refreshPlayers() {
    if (playersLoadingRef.current) return;
    playersLoadingRef.current = true;
    try {
      const nextPlayers = await fetchOnlinePlayers();
      setPlayers(nextPlayers);
    } catch (error) {
      console.error("fetch_online_players failed", error);
    } finally {
      playersLoadingRef.current = false;
    }
  }

  async function refreshBattleReports(showBusy = false) {
    if (showBusy) {
      setBattleReportsLoading(true);
    }
    try {
      const payload = await battleReportReadRef.current();
      setBattleReportState(previous => ({ ...payload, liveSessions: stabilizeLiveSessions(previous.liveSessions, payload.liveSessions) }));
      setBattleReportError("");
      return payload;
    } catch (error) {
      console.error("fetch_battle_reports failed", error);
      setBattleReportError(`战报同步暂时失败，将自动重试。${String(error)}`);
      return null;
    } finally {
      if (showBusy) {
        setBattleReportsLoading(false);
      }
    }
  }

  async function refreshRecordingStatus() {
    try {
      const status = await recordingStatus();
      setRecordingStatusState(status);
      return status;
    } catch (error) {
      console.error("recording_status failed", error);
      setRecordingStatusState({
        ok: false,
        ready: false,
        message: String(error)
      });
      return null;
    }
  }

  async function refreshRecordingContent(showBusy = false) {
    if (showBusy) {
      setRecordingLoading(true);
    }
    try {
      const [status, payload] = await Promise.all([
        recordingStatus(),
        recordingContent()
      ]);
      setRecordingStatusState(status);
      setRecordingItems(payload.content ?? []);
      return payload;
    } catch (error) {
      console.error("recording_content failed", error);
      setErrorMessage(String(error));
      return null;
    } finally {
      if (showBusy) {
        setRecordingLoading(false);
      }
    }
  }

  async function persistRecordingConfig(nextConfig: AppConfig) {
    return saveRecordingConfig(
      nextConfig.recordingSaveDir,
      nextConfig.recordingAutoRecord,
      nextConfig.recordingHotkeyKeys,
      nextConfig.recordingGameProcessOnly,
      nextConfig.recordingSelectedDisplay,
      nextConfig.recordingDisplayCaptureMethod
    );
  }

  async function handleToggleAutoRecord(enabled: boolean) {
    if (!config) {
      return;
    }
    if (enabled && !config.recordingSaveDir.trim()) {
      setErrorMessage("请先选择游戏录像保存地址。");
      setActivePage("settings");
      return;
    }
    const nextConfig = {
      ...config,
      recordingAutoRecord: enabled
    };
    setConfig(nextConfig);
    try {
      const saved = await persistRecordingConfig(nextConfig);
      setConfig(saved);
      setBoot((current) => (current ? { ...current, config: saved } : current));
      await refreshRecordingStatus();
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  async function refreshUpdateInfo(force: boolean) {
    updateCheckCountRef.current += 1;
    setUpdateChecking(true);
    try {
      const info = await checkUpdates(force);
      lastUpdateErrorRef.current = "";
      setUpdateInfo(info);
      return info;
    } catch (error) {
      const detail = String(error);
      lastUpdateErrorRef.current = detail;
      setErrorMessage(detail);
      console.error("check_updates failed", error);
      return null;
    } finally {
      updateCheckCountRef.current -= 1;
      if (updateCheckCountRef.current === 0) setUpdateChecking(false);
    }
  }

  function hasLauncherInstallerPending(update: LauncherInstallerUpdateState) {
    return Boolean(
      update.availableVersion &&
      (!update.currentVersion || update.availableVersion !== update.currentVersion)
    );
  }

  async function runLauncherInstallerTask(task: Promise<LauncherInstallerUpdateState>) {
    const pollTimer = window.setInterval(() => {
      void getLauncherInstallerUpdateState()
        .then((snapshot) => setLauncherInstallerUpdate(snapshot))
        .catch(() => {
          // ignore transient polling failures while task is still running
        });
    }, 150);

    try {
      const result = await task;
      setLauncherInstallerUpdate(result);
      return result;
    } finally {
      window.clearInterval(pollTimer);
      try {
        setLauncherInstallerUpdate(await getLauncherInstallerUpdateState());
      } catch {
        // ignore final snapshot failure; task result already captured
      }
    }
  }

  async function startLauncherInstallerBackgroundFlow() {
    if (launcherInstallerBusy) {
      return null;
    }

    setLauncherInstallerBusy(true);
    setLauncherInstallerPromptDeferred(false);
    try {
      const checked = await runLauncherInstallerTask(checkLauncherInstallerUpdate());
      if (!hasLauncherInstallerPending(checked)) {
        return checked;
      }
      return await runLauncherInstallerTask(downloadLauncherInstallerUpdate());
    } catch (error) {
      setLauncherInstallerUpdate((current) => ({
        ...current,
        status: "error",
        message: "启动器安装包更新流程失败。",
        errorMessage: String(error)
      }));
      return null;
    } finally {
      setLauncherInstallerBusy(false);
    }
  }

  async function handleCheckLauncherInstaller() {
    await startLauncherInstallerBackgroundFlow();
  }

  async function handleInstallLauncherInstaller() {
    if (launcherInstallerBusy) {
      return;
    }

    setLauncherInstallerBusy(true);
    setLauncherInstallerPromptDeferred(false);
    try {
      const result = await runLauncherInstallerTask(installLauncherInstallerUpdate());
      setLauncherInstallerUpdate(result);
      if (result.status === "done") {
        setLauncherInstallerForceMode(false);
      }
    } catch (error) {
      setLauncherInstallerUpdate((current) => ({
        ...current,
        status: "error",
        message: "启动器安装包安装失败。",
        errorMessage: String(error)
      }));
      setLauncherInstallerForceMode(true);
    } finally {
      setLauncherInstallerBusy(false);
    }
  }

  async function enforceLauncherInstallerUpdate() {
    if (TEMPORARY_SKIP_FORCED_STARTUP_UPDATES) {
      launcherInstallerBootstrapStartedRef.current = true;
      setLauncherInstallerForceMode(false);
      return true;
    }

    setLauncherInstallerForceMode(true);
    launcherInstallerBootstrapStartedRef.current = true;
    const result = await startLauncherInstallerBackgroundFlow();
    if (!result) {
      return false;
    }
    if (result.status === "error") {
      setLauncherInstallerForceMode(true);
      return false;
    }
    if (hasLauncherInstallerPending(result)) {
      setLauncherInstallerForceMode(true);
      return false;
    }
    setLauncherInstallerForceMode(false);
    return true;
  }

  async function saveSetupFlags(
    setupCompleted: boolean,
    setupPendingAuth: boolean,
    baseConfig?: AppConfig | null
  ) {
    const sourceConfig = baseConfig ?? boot?.config ?? config;
    if (!sourceConfig) {
      return null;
    }
    const saved = await saveConfig({
      ...sourceConfig,
      setupCompleted,
      setupPendingAuth
    });
    setConfig(saved);
    setBoot((current) => (current ? { ...current, config: saved } : current));
    return saved;
  }

  async function pollNetwork() {
    if (networkPollInFlightRef.current) return;
    networkPollInFlightRef.current = true;
    try {
      const snapshot = await networkStatus();
      setNetwork(snapshot);
      const current = trafficSample(snapshot, voice.client.mediaBytes(), updateBytes.current + installerBytes, performance.now());
      const rows = rates(speedRef.current, current);
      speedRef.current = current;
      setSpeedRows(rows);
      setTxSpeed(rows.reduce((sum, row) => sum + row[0], 0));
      setRxSpeed(rows.reduce((sum, row) => sum + row[1], 0));

      if (snapshot.connected && snapshot.virtualIp && Date.now() - reportRef.current > 10000) {
        reportRef.current = Date.now();
        void reportOnline(snapshot.virtualIp);
      }
    } catch (error) {
      console.error("network_status failed", error);
      speedRef.current = undefined;
      setSpeedRows([]);
      setNetwork(emptyNetwork);
      setTxSpeed(0);
      setRxSpeed(0);
    } finally {
      networkPollInFlightRef.current = false;
    }
  }

  async function handlePickGameDirectory() {
    setErrorMessage("");
    const selected = await pickGameDirectoryDialog();
    if (!selected) {
      return;
    }
    try {
      setBusyMessage("正在校验游戏目录...");
      const next = await setGameDirectory(selected);
      const nextFirstRunWizardStep = resolveFirstRunWizardStep(next, session);
      const nextOnboardingStep =
        nextFirstRunWizardStep === null
          ? resolveOnboardingStep(next, session)
          : null;
      setBoot(next);
      setConfig(next.config);
      setFirstRunWizardStep(nextFirstRunWizardStep);
      if (nextOnboardingStep === "auth") {
        setAuthMode("login");
      }
      setOnboardingStep(nextOnboardingStep);
      if (firstRunWizardStep === "pickDir") {
        await runFirstRunWizardUpdate(next);
      } else if (onboardingStep === "pickGameDir") {
        startupUpdateCheckedRef.current = false;
        await enforceStartupUpdate(next);
      }
    } catch (error) {
      setErrorMessage(String(error));
    } finally {
      setBusyMessage("");
    }
  }

  async function handlePickRecordingDirectory(persist = activePage === "home") {
    setErrorMessage("");
    const selected = await pickRecordingDirectoryDialog();
    if (!selected) {
      return;
    }
    const sourceConfig = config;
    const nextConfig = sourceConfig
      ? {
          ...sourceConfig,
          recordingSaveDir: selected
        }
      : null;
    setConfig((current) =>
      current
        ? {
            ...current,
            recordingSaveDir: selected
          }
        : current
    );
    if (!persist || !nextConfig) {
      return;
    }
    try {
      const saved = await persistRecordingConfig(nextConfig);
      const merged = {
        ...nextConfig,
        recordingSaveDir: saved.recordingSaveDir,
        recordingAutoRecord: saved.recordingAutoRecord,
        recordingHotkeyKeys: saved.recordingHotkeyKeys,
        recordingGameProcessOnly: saved.recordingGameProcessOnly,
        recordingSelectedDisplay: saved.recordingSelectedDisplay,
        recordingDisplayCaptureMethod: saved.recordingDisplayCaptureMethod
      };
      setConfig(merged);
      setBoot((current) => (current ? { ...current, config: merged } : current));
      await refreshRecordingStatus();
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  useEffect(() => {
    if (activePage !== "settings" || settingsTab !== "display") {
      return;
    }
    let cancelled = false;
    setGameDisplayLoading(true);
    setGameDisplaySettings(null);
    void loadGameDisplaySettings()
      .then((settings) => {
        if (!cancelled) setGameDisplaySettings(settings);
      })
      .catch((error) => {
        if (!cancelled) setErrorMessage(String(error));
      })
      .finally(() => {
        if (!cancelled) setGameDisplayLoading(false);
      });
    return () => { cancelled = true; };
  }, [activePage, settingsTab, config?.gameDir]);

  async function handleSaveGameDisplaySettings() {
    if (!gameDisplaySettings) return;
    try {
      setBusyMessage("正在保存游戏显示设置...");
      setGameDisplaySettings(await saveGameDisplaySettings(gameDisplaySettings));
      if (config) {
        const saved = await saveConfig(config);
        setConfig(saved);
        setBoot((current) => current ? { ...current, config: saved } : current);
      }
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(String(error));
    } finally {
      setBusyMessage("");
    }
  }

  async function handleSaveSettings() {
    if (!config) {
      return;
    }
    try {
      setBusyMessage("正在保存设置...");
      const toSave = { ...config };
      if (!toSave.gameDir && boot?.gamePath.gameDir) {
        toSave.gameDir = boot.gamePath.gameDir;
        toSave.gameExePath = boot.gamePath.gameExePath;
      }
      if (toSave.recordingAutoRecord && !toSave.recordingSaveDir.trim()) {
        throw new Error("请先选择游戏录像保存地址，或关闭启动游戏时自动录制。");
      }
      let saved = await saveConfig(toSave);
      saved = await persistRecordingConfig(saved);
      await applyPreferredResolutionToWindow(saved.preferredResolution);
      if (
        autostartReady &&
        autostartInitialEnabled !== null &&
        autostartEnabled !== autostartInitialEnabled
      ) {
        await saveAutostartEnabled(autostartEnabled);
      }
      setConfig(saved);
      setBoot((current) => (current ? { ...current, config: saved } : current));
      setAutostartInitialEnabled(autostartEnabled);
      setErrorMessage("");
      await refreshRecordingStatus();
    } catch (error) {
      setErrorMessage(String(error));
      try {
        const actualAutostart = await getAutostartEnabled();
        setAutostartEnabled(actualAutostart);
        setAutostartInitialEnabled(actualAutostart);
      } catch {
        // ignore autostart refresh failure after save failure
      }
    } finally {
      setBusyMessage("");
    }
  }

  async function handleOpenRecordingEditor() {
    try {
      setBusyMessage("正在打开游戏录像编辑...");
      await openRecordingEditor();
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(String(error));
    } finally {
      setBusyMessage("");
    }
  }

  async function handleWatchLive(roundId?: string | null) {
    try {
      await openLiveLobby(roundId);
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  async function handleRecordingFullscreen() {
    if (!recordingPlayerRef.current) {
      return;
    }
    try {
      await recordingPlayerRef.current.requestFullscreen();
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  function handleRecordingSeek(offsetSeconds: number) {
    const video = recordingVideoRef.current;
    if (!video) {
      return;
    }
    const nextTime = video.currentTime + offsetSeconds;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = Math.max(0, Math.min(video.duration, nextTime));
      return;
    }
    video.currentTime = Math.max(0, nextTime);
  }

  function handleRecordingPlaybackRateChange(rate: number) {
    setRecordingPlaybackRate(rate);
    if (recordingVideoRef.current) {
      recordingVideoRef.current.playbackRate = rate;
    }
  }

  function closeUpdateProgress() {
    setUpdateProgressModalOpen(false);
  }

  function closeUpdateResultAndExit() {
    setUpdateProgressModalOpen(false);
    setUpdateLogModalOpen(false);
    setUpdateResult(null);
    setActivePage("home");
  }

  async function handleLogin() {
    if (authRequestInFlightRef.current) return;
    let loginOk = false;
    try {
      if (!loginForm.username.trim() || !loginForm.password) {
        setAuthMessage("请输入账号和密码。");
        return;
      }
      authRequestInFlightRef.current = true;
      setBusyMessage("正在登录...");
      await authLogin(loginForm.username, loginForm.password, rememberPassword, rememberPassword && autoLoginOnStart);
      if (config?.setupPendingAuth) {
        await saveSetupFlags(true, false, config);
      }
      setLoginForm({ username: "", password: "" });
      setAuthMessage("");
      setRememberedAccount(null);
      setLoginNotice("登录成功，服务器已记录本次启动。");
      const updated = await refreshBootstrap();
      loginOk = true;
      await refreshPlayers();
      await refreshProfile();
      if (updated.config.autoConnect) await ensureNetwork();
    } catch (error) {
      setAuthMessage(String(error));
    } finally {
      if (loginOk) {
        setFirstRunWizardStep(null);
        setOnboardingStep(null);
      }
      setBusyMessage("");
      authRequestInFlightRef.current = false;
    }
  }

  async function handleToggleLiveSandbox(enabled: boolean) {
    if (!config) return;
    try {
      setBusyMessage("正在保存沙盘直播设置...");
      const saved = await saveConfig({ ...config, liveSandboxAutoStart: enabled });
      setConfig(saved);
      setBoot((current) => current ? { ...current, config: saved } : current);
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(String(error));
    } finally {
      setBusyMessage("");
    }
  }

  async function retryAutoLogin() {
    if (authRequestInFlightRef.current) return;
    authRequestInFlightRef.current = true;
    try {
      setBusyMessage("正在重新连接账号服务器...");
      const result = await authStartup(true);
      setLoginForm((current) => ({ ...current, username: result.username }));
      setAuthMessage(result.status === "authenticated" ? "" : result.message);
      setRememberedAccount(result.status === "remembered" ? result : null);
      if (result.status === "authenticated") {
        setLoginNotice("自动登录成功，服务器已记录本次启动。");
        const updated = await refreshBootstrap();
        await refreshPlayers();
        await refreshProfile();
        if (updated.config.autoConnect) await ensureNetwork();
      }
    } catch (error) {
      setAuthMessage(String(error));
    } finally {
      setBusyMessage("");
      authRequestInFlightRef.current = false;
    }
  }

  async function toggleSavedAutoLogin(enabled: boolean) {
    if (!rememberedAccount || savedPreferenceBusy) return;
    setSavedPreferenceBusy(true);
    try {
      await authSetAutoLogin(enabled);
      setRememberedAccount((current) => current ? { ...current, autoLogin: enabled } : null);
      setAuthMessage("");
    } catch (error) {
      setAuthMessage(String(error));
    } finally {
      setSavedPreferenceBusy(false);
    }
  }

  function openAccountPasswordLogin(mode: AuthMode) {
    setLoginForm((current) => ({ ...current, username: rememberedAccount?.username || current.username }));
    setRememberedAccount(null);
    setAuthMode(mode);
    setAuthMessage("");
  }

  async function handlePickRegisterAvatar(file: File | null) {
    if (!file) {
      setRegisterForm((current) => ({ ...current, avatar: "" }));
      return;
    }
    try {
      const avatar = await fileToDataUrl(file);
      setRegisterForm((current) => ({ ...current, avatar }));
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  async function handlePickProfileAvatar(file: File | null) {
    setProfileActionError("");
    setProfileActionMessage("");
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setProfileActionError("请选择 JPG、PNG 或 WebP 图片。");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileActionError("头像文件不能超过 2 MB。");
      return;
    }
    try {
      setProfileAvatarPreview(await fileToDataUrl(file));
    } catch (error) {
      setProfileActionError(String(error));
    }
  }

  async function handleUpdateAvatar() {
    if (!profileAvatarPreview) return;
    setProfileActionBusy(true);
    setProfileActionError("");
    setProfileActionMessage("");
    try {
      const avatar = await updateAvatar(profileAvatarPreview);
      setSession((current) => current ? { ...current, avatar } : current);
      setProfile((current) => current ? { ...current, avatar } : current);
      setProfileAvatarPreview("");
      if (profileAvatarInputRef.current) profileAvatarInputRef.current.value = "";
      setProfileActionMessage("头像已更新。");
    } catch (error) {
      setProfileActionError(String(error));
    } finally {
      setProfileActionBusy(false);
    }
  }

  async function handleChangePassword() {
    setProfileActionError("");
    setProfileActionMessage("");
    if (!passwordForm.current) {
      setProfileActionError("请输入当前密码。");
      return;
    }
    if (passwordForm.next.length < 4) {
      setProfileActionError("新密码长度不能少于 4 位。");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setProfileActionError("两次输入的新密码不一致。");
      return;
    }
    if (passwordForm.current === passwordForm.next) {
      setProfileActionError("新密码不能与当前密码相同。");
      return;
    }
    setProfileActionBusy(true);
    try {
      const message = await changePassword(passwordForm.current, passwordForm.next);
      setPasswordForm({ current: "", next: "", confirm: "" });
      setProfileOpen(false);
      setProfile(null);
      setIdentityHistory(null);
      setSession(null);
      setAuthMode("login");
      setErrorMessage(message);
      await refreshBootstrap();
    } catch (error) {
      setProfileActionError(String(error));
    } finally {
      setProfileActionBusy(false);
    }
  }

  async function handleRegister() {
    if (authRequestInFlightRef.current) return;
    authRequestInFlightRef.current = true;
    setAuthMessage("");
    setErrorMessage("");
    setBusyMessage("正在注册并登录...");
    const payload: RegisterPayload = {
      username: registerForm.username,
      password: registerForm.password,
      avatar: registerForm.avatar
    };
    let newSession: UserSession;
    try {
      newSession = await authRegister(payload);
    } catch (error) {
      setAuthMessage(String(error));
      return;
    } finally {
      authRequestInFlightRef.current = false;
      setBusyMessage("");
    }

    setSession(newSession);
    setBoot((current) => (current ? { ...current, user: newSession } : current));
    setFirstRunWizardStep(null);
    setOnboardingStep(null);
    setRememberedAccount(null);
    resetRegisterForm();
    setLoginNotice("注册成功，已登录启动器。");

    try {
      if (config?.setupPendingAuth) {
        await saveSetupFlags(true, false, config);
      }
      await Promise.all([refreshPlayers(), refreshProfile(), config?.autoConnect && ensureNetwork()]);
    } catch (error) {
      setErrorMessage(String(error));
    }
  }

  function handleAuthButton(mode: AuthMode) {
    if (authMode !== mode) {
      setAuthMode(mode);
      setAuthMessage("");
      return;
    }
    if (mode === "login") void handleLogin();
    else void handleRegister();
  }

  function renderRememberedLogin() {
    if (!rememberedAccount) return null;
    const avatar = getAvatarUrl(rememberedAccount.avatar);
    return (
      <div className="saved-login-panel">
        <div className="saved-login-brand">EE<span>2X</span></div>
        <div className="saved-login-avatar" aria-hidden="true">
          {avatar ? <img src={avatar} alt="" /> : <span>{Array.from(rememberedAccount.username)[0] || "远"}</span>}
        </div>
        <div className="saved-login-name">{rememberedAccount.username}</div>
        <div className="saved-login-subtitle">欢迎回来，点击登录即可连接服务器</div>
        <label className="saved-login-auto">
          <input checked={rememberedAccount.autoLogin} disabled={savedPreferenceBusy || Boolean(busyMessage)} onChange={(event) => void toggleSavedAutoLogin(event.target.checked)} type="checkbox" />
          <span>下次启动自动登录</span>
        </label>
        {authMessage ? <div className="launcher-auth-message saved-login-message" role="status">{authMessage}</div> : null}
        <button className="saved-login-submit" disabled={savedPreferenceBusy || Boolean(busyMessage)} onClick={() => void retryAutoLogin()} type="button">{busyMessage ? "正在连接..." : "登录"}</button>
        <div className="saved-login-links">
          <button onClick={() => openAccountPasswordLogin("login")} type="button">账号密码登录</button>
          <span aria-hidden="true" />
          <button onClick={() => openAccountPasswordLogin("register")} type="button">注册账号</button>
        </div>
      </div>
    );
  }

  async function handleLogout() {
    let logoutError = "";
    try {
      await stopNetwork();
    } catch (error) {
      console.error("stop_network during logout failed", error);
    }
    try {
      await authLogout();
    } catch (error) {
      logoutError = String(error);
    } finally {
      setProfile(null);
      setIdentityHistory(null);
      setProfileOpen(false);
      setSession(null);
      setNetwork(emptyNetwork);
      setTxSpeed(0);
      setRxSpeed(0);
      setAuthMode("login");
    }
    try {
      await refreshBootstrap();
    } catch (error) {
      setErrorMessage(logoutError || String(error));
      return;
    }
    if (logoutError) {
      setErrorMessage(logoutError);
    }
  }

  function openEditions(id: Edition = config?.edition || "yuanhang") {
    setEditionChoice(id);
    setEditionError("");
    setEditionOpen(true);
  }

  async function applyEdition() {
    if (preparing) return;
    setPreparing(true);
    setEditionError("");
    try {
      await selectEdition(editionChoice);
      setUpdateInfo(null);
      setUpdateEvents([]);
      setUpdateResult(null);
      const next = await refreshBootstrap();
      setEditionOpen(false);
      setActivePage("home");
      startupUpdateCheckedRef.current = false;
      if (!resolveFirstRunWizardStep(next, next.user)) {
        await enforceStartupUpdate(next);
      }
    } catch (error) {
      setEditionError(String(error));
    } finally {
      setPreparing(false);
    }
  }

  function editionSelect(value: Edition, change: (id: Edition) => void) {
    return <button type="button" className="edition-quick edition-select" aria-haspopup="dialog"
      disabled={preparing || updateRunning || updateChecking || Boolean(busyMessage)}
      onClick={() => change(value)}>
      <EditionBadge id={value} />
      {value === "mod" ? "魔改版" : "远航版"}
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>;
  }

  function editionForm(first: boolean) {
    return <div className="edition-form">
      <div className="wizard-title">{first ? "选择游戏版本" : "更换版本"}</div>
        <div className="wizard-copy">选择要使用的版本。未找到时，请选择包含 EE2X.exe 的游戏根目录。</div>
      <EditionCards value={editionChoice} disabled={preparing} onChange={setEditionChoice} />
      <div className="wizard-copy wizard-copy-subtle" role="status">
          {preparing ? "正在准备并校验游戏文件，请勿关闭启动器…" : "各版本的游戏目录、存档和更新记录独立保存。"}
      </div>
      {editionError && <div role="alert" className="error-text">{editionError}</div>}
      <div className="edition-buttons">
        {!first && <button className="mini-action mini-secondary" disabled={preparing} onClick={() => setEditionOpen(false)}>取消</button>}
        <button className="mini-action primary-glow" disabled={preparing} onClick={() => void applyEdition()}>
          {preparing ? "准备中…" : first ? "确认并继续" : "设为默认版本"}
        </button>
      </div>
    </div>;
  }

  async function handleStartGame() {
    try {
      setBusyMessage("正在启动游戏...");
      const result = await startGame();
      if (!result.ok) {
        setErrorMessage(result.error ?? "启动游戏失败");
      }
    } catch (error) {
      setErrorMessage(String(error));
    } finally {
      setBusyMessage("");
    }
  }

  async function executeUpdate(force: boolean, showResultModal = true) {
    if (updateRunning) {
      return null;
    }
    setUpdateEvents([]);
    if (showResultModal) {
      setUpdateResult(null);
    }
    setUpdateRunning(true);
    lastUpdateErrorRef.current = "";
    setBusyMessage(force ? "正在执行强制更新..." : "正在检查并应用更新...");
    try {
      const result = await runUpdate(force);
      if (showResultModal && result.ok) {
        setUpdateResult(result);
        setUpdateProgressModalOpen(false);
        setUpdateLogModalOpen(true);
      }
      if (result.ok) {
        // 先显示已落盘的补丁号，即使随后联网检查失败也不会退回旧版本。
        setUpdateInfo(null);
        if (result.targetVersion) {
          setBoot(current => current ? { ...current, gameVersion: result.targetVersion } : current);
        } else {
          await refreshBootstrap().catch(error => console.error("更新后刷新版本失败", error));
        }
      }
      await refreshUpdateInfo(false);
      return result;
    } catch (error) {
      const detail = String(error);
      lastUpdateErrorRef.current = detail;
      setErrorMessage(detail);
      return null;
    } finally {
      setBusyMessage("");
      setUpdateRunning(false);
    }
  }

  async function handleImportGameUpdateSource() {
    try {
      const saved = await importGameUpdateSource();
      if (!saved) return;
      setConfig(saved);
      setUpdateInfo(null);
      await refreshBootstrap();
      await refreshUpdateInfo(false);
    } catch (error) {
      setErrorMessage(`导入更新源失败：${String(error)}`);
    }
  }

  async function handleRunUpdate(force: boolean) {
    setUpdateProgressModalOpen(true);
    setUpdateLogModalOpen(false);
    const result = await executeUpdate(force, true);
    return result;
  }

  async function runFirstRunWizardUpdate(payload?: BootstrapState) {
    const currentBoot = payload ?? boot;
    if (!currentBoot?.gamePath.valid) {
      setFirstRunWizardStep("pickDir");
      return false;
    }

    if (TEMPORARY_SKIP_FORCED_STARTUP_UPDATES) {
      await saveSetupFlags(true, true, currentBoot.config);
      setStartupUpdateState(null);
      setFirstRunWizardStep("auth");
      setAuthMode("login");
      return true;
    }

    setFirstRunWizardStep("update");
    lastUpdateErrorRef.current = "";
    setStartupUpdateError("");
    setStartupUpdateState("checking");
    const info = await refreshUpdateInfo(false);
    if (!info) {
      setStartupUpdateError(
        `首次启动检查更新失败：${lastUpdateErrorRef.current || "未获得底层错误，请查看持久更新日志。"}`
      );
      setStartupUpdateState("error");
      return false;
    }

    if (hasPendingGameUpdate(info)) {
      setStartupUpdateState("updating");
      const result = await executeUpdate(true, false);
      if (!result?.ok) {
        setStartupUpdateError(
          `首次启动强制更新失败：${lastUpdateErrorRef.current || "未获得底层错误，请查看持久更新日志。"}`
        );
        setStartupUpdateState("error");
        return false;
      }
    }

    await saveSetupFlags(true, true, currentBoot.config);
    setStartupUpdateState(null);
    setFirstRunWizardStep("auth");
    setAuthMode("login");
    return true;
  }

  async function enforceStartupUpdate(payload?: BootstrapState) {
    const currentBoot = payload ?? boot;
    if (!currentBoot?.gamePath.valid || startupUpdateCheckedRef.current) {
      return true;
    }

    if (TEMPORARY_SKIP_FORCED_STARTUP_UPDATES) {
      startupUpdateCheckedRef.current = true;
      setStartupUpdateError("");
      setStartupUpdateState(null);
      return true;
    }

    startupUpdateCheckedRef.current = true;
    lastUpdateErrorRef.current = "";
    setStartupUpdateError("");
    setStartupUpdateState("checking");

    const info = await refreshUpdateInfo(false);
    if (!info) {
      startupUpdateCheckedRef.current = false;
      setStartupUpdateError(
        `启动时检查更新失败：${lastUpdateErrorRef.current || "未获得底层错误，请查看持久更新日志。"}`
      );
      setStartupUpdateState("error");
      return false;
    }

    if (!hasPendingGameUpdate(info)) {
      setStartupUpdateState(null);
      return true;
    }

    setStartupUpdateState("updating");
    const result = await executeUpdate(false, true);
    if (!result?.ok) {
      startupUpdateCheckedRef.current = false;
      setStartupUpdateError(
        `更新同步失败：${lastUpdateErrorRef.current || "未获得底层错误，请查看持久更新日志。"}`
      );
      setStartupUpdateState("error");
      return false;
    }

    setStartupUpdateState(null);
    return true;
  }

  useEffect(() => {
    void (async () => {
      try {
        try {
          const startupAuth = await authStartup();
          setLoginForm((current) => ({ ...current, username: startupAuth.username }));
          setAuthMessage(startupAuth.status === "authenticated" ? "" : startupAuth.message);
          setRememberedAccount(startupAuth.status === "remembered" ? startupAuth : null);
          if (startupAuth.status === "authenticated") setLoginNotice(startupAuth.message);
        } catch (error) {
          setAuthMessage(`无法检查自动登录：${String(error)}。请使用密码登录。`);
        }
        const payload = await refreshBootstrap();
        setStartupAuthBusy(false);
        const firstRunStep = resolveFirstRunWizardStep(payload, payload.user);
        if (firstRunStep === "pickDir" || firstRunStep === "auth") {
          return;
        }
        if (firstRunStep === "update") {
          await runFirstRunWizardUpdate(payload);
          return;
        }
        const startupUpdatePassed = await enforceStartupUpdate(payload);
        if (!startupUpdatePassed) {
          return;
        }
        const launcherInstallerPassed = await enforceLauncherInstallerUpdate();
        if (!launcherInstallerPassed) {
          return;
        }
        await refreshPlayers();
        if (payload.user) {
          try {
            await refreshProfile();
          } catch (error) {
            if (isAuthInvalidError(error)) {
              await clearInvalidSession();
              return;
            }
            setErrorMessage(String(error));
          }
          try {
            if (payload.config.autoConnect) await ensureNetwork();
          } catch (error) {
            setErrorMessage(String(error));
          }
        }
      } catch (error) {
        setErrorMessage(String(error));
        setStartupAuthBusy(false);
      }
    })();

    const clockTimer = window.setInterval(() => setClock(Date.now()), 1000);
    let playersTick = 0;
    const playersTimer = window.setInterval(() => {
      // 窗口不可见时降为 10 秒，不与游戏争抢资源。
      playersTick = (playersTick + 1) % 5;
      if (!document.hidden || playersTick === 0) void refreshPlayers();
    }, 2000);
    const networkTimer = window.setInterval(() => {
      void pollNetwork();
    }, 1000);

    let unlisten: (() => void) | undefined;
    let unlistenAuth: (() => void) | undefined;
    let unlistenAuthUpdated: (() => void) | undefined;
    void listenUpdateStatus((payload) => {
      setUpdateEvents((current) => [...current.slice(-59), payload]);
    }).then((dispose) => {
      unlisten = dispose;
    });
    if (isTauriRuntime) {
      void listen("auth-session-updated", () => {
        void (async () => {
          try {
            const payload = await refreshBootstrap();
            setRememberedAccount(null);
            setAuthMessage("");
            setLoginForm({ username: "", password: "" });
            if (payload.user) {
              setFirstRunWizardStep(null);
              setOnboardingStep(null);
              await refreshPlayers();
              await refreshProfile();
            }
          } catch (error) { setErrorMessage(String(error)); }
        })();
      }).then((dispose) => { unlistenAuthUpdated = dispose; });
      void listen<{ username: string; message: string }>("auth-session-invalid", (event) => {
        setSession(null);
        setProfile(null);
        setIdentityHistory(null);
        setNetwork(emptyNetwork);
        setRememberedAccount(null);
        setAuthMode("login");
        setLoginForm({ username: event.payload.username || "", password: "" });
        setAuthMessage(event.payload.message || "登录状态已失效，请重新输入密码。");
        setFirstRunWizardStep(null);
        setOnboardingStep("auth");
      }).then((dispose) => { unlistenAuth = dispose; });
    }

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (unlisten) {
        unlisten();
      }
      if (unlistenAuth) {
        unlistenAuth();
      }
      unlistenAuthUpdated?.();
      window.clearInterval(clockTimer);
      window.clearInterval(playersTimer);
      window.clearInterval(networkTimer);
    };
  }, []);

  useEffect(() => {
    if (!loginNotice) return;
    const timer = window.setTimeout(() => setLoginNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [loginNotice]);

  useEffect(() => {
    if (!config || !isTauriRuntime) {
      return;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (config.gameUpdateV2) return;
    if (!config.updateServerWs) {
      if (!boot?.gamePath.valid || updateRunning || startupUpdateState) return;
      let cancelled = false;
      const timer = window.setInterval(() => {
        void checkUpdates(false).then(info => { if (!cancelled) setUpdateInfo(info); }).catch((error) => {
          console.warn("检查游戏更新失败", error);
        });
      }, 5 * 60 * 1000);
      return () => { cancelled = true; window.clearInterval(timer); };
    }
    try {
      const ws = new WebSocket(config.updateServerWs);
      ws.onmessage = (event) => {
        updateBytes.current += new Blob([event.data]).size;
        try {
          const payload = JSON.parse(event.data) as { type?: string };
          if (payload.type === "update_available" && boot?.gamePath.valid) {
            void handleRunUpdate(false);
          }
        } catch (error) {
          console.error("ws parse failed", error);
        }
      };
      wsRef.current = ws;
    } catch (error) {
      console.error("ws init failed", error);
    }
  }, [boot?.gamePath.valid, config, startupUpdateState, updateRunning]);

  useEffect(() => {
    if (!config?.recordingPluginEnabled) {
      return;
    }
    const shouldRefreshContent =
      activePage === "settings";
    if (shouldRefreshContent) {
      void refreshRecordingContent(false);
    } else {
      void refreshRecordingStatus();
    }
    const timer = window.setInterval(() => {
      if (activePage === "settings") {
        void refreshRecordingContent(false);
      } else {
        void refreshRecordingStatus();
      }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [activePage, config?.recordingPluginEnabled, config?.recordingAutoRecord, config?.recordingSaveDir, homePanelTab]);

  useEffect(() => {
    if (activePage !== "home" || homePanelTab !== "battle") {
      return;
    }
    void refreshBattleReports(false);
    const timer = window.setInterval(() => {
      void refreshBattleReports(false);
    }, 15000);
    const onRecovery = () => {
      void refreshBattleReports(false);
    };
    window.addEventListener("online", onRecovery);
    window.addEventListener("focus", onRecovery);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onRecovery);
      window.removeEventListener("focus", onRecovery);
    };
  }, [activePage, homePanelTab]);

  useEffect(() => {
    if (!recordingHotkeyCapturing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const nextKeys = hotkeyFromKeyboardEvent(event);
      if (nextKeys.length > 0) {
        setConfig((current) =>
          current
            ? {
                ...current,
                recordingHotkeyKeys: nextKeys
              }
            : current
        );
        setRecordingHotkeyCapturing(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingHotkeyCapturing]);

  const installedVersion = updateInfo?.currentGameVersion || boot?.gameVersion || "版本未识别";
  const editionName = config?.edition === "mod" ? "魔改版" : "远航版";
  const versionLabel = boot?.bundled && !installedVersion.startsWith(editionName)
    ? `${editionName} · ${installedVersion}` : installedVersion;
  const launcherInstallerCurrentVersion =
    launcherInstallerUpdate.currentVersion || updateInfo?.currentLauncherVersion || boot?.launcherVersion || "v1.0.0";
  const launcherInstallerLatestVersion =
    launcherInstallerUpdate.availableVersion ||
    (launcherInstallerUpdate.status === "idle" || launcherInstallerUpdate.status === "done"
      ? launcherInstallerCurrentVersion
      : "-");
  const launcherInstallerShouldPrompt =
    !launcherInstallerForceMode &&
    launcherInstallerUpdate.status === "ready" &&
    !launcherInstallerPromptDeferred &&
    !updateResult &&
    !updateRunning &&
    startupUpdateState !== "checking" &&
    startupUpdateState !== "updating";
  const legacyBackgroundImageSrc =
    config?.backgroundType === "image"
      ? resolveBackgroundSource(config.backgroundImagePath)
      : config?.backgroundType === "default" && boot?.defaultBackgroundPath
        ? resolveBackgroundSource(boot.defaultBackgroundPath)
        : "";
  const legacyBackgroundVideoSrc =
    config?.backgroundType === "video"
      ? resolveBackgroundSource(config.backgroundVideoPath)
      : "";
  const backgroundImageSrc = modelMedia ? modelMedia.image : legacyBackgroundImageSrc;
  const backgroundVideoSrc = modelMedia ? modelMedia.video : legacyBackgroundVideoSrc;
  const recordingDisplays = recordingStatusState?.displays ?? [];
  const recordingDisplayOptions = useMemo(() => {
    const savedDisplay = config?.recordingSelectedDisplay;
    if (
      savedDisplay &&
      !recordingDisplays.some((display) => display.deviceId === savedDisplay.deviceId)
    ) {
      return [...recordingDisplays, savedDisplay];
    }
    return recordingDisplays;
  }, [config?.recordingSelectedDisplay, recordingDisplays]);
  const recordingReady = Boolean(recordingStatusState?.ready);
  const recordingDiskUsed = recordingStatusState?.disk?.usedPercent ?? null;
  const recordingDiskFull = Boolean(recordingStatusState?.disk?.isFull);
  const recordingDisplayListReady = recordingDisplays.length > 0;
  const recordingDisplaySelectDisabled =
    !config ||
    config.recordingGameProcessOnly ||
    !recordingDisplayListReady;
  const recordingSelectedDisplayMissing = Boolean(
    config?.recordingSelectedDisplay &&
      !recordingDisplays.some(
        (display) => display.deviceId === config.recordingSelectedDisplay?.deviceId
      )
  );
  const recordingSelectedDisplayValue =
    config?.recordingSelectedDisplay?.deviceId ??
    (recordingDisplayListReady ? "" : "__waiting__");
  const selectedRecordingVideoSrc = selectedRecording
    ? resolveRecordingVideoSource(selectedRecording.filePath)
    : "";

  async function handlePickBackground(kind: "image" | "video") {
    const selected = await pickBackgroundMedia(kind);
    if (!selected) {
      return;
    }
    setConfig((current) =>
      current
        ? {
            ...current,
            backgroundType: kind,
            backgroundImagePath:
              kind === "image" ? selected : current.backgroundImagePath,
            backgroundVideoPath:
              kind === "video" ? selected : current.backgroundVideoPath
          }
        : current
    );
  }

  function handleResetBackground() {
    setConfig((current) =>
      current
        ? {
            ...current,
            backgroundType: "default"
          }
        : current
    );
  }

  useEffect(() => {
    const syncRecordingFullscreen = () => {
      recordingFullscreenRef.current =
        recordingPlayerRef.current != null &&
        document.fullscreenElement === recordingPlayerRef.current;
    };

    syncRecordingFullscreen();
    document.addEventListener("fullscreenchange", syncRecordingFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncRecordingFullscreen);
      recordingFullscreenRef.current = false;
    };
  }, []);

  useEffect(() => {
    setRecordingPlaybackRate(1);
  }, [selectedRecording?.filePath]);

  useEffect(() => {
    if (recordingVideoRef.current) {
      recordingVideoRef.current.playbackRate = recordingPlaybackRate;
    }
  }, [recordingPlaybackRate, selectedRecordingVideoSrc]);

  useEffect(() => {
    if (!selectedRecording) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return;
      }

      const isSpaceKey =
        event.code === "Space" || event.key === " " || event.key === "Spacebar";

      if (isSpaceKey) {
        event.preventDefault();
        event.stopPropagation();
        const video = recordingVideoRef.current;
        if (!video) {
          return;
        }
        if (video.paused) {
          void video.play().catch(() => {
            // ignore playback rejection when the media element is not ready yet
          });
        } else {
          video.pause();
        }
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        handleRecordingSeek(-10);
        return;
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        handleRecordingSeek(10);
        return;
      }

      if (event.key !== "Escape") {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (recordingFullscreenRef.current) {
        void document.exitFullscreen().catch(() => {
          // ignore fullscreen exit failures and keep the player modal open
        });
        return;
      }

      setSelectedRecording(null);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [selectedRecording]);

  useEffect(() => {
    if (!profileOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [profileOpen]);

  useEffect(() => {
    // 首次选版可能先进入登录向导，完成后补做当前版本的启动检查。
    if (boot?.bundled && firstRunWizardStep === null && !startupUpdateState &&
        !startupUpdateCheckedRef.current && boot.gamePath.valid) {
      void enforceStartupUpdate(boot);
      return;
    }
    if (launcherInstallerBootstrapStartedRef.current || !boot) {
      return;
    }
    if (firstRunWizardStep === "pickDir" || firstRunWizardStep === "update") {
      return;
    }
    if (startupUpdateState === "checking" || startupUpdateState === "updating" || startupUpdateState === "error") {
      return;
    }
    if (updateRunning) {
      return;
    }
    if (updateResult) {
      return;
    }

    void enforceLauncherInstallerUpdate();
  }, [boot, firstRunWizardStep, startupUpdateState, updateRunning, updateResult]);

  useEffect(() => {
    setLauncherInstallerPromptDeferred(false);
  }, [launcherInstallerUpdate.availableVersion]);

  useEffect(() => {
    if (
      launcherInstallerForceMode &&
      launcherInstallerUpdate.status === "ready" &&
      !launcherInstallerBusy &&
      !launcherInstallerAutoInstallRequestedRef.current
    ) {
      launcherInstallerAutoInstallRequestedRef.current = true;
      void handleInstallLauncherInstaller();
      return;
    }

    if (launcherInstallerUpdate.status !== "ready") {
      launcherInstallerAutoInstallRequestedRef.current = false;
    }
  }, [launcherInstallerForceMode, launcherInstallerUpdate.status, launcherInstallerBusy]);

  useEffect(() => {
    if (!updateProgressModalOpen && !updateLogModalOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (updateProgressModalOpen) {
          closeUpdateProgress();
        } else {
          closeUpdateResultAndExit();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [updateProgressModalOpen, updateLogModalOpen]);

  useEffect(() => {
    if (!profileOpen || !session) {
      return;
    }
    void refreshProfile().catch(async (error) => {
      if (isAuthInvalidError(error)) {
        await clearInvalidSession();
      }
    });
  }, [profileOpen, session]);

  useEffect(() => {
    const handleResize = () => {
      setUiScale(
        Math.min(
          window.innerWidth / APP_DESIGN_WIDTH,
          window.innerHeight / APP_DESIGN_HEIGHT
        )
      );
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    void getAutostartEnabled()
      .then((enabled) => {
        setAutostartEnabled(enabled);
        setAutostartInitialEnabled(enabled);
      })
      .catch((error) => {
        console.error("get_autostart_enabled failed", error);
      })
      .finally(() => {
        setAutostartReady(true);
      });
  }, []);

  useEffect(() => {
    if (!isTauriRuntime || !config) {
      return;
    }
    const currentWindow = getCurrentWindow();
    let active = true;

    const pollMinimizedState = async () => {
      try {
        const minimized = await currentWindow.isMinimized();
        if (
          active &&
          config.closeAction === "minimize" &&
          minimized &&
          !lastMinimizedRef.current
        ) {
          await currentWindow.hide();
        }
        lastMinimizedRef.current = minimized;
      } catch (error) {
        if (active) {
          console.error("is_minimized poll failed", error);
        }
      }
    };

    void pollMinimizedState();
    const timer = window.setInterval(() => {
      void pollMinimizedState();
    }, 500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [config]);

  const backgroundBlur = Math.max(0, Math.min(24, config?.backgroundBlur ?? 0));
  const isHome = activePage === "home";
  const isFirstRunWizardActive = firstRunWizardStep !== null;
  const registerButtonLabel = authMode === "register" && registerForm.username.trim() && registerForm.password
    ? "注册并登陆"
    : "注册";
  const viewportStyle = {
    "--ui-scale": String(uiScale),
    "--background-blur": `${backgroundBlur}px`
  } as CSSProperties;

  const renderLiveSessions = (sessions: typeof battleReportState.liveSessions, detailed = false) => sessions.map((session, index) => {
                  const observers = session.players.filter(
                    (player) => player.isObserver
                  );
                  const layout = liveMatchLayout(session.players);
                  const aiMatch = layout.active.some(player => player.isComputer) && layout.active.some(player => !player.isComputer);
                  const elapsed = Number(session.gameSeconds || 0) + (session.stale ? 0 : Math.max(0, (clock - new Date(session.receivedAt).getTime()) / 1000));
                  return <div className={`battle-card battle-card-live glass-lite${layout.freeForAll ? " battle-card-ffa" : ""}${detailed ? " battle-card-watch" : ""}`} key={session.sessionKey}
                    role={detailed ? "link" : undefined}
                    tabIndex={detailed ? 0 : undefined}
                    aria-label={detailed ? `观看房间 ${index + 1} 的直播（在浏览器中打开）` : undefined}
                    onClick={detailed ? () => void handleWatchLive(session.roundId) : undefined}
                    onKeyDown={detailed ? event => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (!event.repeat) void handleWatchLive(session.roundId);
                      }
                    } : undefined}>
                    {!detailed && <div className="battle-live-watermark">战斗中</div>}
                    <div className="battle-card-meta battle-card-live-meta"><span>{!session.stale && <i className="battle-live-beacon" />}{session.stale ? "状态待确认" : aiMatch ? "人机局进行中" : "正在进行中"} · {layout.freeForAll ? "自由混战 · " : ""}房间 {index + 1}</span><span title={session.stale ? `最后上报：${new Date(session.receivedAt).toLocaleTimeString("zh-CN")}` : undefined}>{formatBattleReportDuration(elapsed)}{session.stale ? " · 上次记录" : ""}</span></div>
                    {detailed && <LobbyRoomDetails details={session.details}
                      humans={session.players.filter(player => !player.isComputer && !player.isObserver).length}
                      computers={session.players.filter(player => player.isComputer && !player.isObserver).length}
                      observers={observers.length} />}
                    {layout.freeForAll ? <div className="battle-team-members battle-ffa-members">{layout.active.map(player => <span className="battle-player-chip" key={player.slot}><PlayerAvatar avatar={player.avatar} name={player.name} isComputer={player.isComputer} /><BattlePlayerName player={player} /></span>)}</div> : layout.groups.map(team =>
                      <div className="battle-team-row" key={team.id}><span className={`battle-team-label ${team.className}`}>{team.label}</span><div className="battle-team-members">{team.members.map(player => <span className="battle-player-chip" key={player.slot}><PlayerAvatar avatar={player.avatar} name={player.name} isComputer={player.isComputer} /><BattlePlayerName player={player} /></span>)}</div></div>
                    )}
                    {observers.length > 0 && <div className="battle-team-row battle-observer-row"><span className="battle-team-label">观战</span><div className="battle-team-members">{observers.map(player => <span className="battle-player-chip" key={player.slot} title={player.name}><PlayerAvatar avatar={player.avatar} name={player.name} isComputer={player.isComputer} /><BattlePlayerName player={player} /></span>)}</div></div>}
                  </div>;
                });

  return (
    <div className={`app-viewport ${MODEL_EXPERIENCE_ENABLED?'tank-launcher-preview ':''}${isHome ? "home-mode" : ""} ${voiceLobbyOpen ? "voice-lobby-open" : ""}`} style={viewportStyle}>
      {ModelExperience&&config&&<Suspense fallback={null}><ModelExperience config={config} activePage={activePage} obscured={profileOpen} controlsHost={modelControlsHost} dockHost={modelDockHost} settingsHost={modelSettingsHost} settingsPreviewHost={modelSettingsPreviewHost} staticBackground={resolveBackgroundSource(boot?.defaultBackgroundPath??"")} onMedia={setModelMedia}/></Suspense>}
      {backgroundImageSrc || backgroundVideoSrc ? (
        <div className="background-media">
          {backgroundImageSrc ? (
            <img alt="" className="background-image" src={backgroundImageSrc} />
          ) : null}
          {backgroundVideoSrc ? (
            <video
              autoPlay
              className="background-video"
              key={backgroundVideoSrc}
              loop
              muted
              playsInline
              src={backgroundVideoSrc}
            />
          ) : null}
        </div>
      ) : null}
      <div className="background-layer" />
      <div className="app-stage">
      <div className="app-shell">
      {editionOpen && <dialog className="edition-dialog" aria-label="更换版本"
        ref={node => { if (node && !node.open) node.showModal(); }}
        onCancel={e => { e.preventDefault(); if (!preparing) setEditionOpen(false); }}>
        {editionForm(false)}
      </dialog>}
      {isFirstRunWizardActive ? (
        <div className="wizard-shell">
          <div className="wizard-panel glass">
            <div className="wizard-eyebrow">安装后首次启动向导</div>
            {firstRunWizardStep === "pickDir" && boot?.bundled ? editionForm(true) : firstRunWizardStep === "pickDir" ? (
              <>
                <div className="wizard-title">选择游戏根目录</div>
                <div className="wizard-copy">
                  请选择 Empire Earth II 游戏根目录（包含 EE2X.exe 的文件夹）。也可以选择上层目录，启动器会自动向下查找。
                </div>
                <div className="wizard-copy wizard-copy-subtle">
                  根目录标记：EE2X.exe / EE2.exe / UnofficialVersionConfig.txt / zips_ee2x / Unofficial Patch Files
                </div>
                <div className="wizard-actions-bottom">
                  <button className="picker-button wizard-primary" onClick={() => void handlePickGameDirectory()} type="button">
                    选择游戏根目录
                  </button>
                </div>
              </>
            ) : null}
            {firstRunWizardStep === "update" ? (
              <>
                <div className="wizard-title">同步到最新版本</div>
                <div className="wizard-copy">
                  为避免玩家版本不统一，首次启动必须先执行一次强制更新，确认游戏文件与服务器最新版本保持一致。
                </div>
              {startupUpdateState === "checking" ? (
                <div className="profile-note">正在检查可用更新，请稍候...</div>
              ) : null}
              {startupUpdateState === "updating" ? (
                <div className="log-panel glass-lite startup-update-log">
                    {updateEvents.length === 0 ? (
                      <div className="board-empty">正在准备更新任务...</div>
                    ) : (
                      updateEvents.slice().reverse().map((event, index) => (
                        <div className="log-line" key={`first-run-${event.stage}-${index}`}>
                          <span className="log-stage">{event.stage}</span>
                          <span className="log-message">{event.message}</span>
                          <span className="log-progress">{Math.round(event.progress)}%</span>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
                {startupUpdateState === "error" ? (
                  <>
                    <div className="profile-note">
                      {startupUpdateError || "首次启动强制更新失败，请重试。"}
                    </div>
                    <div className="wizard-actions-bottom">
                      <button className="mini-action primary-glow" onClick={() => void runFirstRunWizardUpdate()} type="button">
                        重试强制更新
                      </button>
                    </div>
                  </>
                ) : null}
              </>
            ) : null}
            {firstRunWizardStep === "auth" ? (
              <>
                {rememberedAccount ? (
                  <div className="wizard-auth-card glass-lite saved-wizard-card">{renderRememberedLogin()}</div>
                ) : (
                <>
                <div className="wizard-title">登录后进入启动器</div>
                <div className="wizard-copy wizard-copy-subtle">
                  游戏版本已准备好。请在启动器内登录账号，服务器确认后即可进入。
                </div>
                <div className="wizard-auth-card glass-lite">
                  <div className="modal-body wizard-auth-body">
                    {authMode === "login" ? (
                      <>
                        <input
                          placeholder="用户名"
                          value={loginForm.username}
                          onChange={(event) => setLoginForm((current) => ({ ...current, username: event.target.value }))}
                        />
                        <input
                          placeholder="密码"
                          type="password"
                          value={loginForm.password}
                          onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
                        />
                        <div className="launcher-auth-options">
                          <label className="launcher-remember-login"><input checked={rememberPassword} onChange={(event) => { setRememberPassword(event.target.checked); if (!event.target.checked) setAutoLoginOnStart(false); }} type="checkbox" /><span>记住密码</span></label>
                          <label className="launcher-remember-login"><input checked={autoLoginOnStart} disabled={!rememberPassword} onChange={(event) => setAutoLoginOnStart(event.target.checked)} type="checkbox" /><span>自动登录</span></label>
                        </div>
                        <div className="launcher-auth-hint">记住密码后，下次可一键登录；自动登录可跳过点击。</div>
                        {authMessage && !authMessage.startsWith("本次更新需要") ? <div className="launcher-auth-message" role="status">{authMessage}</div> : null}
                      </>
                    ) : (
                      <>
                        <div className="register-avatar-block">
                          <input
                            ref={registerAvatarInputRef}
                            accept="image/*"
                            className="avatar-file-input"
                            type="file"
                            onChange={(event) =>
                              void handlePickRegisterAvatar(event.target.files?.[0] ?? null)
                            }
                          />
                          <div className="register-avatar-preview-shell">
                            {registerForm.avatar ? (
                              <img
                                alt="注册头像预览"
                                className="register-avatar-preview"
                                src={registerForm.avatar}
                              />
                            ) : (
                              <div className="register-avatar-empty">头像</div>
                            )}
                            <button
                              className="mini-action mini-secondary register-avatar-button"
                              onClick={() => registerAvatarInputRef.current?.click()}
                              type="button"
                            >
                              选择头像
                            </button>
                          </div>
                        </div>
                        <input
                          placeholder="用户名"
                          value={registerForm.username}
                          onChange={(event) => setRegisterForm((current) => ({ ...current, username: event.target.value }))}
                        />
                        <input
                          placeholder="密码"
                          type="password"
                          value={registerForm.password}
                          onChange={(event) => setRegisterForm((current) => ({ ...current, password: event.target.value }))}
                        />
                        {authMessage && <div className="launcher-auth-message" role="alert">{authMessage}</div>}
                      </>
                    )}
                  </div>
                  <div className="auth-mode-switch launcher-auth-actions">
                    <button className={resolveAuthTabClass("login", authMode)} disabled={Boolean(busyMessage)} onClick={() => handleAuthButton("login")} type="button">登录</button>
                    <button className={resolveAuthTabClass("register", authMode)} disabled={Boolean(busyMessage)} onClick={() => handleAuthButton("register")} type="button">{registerButtonLabel}</button>
                  </div>
                </div>
                </>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <>
      <header className={`topbar glass ${activePage === "settings" ? "settings-topbar" : ""}`}>
        <div className="brand-block">
          <img className="brand-mark" src="/EE2X.ico" alt="EE2X 图标" />
          <div>
            <div className="brand-title">{activePage === "settings" ? "游戏设置" : boot?.bundled ? <>EE2X {editionSelect(config?.edition || "yuanhang", openEditions)}</> : "EE2X魔改版启动器"}</div>
            {activePage === "settings" ? <div className="brand-subtitle settings-description" aria-live="polite">{SETTINGS_DESCRIPTIONS[settingsTab]}</div> : null}
          </div>
        </div>
        {activePage === "settings" ? (
          <div className="page-actions settings-top-actions">
            {settingsTab !== "plugins" && settingsTab !== "gameBackground" ? <button
              className="mini-action"
              disabled={!config || Boolean(busyMessage) || (settingsTab === "hotkeys" && (!hotkeySaveState.ready || !hotkeySaveState.pending || hotkeySaveState.busy)) || (settingsTab === "display" && (!gameDisplaySettings || gameDisplayLoading)) || (settingsTab === "audio" && (!audioSaveState.ready || !audioSaveState.pending || audioSaveState.busy))}
              onClick={() => {
                if (settingsTab === "hotkeys") void hotkeySettingsRef.current?.save();
                else if (settingsTab === "audio") void audioSettingsRef.current?.save();
                else if (settingsTab === "display") void handleSaveGameDisplaySettings();
                else void handleSaveSettings();
              }}
              type="button"
            >{(settingsTab === "hotkeys" && hotkeySaveState.busy) || (settingsTab === "audio" && audioSaveState.busy) ? "同步中…" : "保存设置"}</button> : null}
            <button className="mini-action mini-secondary" onClick={() => setActivePage("home")} type="button">返回首页</button>
          </div>
        ) : <div className="topbar-right">
          <div className="net-strip glass-lite" tabIndex={0} aria-label="网络流量明细">
            <span className={`dot ${network.connected ? "online" : "offline"}`} />
            <span>网络</span>
            <span className="speed-label">↑ {formatBytesPerSec(txSpeed)}</span>
            <span className="speed-label">↓ {formatBytesPerSec(rxSpeed)}</span>
            <div className="traffic-detail" role="tooltip">
              <strong>实时流量</strong><strong>↑ 上传</strong><strong>↓ 下载</strong>
              {trafficLabels.map((label, i) => <div className="traffic-row" key={label}>
                <span>{label}</span><span>{formatBytesPerSec(speedRows[i]?.[0] ?? 0)}</span>
                <span>{formatBytesPerSec(speedRows[i]?.[1] ?? 0)}</span>
              </div>)}
              <small>按应用数据量统计，沙盘按压缩后上传量计。</small>
            </div>
          </div>
          <button className="version-pill glass-lite" type="button"
            disabled={preparing || updateRunning || updateChecking || Boolean(busyMessage) || !boot?.gamePath.valid}
            onClick={() => {
              setActivePage("updates");
              void handleRunUpdate(true);
            }}
            title={`强制更新当前游戏 · ${versionLabel}`}>
            {versionLabel} <span className="version-action">{updateRunning ? "更新中" : "更新"}</span>
          </button>
          {session ? (
            <button
              className="user-pill glass-lite interactive"
              onClick={() => setProfileOpen(true)}
              type="button"
            >
              <img
                alt={session.username}
                className={isHome ? "avatar home-player-avatar" : "avatar"}
                src={
                  getAvatarUrl(session.avatar) ||
                  `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(session.username)}`
                }
              />
              <span>{session.username}</span>
            </button>
          ) : (
            <div className="auth-actions">
              <button
                className="mini-action"
                onClick={() => {
                  setAuthMode("login");
                  setOnboardingStep("auth");
                }}
                type="button"
              >
                登录
              </button>
              <button
                className="mini-action mini-secondary"
                onClick={() => {
                  setAuthMode("register");
                  setOnboardingStep("auth");
                }}
                type="button"
              >
                注册
              </button>
            </div>
          )}
        </div>}
      </header>

      <main className={`main-grid ${isHome ? "main-grid-home" : "main-grid-page"}`}>
        {isHome ? (
        <section className="player-board glass">
          <div className="board-tabs" role="tablist">
            <button
              className={`board-tab ${homePanelTab === "players" ? "active" : ""}`}
              onClick={() => setHomePanelTab("players")}
              type="button"
            >
              在线玩家
            </button>
              <button
                className={`board-tab ${homePanelTab === "lobby" ? "active" : ""}`}
                onClick={() => {
                  setHomePanelTab("lobby");
                }}
                type="button"
              >
                游戏大厅
              </button>
              <button
                className={`board-tab ${homePanelTab === "battle" ? "active" : ""}`}
                onClick={() => {
                  if (homePanelTab !== "battle") {
                    setVisibleBattleReportCount(10);
                  }
                  setHomePanelTab("battle");
                  void refreshBattleReports(true);
                }}
                type="button"
              >
                战报
              </button>
          </div>

          {homePanelTab === "players" ? (
            <>
              <div className="board-header">
                <div>
                  <div className="section-title">在线玩家</div>
                  <div className="section-subtitle">{players.length} 人在线</div>
                </div>
                <button className="text-button" onClick={() => setActivePage("players")} type="button">
                  全部
                </button>
              </div>
              <div className="board-table">
                <div className="board-row board-head">
                  <span>昵称</span>
                  <span>战力</span>
                  <span>等级</span>
                  <span>状态</span>
                </div>
                {boardPlayers.map((player) => (
                  <div className="board-row" key={player.username}>
                    <span className="name-cell board-user">
                      <img
                        alt={player.username}
                        className="avatar board-avatar"
                        src={
                          getAvatarUrl(player.avatar) ||
                          `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(player.username)}`
                        }
                      />
                      <span className="board-user-name">{player.username}</span>
                    </span>
                    <span>{player.combatPower}</span>
                    <span>{player.rankTier || "-"}</span>
                    <span className={player.launcherStatus === "游戏中" ? "text-red-300" : player.launcherStatus === "人机局" ? "launcher-status-ai" : player.launcherStatus === "状态待确认" ? "text-amber-300" : player.launcherStatus === "房间内" ? "text-sky-300" : player.launcherStatus === "大厅" ? "text-yellow-300" : "text-green-300"}>{player.launcherStatus}</span>
                  </div>
                ))}
                {boardPlayers.length === 0 ? (
                  <div className="board-empty">暂无在线玩家</div>
                ) : null}
              </div>
              <div className="board-footer">
                <button className="mini-action" onClick={() => void refreshPlayers()} type="button">
                  刷新
                </button>
                <button className="mini-action mini-secondary" onClick={() => void openRankings()} type="button">
                  战力排行榜
                </button>
              </div>
            </>
          ) : null}

          {homePanelTab === "battle" ? (
            <>
              <div className="board-header">
                <div>
                  <div className="section-title">战报</div>
                  <div className="section-subtitle">{battleReportState.matches.length} 条历史战报</div>
                </div>
                <button className="text-button" disabled={battleReportsLoading} onClick={() => void refreshBattleReports(true)} type="button">
                  {battleReportsLoading ? "同步中..." : "刷新"}
                </button>
              </div>
              {battleReportError ? <div className="note-line error-text" role="status">{battleReportError}</div> : null}
              <div className="battle-report-list">
                {renderLiveSessions(battleReportState.liveSessions, true)}
                {homeBattleAnnouncements.length > 0 ? (
                  <div className="battle-announcement-panel glass-lite">
                    <div className="battle-announcement-title">最新战报播报</div>
                    <div className="battle-announcement-list">
                      {homeBattleAnnouncements.map((item) => (
                        <div className="battle-announcement-card" key={String(item.id)}>
                          <div className="battle-announcement-content">{item.content}</div>
                          <div className="battle-announcement-time">
                            {formatBattleReportDate(item.createdAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {homeBattleMatches.map((match) => {
                  const team1Won = match.winner === "team1";
                  const team2Won = match.winner === "team2";
                  const observers = [...(match.observers || []), ...match.teams.team1.filter(p => p.isObserver), ...match.teams.team2.filter(p => p.isObserver)];
                  return (
                    <div className="battle-card glass-lite" key={String(match.id)}>
                      <div className="battle-card-meta">
                        <span>{formatBattleReportDate(match.date)}</span>
                        <span>{match.type || "比赛"}</span>
                        <span>{formatBattleReportDuration(match.duration)}</span>
                      </div>
                      <div className={`battle-team-row ${team1Won ? "winner" : ""}`}>
                        <span className="battle-team-label">
                          <span>红方</span>
                          {team1Won ? <span className="battle-team-victory">🏆 胜利</span> : null}
                        </span>
                        <div className="battle-team-members">
                          {match.teams.team1.some(player => !player.isObserver) ? (
                            match.teams.team1.filter(player => !player.isObserver).map((player, index) => (
                              <span
                                className="battle-player-chip"
                                key={`${String(match.id)}-team1-${player.id ?? player.name}-${index}`}
                              >
                                <img
                                  alt={player.name}
                                  className="battle-player-avatar"
                                  src={
                                    getAvatarUrl(player.avatar) ||
                                    `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(player.name)}`
                                  }
                                />
                                <BattlePlayerName player={player} historical />
                              </span>
                            ))
                          ) : (
                            <span className="battle-player-chip battle-player-chip-empty">暂无队员</span>
                          )}
                        </div>
                      </div>
                      <div className={`battle-team-row ${team2Won ? "winner" : ""}`}>
                        <span className="battle-team-label battle-team-label-blue">
                          <span>蓝方</span>
                          {team2Won ? <span className="battle-team-victory">🏆 胜利</span> : null}
                        </span>
                        <div className="battle-team-members">
                          {match.teams.team2.some(player => !player.isObserver) ? (
                            match.teams.team2.filter(player => !player.isObserver).map((player, index) => (
                              <span
                                className="battle-player-chip"
                                key={`${String(match.id)}-team2-${player.id ?? player.name}-${index}`}
                              >
                                <img
                                  alt={player.name}
                                  className="battle-player-avatar"
                                  src={
                                    getAvatarUrl(player.avatar) ||
                                    `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(player.name)}`
                                  }
                                />
                                <BattlePlayerName player={player} historical />
                              </span>
                            ))
                          ) : (
                            <span className="battle-player-chip battle-player-chip-empty">暂无队员</span>
                          )}
                        </div>
                      </div>
                      {observers.length > 0 && <div className="battle-team-row battle-observer-row"><span className="battle-team-label">观战</span><div className="battle-team-members">{observers.map((player, index) => <span className="battle-player-chip" key={`${player.id ?? player.name}-${index}`}><BattlePlayerName player={player} /></span>)}</div></div>}
                    </div>
                  );
                })}
                {homeBattleMatches.length === 0 ? (
                  <div className="board-empty">
                    {battleReportsLoading ? "正在同步历史战报..." : battleReportError ? "战报暂时无法加载，网络恢复后会自动重试" : "暂无历史战报"}
                  </div>
                ) : null}
                {sortedBattleMatches.length > homeBattleMatches.length ? (
                  <div className="battle-load-more">
                    <button
                      className="mini-action mini-secondary battle-load-more-button"
                      onClick={() => setVisibleBattleReportCount((current) => current + 10)}
                      type="button"
                    >
                      加载更多
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {homePanelTab === "lobby" && <button className="mini-action mini-secondary" type="button" onClick={() => void openMatchmaking()}>组队匹配</button>}
          {voiceLobbyOpen ? <VoiceLobby voice={voice} onClose={() => setVoiceLobbyOpen(false)} /> : null}
          {homePanelTab === "lobby" ? <LobbyRooms backgroundImageSrc={backgroundImageSrc || resolveBackgroundSource(boot?.defaultBackgroundPath ?? "")} renderLiveSessions={sessions => renderLiveSessions(sessions, true)} /> : null}

          {MODEL_EXPERIENCE_ENABLED&&<div className="home-model-controls-slot" hidden={!modelMedia?.model||!config?.gameDir}><div className="home-model-controls-anchor" ref={setModelDockHost}/></div>}

        </section>
        ) : null}

        <section className={`content-shell ${activePage === "home" ? "home-layout" : "page-layout"}`}>
          {activePage === "home" ? (
            <>
              <div className="home-stage glass">
                <div className="state-cluster">
                  <div className="home-main-fill" />
                  <div className="action-stack">
                    <div className="summary-block compact-status">
                      <span className={`dot ${network.connected ? "online" : "offline"}`} />
                      <div className="network-copy">
                        <div className="summary-title">联机状态</div>
                        <div className="summary-value">
                          {session ? network.status : "登录后可联机"}
                        </div>
                      </div>
                      {boot?.bundled ? <button ref={voice.triggerRef} className="network-update" onClick={() => setVoiceLobbyOpen(true)} type="button">语音房间</button> : <button className="network-update" disabled={updateChecking || updateRunning} onClick={() => void handleRunUpdate(true)} type="button">一键更新</button>}
                    </div>
                    <div className="voice-action">
                      {boot?.bundled ? <button className="stack-action" type="button" disabled={updateRunning || updateChecking || Boolean(busyMessage)} onClick={() => openEditions()}>
                        <ArrowLeftRight className="stack-action-icon" aria-hidden="true" /><span>更换版本</span>
                      </button> : <button ref={voice.triggerRef} className={`stack-action voice-entry ${voice.state.connected ? "voice-active" : ""}`} aria-expanded={voiceLobbyOpen} aria-controls="voice-room-lobby"
                        title={voice.selected ? `当前房间：${voice.state.channel || "正在连接"}` : "打开语音房间大厅"} onClick={() => setVoiceLobbyOpen(true)} type="button">
                        <Headset className="stack-action-icon" aria-hidden="true" />
                        <span>{voice.state.transmitting ? "● 正在发言" : "语音交流"}{voice.snapshot.invitations.length > 0 && <small className="voice-invite-count">{voice.snapshot.invitations.length} 份邀请</small>}</span>
                      </button>}
                    </div>
                    {MODEL_EXPERIENCE_ENABLED&&<div ref={setModelControlsHost} className="model-button-slot"/>}
                    <button className="stack-action" onClick={() => setActivePage("settings")} type="button">
                      <Settings className="stack-action-icon" aria-hidden="true" /><span>游戏设置</span>
                    </button>
                    <button
                      className={`start-button ${boot?.gamePath.valid ? "" : "disabled"}`}
                      disabled={!boot?.gamePath.valid || updateChecking || updateRunning}
                      onClick={() => void handleStartGame()}
                      type="button"
                    >
                      开始游戏
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : null}

          {activePage === "players" ? (
            <section className="page-card glass">
              <div className="page-header">
                <div>
                  <div className="section-title">在线玩家列表</div>
                  <div className="section-subtitle">大厅玩家优先，按名称排列</div>
                </div>
                <div className="page-actions">
                  <button className="mini-action" onClick={() => void refreshPlayers()} type="button">
                    刷新
                  </button>
                  <button className="mini-action mini-secondary" onClick={() => setActivePage("home")} type="button">
                    返回首页
                  </button>
                </div>
              </div>
              <div className="players-table glass-lite">
                <div className="players-head">
                  <span>玩家</span>
                  <span>启动器版本 / 游戏版本</span>
                  <span>战力</span>
                  <span>等级</span>
                  <span>胜率</span>
                  <span>游戏版本</span>
                  <span>状态</span>
                </div>
                {sortOnlinePlayers(players, session?.username)
                  .map((player) => (
                    <div className="players-row" key={player.username}>
                      <span className="players-user">
                        <img
                          alt={player.username}
                          className="avatar"
                          src={
                            getAvatarUrl(player.avatar) ||
                            `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(player.username)}`
                          }
                        />
                        {player.username}
                      </span>
                      <span className="players-versions">{player.launcherVersion || "未上报"} / {player.gameVersion || "未上报"}</span>
                      <span>{player.combatPower}</span>
                      <span>{player.rankTier || "-"}</span>
                      <span>{computeWinRate(player)}</span>
                      <PlayerEdition player={player} local={player.username === session?.username ? config?.edition : undefined} />
                      <span className={player.launcherStatus === "游戏中" ? "text-red-300" : player.launcherStatus === "人机局" ? "launcher-status-ai" : player.launcherStatus === "状态待确认" ? "text-amber-300" : player.launcherStatus === "房间内" ? "text-sky-300" : player.launcherStatus === "大厅" ? "text-yellow-300" : "text-green-300"}>{player.launcherStatus}</span>
                    </div>
                  ))}
              </div>
            </section>
          ) : null}

          {activePage === "updates" ? (
            <section className="page-card glass">
              <div className="page-header">
                <div>
                  <div className="section-title">{boot?.bundled ? (config?.edition === "mod" ? "魔改版" : "远航版") : "游戏"}更新中心</div>
                  <div className="section-subtitle" title={config?.gameUpdateV2?.repoId}>校验并更新当前游戏文件{config?.gameUpdateV2 ? " · 已连接更新工坊" : ""}</div>
                </div>
                <div className="page-actions">
                  {isolatedRun && <button className="mini-action" disabled={updateChecking || updateRunning} onClick={() => void handleImportGameUpdateSource()} type="button">导入游戏更新源</button>}
                  <button className="mini-action" disabled={updateChecking || updateRunning} onClick={() => void refreshUpdateInfo(false)} type="button">
                    检查更新
                  </button>
                  <button className="mini-action mini-secondary" onClick={() => setActivePage("home")} type="button">
                    返回首页
                  </button>
                </div>
              </div>
              <div className="update-meta">
                <div className="summary-block glass-lite">
                  <div>
                    <div className="summary-title">当前游戏版本</div>
                    <div className="summary-value">{installedVersion}</div>
                  </div>
                </div>
                <div className="summary-block glass-lite">
                  <div>
                    <div className="summary-title">目标游戏版本</div>
                    <div className="summary-value">{updateInfo?.latestVersion || "-"}</div>
                  </div>
                </div>
                <div className="summary-block glass-lite">
                  <div>
                    <div className="summary-title">游戏版本链</div>
                    <div className="summary-value">
                      {updateInfo?.chainVersions.length ? updateInfo.chainVersions.join(" → ") : "已是最新"}
                    </div>
                  </div>
                </div>
                <div className="summary-block glass-lite">
                  <div>
                    <div className="summary-title">游戏更新状态</div>
                    <div className="summary-value">{updateInfo ? (updateInfo.hasGameUpdate ? "有可用更新" : "已是最新") : "等待检查"}</div>
                  </div>
                </div>
              </div>
              {!boot?.bundled && !config?.gameUpdateV2 && <div className="launcher-update-panel glass-lite">
                <div className="launcher-update-head">
                  <div>
                    <div className="summary-title">启动器安装包自更新</div>
                    <div className="launcher-update-message">{launcherInstallerUpdate.message}</div>
                  </div>
                  <div className="launcher-update-actions">
                    <button
                      className="mini-action"
                      disabled={launcherInstallerBusy || launcherInstallerUpdate.status === "installing"}
                      onClick={() => void handleCheckLauncherInstaller()}
                      type="button"
                    >
                      重新检查并下载
                    </button>
                    <button
                      className="mini-action primary-glow"
                      disabled={launcherInstallerBusy || launcherInstallerUpdate.status !== "ready"}
                      onClick={() => void handleInstallLauncherInstaller()}
                      type="button"
                    >
                      立即安装已下载更新
                    </button>
                  </div>
                </div>
                <div className="launcher-update-grid">
                  <div className="launcher-update-item">
                    <span>当前版本</span>
                    <strong>{launcherInstallerCurrentVersion}</strong>
                  </div>
                  <div className="launcher-update-item">
                    <span>可用版本</span>
                    <strong>{launcherInstallerUpdate.availableVersion || "无"}</strong>
                  </div>
                  <div className="launcher-update-item">
                    <span>发布时间</span>
                    <strong>{formatUpdateDate(launcherInstallerUpdate.pubDate)}</strong>
                  </div>
                  <div className="launcher-update-item">
                    <span>下载进度</span>
                    <strong>
                      {launcherInstallerUpdate.status === "downloading" || launcherInstallerUpdate.status === "ready"
                        ? `${Math.round(launcherInstallerUpdate.progress)}%`
                        : "-"}
                    </strong>
                  </div>
                </div>
                {(launcherInstallerUpdate.status === "downloading" || launcherInstallerUpdate.status === "ready") && (
                  <div className="launcher-update-progress-shell">
                    <div
                      className="launcher-update-progress-bar"
                      style={{ width: `${Math.max(4, launcherInstallerUpdate.progress)}%` }}
                    />
                  </div>
                )}
                {launcherInstallerUpdate.totalBytes ? (
                  <div className="launcher-update-extra">
                    已下载 {formatBytes(launcherInstallerUpdate.downloadedBytes)} / {formatBytes(launcherInstallerUpdate.totalBytes)}
                  </div>
                ) : null}
                {launcherInstallerUpdate.notes ? (
                  <div className="launcher-update-notes">{launcherInstallerUpdate.notes}</div>
                ) : null}
                {launcherInstallerUpdate.errorMessage ? (
                  <div className="note-line">{launcherInstallerUpdate.errorMessage}</div>
                ) : null}
              </div>}
              <div className="update-actions-row">
                <button
                  className="mini-action primary-glow"
                  disabled={updateRunning || updateChecking || !boot?.gamePath.valid}
                  onClick={() => void handleRunUpdate(true)}
                  type="button"
                >
                  一键强制更新
                </button>
                <button
                  className="mini-action"
                  disabled={updateRunning || updateChecking}
                  onClick={() => void handleRunUpdate(false)}
                  type="button"
                >
                  自动更新当前游戏版本链
                </button>
              </div>
              <div className="log-panel glass-lite">
                {updateEvents.length === 0 ? (
                  <div className="board-empty">等待更新事件...</div>
                ) : (
                  updateEvents.slice().reverse().map((event, index) => (
                    <div className="log-line" key={`${event.stage}-${index}`}>
                      <span className="log-stage">{event.stage}</span>
                      <span className="log-message">{event.message}</span>
                      <span className="log-progress">{Math.round(event.progress)}%</span>
                    </div>
                  ))
                )}
              </div>
              {updateInfo?.notes?.length ? (
                <div className="notes-panel">
                  {updateInfo.notes.map((note) => (
                    <div key={note} className="note-line">
                      {note}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {activePage === "settings" ? (
            <section className="page-card glass settings-page">
              {config ? (
                <>
                  <div className="settings-tabs" role="tablist" aria-label="设置分类">
                    <button
                      className={`settings-tab ${settingsTab === "basic" ? "active" : ""}`}
                      onClick={() => setSettingsTab("basic")}
                      type="button"
                    >
                      普通设置
                    </button>
                    <button
                      className={`settings-tab ${settingsTab === "display" ? "active" : ""}`}
                      onClick={() => setSettingsTab("display")}
                      type="button"
                    >
                      显示设置
                    </button>
                    <button className={`settings-tab ${settingsTab === "gameBackground" ? "active" : ""}`} onClick={() => setSettingsTab("gameBackground")} type="button">游戏背景</button>
                    <button className={`settings-tab ${settingsTab === "audio" ? "active" : ""}`} onClick={() => setSettingsTab("audio")} type="button">声音设置</button>
                    <button className={`settings-tab ${settingsTab === "hotkeys" ? "active" : ""}`} onClick={() => setSettingsTab("hotkeys")} type="button">快捷键</button>
                    <button className={`settings-tab ${settingsTab === "plugins" ? "active" : ""}`} onClick={() => setSettingsTab("plugins")} type="button">插件</button>
                    <button className={`settings-tab ${settingsTab === "settlement" ? "active" : ""}`} onClick={() => setSettingsTab("settlement")} type="button">截图结算</button>
                  </div>
                  <div className={`settings-scroll ${settingsTab === "hotkeys" ? "hotkeys-host" : settingsTab === "display" ? "display-settings-host" : settingsTab === "audio" ? "audio-settings-host" : ""}`} key={settingsTab}>
                    {settingsTab === "gameBackground" ? <GameBackgroundSettings gameDir={config.gameDir} /> : null}
                    <SettlementVision config={config} visible={settingsTab === "settlement"} onChange={setConfig} />
                    {settingsTab === "hotkeys" ? <HotkeySettings ref={hotkeySettingsRef} onSaveStateChange={setHotkeySaveState} /> : null}
                    {settingsTab === "audio" ? <AudioSettings ref={audioSettingsRef} onSaveStateChange={setAudioSaveState} voiceSettings={<VoiceSettings voice={voice} />} /> : null}


                  {settingsTab === "plugins" ? <PluginSettings config={config} onChange={saved=>{setConfig(saved);setBoot(current=>current?{...current,config:saved}:current);}} onRecording={()=>setSettingsTab("recording")}/> : null}
                  {settingsTab === "display" ? (
                    <div className="display-settings-page">
                    <div className="display-settings-sidebar" aria-label="显示与背景选择">
                    <section className="settings-section glass-lite display-game-section" aria-label="游戏显示设置">
                      <div className="settings-section-header">
                        <div>
                          <div className="section-title">游戏显示设置</div>
                          <div className="section-subtitle">保存后，下次启动游戏时应用。</div>
                        </div>
                      </div>
                      {gameDisplayLoading ? <div className="board-empty">正在读取游戏配置...</div> : null}
                      {gameDisplaySettings ? (
                        <div className="settings-grid">
                          <label className="field-card glass-lite">
                            <span>显示模式</span>
                            <select value={gameDisplaySettings.windowMode} onChange={(event) => setGameDisplaySettings((current) => current ? { ...current, windowMode: Number(event.target.value) } : current)}>
                              <option value={0}>全屏</option>
                              <option value={2}>无边框窗口</option>
                              <option value={1}>窗口化</option>
                            </select>
                          </label>
                          <label className="field-card glass-lite">
                            <span>游戏分辨率组</span>
                            <select title={gameDisplaySettings.resolutionGroup===99?"自定义分辨率":GAME_RESOLUTION_GROUPS[gameDisplaySettings.resolutionGroup]} value={gameDisplaySettings.resolutionGroup} onChange={(event) => setGameDisplaySettings((current) => current ? { ...current, resolutionGroup: Number(event.target.value) } : current)}>
                              {GAME_RESOLUTION_GROUPS.map((label, index) => <option key={index} value={index}>{index === 0 ? label : `第 ${index} 组 · ${label.split(" / ")[0]}${index === 21 ? "（通用）" : ""}`}</option>)}
                              <option value={99}>自定义（需使用补丁配置工具设定）</option>
                            </select>
                            <small className="display-resolution-detail" title={gameDisplaySettings.resolutionGroup===99?"自定义分辨率需先通过补丁配置工具设置。":GAME_RESOLUTION_GROUPS[gameDisplaySettings.resolutionGroup]}>{gameDisplaySettings.resolutionGroup === 99 ? "自定义分辨率需先通过补丁配置工具设置。" : GAME_RESOLUTION_GROUPS[gameDisplaySettings.resolutionGroup]}</small>
                          </label>
                        </div>
                      ) : null}
                    </section>
                    {MODEL_EXPERIENCE_ENABLED&&<div ref={setModelSettingsHost} className="display-background-host"/>}
                    {!MODEL_EXPERIENCE_ENABLED&&<section className="settings-section glass-lite display-legacy-background" aria-label="启动器背景">
                      <div className="settings-section-header"><div><div className="section-title">启动器背景</div><div className="section-subtitle">选择背景图片或视频，并查看应用效果。</div></div></div>
                      <div className="settings-grid">
                    <label className="field-card glass-lite">
                      <span>背景类型</span>
                      <select
                        value={config.backgroundType}
                        onChange={(event) =>
                          setConfig((current) =>
                            current
                              ? {
                                  ...current,
                                  backgroundType: event.target.value as AppConfig["backgroundType"]
                                }
                              : current
                          )
                        }
                      >
                        <option value="default">默认背景</option>
                        <option value="image">背景图片</option>
                        <option value="video">背景视频</option>
                      </select>
                    </label>
                    <label className="field-card glass-lite">
                      <span>{`背景模糊度 ${Math.round(config.backgroundBlur)}px`}</span>
                      <div className="field-range">
                        <input
                          max={24}
                          min={0}
                          step={1}
                          type="range"
                          value={config.backgroundBlur}
                          onChange={(event) =>
                            setConfig((current) =>
                              current
                                ? {
                                    ...current,
                                    backgroundBlur: Number(event.target.value)
                                  }
                                : current
                            )
                          }
                        />
                        <strong>{Math.round(config.backgroundBlur)}px</strong>
                      </div>
                    </label>
                    {config.backgroundType === "image" ? (
                      <label className="field-card glass-lite">
                        <span>背景图片</span>
                        <div className="field-inline">
                          <input readOnly value={config.backgroundImagePath} />
                          <button
                            className="mini-action"
                            onClick={() => void handlePickBackground("image")}
                            type="button"
                          >
                            浏览
                          </button>
                        </div>
                      </label>
                    ) : null}
                    {config.backgroundType === "video" ? (
                      <label className="field-card glass-lite">
                        <span>背景视频</span>
                        <div className="field-inline">
                          <input readOnly value={config.backgroundVideoPath} />
                          <button
                            className="mini-action"
                            onClick={() => void handlePickBackground("video")}
                            type="button"
                          >
                            浏览
                          </button>
                        </div>
                      </label>
                    ) : null}
                      </div>
                    </section>}
                    </div>
                    <aside className="display-settings-preview glass-lite" aria-label="背景预览窗">
                      {MODEL_EXPERIENCE_ENABLED?<div ref={setModelSettingsPreviewHost} className="display-preview-host"/>:<>
                    <div className="field-card glass-lite background-preview-card">
                      <div className="background-preview-header">
                        <span>背景预览</span>
                        <button className="text-button" onClick={handleResetBackground} type="button">
                          恢复默认背景
                        </button>
                      </div>
                      <div className="background-preview-shell">
                        {(config.backgroundType === "image" || config.backgroundType === "default") && backgroundImageSrc ? (
                          <img alt="背景图片预览" className="background-preview-media" src={backgroundImageSrc} />
                        ) : null}
                        {config.backgroundType === "video" && backgroundVideoSrc ? (
                          <video
                            autoPlay
                            className="background-preview-media"
                            loop
                            muted
                            playsInline
                            src={backgroundVideoSrc}
                          />
                        ) : null}
                        {!backgroundImageSrc && !backgroundVideoSrc ? (
                          <div className="background-preview-empty">当前使用默认科技背景</div>
                        ) : null}
                      </div>
                    </div>
                      </>}
                    </aside>
                    </div>
                  ) : null}

                  {settingsTab === "recording" && config.recordingPluginEnabled ? (
                  <div className="settings-section glass-lite">
                    <div className="settings-section-header">
                      <div>
                        <div className="section-title">自动录制</div>
                        <div className="section-subtitle">在设置页统一管理录像目录、快捷键、开关、整局录像和录像编辑</div>
                      </div>
                      <button className="mini-action mini-secondary" onClick={() => void refreshRecordingContent(true)} type="button">
                        刷新状态
                      </button>
                    </div>
                    <div className="recording-control-card settings-recording-card">
                      <div className="recording-control-top">
                        <span className={`dot ${config.recordingAutoRecord ? "online" : "offline"}`} />
                        <div>
                          <strong>启动游戏时自动录制</strong>
                          <span>{recordingReady ? "Segra 托管引擎可用" : recordingStatusState?.message || "等待配置"}</span>
                        </div>
                        <button
                          className={`toggle-switch ${config.recordingAutoRecord ? "on" : ""}`}
                          onClick={() => void handleToggleAutoRecord(!config.recordingAutoRecord)}
                          type="button"
                        >
                          <span />
                          <strong>{config.recordingAutoRecord ? "开" : "关"}</strong>
                        </button>
                      </div>
                      <div className="recording-status-grid">
                        <div>
                          <span>保存盘占用</span>
                          <strong className={recordingDiskFull ? "error-text" : ""}>
                            {recordingDiskUsed == null ? "-" : `${recordingDiskUsed.toFixed(1)}%`}
                          </strong>
                        </div>
                        <div>
                          <span>录制状态</span>
                          <strong>{recordingStatusState?.isRecording ? "录制中" : "空闲"}</strong>
                        </div>
                        <div>
                          <span>快捷键</span>
                          <strong>{formatHotkey(config.recordingHotkeyKeys ?? [120])}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="settings-recording-grid">
                      <div className="field-card recording-field">
                        <span>游戏录像保存地址</span>
                        <div className="field-inline">
                          <input readOnly value={config.recordingSaveDir} />
                          <button className="mini-action" onClick={() => void handlePickRecordingDirectory(false)} type="button">
                            浏览
                          </button>
                        </div>
                      </div>
                      <label className="field-card recording-field">
                        <span>录制方式</span>
                        <select
                          value={config.recordingGameProcessOnly ? "game-process" : "selected-display"}
                          onChange={(event) =>
                            setConfig((current) =>
                              current
                                ? {
                                    ...current,
                                    recordingGameProcessOnly: event.target.value !== "selected-display"
                                  }
                                : current
                            )
                          }
                        >
                          <option value="game-process">仅录制游戏进程</option>
                          <option value="selected-display">录制所选显示器</option>
                        </select>
                      </label>
                      <label className="field-card recording-field">
                        <span>目标显示器</span>
                        <select
                          disabled={recordingDisplaySelectDisabled}
                          value={recordingSelectedDisplayValue}
                          onChange={(event) =>
                            setConfig((current) => {
                              if (!current) {
                                return current;
                              }
                              const nextDeviceId = event.target.value;
                              const nextDisplay =
                                nextDeviceId && nextDeviceId !== "__waiting__"
                                  ? recordingDisplayOptions.find(
                                      (display) => display.deviceId === nextDeviceId
                                    ) ?? null
                                  : null;
                              return {
                                ...current,
                                recordingSelectedDisplay: nextDisplay
                              };
                            })
                          }
                        >
                          {!recordingDisplayListReady && !config.recordingSelectedDisplay ? (
                            <option value="__waiting__">等待 Segra 启动后可选</option>
                          ) : null}
                          <option value="">自动选择显示器</option>
                          {recordingDisplayOptions.map((display) => (
                            <option key={display.deviceId} value={display.deviceId}>
                              {formatRecordingDisplayLabel(display)}
                              {recordingSelectedDisplayMissing &&
                              display.deviceId === config.recordingSelectedDisplay?.deviceId
                                ? "（当前不可用）"
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field-card recording-field">
                        <span>捕获方式</span>
                        <select
                          disabled={config.recordingGameProcessOnly}
                          value={config.recordingDisplayCaptureMethod}
                          onChange={(event) =>
                            setConfig((current) =>
                              current
                                ? {
                                    ...current,
                                    recordingDisplayCaptureMethod: event.target
                                      .value as AppConfig["recordingDisplayCaptureMethod"]
                                  }
                                : current
                            )
                          }
                        >
                          {RECORDING_CAPTURE_METHOD_OPTIONS.map((method) => (
                            <option key={method} value={method}>
                              {method}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="field-card recording-field">
                        <span>录制快捷键</span>
                        <button
                          className={`hotkey-button ${recordingHotkeyCapturing ? "capturing" : ""}`}
                          onClick={() => setRecordingHotkeyCapturing(true)}
                          type="button"
                        >
                          {recordingHotkeyCapturing ? "按下新的快捷键" : formatHotkey(config.recordingHotkeyKeys)}
                        </button>
                      </div>
                    </div>
                    <div className="settings-recording-actions">
                      <button className="mini-action" onClick={() => void handleOpenRecordingEditor()} type="button">
                        游戏录像编辑
                      </button>
                      <button className="mini-action mini-secondary" onClick={() => void handlePickRecordingDirectory(false)} type="button">
                        选择录像目录
                      </button>
                    </div>
                    <div className="settings-recording-list recording-list session-list">
                      {sessionItems.map((item) => (
                        <button
                          className="recording-card compact"
                          key={`${item.filePath}-${item.createdAt}`}
                          onClick={() => setSelectedRecording(item)}
                          type="button"
                        >
                          <span className="recording-card-body">
                            <strong>{item.title || item.fileName || "整局录像"}</strong>
                            <span>{formatRecordingDate(item.createdAt)} · {formatRecordingDuration(String(item.duration ?? ""))}</span>
                          </span>
                        </button>
                      ))}
                      {sessionItems.length === 0 ? (
                        <div className="board-empty">
                          {recordingLoading ? "正在同步整局录像..." : "暂无自动录制的整局录像"}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  ) : null}

                  {settingsTab === "basic" ? (
                  <div className="settings-grid">
                    <label className="field-card glass-lite">
                      <span>游戏路径</span>
                      <div className="field-inline">
                        <input aria-label="当前游戏路径" title={config.gameDir || boot?.gamePath.gameDir || ""} readOnly value={config.gameDir || boot?.gamePath.gameDir || ""} />
                        <button className="mini-action" onClick={() => boot?.bundled ? openEditions() : void handlePickGameDirectory()} type="button">
                          {boot?.bundled ? "更换版本" : "更换路径"}
                        </button>
                      </div>
                    </label>
                    <label className="field-card glass-lite">
                      <span>启动程序</span>
                      <input readOnly value={config.gameExe || "EE2X.exe"} />
                    </label>
                    <label className="field-card glass-lite">
                      <span>启动器窗口分辨率</span>
                      <select
                        value={config.preferredResolution}
                        onChange={(event) =>
                          setConfig((current) =>
                            current ? { ...current, preferredResolution: event.target.value } : current
                          )
                        }
                      >
                        {RESOLUTION_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field-card glass-lite">
                      <span>更新频道</span>
                      <input
                        value={config.updateChannel}
                        onChange={(event) =>
                          setConfig((current) =>
                            current ? { ...current, updateChannel: event.target.value } : current
                          )
                        }
                      />
                    </label>
                    <label className="field-card glass-lite">
                      <span>关闭行为</span>
                      <select
                        value={config.closeAction}
                        onChange={(event) =>
                          setConfig((current) =>
                            current
                              ? {
                                  ...current,
                                  closeAction: event.target.value as CloseAction
                                }
                              : current
                          )
                        }
                      >
                        <option value="exit">退出程序</option>
                        <option value="minimize">最小化到托盘</option>
                      </select>
                    </label>
                    <label className="field-card glass-lite">
                      <span>自动联机</span>
                      <select
                        value={config.autoConnect ? "on" : "off"}
                        onChange={(event) =>
                          setConfig((current) =>
                            current
                              ? { ...current, autoConnect: event.target.value === "on" }
                              : current
                          )
                        }
                      >
                        <option value="on">开</option>
                        <option value="off">关</option>
                      </select>
                    </label>
                    <label className="field-card glass-lite">
                      <span>开机自启</span>
                      <select
                        disabled={!autostartReady}
                        value={autostartEnabled ? "on" : "off"}
                        onChange={(event) => setAutostartEnabled(event.target.value === "on")}
                      >
                        <option value="on">开</option>
                        <option value="off">关</option>
                      </select>
                    </label>
                    <div className="settings-tools">
                      <button className="mini-action" onClick={() => void openConfigDirectory()} type="button">
                        打开配置目录
                      </button>
                    </div>
                  </div>
                  ) : null}
                </div>
                </>
              ) : null}
            </section>
          ) : null}
        </section>
      </main>
      </>
      )}

      {selectedRecording ? (
        <div className="overlay recording-overlay" onClick={() => setSelectedRecording(null)}>
          <div
            className="modal glass recording-video-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="recording-video-header">
              <div>
                <div className="modal-title">{selectedRecording.title || selectedRecording.fileName || "游戏录像"}</div>
                <div className="section-subtitle">
                  {formatRecordingType(selectedRecording.type)} · {formatRecordingDate(selectedRecording.createdAt)}
                </div>
              </div>
              <div className="recording-video-controls">
                <div className="recording-speed-group">
                  {RECORDING_PLAYBACK_RATE_OPTIONS.map((rate) => (
                    <button
                      className={`mini-action recording-speed-button ${
                        recordingPlaybackRate === rate ? "active" : "mini-secondary"
                      }`}
                      key={`speed-${rate}`}
                      onClick={() => handleRecordingPlaybackRateChange(rate)}
                      type="button"
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
                <div className="modal-actions">
                  <button className="mini-action" onClick={() => void handleRecordingFullscreen()} type="button">
                    全屏
                  </button>
                  <button className="mini-action mini-secondary" onClick={() => setSelectedRecording(null)} type="button">
                    关闭
                  </button>
                </div>
              </div>
            </div>
            <div className="recording-video-shell" ref={recordingPlayerRef}>
              {selectedRecordingVideoSrc ? (
                <video
                  autoPlay
                  className="recording-video-player"
                  controls
                  onLoadedMetadata={() => {
                    if (recordingVideoRef.current) {
                      recordingVideoRef.current.playbackRate = recordingPlaybackRate;
                    }
                  }}
                  ref={recordingVideoRef}
                  src={selectedRecordingVideoSrc}
                />
              ) : (
                <div className="board-empty">录像文件路径不可用</div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {(busyMessage || errorMessage || loginNotice) && (
        <div className="status-bar glass">
          {busyMessage ? <span>{busyMessage}</span> : null}
          {loginNotice ? <span>{loginNotice}</span> : null}
          {errorMessage ? <span className="error-text">{errorMessage}</span> : null}
          {errorMessage ? (
            <button className="text-button" onClick={() => setErrorMessage("")} type="button">
              关闭
            </button>
          ) : null}
        </div>
      )}

      {startupAuthBusy && (
        <div className="overlay">
          <div className="modal glass onboarding-modal" role="status">
            <div className="modal-title">正在确认登录状态</div>
            <div className="onboarding-copy onboarding-copy-subtle">启动器正在连接账号服务器。确认成功后才会启用联机和数据上报。</div>
          </div>
        </div>
      )}

      {startupUpdateState && !isFirstRunWizardActive && (
        <div className="overlay">
          <div className="modal glass onboarding-modal">
            <div className="modal-title">同步游戏版本</div>
            <div className="modal-body onboarding-body">
              <div className="onboarding-copy">
                启动时检测到需要校验或同步游戏版本。为避免玩家版本不统一，当前必须先完成更新后才能继续使用软件。
              </div>
              {startupUpdateState === "checking" ? (
                <div className="profile-note">正在检查更新，请稍候...</div>
              ) : null}
              {startupUpdateState === "updating" ? (
                <div className="log-panel glass-lite startup-update-log">
                  {updateEvents.length === 0 ? (
                    <div className="board-empty">正在准备更新任务...</div>
                  ) : (
                    updateEvents.slice().reverse().map((event, index) => (
                      <div className="log-line" key={`startup-${event.stage}-${index}`}>
                        <span className="log-stage">{event.stage}</span>
                        <span className="log-message">{event.message}</span>
                        <span className="log-progress">{Math.round(event.progress)}%</span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
              {startupUpdateState === "error" ? (
                <div className="profile-note">
                  {startupUpdateError || "无法完成启动时版本同步，请重试。"}
                </div>
              ) : null}
            </div>
            {startupUpdateState === "error" ? (
              <div className="modal-actions">
                <button className="mini-action primary-glow" onClick={() => void enforceStartupUpdate()} type="button">
                  重试同步
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {onboardingStep === "pickGameDir" && !isFirstRunWizardActive && (
        <div className="overlay">
          <div className="modal glass onboarding-modal">
            <div className="modal-title">选择游戏根目录</div>
            <div className="modal-body onboarding-body">
              <div className="onboarding-copy">
                请选择 Empire Earth II 游戏根目录（包含 EE2X.exe 的文件夹）。
              </div>
              <div className="onboarding-copy onboarding-copy-subtle">
                根目录标记：EE2X.exe / EE2.exe / UnofficialVersionConfig.txt / zips_ee2x / Unofficial Patch Files
              </div>
            </div>
            <div className="modal-actions">
              <button className="mini-action primary-glow" onClick={() => void handlePickGameDirectory()} type="button">
                选择游戏根目录
              </button>
            </div>
          </div>
        </div>
      )}

      {onboardingStep === "auth" && !isFirstRunWizardActive && createPortal((
        <div className="overlay auth-login-overlay">
          <div className={`modal glass onboarding-modal auth-login-modal${rememberedAccount ? " saved-login-modal" : ""}`}>
            {rememberedAccount ? renderRememberedLogin() : (
            <>
            <div className="modal-title">{authMode === "login" ? "登录账号" : "注册账号"}</div>
            <div className="modal-body onboarding-body">
              <div className="onboarding-copy onboarding-copy-subtle">
                本次更新需要在启动器内重新验证账号。服务器确认后才启用联机与数据上报。
              </div>
              {authMode === "login" ? (
                <>
                  <input
                    placeholder="用户名"
                    value={loginForm.username}
                    onChange={(event) => setLoginForm((current) => ({ ...current, username: event.target.value }))}
                  />
                  <input
                    placeholder="密码"
                    type="password"
                    value={loginForm.password}
                    onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
                  />
                  <div className="launcher-auth-options">
                    <label className="launcher-remember-login"><input checked={rememberPassword} onChange={(event) => { setRememberPassword(event.target.checked); if (!event.target.checked) setAutoLoginOnStart(false); }} type="checkbox" /><span>记住密码</span></label>
                    <label className="launcher-remember-login"><input checked={autoLoginOnStart} disabled={!rememberPassword} onChange={(event) => setAutoLoginOnStart(event.target.checked)} type="checkbox" /><span>自动登录</span></label>
                  </div>
                  <div className="launcher-auth-hint">记住密码后，下次可一键登录；自动登录可跳过点击。</div>
                  {authMessage && !authMessage.startsWith("本次更新需要") ? <div className="launcher-auth-message" role="status">{authMessage}</div> : null}
                </>
              ) : (
                <>
                  <div className="register-avatar-block">
                    <input
                      ref={registerAvatarInputRef}
                      accept="image/*"
                      className="avatar-file-input"
                      type="file"
                      onChange={(event) =>
                        void handlePickRegisterAvatar(event.target.files?.[0] ?? null)
                      }
                    />
                    <div className="register-avatar-preview-shell">
                      {registerForm.avatar ? (
                        <img
                          alt="注册头像预览"
                          className="register-avatar-preview"
                          src={registerForm.avatar}
                        />
                      ) : (
                        <div className="register-avatar-empty">头像</div>
                      )}
                      <button
                        className="mini-action mini-secondary register-avatar-button"
                        onClick={() => registerAvatarInputRef.current?.click()}
                        type="button"
                      >
                        选择头像
                      </button>
                    </div>
                  </div>
                  <input
                    placeholder="用户名"
                    value={registerForm.username}
                    onChange={(event) => setRegisterForm((current) => ({ ...current, username: event.target.value }))}
                  />
                  <input
                    placeholder="密码"
                    type="password"
                    value={registerForm.password}
                    onChange={(event) => setRegisterForm((current) => ({ ...current, password: event.target.value }))}
                  />
                  {authMessage && <div className="launcher-auth-message" role="alert">{authMessage}</div>}
                </>
              )}
            </div>
            <div className="auth-mode-switch launcher-auth-actions">
              <button className={resolveAuthTabClass("login", authMode)} disabled={Boolean(busyMessage)} onClick={() => handleAuthButton("login")} type="button">登录</button>
              <button className={resolveAuthTabClass("register", authMode)} disabled={Boolean(busyMessage)} onClick={() => handleAuthButton("register")} type="button">{registerButtonLabel}</button>
            </div>
            </>
            )}
          </div>
        </div>
      ), document.body)}

      {profileOpen && session && createPortal((
        <div className="launcher-archive-overlay" role="dialog" aria-modal="true" aria-label="玩家详情">
          <PlayerProfile userId={session.userId} onClose={() => setProfileOpen(false)}
            accountContent={<><div className="profile-page-head"><p>个人资料 / PROFILE</p><h1>{profile?.username || session.username} 的魔改档案</h1><span>{profile?.signature || "尚未留下个性签名"}</span></div>
                    <div className="profile-metrics">
                      <article><span>竞技战力</span><strong>{profile?.combatPower ?? 0}</strong><small>{profile?.rankTier || "未定级"}</small></article>
                      <article><span>累计胜场</span><strong>{profile?.rankWins ?? 0}</strong><small>天梯战绩</small></article>
                      <article><span>在线时长</span><strong>{profile ? formatDurationFrom(new Date(clock - profile.totalRuntimeSeconds * 1000).toISOString(), clock) : "--:--:--"}</strong><small>启动器累计</small></article>
                    </div>
                    <section className="profile-section">
                      <div className="profile-section-title"><div><span>IDENTITY</span><h3>指挥官身份</h3></div><b>自动同步</b></div>
                      <div className="profile-details">
                        <div><span>账号 ID</span><strong>#{profile?.id ?? "-"}</strong></div>
                        <div><span>游戏名称</span><strong className="identity-name-list">{identityHistory?.gameNames.length ? identityHistory.gameNames.map((item) => <b className={item.isCurrent ? "current" : ""} key={`${item.name}-${item.firstSeenAt}`}>{item.name}{item.isCurrent ? " · 当前" : ""}</b>) : "下次启动游戏时自动绑定"}</strong></div>
                        <div><span>启动器曾用名</span><strong className="identity-name-list">{identityHistory?.launcherNames.filter((item) => !item.isCurrent).length ? identityHistory.launcherNames.filter((item) => !item.isCurrent).map((item) => <b key={`${item.name}-${item.firstSeenAt}`}>{item.name}</b>) : "暂无曾用名"}</strong></div>
                      </div>
                    </section>
                    <section className="profile-section">
                      <div className="profile-section-title"><div><span>ACCOUNT RECORD</span><h3>账户记录</h3></div></div>
                      <div className="profile-records"><div><span>注册时间</span><strong>{formatProfileDate(profile?.registerTime)}</strong></div><div><span>上次登录</span><strong>{formatProfileDate(profile?.lastLogin)}</strong></div><div><span>最后活跃</span><strong>{formatProfileDate(profile?.lastSeen)}</strong></div><div><span>登录 IP</span><strong>{profile?.ip || "-"}</strong></div></div>
                    </section>
                    {profileLoading ? <div className="profile-feedback">正在同步个人资料...</div> : null}
                    {profile?.notice ? <div className="profile-feedback">{profile.notice}</div> : null}
</>}
            securityContent={<><div className="profile-page-head"><p>账户安全 / SECURITY</p><h1>管理头像与登录密码</h1><span>账户修改将直接同步至魔改服务器。</span></div>
                    <section className="profile-section profile-editor">
                      <div className="profile-section-title"><div><span>AVATAR</span><h3>修改头像</h3></div><b>JPG / PNG / WebP · 最大 2 MB</b></div>
                      <div className="avatar-editor">
                        <img alt="头像预览" src={profileAvatarPreview || getAvatarUrl(profile?.avatar || session.avatar) || `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(session.username)}`} />
                        <div><p>选择新图片后可先预览，确认无误再上传。</p><div className="profile-form-actions"><label className="profile-file-button">选择图片<input ref={profileAvatarInputRef} accept="image/jpeg,image/png,image/webp" onChange={(event) => void handlePickProfileAvatar(event.target.files?.[0] || null)} type="file" /></label><button disabled={!profileAvatarPreview || profileActionBusy} onClick={() => void handleUpdateAvatar()} type="button">保存头像</button></div></div>
                      </div>
                    </section>
                    <section className="profile-section profile-editor">
                      <div className="profile-section-title"><div><span>PASSWORD</span><h3>修改密码</h3></div><b>修改后需重新登录</b></div>
                      <div className="password-grid"><label><span>当前密码</span><input autoComplete="current-password" onChange={(event) => setPasswordForm((current) => ({ ...current, current: event.target.value }))} type={showProfilePasswords ? "text" : "password"} value={passwordForm.current} /></label><label><span>新密码</span><input autoComplete="new-password" onChange={(event) => setPasswordForm((current) => ({ ...current, next: event.target.value }))} type={showProfilePasswords ? "text" : "password"} value={passwordForm.next} /></label><label><span>确认新密码</span><input autoComplete="new-password" onChange={(event) => setPasswordForm((current) => ({ ...current, confirm: event.target.value }))} type={showProfilePasswords ? "text" : "password"} value={passwordForm.confirm} /></label></div>
                      <div className="password-actions"><label className="password-visibility"><input checked={showProfilePasswords} onChange={(event) => setShowProfilePasswords(event.target.checked)} type="checkbox" /><span>显示密码</span></label><div className="profile-form-actions"><button disabled={profileActionBusy} onClick={() => void handleChangePassword()} type="button">确认修改密码</button></div></div>
                    </section>
                    {profileActionError ? <div className="profile-feedback error">{profileActionError}</div> : null}
                    {profileActionMessage ? <div className="profile-feedback success">{profileActionMessage}</div> : null}
                    <section className="profile-section account-session-actions"><div><span>SESSION</span><h3>登录会话</h3><p>退出后需要重新输入账号和密码才能使用启动器。</p></div><button disabled={profileActionBusy} onClick={() => void handleLogout()} type="button">退出登录</button></section>
</>}
          />
        </div>
      ), document.body)}

      {launcherInstallerForceMode && (
        <div className="overlay">
          <div className="modal glass onboarding-modal">
            <div className="modal-title">同步启动器版本</div>
            <div className="modal-body onboarding-body">
              <div className="onboarding-copy">
                为确保客户端版本一致，当前必须先完成启动器更新后才能继续使用软件。
              </div>
              {launcherInstallerUpdate.status === "checking" ? (
                <div className="profile-note">正在检查启动器更新，请稍候...</div>
              ) : null}
              {launcherInstallerUpdate.status === "downloading" ? (
                <>
                  <div className="profile-note">{launcherInstallerUpdate.message}</div>
                  <div className="launcher-update-progress-shell force-launcher-progress">
                    <div
                      className="launcher-update-progress-bar"
                      style={{ width: `${Math.max(4, launcherInstallerUpdate.progress)}%` }}
                    />
                  </div>
                  {launcherInstallerUpdate.totalBytes ? (
                    <div className="launcher-update-extra">
                      已下载 {formatBytes(launcherInstallerUpdate.downloadedBytes)} / {formatBytes(launcherInstallerUpdate.totalBytes)}
                    </div>
                  ) : null}
                </>
              ) : null}
              {launcherInstallerUpdate.status === "ready" ? (
                <>
                  <div className="profile-note">
                    已下载启动器安装包 {launcherInstallerUpdate.availableVersion}，请立即更新后继续使用软件。
                  </div>
                  {launcherInstallerUpdate.notes ? (
                    <div className="launcher-update-notes">{launcherInstallerUpdate.notes}</div>
                  ) : null}
                </>
              ) : null}
              {launcherInstallerUpdate.status === "installing" ? (
                <div className="profile-note">{launcherInstallerUpdate.message}</div>
              ) : null}
              {launcherInstallerUpdate.status === "error" ? (
                <div className="profile-note">
                  {launcherInstallerUpdate.errorMessage || "启动器更新失败，请重试。"}
                </div>
              ) : null}
            </div>
            <div className="modal-actions">
              {launcherInstallerUpdate.status === "ready" ? (
                <button
                  className="mini-action primary-glow"
                  disabled={launcherInstallerBusy}
                  onClick={() => void handleInstallLauncherInstaller()}
                  type="button"
                >
                  立即更新
                </button>
              ) : null}
              {launcherInstallerUpdate.status === "error" ? (
                <button
                  className="mini-action primary-glow"
                  disabled={launcherInstallerBusy}
                  onClick={() => void enforceLauncherInstallerUpdate()}
                  type="button"
                >
                  重试更新
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {launcherInstallerShouldPrompt && (
        <div className="overlay">
          <div className="modal glass">
            <div className="modal-title">启动器更新已下载完成</div>
            <div className="modal-body">
              <div>检测到新的启动器安装包版本 {launcherInstallerUpdate.availableVersion}。</div>
              <div>{launcherInstallerUpdate.message}</div>
              {launcherInstallerUpdate.notes ? (
                <div className="update-log">
                  <div className="update-log-title">更新说明</div>
                  <div className="launcher-update-notes">{launcherInstallerUpdate.notes}</div>
                </div>
              ) : null}
              <div className="onboarding-copy onboarding-copy-subtle">
                点击“立即更新”后将自动运行安装包并完成无人值守安装，无需再点下一步。
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="mini-action mini-secondary"
                onClick={() => setLauncherInstallerPromptDeferred(true)}
                type="button"
              >
                稍后更新
              </button>
              <button
                className="mini-action primary-glow"
                disabled={launcherInstallerBusy}
                onClick={() => void handleInstallLauncherInstaller()}
                type="button"
              >
                立即更新
              </button>
            </div>
          </div>
        </div>
      )}

      {updateProgressModalOpen && updateRunning && (
        <div className="overlay">
          <div className="modal glass update-progress-modal">
            <div className="update-modal-header">
              <div className="modal-title">正在更新游戏</div>
              <button aria-label="关闭更新详情" className="modal-close" onClick={closeUpdateProgress} type="button">×</button>
            </div>
            <div className="modal-body">
              <div className="onboarding-copy onboarding-copy-subtle">更新正在执行，以下为实时进度详情。</div>
              <div className="log-panel glass-lite update-progress-log">
                {updateEvents.length === 0 ? (
                  <div className="board-empty">正在准备更新任务...</div>
                ) : (
                  updateEvents.slice().reverse().map((event, index) => (
                    <div className="log-line" key={`manual-update-${event.stage}-${index}`}>
                      <span className="log-stage">{event.stage}</span>
                      <span className="log-message">{event.message}</span>
                      <span className="log-progress">{Math.round(event.progress)}%</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {updateLogModalOpen && updateResult && (
        <div className="overlay">
          <div className="modal glass update-log-modal">
            <div className="update-modal-header">
              <div className="modal-title">更新完成</div>
              <button aria-label="关闭更新日志" className="modal-close" onClick={closeUpdateResultAndExit} type="button">×</button>
            </div>
            <div className="modal-body">
              <div>游戏版本已同步到 {updateResult.targetVersion}</div>
              <div>{updateResult.message}</div>
              {updateResult.releaseNotes?.length ? (
                <div className="update-log update-log-server">
                  <div className="update-log-title">服务器更新日志</div>
                  <ul className="update-log-list">
                    {updateResult.releaseNotes.map((entry) => (
                      <li key={`${entry.version}-${entry.publishedAt}`}>
                        <strong>{entry.version}</strong>{entry.notes ? `：${entry.notes}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="onboarding-copy onboarding-copy-subtle">服务器未返回本次更新的文字说明。</div>
              )}
              {updateResult.notes?.length ? (
                <div className="onboarding-copy onboarding-copy-subtle">
                  {updateResult.notes.join("；")}
                </div>
              ) : null}
            </div>
            <div className="modal-actions">
              <button className="mini-action primary-glow" onClick={closeUpdateResultAndExit} type="button">
                已阅
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
