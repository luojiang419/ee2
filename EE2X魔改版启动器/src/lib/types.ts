export type PageId = "home" | "players" | "updates" | "settings";
export type CloseAction = "exit" | "minimize";
export type RecordingDisplayCaptureMethod = "Auto" | "DXGI" | "WGC";

export interface RecordingDisplay {
  deviceName: string;
  deviceId: string;
  isPrimary: boolean;
  isHdr: boolean;
}

export type Edition = "mod" | "yuanhang";

export interface AppConfig {
  edition?: Edition | "";
  gameExe: string;
  gameExePath: string;
  gameDir: string;
  setupCompleted: boolean;
  setupPendingAuth: boolean;
  preferredResolution: string;
  backgroundType: "default" | "image" | "video";
  backgroundImagePath: string;
  backgroundVideoPath: string;
  backgroundBlur: number;
  updateChannel: string;
  closeAction: CloseAction;
  networkServer: string;
  autoConnect: boolean;
  userServerUrl: string;
  updateServerHttp: string;
  updateServerWs: string;
  gameUpdateV2?: { repoId: string; trustedPublicKey: string; baseVersion: string } | null;
  matchmakingUrl: string;
  settlementEnabled: boolean;
  settlementServerUrl: string;
  settlementAutoRefresh: boolean;
  settlementRefreshIntervalSeconds: number;
  settlementConfirmBeforeSubmit: boolean;
  settlementMinTeamSize: number;
  settlementMaxTeamSize: number;
  settlementRequireEqualTeams: boolean;
  settlementDefaultDurationSeconds: number;
  settlementVisionEnabled: boolean;
  settlementVisionHotkeyKeys: number[];
  settlementVisionApiUrl: string;
  settlementVisionApiKey: string;
  settlementVisionModel: string;
  settlementVisionAutoSubmit: boolean;
  settlementVisionConfirmBeforeSubmit: boolean;
  settlementVisionMinConfidence: number;
  recordingSaveDir: string;
  recordingAutoRecord: boolean;
  recordingPluginEnabled: boolean;
  optionalPluginsMigrated: boolean;
  liveSandboxAutoStart: boolean;
  liveDefaultEnabledMigrated: boolean;
  liveFormalLaunchMigrated: boolean;
  recordingHotkeyKeys: number[];
  recordingGameProcessOnly: boolean;
  recordingSelectedDisplay: RecordingDisplay | null;
  recordingDisplayCaptureMethod: RecordingDisplayCaptureMethod;
}

export interface RecordingDiskStatus {
  driveRoot: string;
  usedPercent: number | null;
  thresholdPercent: number;
  isFull: boolean;
}

export interface RecordingLauncherConfig {
  saveDir: string;
  autoRecord: boolean;
  hotkeyKeys: number[];
  gameProcessOnly: boolean;
  selectedDisplay: RecordingDisplay | null;
  displayCaptureMethod: RecordingDisplayCaptureMethod;
}

export interface RecordingStatus {
  ok: boolean;
  ready?: boolean;
  message?: string;
  managedMode?: boolean;
  autoRecordEnabled?: boolean;
  gameExePath?: string;
  contentFolder?: string;
  cacheFolder?: string;
  hasLoadedObs?: boolean;
  isRecording?: boolean;
  recordHotkeyKeys?: number[];
  disk?: RecordingDiskStatus | null;
  contentCount?: number;
  gameProcessOnly?: boolean;
  selectedDisplay?: RecordingDisplay | null;
  displayCaptureMethod?: RecordingDisplayCaptureMethod;
  displays?: RecordingDisplay[];
  launcherConfig?: RecordingLauncherConfig;
}

export interface RecordingContentItem {
  type: "Session" | "Buffer" | "Clip" | "Highlight" | string;
  title: string;
  game: string;
  fileName: string;
  filePath: string;
  fileSize: string;
  fileSizeKb: number;
  duration: string;
  createdAt: string;
}

export interface RecordingContentPayload {
  ok?: boolean;
  content: RecordingContentItem[];
  status?: RecordingStatus;
  message?: string;
}

export interface UserSession {
  userId: number;
  username: string;
  avatar: string;
  token: string;
  sessionId: string;
  loginTime: string;
}

export interface GameStartResult {
  ok: boolean;
  error?: string;
  gamePid?: number;
  identityLeaseId?: string;
  identityLeaseExpiresAt?: string;
  identityGameName?: string;
  identityStatus?: "confirmed" | "pending" | "unavailable";
  identityWarning?: string;
}

export interface IdentityNameHistoryEntry {
  nameType: "launcher" | "game";
  name: string;
  firstSeenAt: string;
  lastSeenAt: string;
  isCurrent: number;
  verifiedBy: string;
}

