import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { readReportJson } from "./report-read";
import { listen } from "@tauri-apps/api/event";
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as isAutostartEnabled
} from "@tauri-apps/plugin-autostart";
import { open } from "@tauri-apps/plugin-dialog";
import {
  check as checkInstallerUpdate,
  type Update as TauriInstallerUpdate
} from "@tauri-apps/plugin-updater";
import type {
  AppConfig,
  BattleReportAnnouncement,
  BattleReportPayload,
  BootstrapState,
  GameStartResult,
  IdentityHistory,
  LauncherInstallerUpdateState,
  NetworkSnapshot,
  OnlinePlayer,
  RecordingContentPayload,
  RecordingStatus,
  RegisterPayload,
  StartupAuthResult,
  UpdateCheckResult,
  UpdateRunResult,
  UpdateStatusEvent,
  UserProfile,
  UserSession
} from "./types";

export const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const SEGRA_CONTENT_BASE_URL = "http://localhost:2222";

const STORAGE_CONFIG = "ee2x.mod.mock.config";
const STORAGE_USER = "ee2x.mod.mock.user";
const STORAGE_SAVED_LOGIN = "ee2x.mod.mock.saved-login";
const STORAGE_RELEASE = "ee2x.mod.mock.release";
const STORAGE_NETWORK = "ee2x.mod.mock.network";
const STORAGE_AUTOSTART = "ee2x.mod.mock.autostart";
const MOCK_LATEST_VERSION = "v1.0.12";
const MOCK_CHAIN = ["v1.0.10", "v1.0.11", "v1.0.12"];
const MOCK_INSTALLER_CURRENT_VERSION = "1.0.23";
const MOCK_INSTALLER_LATEST_VERSION = "1.0.24";
const DEFAULT_RECORDING_SAVE_DIR = "D:\\game\\游戏录像";
const DEFAULT_NETWORK_SERVER = "129.204.32.182:1666";
const updateListeners = new Set<(event: UpdateStatusEvent) => void>();
let launcherInstallerUpdateState = createLauncherInstallerUpdateState();
let pendingLauncherInstallerUpdate: TauriInstallerUpdate | null = null;

const defaultConfig: AppConfig = {
  gameExe: "EE2X.exe",
  gameExePath: "",
  gameDir: "",
  setupCompleted: false,
  setupPendingAuth: false,
  preferredResolution: "1280x800",
  backgroundType: "default",
  backgroundImagePath: "",
  backgroundVideoPath: "",
  backgroundBlur: 0,
  updateChannel: "stable",
  closeAction: "minimize",
  networkServer: DEFAULT_NETWORK_SERVER,
  autoConnect: true,
  userServerUrl: "http://115.231.35.105:3101",
  updateServerHttp: "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo",
  updateServerWs: "",
  matchmakingUrl: "http://115.231.35.105:4002/matchmaking",
  settlementEnabled: true,
  settlementServerUrl: "http://115.231.35.105:4002",
  settlementAutoRefresh: true,
  settlementRefreshIntervalSeconds: 15,
  settlementConfirmBeforeSubmit: true,
  settlementMinTeamSize: 1,
  settlementMaxTeamSize: 8,
  settlementRequireEqualTeams: false,
  settlementDefaultDurationSeconds: 0,
  settlementVisionEnabled: true,
  settlementVisionHotkeyKeys: [17, 16, 121],
  settlementVisionApiUrl: "http://115.231.35.105:12345",
  settlementVisionApiKey: "",
  settlementVisionModel: "qwen3.5-9b-vlm",
  settlementVisionAutoSubmit: true,
  settlementVisionConfirmBeforeSubmit: false,
  settlementVisionMinConfidence: 0.75,
  recordingSaveDir: DEFAULT_RECORDING_SAVE_DIR,
  recordingAutoRecord: false,
  recordingPluginEnabled: false,
  optionalPluginsMigrated: true,
  liveSandboxAutoStart: true,
  liveDefaultEnabledMigrated: true,
  liveFormalLaunchMigrated: true,
  recordingHotkeyKeys: [120],
  recordingGameProcessOnly: true,
  recordingSelectedDisplay: null,
  recordingDisplayCaptureMethod: "Auto"
};

interface MockReleaseState {
  launcherVersion: string;
  gameVersion: string;
}

interface MockNetworkState {
  connected: boolean;
  virtualIp: string;
  adapterName: string;
  txTotalBytes: number;
  rxTotalBytes: number;
}

function loadStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStored<T>(key: string, value: T) {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(key, JSON.stringify(value));
}

function normalizeRecordingSaveDir(value: unknown) {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : DEFAULT_RECORDING_SAVE_DIR;
}

function emitMockUpdate(event: UpdateStatusEvent) {
  updateListeners.forEach((listener) => listener(event));
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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

function snapshotLauncherInstallerUpdateState(): LauncherInstallerUpdateState {
  return {
    ...launcherInstallerUpdateState
  };
}

async function replacePendingLauncherInstallerUpdate(update: TauriInstallerUpdate | null) {
  if (pendingLauncherInstallerUpdate && pendingLauncherInstallerUpdate !== update) {
    try {
      await pendingLauncherInstallerUpdate.close();
    } catch {
      // ignore stale updater resource cleanup failure
    }
  }
  pendingLauncherInstallerUpdate = update;
}

function loadMockConfig() {
  const raw = loadStored<Partial<AppConfig>>(STORAGE_CONFIG, {});
  const config: AppConfig = {
    ...defaultConfig,
    ...raw,
    backgroundType:
      raw.backgroundType === "image" || raw.backgroundType === "video"
        ? raw.backgroundType
        : "default",
    backgroundImagePath:
      typeof raw.backgroundImagePath === "string" ? raw.backgroundImagePath : "",
    backgroundVideoPath:
      typeof raw.backgroundVideoPath === "string" ? raw.backgroundVideoPath : ""
  };
  // 组网服务器由启动器固定管理，升级时覆盖 localStorage 中的旧值。
  config.networkServer = DEFAULT_NETWORK_SERVER;
  config.updateServerHttp = defaultConfig.updateServerHttp;
  config.updateServerWs = "";
  config.recordingSaveDir = normalizeRecordingSaveDir(raw.recordingSaveDir);
  config.recordingAutoRecord =
    typeof raw.recordingAutoRecord === "boolean" ? raw.recordingAutoRecord : false;
  config.recordingPluginEnabled = raw.optionalPluginsMigrated === true && raw.recordingPluginEnabled === true;
  config.liveSandboxAutoStart = raw.liveDefaultEnabledMigrated !== true || raw.liveSandboxAutoStart !== false;
  config.liveDefaultEnabledMigrated = true;
  config.optionalPluginsMigrated = true;
  config.liveFormalLaunchMigrated = true;
  if (!config.recordingPluginEnabled) config.recordingAutoRecord = false;
  config.recordingHotkeyKeys =
    Array.isArray(raw.recordingHotkeyKeys) && raw.recordingHotkeyKeys.length > 0
      ? raw.recordingHotkeyKeys.filter((key) => Number.isFinite(key))
      : [120];
  config.recordingGameProcessOnly =
    typeof raw.recordingGameProcessOnly === "boolean"
      ? raw.recordingGameProcessOnly
      : true;
  config.recordingSelectedDisplay =
    raw.recordingSelectedDisplay &&
    typeof raw.recordingSelectedDisplay === "object" &&
    typeof raw.recordingSelectedDisplay.deviceId === "string" &&
    typeof raw.recordingSelectedDisplay.deviceName === "string"
      ? {
          deviceName: raw.recordingSelectedDisplay.deviceName,
          deviceId: raw.recordingSelectedDisplay.deviceId,
          isPrimary: Boolean(raw.recordingSelectedDisplay.isPrimary),
          isHdr: Boolean(raw.recordingSelectedDisplay.isHdr)
        }
      : null;
  config.recordingDisplayCaptureMethod =
    raw.recordingDisplayCaptureMethod === "DXGI" ||
    raw.recordingDisplayCaptureMethod === "WGC"
      ? raw.recordingDisplayCaptureMethod
      : "Auto";
  config.setupCompleted =
    typeof raw.setupCompleted === "boolean"
      ? raw.setupCompleted
      : validateMockGamePath(config.gameDir).valid;
  config.setupPendingAuth =
    typeof raw.setupPendingAuth === "boolean" ? raw.setupPendingAuth : false;
  config.backgroundBlur =
    typeof raw.backgroundBlur === "number" && Number.isFinite(raw.backgroundBlur)
      ? Math.max(0, Math.min(24, raw.backgroundBlur))
      : 0;
  if (config.backgroundImagePath.startsWith("blob:")) {
    config.backgroundImagePath = "";
  }
  if (config.backgroundVideoPath.startsWith("blob:")) {
    config.backgroundVideoPath = "";
  }
  saveStored(STORAGE_CONFIG, config);
  return config;
}

function saveMockConfig(config: AppConfig) {
  const normalized = {
    ...config,
    networkServer: DEFAULT_NETWORK_SERVER,
    updateServerHttp: defaultConfig.updateServerHttp,
    updateServerWs: "",
    recordingSaveDir: normalizeRecordingSaveDir(config.recordingSaveDir)
  };
  saveStored(STORAGE_CONFIG, normalized);
  return normalized;
}

function loadMockUser() {
  return loadStored<UserSession | null>(STORAGE_USER, null);
}

function saveMockUser(user: UserSession | null) {
  if (typeof window === "undefined") {
    return;
  }
  if (!user) {
    window.localStorage.removeItem(STORAGE_USER);
    return;
  }
  saveStored(STORAGE_USER, user);
}

function mockReleaseKey() {
  return STORAGE_RELEASE + "." + (loadMockConfig().edition || "yuanhang");
}

function loadMockRelease() {
  const release = loadStored<MockReleaseState>(mockReleaseKey(), {
    launcherVersion: "v1.0.12",
    gameVersion: "v1.0.12"
  });
  return release;
}

function saveMockRelease(release: MockReleaseState) {
  saveStored(mockReleaseKey(), release);
}

function loadMockNetwork() {
  return loadStored<MockNetworkState>(STORAGE_NETWORK, {
    connected: false,
    virtualIp: "10.26.8.23",
    adapterName: "Wintun Userspace Tunnel",
    txTotalBytes: 2_450_000,
    rxTotalBytes: 8_600_000
  });
}

function saveMockNetwork(network: MockNetworkState) {
  saveStored(STORAGE_NETWORK, network);
}

function validateMockGamePath(path: string) {
  const normalized = path.trim();
  const valid =
    normalized.length > 0 &&
    /(empire earth ii|ee2x|ee2)/i.test(normalized);
  return {
    valid,
    gameDir: valid ? normalized : "",
    gameExePath: valid ? `${normalized}\\EE2X.exe` : "",
    markers: valid ? ["UnofficialVersionConfig.txt", "zips_ee2x"] : [],
    reason: valid ? "ok" : "search-exhausted"
  };
}

function buildMockBootstrap(): BootstrapState {
  const config = loadMockConfig();
  const release = loadMockRelease();
  return {
    config,
    bundled: true,
    user: loadMockUser(),
    gamePath: validateMockGamePath(config.gameDir),
    launcherVersion: release.launcherVersion,
    gameVersion: release.gameVersion,
    installDir: "浏览器预览模式",
    defaultBackgroundPath: ""
  };
}

function buildMockProfile(session: UserSession): UserProfile {
  return {
    id: 1,
    username: session.username,
    avatar: session.avatar,
    registerTime: "2026-05-25T12:00:00.000Z",
    lastLogin: session.loginTime,
    isOnline: true,
    lastSeen: new Date().toISOString(),
    totalRuntimeSeconds: 18_640,
    ip: "",
    signature: "浏览器预览用户",
    combatPower: 96,
    rankTier: "14",
    rankWins: 188,
    partial: false,
    notice: ""
  };
}

function buildMockPlayers() {
  const base: OnlinePlayer[] = [
    {
      username: "江凯绅",
      avatar: "",
      combatPower: 98,
      rankTier: "14",
      wins: 162,
      losses: 53,
      lastLogin: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
      lastSeen: new Date().toISOString(),
      totalRuntimeSeconds: 23_000
      , launcherStatus: "游戏中"
    },
    {
      username: "001",
      avatar: "",
      combatPower: 92,
      rankTier: "13",
      wins: 113,
      losses: 47,
      lastLogin: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
      lastSeen: new Date().toISOString(),
      totalRuntimeSeconds: 18_000
      , launcherStatus: "大厅"
    },
    {
      username: "玩家A",
      avatar: "",
      combatPower: 74,
      rankTier: "11",
      wins: 63,
      losses: 41,
      lastLogin: new Date(Date.now() - 13 * 60 * 1000).toISOString(),
      lastSeen: new Date().toISOString(),
      totalRuntimeSeconds: 8_300
      , launcherStatus: "游戏中"
    },
    {
      username: "玩家B",
      avatar: "",
      combatPower: 57,
      rankTier: "9",
      wins: 31,
      losses: 30,
      lastLogin: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
      lastSeen: new Date().toISOString(),
      totalRuntimeSeconds: 3_100
      , launcherStatus: "大厅"
    }
  ];

  const session = loadMockUser();
  if (session) {
    base.unshift({
      username: session.username,
      avatar: session.avatar,
      combatPower: 96,
      rankTier: "14",
      wins: 188,
      losses: 52,
      lastLogin: session.loginTime,
      lastSeen: new Date().toISOString(),
      totalRuntimeSeconds: 18_640,
      launcherStatus: "大厅"
    });
  }

  return base.sort((a, b) => b.combatPower - a.combatPower);
}

function buildMockUpdateInfo(force: boolean): UpdateCheckResult {
  const release = loadMockRelease();
  const currentLauncherVersion = release.launcherVersion;
  const currentGameVersion = release.gameVersion;
  const startIndex = force
    ? 0
    : Math.max(0, MOCK_CHAIN.indexOf(currentGameVersion) + 1);
  const chainVersions =
    currentGameVersion === MOCK_LATEST_VERSION && !force
      ? []
      : MOCK_CHAIN.slice(startIndex);

  return {
    currentLauncherVersion,
    currentGameVersion,
    latestVersion: MOCK_LATEST_VERSION,
    chainVersions,
    hasLauncherUpdate: currentLauncherVersion !== MOCK_LATEST_VERSION,
    hasGameUpdate: currentGameVersion !== MOCK_LATEST_VERSION,
    canUpdate: true,
    notes: isTauriRuntime ? [] : ["当前为浏览器预览模式，更新流程为模拟演示。"]
  };
}

async function mockRunUpdate(force: boolean): Promise<UpdateRunResult> {
  const chain = buildMockUpdateInfo(force).chainVersions;
  const steps = chain.length
    ? chain
    : [MOCK_LATEST_VERSION];

  let progress = 10;
  for (const version of steps) {
    emitMockUpdate({
      stage: "下载",
      message: `正在下载 ${version}`,
      progress,
      version
    });
    await sleep(240);
    progress += 18;

    emitMockUpdate({
      stage: "校验",
      message: `正在校验 ${version}`,
      progress,
      version
    });
    await sleep(180);
    progress += 12;

    emitMockUpdate({
      stage: "应用",
      message: `正在应用 ${version}`,
      progress,
      version
    });
    await sleep(260);
    progress += 20;
  }

  saveMockRelease({
    launcherVersion: MOCK_LATEST_VERSION,
    gameVersion: MOCK_LATEST_VERSION
  });

  emitMockUpdate({
    stage: "完成",
    message: `更新完成，当前版本 ${MOCK_LATEST_VERSION}`,
    progress: 100,
    version: MOCK_LATEST_VERSION
  });

  return {
    ok: true,
    targetVersion: MOCK_LATEST_VERSION,
    appliedVersions: steps,
    restartRequired: false,
    launcherStageReady: false,
    message: "浏览器预览模式不会自动重启，桌面端会在完成后自动重启。",
    notes: ["已模拟链式更新完成。"],
    releaseNotes: steps.map((version) => ({ version, notes: `模拟更新日志：${version} 已完成文件同步。`, publishedAt: new Date().toISOString() }))
  };
}

async function mockCheckLauncherInstallerUpdate(): Promise<LauncherInstallerUpdateState> {
  launcherInstallerUpdateState = {
    status: "checking",
    currentVersion: MOCK_INSTALLER_CURRENT_VERSION,
    availableVersion: MOCK_INSTALLER_LATEST_VERSION,
    notes: "浏览器预览模式下模拟启动器安装包自更新。",
    pubDate: "2026-05-27T09:52:00.000Z",
    progress: 0,
    downloadedBytes: 0,
    totalBytes: null,
    message: `发现新的启动器安装包 ${MOCK_INSTALLER_LATEST_VERSION}。`,
    errorMessage: ""
  };
  return snapshotLauncherInstallerUpdateState();
}

async function mockDownloadLauncherInstallerUpdate(): Promise<LauncherInstallerUpdateState> {
  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "downloading",
    totalBytes: 52_428_800,
    message: `正在下载启动器安装包 ${MOCK_INSTALLER_LATEST_VERSION}...`,
    errorMessage: ""
  };

  for (let index = 1; index <= 5; index += 1) {
    await sleep(180);
    const downloadedBytes = Math.round((launcherInstallerUpdateState.totalBytes ?? 0) * (index / 5));
    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      downloadedBytes,
      progress: index * 20,
      message: `正在下载启动器安装包 ${MOCK_INSTALLER_LATEST_VERSION} (${index * 20}%)`
    };
  }

  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "ready",
    progress: 100,
    message: `启动器安装包 ${MOCK_INSTALLER_LATEST_VERSION} 已下载完成，等待安装。`
  };
  return snapshotLauncherInstallerUpdateState();
}