export interface IdentityHistory {
  success: boolean;
  userId: number;
  currentLauncherName: string;
  launcherNames: IdentityNameHistoryEntry[];
  gameNames: IdentityNameHistoryEntry[];
  message?: string;
}

export interface RegisterPayload {
  username: string;
  password: string;
  avatar: string;
}

export interface GamePathStatus {
  valid: boolean;
  gameDir: string;
  gameExePath: string;
  markers: string[];
  reason: string;
}

export interface BootstrapState {
  bundled?: boolean;
  libraryInstall?: boolean;
  config: AppConfig;
  user: UserSession | null;
  gamePath: GamePathStatus;
  launcherVersion: string;
  gameVersion: string;
  installDir: string;
  defaultBackgroundPath: string;
}

export interface UserProfile {
  id: number;
  username: string;
  avatar: string;
  registerTime: string;
  lastLogin: string;
  isOnline: boolean;
  lastSeen: string;
  totalRuntimeSeconds: number;
  ip: string;
  signature: string;
  combatPower: number;
  rankTier: string;
  rankWins: number;
  partial: boolean;
  notice: string;
}

export interface OnlinePlayer {
  launcherVersion?: string | null;
  gameVersion?: string | null;
  gameEdition?: Edition | null;
  username: string;
  avatar: string;
  combatPower: number;
  rankTier: string;
  wins: number;
  losses: number;
  lastLogin: string;
  lastSeen: string;
  totalRuntimeSeconds: number;
  launcherStatus: "在线" | "大厅" | "房间内" | "游戏中" | "人机局" | "状态待确认";
}

export interface LiveMatchPlayer { aiDifficulty?: import("./ai-difficulty").AiDifficulty | null; accountId?: number | null; accountName?: string | null; avatar?: string; identityStatus?: "confirmed" | "pending" | "conflict" | "computer"; slot: number; name: string; teamId: string; isComputer: boolean; isObserver: boolean; }
export interface LiveMatchDetails {
  gameType: string; mapType: string; mapWidth?: number; mapHeight?: number;
  epochStart?: number; epochEnd?: number;
  sessionMode?: "multiplayer" | "singleplayer" | "unknown";
  conflicts?: string[];
}

export interface StartupAuthResult {
  status: "authenticated" | "remembered" | "login_required";
  username: string;
  avatar: string;
  autoLogin: boolean;
  message: string;
}
export interface LiveMatchSession { sessionKey: string; roundId?: string | null; gameSeconds: number; observedAt: string; receivedAt: string; players: LiveMatchPlayer[]; details?: LiveMatchDetails | null; stale?: boolean; }

export interface BattleReportTeamPlayer {
  aiDifficulty?: import("./ai-difficulty").AiDifficulty | null;
  accountName?: string | null;
  isComputer?: boolean;
  isObserver?: boolean;
  id?: number | string;
  name: string;
  avatar: string;
}

export interface BattleReportMatch {
  id: number | string;
  date: number | string;
  type: string;
  duration: number | string;
  winner: "team1" | "team2" | string;
  csvFile?: string;
  observers?: BattleReportTeamPlayer[];
  teams: {
    team1: BattleReportTeamPlayer[];
    team2: BattleReportTeamPlayer[];
  };
}

export interface BattleReportAnnouncement {
  id: number | string;
  content: string;
  createdAt: string;
}

export interface BattleReportPayload {
  matches: BattleReportMatch[];
  tierChanges: Array<Record<string, unknown>>;
  reports: BattleReportAnnouncement[];
  liveSessions: LiveMatchSession[];
}

export interface NetworkSnapshot {
  traffic?: [number, number][];
  connected: boolean;
  status: string;
  mode: string;
  virtualIp: string;
  adapterName: string;
  txTotalBytes: number | null;
  rxTotalBytes: number | null;
  txFallbackBps: number | null;
  rxFallbackBps: number | null;
}

export interface UpdateCheckResult {
  currentLauncherVersion: string;
  currentGameVersion: string;
  latestVersion: string;
  chainVersions: string[];
  hasLauncherUpdate: boolean;
  hasGameUpdate: boolean;
  canUpdate: boolean;
  notes: string[];
}

export interface UpdateReleaseNote {
  version: string;
  notes: string;
  publishedAt: string;
}

export interface UpdateRunResult {
  ok: boolean;
  targetVersion: string;
  appliedVersions: string[];
  restartRequired: boolean;
  launcherStageReady: boolean;
  message: string;
  notes: string[];
  releaseNotes: UpdateReleaseNote[];
}

export interface UpdateStatusEvent {
  stage: string;
  message: string;
  progress: number;
  version?: string;
}

export type LauncherInstallerUpdateStatus =
  | "idle"
  | "checking"
  | "downloading"
  | "ready"
  | "installing"
  | "done"
  | "error";