async function mockInstallLauncherInstallerUpdate(): Promise<LauncherInstallerUpdateState> {
  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "installing",
    message: `正在安装启动器 ${launcherInstallerUpdateState.availableVersion || MOCK_INSTALLER_LATEST_VERSION}...`,
    errorMessage: ""
  };
  await sleep(300);
  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "done",
    currentVersion: launcherInstallerUpdateState.availableVersion || MOCK_INSTALLER_LATEST_VERSION,
    message: "浏览器预览模式已模拟安装完成。"
  };
  return snapshotLauncherInstallerUpdateState();
}

export async function pickGameDirectoryDialog() {
  if (isTauriRuntime) {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择 Empire Earth II 游戏根目录"
    });
    return typeof selected === "string" ? selected : null;
  }

  const fallback = window.prompt(
    "请输入 Empire Earth II 游戏根目录路径",
    "G:\\ee2\\Empire Earth II"
  );
  return fallback ? fallback.trim() : null;
}

export async function pickRecordingDirectoryDialog() {
  if (isTauriRuntime) {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择游戏录像保存地址"
    });
    return typeof selected === "string" ? selected : null;
  }

  const fallback = window.prompt(
    "请输入游戏录像保存目录",
    DEFAULT_RECORDING_SAVE_DIR
  );
  return fallback ? fallback.trim() : null;
}

function pickBrowserMedia(kind: "image" | "video") {
  return new Promise<string | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = kind === "image" ? "image/*" : "video/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      if (kind === "image") {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      } else {
        resolve(URL.createObjectURL(file));
      }
    };
    input.click();
  });
}

export async function pickBackgroundMedia(kind: "image" | "video") {
  if (isTauriRuntime) {
    const selected = await open({
      multiple: false,
      filters: [
        kind === "image"
          ? {
              name: "图片",
              extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"]
            }
          : {
              name: "视频",
              extensions: ["mp4", "webm", "mov", "mkv"]
            }
      ]
    });
    if (typeof selected !== "string") {
      return null;
    }
    return invoke<string>("import_background_media", { path: selected, kind });
  }
  return pickBrowserMedia(kind);
}

export function resolveBackgroundSource(path: string) {
  if (!path) {
    return "";
  }
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:") || path.startsWith("blob:")) {
    return path;
  }
  if (isTauriRuntime) {
    return convertFileSrc(path);
  }
  return "";
}

export function resolveLocalFileSource(path: string) {
  if (!path) {
    return "";
  }
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:") || path.startsWith("blob:")) {
    return path;
  }
  if (isTauriRuntime) {
    return convertFileSrc(path);
  }
  return "";
}

// edition-paths.json 只登记游戏目录，只有内置 library 的多版本安装包使用独立安装器。
let libraryInstall = false;
export async function bootstrapState(): Promise<BootstrapState> {
  const state = isTauriRuntime ? await invoke<BootstrapState>("bootstrap_state") : buildMockBootstrap();
  libraryInstall = Boolean(state.libraryInstall);
  return state;
}

export async function selectEdition(id: import("./types").Edition) {
  if (isTauriRuntime) return invoke<BootstrapState>("select_edition", { id });
  const config = loadMockConfig();
  const gameDir = `D:/game/EE2X/games/${id}`;
  saveMockConfig({ ...config, edition: id, gameDir, gameExePath: gameDir + "/EE2X.exe",
    setupPendingAuth: !loadMockUser(), setupCompleted: true });
  return buildMockBootstrap();
}

export async function saveConfig(config: AppConfig): Promise<AppConfig> {
  if (isTauriRuntime) {
    return invoke("save_config", {
      config: { ...config, networkServer: DEFAULT_NETWORK_SERVER }
    });
  }
  return saveMockConfig(config);
}

export interface GameDisplaySettings {
  windowMode: number;
  resolutionGroup: number;
}

export async function loadGameDisplaySettings(): Promise<GameDisplaySettings> {
  if (isTauriRuntime) {
    return invoke("load_game_display_settings");
  }
  return loadStored("ee2x.mod.mock.display", { windowMode: 2, resolutionGroup: 21 });
}

export async function saveGameDisplaySettings(settings: GameDisplaySettings): Promise<GameDisplaySettings> {
  if (isTauriRuntime) {
    return invoke("save_game_display_settings", { settings });
  }
  saveStored("ee2x.mod.mock.display", settings);
  return settings;
}