export interface LauncherInstallerUpdateState {
  status: LauncherInstallerUpdateStatus;
  currentVersion: string;
  availableVersion: string;
  notes: string;
  pubDate: string;
  progress: number;
  downloadedBytes: number;
  totalBytes: number | null;
  message: string;
  errorMessage: string;
}

export type SettlementTeamKey = "red" | "blue";
export type SettlementWinner = SettlementTeamKey;

export interface SettlementPlayer {
  id: number;
  username: string;
  avatar: string;
  combatPower: number;
  rankTier: string;
  wins: number;
  losses: number;
  remark?: string | null;
}

export interface SettlementNameAliasUser {
  id: number;
  username: string;
  avatar: string;
  combatPower: number;
  rankTier: string;
  remark?: string | null;
  nameAliases: string[];
}

export interface SettlementTier {
  id: number;
  name: string;
  color: string;
  bgColor: string;
  borderColor: string;
  orderIndex: number;
  range: string;
}

export interface SettlementRecordPayload {
  winner: SettlementWinner;
  redTeam: SettlementPlayer[];
  blueTeam: SettlementPlayer[];
  duration: number;
}

export interface SettlementRecordResult {
  success?: boolean;
  ok?: boolean;
  message?: string;
  match?: Record<string, unknown>;
}

export interface VisionCaptureResult {
  width: number;
  height: number;
  pngBase64: string;
  capturedAt: string;
  monitorName?: string;
  screenshotPath: string;
  screenshotFile: string;
  dataRoot: string;
}

export interface UnparsedSettlementScreenshotSummary {
  path: string;
  file: string;
  createdAt: string;
}

export interface VisionCaptureOptions {
  showFeedback: boolean;
}

export type VisionBattleTeam = "red" | "blue" | "unknown";
export type VisionBattlePlayerResult = "win" | "lose" | "spectator" | "unknown";

export interface VisionBattlePlayer {
  name: string;
  team: VisionBattleTeam;
  result: VisionBattlePlayerResult;
  gameScore: number | null;
  empireScore: number | null;
  economyScore: number | null;
  militaryScore: number | null;
  totalScore: number | null;
  confidence?: number;
  warnings?: string[];
}

export interface VisionBattleResult {
  duration: string;
  durationSeconds?: number | null;
  players: VisionBattlePlayer[];
  confidence: number;
  warnings: string[];
  rawText?: string;
}

export interface VisionRecognizePayload {
  apiUrl: string;
  apiKey: string;
  model: string;
  pngBase64: string;
  width: number;
  height: number;
}

export interface VisionBattleSubmitPayload {
  serverUrl: string;
  csv: string;
  csvFile: string;
  targetMatchId?: number | null;
}

export interface VisionArchiveCsvPayload {
  csv: string;
  csvFile: string;
}

export interface VisionArchiveCsvResult {
  csvPath: string;
  csvFile: string;
  savedAt: string;
  dataRoot: string;
}

export interface VisionBattleSubmitResult {
  success?: boolean;
  ok?: boolean;
  duplicate?: boolean;
  total?: number;
  matched?: number;
  spectators?: number;
  unmatched?: string[];
  results?: Array<Record<string, unknown>>;
  message?: string;
  matchId?: number;
  [key: string]: unknown;
}

export interface SettlementVisionRecognitionSummary {
  duration: string;
  confidence: number;
  playerCount: number;
  warnings: string[];
}

export interface SettlementVisionLastSubmit {
  submittedAt: string;
  success: boolean;
  duplicate: boolean;
  message: string;
  matched?: number | null;
  total?: number | null;
  unmatched: string[];
  matchId?: number | null;
}

export type SettlementVisionRecordStatus = "pending_review" | "submitted" | "submit_failed";

export interface SettlementVisionRecordSummary {
  id: string;
  createdAt: string;
  updatedAt: string;
  legacyImported: boolean;
  screenshotPath: string;
  screenshotFile: string;
  csvPath: string;
  csvFile: string;
  status: SettlementVisionRecordStatus;
  recognitionSummary: SettlementVisionRecognitionSummary;
  lastSubmit?: SettlementVisionLastSubmit | null;
}

export interface SettlementVisionRecordDetail extends SettlementVisionRecordSummary {
  defaultCsv: string;
  csv: string;
}

export interface SettlementVisionRecordSavePayload {
  id: string;
  createdAt: string;
  legacyImported: boolean;
  screenshotPath: string;
  screenshotFile: string;
  csvPath: string;
  csvFile: string;
  csv: string;
  defaultCsv: string;
  status: SettlementVisionRecordStatus;
  recognitionSummary: SettlementVisionRecognitionSummary;
  lastSubmit?: SettlementVisionLastSubmit | null;
}