export async function setGameDirectory(path: string) {
  if (isTauriRuntime) {
    return invoke<BootstrapState>("set_game_directory", { path });
  }
  const status = validateMockGamePath(path);
  if (!status.valid) {
    throw new Error("未检测到完整的游戏根目录，请确认路径中包含 Empire Earth II。");
  }
  const nextConfig = {
    ...loadMockConfig(),
    gameDir: status.gameDir,
    gameExePath: status.gameExePath,
    gameExe: "EE2X.exe",
    setupPendingAuth: false
  };
  saveMockConfig(nextConfig);
  return buildMockBootstrap();
}

export async function startGame() {
  if (isTauriRuntime) {
    return invoke<GameStartResult>("start_game");
  }
  return { ok: true, gamePid: 1000, identityStatus: "confirmed" } satisfies GameStartResult;
}

export async function confirmGameIdentity(leaseId: string, gameName: string) {
  if (isTauriRuntime) {
    return invoke<Record<string, unknown>>("confirm_game_identity", { leaseId, gameName });
  }
  return { success: true, leaseId, gameName };
}

export async function fetchIdentityHistory(): Promise<IdentityHistory> {
  if (isTauriRuntime) {
    return invoke<IdentityHistory>("fetch_identity_history");
  }
  const session = loadMockUser();
  return {
    success: true,
    userId: session?.userId ?? 1,
    currentLauncherName: session?.username ?? "",
    launcherNames: session ? [{
      nameType: "launcher",
      name: session.username,
      firstSeenAt: session.loginTime,
      lastSeenAt: session.loginTime,
      isCurrent: 1,
      verifiedBy: "account_create"
    }] : [],
    gameNames: []
  };
}

export async function recordingStatus(): Promise<RecordingStatus> {
  if (isTauriRuntime) {
    return invoke("recording_status");
  }
  const config = loadMockConfig();
  return {
    ok: true,
    ready: Boolean(config.recordingSaveDir),
    message: config.recordingSaveDir ? "浏览器预览模式" : "未选择游戏录像保存地址。",
    autoRecordEnabled: config.recordingAutoRecord,
    gameProcessOnly: config.recordingGameProcessOnly,
    selectedDisplay: config.recordingSelectedDisplay,
    displayCaptureMethod: config.recordingDisplayCaptureMethod,
    displays: [
      {
        deviceName: "主显示器",
        deviceId: "\\\\.\\DISPLAY1",
        isPrimary: true,
        isHdr: false
      }
    ],
    contentFolder: config.recordingSaveDir,
    isRecording: false,
    recordHotkeyKeys: config.recordingHotkeyKeys,
    disk: config.recordingSaveDir
      ? {
          driveRoot: "G:\\",
          usedPercent: 42,
          thresholdPercent: 90,
          isFull: false
        }
      : null,
    contentCount: 0,
    launcherConfig: {
      saveDir: config.recordingSaveDir,
      autoRecord: config.recordingAutoRecord,
      hotkeyKeys: config.recordingHotkeyKeys,
      gameProcessOnly: config.recordingGameProcessOnly,
      selectedDisplay: config.recordingSelectedDisplay,
      displayCaptureMethod: config.recordingDisplayCaptureMethod
    }
  };
}

export async function recordingContent(): Promise<RecordingContentPayload> {
  if (isTauriRuntime) {
    return invoke("recording_content");
  }
  return {
    ok: true,
    content: []
  };
}

export async function saveRecordingConfig(
  saveDir: string,
  autoRecord: boolean,
  hotkeyKeys: number[],
  gameProcessOnly: boolean,
  selectedDisplay: AppConfig["recordingSelectedDisplay"],
  displayCaptureMethod: AppConfig["recordingDisplayCaptureMethod"]
): Promise<AppConfig> {
  if (isTauriRuntime) {
    return invoke("save_recording_config", {
      saveDir,
      autoRecord,
      hotkeyKeys,
      gameProcessOnly,
      selectedDisplay,
      displayCaptureMethod
    });
  }
  const saved = saveMockConfig({
    ...loadMockConfig(),
    recordingSaveDir: saveDir,
    recordingAutoRecord: autoRecord,
    recordingHotkeyKeys: hotkeyKeys.length > 0 ? hotkeyKeys : [120],
    recordingGameProcessOnly: gameProcessOnly,
    recordingSelectedDisplay: selectedDisplay,
    recordingDisplayCaptureMethod: displayCaptureMethod
  });
  return saved;
}

export async function openRecordingEditor() {
  if (isTauriRuntime) {
    return invoke<boolean>("open_recording_editor");
  }
  return true;
}

export function resolveRecordingVideoSource(filePath: string) {
  if (!filePath) {
    return "";
  }
  if (filePath.startsWith("http://") || filePath.startsWith("https://")) {
    return filePath;
  }
  return `${SEGRA_CONTENT_BASE_URL}/api/content?input=${encodeURIComponent(filePath)}`;
}

export async function authStartup(forceLogin = false): Promise<StartupAuthResult> {
  if (isTauriRuntime) {
    return invoke<StartupAuthResult>("auth_startup", { forceLogin });
  }
  const user = loadMockUser();
  const saved = loadStored<{ username: string; avatar: string; autoLogin: boolean } | null>(STORAGE_SAVED_LOGIN, null);
  if (!forceLogin) saveMockUser(null);
  if (saved && (forceLogin || saved.autoLogin)) {
    const session = await authLogin(saved.username, "mock-login", true, saved.autoLogin);
    return { status: "authenticated", username: session.username, avatar: session.avatar, autoLogin: saved.autoLogin, message: "服务器已记录本次登录。" };
  }
  if (saved) return { status: "remembered", ...saved, message: "" };
  return {
    status: "login_required",
    username: user?.username || "",
    avatar: user?.avatar || "",
    autoLogin: false,
    message: "本次更新需要重新输入一次账号密码，以刷新服务器登录状态。"
  };
}

export async function authSetAutoLogin(enabled: boolean) {
  if (isTauriRuntime) return invoke<boolean>("auth_set_auto_login", { enabled });
  const saved = loadStored<{ username: string; avatar: string; autoLogin: boolean } | null>(STORAGE_SAVED_LOGIN, null);
  if (!saved) throw new Error("未找到已记住的登录账号");
  saveStored(STORAGE_SAVED_LOGIN, { ...saved, autoLogin: enabled });
  return enabled;
}

export async function authLogin(username: string, _password: string, rememberPassword = false, autoLogin = false, loginMethod = "password") {
  if (isTauriRuntime) {
    return invoke<UserSession>("auth_login", { username, password: _password, rememberPassword, autoLogin, loginMethod });
  }
  if (!username.trim() || !_password) {
    throw new Error("请输入账号和密码");
  }
  const user = {
    userId: 1,
    username: username.trim(),
    avatar: "",
    token: `mock-token-${username.trim()}`,
    sessionId: `mock-session-${Date.now()}`,
    loginTime: new Date().toISOString()
  };
  saveMockUser(user);
  if (rememberPassword) saveStored(STORAGE_SAVED_LOGIN, { username: user.username, avatar: user.avatar, autoLogin });
  else window.localStorage.removeItem(STORAGE_SAVED_LOGIN);
  return user;
}

export async function authRegister(payload: RegisterPayload) {
  if (isTauriRuntime) {
    return invoke<UserSession>("auth_register", {
      username: payload.username,
      password: payload.password,
      avatar: payload.avatar
    });
  }
  return authLogin(payload.username, payload.password);
}

export async function authLogout() {
  if (isTauriRuntime) {
    return invoke("auth_logout");
  }
  const network = loadMockNetwork();
  saveMockNetwork({ ...network, connected: false });
  saveMockUser(null);
  window.localStorage.removeItem(STORAGE_SAVED_LOGIN);
  return true;
}

// 使用与网页详情相同的公开档案接口；原生端自行解析当前登录身份。
export async function fetchPlayerArchive(): Promise<unknown> {
  if (isTauriRuntime) return invoke("fetch_player_archive");
  const session = loadMockUser();
  if (!session || !Number.isSafeInteger(session.userId) || session.userId <= 0) {
    throw new Error("当前账号缺少有效玩家 ID，请重新登录。");
  }
  const base = new URL(loadMockConfig().matchmakingUrl).origin;
  const response = await fetch(`${base}/api/players/${session.userId}/profile`);
  if (!response.ok) throw new Error(`玩家档案加载失败：HTTP ${response.status}`);
  return response.json();
}

export async function getProfile() {
  if (isTauriRuntime) {
    return invoke<UserProfile>("get_profile");
  }
  const session = loadMockUser();
  if (!session) {
    throw new Error("当前未登录");
  }
  return buildMockProfile(session);
}

export async function updateAvatar(avatar: string) {
  if (isTauriRuntime) {
    return invoke<string>("update_avatar", { avatar });
  }
  const session = loadMockUser();
  if (!session) throw new Error("当前未登录");
  saveMockUser({ ...session, avatar });
  return avatar;
}

export async function changePassword(oldPassword: string, newPassword: string) {
  if (isTauriRuntime) {
    return invoke<string>("change_password", { oldPassword, newPassword });
  }
  if (!loadMockUser()) throw new Error("当前未登录");
  if (!oldPassword) throw new Error("请输入当前密码");
  if (newPassword.length < 4) throw new Error("新密码长度不能少于4位");
  saveMockUser(null);
  return "密码修改成功，请重新登录";
}

export async function fetchOnlinePlayers() {
  if (isTauriRuntime) {
    return invoke<OnlinePlayer[]>("fetch_online_players");
  }
  return buildMockPlayers();
}

export async function fetchBattleReports(): Promise<BattleReportPayload> {
  if (isTauriRuntime) {
    return invoke<BattleReportPayload>("fetch_battle_reports");
  }

  const [historyJson, reportsJson, liveJson] = await Promise.all([
    readReportJson<{ matches?: BattleReportPayload["matches"]; tierChanges?: BattleReportPayload["tierChanges"] }>("http://115.231.35.105:4002/api/admin/history"),
    readReportJson<{ reports?: Array<{ id?: number | string; content?: string; created_at?: string; createdAt?: string }> }>("http://115.231.35.105:4002/api/admin/reports").catch(() => null),
    readReportJson<{ sessions?: BattleReportPayload["liveSessions"] }>(`http://115.231.35.105:3101/api/live-match/sessions?_t=${Date.now()}`).catch(() => null)
  ]);

  let reports: BattleReportAnnouncement[] = [];
  if (reportsJson) {
    reports = (reportsJson.reports ?? [])
      .filter((item) => typeof item.content === "string" && item.content.trim().length > 0)
      .map((item, index) => ({
        id: item.id ?? `report-${index}`,
        content: item.content ?? "",
        createdAt: item.createdAt ?? item.created_at ?? ""
      }));
  }

  return {
    matches: historyJson.matches ?? [],
    tierChanges: historyJson.tierChanges ?? [],
    reports,
    liveSessions: liveJson?.sessions ?? []
  };
}

export async function ensureNetwork() {
  if (isTauriRuntime) {
    return invoke<NetworkSnapshot>("ensure_network");
  }
  const session = loadMockUser();
  if (!session) {
    throw new Error("未登录，不能连接联机网络");
  }
  const next = {
    ...loadMockNetwork(),
    connected: true
  };
  saveMockNetwork(next);
  return networkStatus();
}

export async function stopNetwork() {
  if (isTauriRuntime) {
    return invoke("stop_network");
  }
  saveMockNetwork({ ...loadMockNetwork(), connected: false });
  return true;
}

export let installerBytes = 0;

export async function networkStatus(): Promise<NetworkSnapshot> {
  if (isTauriRuntime) {
    return invoke<NetworkSnapshot>("network_status");
  }
  const session = loadMockUser();
  const state = loadMockNetwork();
  if (!session) {
    return {
      connected: false,
      status: "未登录",
      mode: "TUN",
      virtualIp: "",
      adapterName: "",
      txTotalBytes: null,
      rxTotalBytes: null,
      txFallbackBps: 0,
      rxFallbackBps: 0
    };
  }

  if (!state.connected) {
    return {
      connected: false,
      status: "未启动",
      mode: "TUN",
      virtualIp: "",
      adapterName: state.adapterName,
      txTotalBytes: null,
      rxTotalBytes: null,
      txFallbackBps: 0,
      rxFallbackBps: 0
    };
  }

  const next = {
    ...state,
    txTotalBytes: state.txTotalBytes + 55_000 + Math.floor(Math.random() * 25_000),
    rxTotalBytes: state.rxTotalBytes + 110_000 + Math.floor(Math.random() * 60_000)
  };
  saveMockNetwork(next);

  return {
    connected: true,
    status: "TUN已连接",
    mode: "TUN",
    virtualIp: next.virtualIp,
    adapterName: next.adapterName,
    txTotalBytes: next.txTotalBytes,
    rxTotalBytes: next.rxTotalBytes,
    txFallbackBps: 66_000,
    rxFallbackBps: 148_000
  };
}

export async function reportOnline(virtualIp: string) {
  if (isTauriRuntime) {
    return invoke("report_online", { virtualIp });
  }
  saveMockNetwork({
    ...loadMockNetwork(),
    connected: true,
    virtualIp
  });
  return true;
}

export async function checkUpdates(force: boolean) {
  if (isTauriRuntime) {
    return invoke<UpdateCheckResult>("check_updates", { force });
  }
  return buildMockUpdateInfo(force);
}

export async function runUpdate(force: boolean) {
  if (isTauriRuntime) {
    return invoke<UpdateRunResult>("run_update", { force });
  }
  return mockRunUpdate(force);
}

export async function getLauncherInstallerUpdateState() {
  return snapshotLauncherInstallerUpdateState();
}

export async function isIsolatedEnvironment(): Promise<boolean> {
  return isTauriRuntime ? invoke<boolean>("is_isolated_environment") : false;
}

async function isolatedInstallerState(): Promise<LauncherInstallerUpdateState | null> {
  if (!libraryInstall && !await isIsolatedEnvironment()) return null;
  launcherInstallerUpdateState = {
    ...createLauncherInstallerUpdateState(),
    message: libraryInstall ? "请使用多版本安装包更新。" : "隔离验收已禁用启动器安装包自更新。"
  };
  return snapshotLauncherInstallerUpdateState();
}

export async function checkLauncherInstallerUpdate() {
  const isolated = await isolatedInstallerState();
  if (isolated) return isolated;
  if (!isTauriRuntime) {
    return mockCheckLauncherInstallerUpdate();
  }

  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "checking",
    progress: 0,
    downloadedBytes: 0,
    totalBytes: null,
    message: "正在检查启动器安装包更新...",
    errorMessage: ""
  };

  try {
    const update = await checkInstallerUpdate({ timeout: 15_000, headers: { "Cache-Control": "no-cache", "Pragma": "no-cache" } });
    if (!update) {
      await replacePendingLauncherInstallerUpdate(null);
      launcherInstallerUpdateState = {
        ...createLauncherInstallerUpdateState(),
        currentVersion: launcherInstallerUpdateState.currentVersion,
        message: "当前启动器安装包已是最新版本。"
      };
      return snapshotLauncherInstallerUpdateState();
    }

    await replacePendingLauncherInstallerUpdate(update);
    launcherInstallerUpdateState = {
      status: "checking",
      currentVersion: update.currentVersion,
      availableVersion: update.version,
      notes: update.body ?? "",
      pubDate: update.date ?? "",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: null,
      message: `发现新的启动器安装包 ${update.version}。`,
      errorMessage: ""
    };
    return snapshotLauncherInstallerUpdateState();
  } catch (error) {
    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      status: "error",
      message: "启动器安装包更新检查失败。",
      errorMessage: String(error)
    };
    return snapshotLauncherInstallerUpdateState();
  }
}

export async function downloadLauncherInstallerUpdate() {
  const isolated = await isolatedInstallerState();
  if (isolated) return isolated;
  if (!isTauriRuntime) {
    return mockDownloadLauncherInstallerUpdate();
  }
  if (!pendingLauncherInstallerUpdate) {
    throw new Error("当前没有可下载的启动器安装包更新。");
  }

  let downloadedBytes = 0;
  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "downloading",
    progress: 0,
    downloadedBytes: 0,
    totalBytes: null,
    message: `正在下载启动器安装包 ${launcherInstallerUpdateState.availableVersion || pendingLauncherInstallerUpdate.version}...`,
    errorMessage: ""
  };

  try {
    await pendingLauncherInstallerUpdate.download((event) => {
      switch (event.event) {
        case "Started":
          launcherInstallerUpdateState = {
            ...launcherInstallerUpdateState,
            totalBytes: event.data.contentLength ?? null,
            message: `开始下载启动器安装包 ${pendingLauncherInstallerUpdate?.version || launcherInstallerUpdateState.availableVersion}...`
          };
          break;
        case "Progress":
          downloadedBytes += event.data.chunkLength;
          installerBytes += event.data.chunkLength;
          launcherInstallerUpdateState = {
            ...launcherInstallerUpdateState,
            downloadedBytes,
            progress: launcherInstallerUpdateState.totalBytes
              ? Math.min(100, Math.round((downloadedBytes / launcherInstallerUpdateState.totalBytes) * 100))
              : launcherInstallerUpdateState.progress,
            message: `正在下载启动器安装包 ${pendingLauncherInstallerUpdate?.version || launcherInstallerUpdateState.availableVersion}...`
          };
          break;
        case "Finished":
          launcherInstallerUpdateState = {
            ...launcherInstallerUpdateState,
            progress: 100,
            message: `启动器安装包 ${pendingLauncherInstallerUpdate?.version || launcherInstallerUpdateState.availableVersion} 下载完成。`
          };
          break;
      }
    }, { timeout: 120_000 });

    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      status: "ready",
      progress: 100,
      downloadedBytes,
      message: `启动器安装包 ${pendingLauncherInstallerUpdate.version} 已下载完成，等待安装。`,
      errorMessage: ""
    };
    return snapshotLauncherInstallerUpdateState();
  } catch (error) {
    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      status: "error",
      message: "启动器安装包下载失败。",
      errorMessage: String(error)
    };
    return snapshotLauncherInstallerUpdateState();
  }
}

export async function installLauncherInstallerUpdate() {
  const isolated = await isolatedInstallerState();
  if (isolated) return isolated;
  if (!isTauriRuntime) {
    return mockInstallLauncherInstallerUpdate();
  }
  if (!pendingLauncherInstallerUpdate) {
    throw new Error("当前没有已下载的启动器安装包更新。");
  }

  launcherInstallerUpdateState = {
    ...launcherInstallerUpdateState,
    status: "installing",
    message: `正在安装启动器 ${pendingLauncherInstallerUpdate.version}...`,
    errorMessage: ""
  };

  try {
    await pendingLauncherInstallerUpdate.install();
    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      status: "done",
      currentVersion: pendingLauncherInstallerUpdate.version,
      message: `启动器 ${pendingLauncherInstallerUpdate.version} 安装完成，正在重启...`
    };
    await replacePendingLauncherInstallerUpdate(null);
    return snapshotLauncherInstallerUpdateState();
  } catch (error) {
    launcherInstallerUpdateState = {
      ...launcherInstallerUpdateState,
      status: "error",
      message: "启动器安装包安装失败。",
      errorMessage: String(error)
    };
    return snapshotLauncherInstallerUpdateState();
  }
}

export async function finalizeUpdateRestart() {
  if (isTauriRuntime) {
    return invoke("finalize_update_restart");
  }
  return true;
}

export async function restartSelf() {
  if (isTauriRuntime) {
    return invoke("restart_self");
  }
  return true;
}

export async function openRankings() {
  if (isTauriRuntime) {
    return invoke("open_rankings");
  }
  window.open("http://115.231.35.105:4002/", "_blank", "noopener,noreferrer");
  return true;
}

export async function openLiveLobby(roundId?: string | null) {
  if (roundId && !/^[a-f0-9]{64}$/.test(roundId)) throw new Error("直播轮次标识无效，请刷新大厅后重试。");
  if (isTauriRuntime) return invoke("open_live_lobby", { roundId: roundId || null });
  const url = new URL("http://115.231.35.105:4012/");
  if (roundId) {
    url.searchParams.set("mode", "live");
    url.searchParams.set("round", roundId);
  }
  window.open(url.href, "_blank", "noopener,noreferrer");
  return true;
}

export async function openConfigDirectory() {
  if (isTauriRuntime) {
    return invoke("open_config_directory");
  }
  return true;
}

export async function getAutostartEnabled() {
  if (isTauriRuntime) {
    return isAutostartEnabled();
  }
  return loadStored<boolean>(STORAGE_AUTOSTART, false);
}

export async function setAutostartEnabled(enabled: boolean) {
  if (isTauriRuntime) {
    if (enabled) {
      await enableAutostart();
    } else {
      await disableAutostart();
    }
    return isAutostartEnabled();
  }
  saveStored(STORAGE_AUTOSTART, enabled);
  return enabled;
}

export async function listenUpdateStatus(
  cb: (event: UpdateStatusEvent) => void
) {
  if (isTauriRuntime) {
    return listen<UpdateStatusEvent>("update-status", (event) => cb(event.payload));
  }

  updateListeners.add(cb);
  return () => {
    updateListeners.delete(cb);
  };
}

export async function exitApp() {
  if (isTauriRuntime) {
    return invoke("exit_app");
  }
  window.close();
}

export async function importGameUpdateSource(): Promise<AppConfig | null> {
  if (!isTauriRuntime) throw new Error("导入更新源需要桌面启动器。");
  const path = await open({ multiple: false, directory: false, title: "导入更新工坊导出的游戏更新源", filters: [{ name: "更新源", extensions: ["json"] }] });
  if (!path || Array.isArray(path)) return null;
  return invoke<AppConfig>("import_game_update_source", { path });
}

export async function openMatchmaking() {
  if (isTauriRuntime) return invoke<boolean>("open_matchmaking");
  window.open("http://115.231.35.105:4002/matchmaking", "_blank", "noopener,noreferrer");
  return true;
}
