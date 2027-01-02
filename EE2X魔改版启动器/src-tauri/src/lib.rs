#[cfg(test)]
mod mirror_tests;
mod settlement_vision;
mod traffic;
use traffic::Metered;
mod lobby;
mod presence;
mod screen_probe;
mod native_lobby_bridge;
#[cfg(windows)]
mod isolated_vnt;
mod link_net;
mod report_read;
mod optional_plugins;
mod resource_budget;
mod startup_screen;
mod editions;
mod armory_cache;
mod model_worker;
mod game_media;
mod game_audio;
mod game_update_v2;
#[cfg(test)]
mod audio_picker_probe;
mod voice;
mod voice_signal;
mod endgame_delivery;
mod hotkeys;
mod hotkey_extensions;
mod hotkey_transaction;
use anyhow::{anyhow, Result};
use chrono::{Local, Utc};
use futures_util::StreamExt;
use serde::{de::DeserializeOwned, Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    fmt, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering}, Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, Runtime, State,
};
use tokio::{net::UdpSocket, sync::Mutex as AsyncMutex, time::timeout};
use walkdir::WalkDir;
use zip::ZipArchive;

#[cfg(windows)]
use std::os::windows::{ffi::OsStrExt, process::CommandExt};

#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
    GetFileAttributesW, MoveFileExW, ReplaceFileW, SetFileAttributesW,
    FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_READONLY, FILE_ATTRIBUTE_SYSTEM, INVALID_FILE_ATTRIBUTES,
    MOVEFILE_WRITE_THROUGH, REPLACEFILE_WRITE_THROUGH,
};
#[cfg(windows)]
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetIfEntry2, GetIpAddrTable, MIB_IF_ROW2, MIB_IPADDRROW_XP, MIB_IPADDRTABLE,
};
#[cfg(windows)]
use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
#[cfg(windows)]
use windows_sys::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
    CRED_TYPE_GENERIC,
};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const CONFIG_FILE: &str = "config.json";
const USER_FILE: &str = "user.json";
static AUTH_READY: AtomicBool = AtomicBool::new(false);
static STARTUP_LOGIN: AsyncMutex<()> = AsyncMutex::const_new(());
static AUTH_MUTATION: AsyncMutex<()> = AsyncMutex::const_new(());
static AUTH_GENERATION: AtomicU64 = AtomicU64::new(1);
const AUTH_SUPERSEDED: &str = "账号状态已变化，旧的自动恢复请求已取消";
static NETWORK_ENSURE: AsyncMutex<()> = AsyncMutex::const_new(());
static NETWORK_REQUEST: AtomicU64 = AtomicU64::new(0);
static ENDGAME_ARCHIVE_LOCK: Mutex<()> = Mutex::new(());
// 结果已被服务器确认、且仍停在结算画面的游戏进程。此时再次发现对局会把同一局重复上报。
static SETTLED_GAME_PID: AtomicU32 = AtomicU32::new(0);
const ENDGAME_SCREEN: &str = "0xBE46F0";
fn is_settled_result_screen(settled_pid: u32, game_pid: u32, screen: Option<&str>) -> bool {
    settled_pid != 0 && settled_pid == game_pid && screen.is_some_and(|value| value.eq_ignore_ascii_case(ENDGAME_SCREEN))
}
static ENDGAME_RETRY_ACTIVE: AtomicBool = AtomicBool::new(false);
static EXIT_STARTED: AtomicBool = AtomicBool::new(false);
const DEVICE_ID_FILE: &str = "device-id.txt";
const RELEASE_STATE_FILE: &str = "update/runtime/release-state.json";
const UPDATE_LOG_FILE: &str = "update/runtime/update.log";
const LEGACY_LAUNCHER_CLEANUP_LOG_FILE: &str = "runtime/legacy-launcher-cleanup.log";
const IDENTITY_WATCH_LOG_FILE: &str = "runtime/identity-watch.log";
const PENDING_IDENTITY_DIR: &str = "runtime/pending-identity";
const ENDGAME_ARCHIVE_DIR: &str = "runtime/endgame-archive";
const OPENING_OUTBOX_DIR: &str = "runtime/opening-outbox";
const MATCH_ROSTER_DIR: &str = "runtime/match-roster";
const DOWNLOAD_MAX_ATTEMPTS: usize = 3;
const BACKGROUND_DIR: &str = "backgrounds";
const DEFAULT_BACKGROUND_FILE: &str = "default-background.png";
const VNT_DIR: &str = "runtime/vnt";
const VNT_CONFIG_FILE: &str = "runtime/vnt/vnt-tun.yaml";
const VNT_LAUNCH_STATE_FILE: &str = "runtime/vnt/launch-state.json";
const SEGRA_RESOURCE_EXE: &str = "segra/Segra.exe";
const SEGRA_TOKEN_FILE: &str = "runtime/segra/control-token.txt";
const SEGRA_BASE_URL: &str = "http://localhost:2222";
const SEGRA_SETTINGS_FILE: &str = "Segra/settings.json";
const SEGRA_READY_TIMEOUT_SECONDS: u64 = 25;
const SEGRA_WINDOW_READY_TIMEOUT_SECONDS: u64 = 8;
const SEGRA_LAUNCH_BACKOFF_SECONDS: u64 = 60;
const SEGRA_LEGACY_STARTUP_SHORTCUT: &str = "Segra.lnk";
const SEGRA_SINGLE_INSTANCE_PIPE_PATH: &str = r"\\.\pipe\Segra_SingleInstance";
const SEGRA_SHOW_WINDOW_MESSAGE: &str = "SHOW_WINDOW\r\n";
const SEGRA_DEFAULT_AUDIO_DEVICE_ID: &str = "default";
const SEGRA_DEFAULT_AUDIO_DEVICE_NAME: &str = "Default Device";
const DEFAULT_RECORDING_SAVE_DIR: &str = r"D:\game\游戏录像";
const DEFAULT_RECORDING_HOTKEY_KEYS: &[i32] = &[120];
const DEFAULT_SETTLEMENT_VISION_HOTKEY_KEYS: &[i32] = &[115];
const LEGACY_SETTLEMENT_VISION_HOTKEY_KEYS: &[i32] = &[17, 16, 121];
const APP_DATA_DIR_OVERRIDE_ENV: &str = "EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE";
const INSTALL_DIR_OVERRIDE_ENV: &str = "EE2X_MOD_LAUNCHER_INSTALL_DIR_OVERRIDE";
const MATCHMAKING_URL: &str = "http://115.231.35.105:4002/matchmaking";
const RANKINGS_URL: &str = "http://115.231.35.105:4002/";
const LIVE_LOBBY_URL: &str = "http://115.231.35.105:4012/";
// 魔改版继续使用原账号服务，不迁往远航账号系统。
const DEFAULT_USER_SERVER: &str = "http://115.231.35.105:3101";
const OLD_USER_SERVER: &str = "http://115.231.35.105:3001";
const DEFAULT_UPDATE_SERVER: &str =
    "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo";
#[cfg(test)]
const LEGACY_UPDATE_SERVER: &str = "http://115.231.35.105:3014";
const DEFAULT_NETWORK_SERVER: &str = "129.204.32.182:1666";
const DEFAULT_SETTLEMENT_SERVER: &str = "http://115.231.35.105:4002";
const DEFAULT_SETTLEMENT_VISION_API: &str = "http://115.231.35.105:12345";
const DEFAULT_SETTLEMENT_VISION_API_KEY: &str = "";
const DEFAULT_SETTLEMENT_VISION_MODEL: &str = "qwen3.5-9b-vlm";
const AUTH_INVALID_PREFIX: &str = "AUTH_INVALID:";
const TRAY_ID: &str = "main-tray";
const MENU_SHOW_MAIN_WINDOW: &str = "show-main-window";
const MENU_EXIT_APP: &str = "exit-app";
const MAX_GAME_SEARCH_DEPTH: usize = 6;
const MAX_GAME_SEARCH_DIRS: usize = 2000;
const GAME_MARKERS: &[&str] = &[
    "UnofficialVersionConfig.txt",
    "zips_ee2x",
    "Unofficial Patch Files",
];
const GAME_EXE_CANDIDATES: &[&str] = &["EE2X.exe", "ee2x.exe", "EE2.exe", "Empire Earth II.exe"];
const RECORDING_VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "mov", "webm"];
const RECORDING_FOLDER_SPECS: &[(&str, &str)] = &[
    ("Full Sessions", "Session"),
    ("Replay Buffers", "Buffer"),
    ("Clips", "Clip"),
    ("Highlights", "Highlight"),
    ("sessions", "Session"),
    ("buffers", "Buffer"),
    ("clips", "Clip"),
    ("highlights", "Highlight"),
];

#[derive(Default)]
struct PendingRestartState {
    pending: Mutex<Option<PendingRestart>>,
}

struct PendingRestart {
    script_path: PathBuf,
}

struct SegraEngineState {
    ensure_lock: AsyncMutex<()>,
    launch_backoff: Mutex<Option<SegraLaunchBackoff>>,
}

struct SegraLaunchBackoff {
    until: Instant,
    message: String,
}

impl Default for SegraEngineState {
    fn default() -> Self {
        Self {
            ensure_lock: AsyncMutex::new(()),
            launch_backoff: Mutex::new(None),
        }
    }
}

impl SegraEngineState {
    fn backoff_message(&self) -> Option<String> {
        let mut backoff = self
            .launch_backoff
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(current) = backoff.as_ref() else {
            return None;
        };
        let now = Instant::now();
        if now >= current.until {
            *backoff = None;
            return None;
        }
        let remaining = current
            .until
            .saturating_duration_since(now)
            .as_secs()
            .max(1);
        Some(format!(
            "Segra 录像引擎刚刚启动失败，已暂停自动重试 {remaining} 秒。{}",
            current.message
        ))
    }

    fn record_launch_failure(&self, message: String) {
        let mut backoff = self
            .launch_backoff
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *backoff = Some(SegraLaunchBackoff {
            until: Instant::now() + Duration::from_secs(SEGRA_LAUNCH_BACKOFF_SECONDS),
            message,
        });
    }

    fn clear_launch_failure(&self) {
        let mut backoff = self
            .launch_backoff
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *backoff = None;
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(default, rename_all = "camelCase")]
struct VntLaunchState {
    status: String,
    detail: String,
    updated_at: String,
}

impl Default for VntLaunchState {
    fn default() -> Self {
        Self {
            status: "未启动".into(),
            detail: String::new(),
            updated_at: String::new(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
struct RecordingDisplay {
    device_name: String,
    device_id: String,
    is_primary: bool,
    is_hdr: bool,
}

fn default_recording_game_process_only() -> bool {
    true
}

fn default_recording_save_dir() -> String {
    DEFAULT_RECORDING_SAVE_DIR.into()
}

fn default_recording_display_capture_method() -> String {
    "Auto".into()
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(default, rename_all = "camelCase")]
struct AppConfig {
    game_exe: String,
    game_exe_path: String,
    game_dir: String,
    edition: String,
    setup_completed: bool,
    setup_pending_auth: bool,
    preferred_resolution: String,
    background_type: String,
    background_image_path: String,
    background_video_path: String,
    background_blur: f64,
    update_channel: String,
    close_action: String,
    network_server: String,
    auto_connect: bool,
    user_server_url: String,
    update_server_http: String,
    update_server_ws: String,
    game_update_v2: Option<game_update_v2::Config>,
    matchmaking_url: String,
    settlement_enabled: bool,
    settlement_server_url: String,
    settlement_auto_refresh: bool,
    settlement_refresh_interval_seconds: i64,
    settlement_confirm_before_submit: bool,
    settlement_min_team_size: usize,
    settlement_max_team_size: usize,
    settlement_require_equal_teams: bool,
    settlement_default_duration_seconds: i64,
    settlement_vision_enabled: bool,
    settlement_vision_hotkey_keys: Vec<i32>,
    settlement_vision_api_url: String,
    settlement_vision_api_key: String,
    settlement_vision_model: String,
    settlement_vision_auto_submit: bool,
    settlement_vision_confirm_before_submit: bool,
    settlement_vision_min_confidence: f64,
    recording_save_dir: String,
    recording_auto_record: bool,
    recording_plugin_enabled: bool,
    #[serde(default)]
    optional_plugins_migrated: bool,
    live_sandbox_auto_start: bool,
    #[serde(default)]
    live_default_enabled_migrated: bool,
    #[serde(default)]
    live_formal_launch_migrated: bool,
    recording_hotkey_keys: Vec<i32>,
    #[serde(default = "default_recording_game_process_only")]
    recording_game_process_only: bool,
    recording_selected_display: Option<RecordingDisplay>,
    #[serde(default = "default_recording_display_capture_method")]
    recording_display_capture_method: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            game_exe: "EE2X.exe".into(),
            game_exe_path: String::new(),
            game_dir: String::new(),
            edition: String::new(),
            setup_completed: false,
            setup_pending_auth: false,
            preferred_resolution: "1280x800".into(),
            background_type: "default".into(),
            background_image_path: String::new(),
            background_video_path: String::new(),
            background_blur: 0.0,
            update_channel: "stable".into(),
            close_action: "minimize".into(),
            network_server: DEFAULT_NETWORK_SERVER.into(),
            auto_connect: true,
            user_server_url: DEFAULT_USER_SERVER.into(),
            update_server_http: DEFAULT_UPDATE_SERVER.into(),
            update_server_ws: String::new(),
            game_update_v2: None,
            matchmaking_url: MATCHMAKING_URL.into(),
            settlement_enabled: true,
            settlement_server_url: DEFAULT_SETTLEMENT_SERVER.into(),
            settlement_auto_refresh: true,
            settlement_refresh_interval_seconds: 15,
            settlement_confirm_before_submit: true,
            settlement_min_team_size: 1,
            settlement_max_team_size: 8,
            settlement_require_equal_teams: false,
            settlement_default_duration_seconds: 0,
            settlement_vision_enabled: true,
            settlement_vision_hotkey_keys: DEFAULT_SETTLEMENT_VISION_HOTKEY_KEYS.to_vec(),
            settlement_vision_api_url: DEFAULT_SETTLEMENT_VISION_API.into(),
            settlement_vision_api_key: DEFAULT_SETTLEMENT_VISION_API_KEY.into(),
            settlement_vision_model: DEFAULT_SETTLEMENT_VISION_MODEL.into(),
            settlement_vision_auto_submit: true,
            settlement_vision_confirm_before_submit: false,
            settlement_vision_min_confidence: 0.75,
            recording_save_dir: default_recording_save_dir(),
            recording_auto_record: false,
            recording_plugin_enabled: false,
            optional_plugins_migrated: true,
            live_sandbox_auto_start: true,
            live_default_enabled_migrated: true,
            live_formal_launch_migrated: true,
            recording_hotkey_keys: DEFAULT_RECORDING_HOTKEY_KEYS.to_vec(),
            recording_game_process_only: default_recording_game_process_only(),
            recording_selected_display: None,
            recording_display_capture_method: default_recording_display_capture_method(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UserSession {
    #[serde(default)]
    user_id: i64,
    username: String,
    avatar: String,
    token: String,
    #[serde(default)]
    session_id: String,
    login_time: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct ScopeState {
    version: String,
    package_sha256: String,
    manifest_url: String,
    package_url: String,
    published_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct ReleaseState {
    launcher: ScopeState,
    game: ScopeState,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GamePathStatus {
    valid: bool,
    game_dir: String,
    game_exe_path: String,
    markers: Vec<String>,
    reason: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BootstrapState {
    bundled: bool,
    library_install: bool,
    config: AppConfig,
    user: Option<UserSession>,
    game_path: GamePathStatus,
    launcher_version: String,
    game_version: String,
    install_dir: String,
    default_background_path: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UserProfile {
    id: i64,
    username: String,
    avatar: String,
    register_time: String,
    last_login: String,
    is_online: bool,
    last_seen: String,
    total_runtime_seconds: i64,
    ip: String,
    signature: String,
    combat_power: i64,
    rank_tier: String,
    rank_wins: i64,
    partial: bool,
    notice: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OnlinePlayer {
    launcher_version: Option<String>,
    game_version: Option<String>,
    game_edition: Option<String>,
    username: String,
    avatar: String,
    combat_power: i64,
    rank_tier: String,
    wins: i64,
    losses: i64,
    last_login: String,
    last_seen: String,
    total_runtime_seconds: i64,
    #[serde(default)]
    launcher_status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct LiveMatchPlayer {
    slot: i64, name: String, team_id: String, is_computer: bool, is_observer: bool,
    #[serde(default)]
    ai_difficulty: Option<Value>,
    #[serde(default)]
    account_id: Option<i64>,
    #[serde(default)]
    account_name: Option<String>,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    identity_status: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct LiveMatchSession {
    session_key: String, game_seconds: f64, observed_at: String, received_at: String, players: Vec<LiveMatchPlayer>,
    #[serde(default)]
    round_id: Option<String>,
    #[serde(default)]
    details: Option<Value>,
    #[serde(default)]
    stale: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedLoginCredential {
    username: String,
    password: String,
    #[serde(default)]
    auto_login: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct StartupAuthResult {
    status: &'static str,
    username: String,
    avatar: String,
    auto_login: bool,
    message: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LiveMatchSessionsResponse { sessions: Vec<LiveMatchSession> }

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportTeamPlayer {
    #[serde(default)]
    ai_difficulty: Option<Value>,
    // 人类账号是整数，电脑玩家使用 "computer-<slot>"；展示层只透传该标识。
    #[serde(default)]
    id: Value,
    #[serde(default)]
    name: String,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    account_name: Option<String>,
    #[serde(default)]
    is_computer: bool,
    #[serde(default)]
    is_observer: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportTeams {
    #[serde(default)]
    team1: Vec<BattleReportTeamPlayer>,
    #[serde(default)]
    team2: Vec<BattleReportTeamPlayer>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportMatch {
    id: Value,
    date: Value,
    #[serde(default)]
    r#type: String,
    duration: Value,
    #[serde(default)]
    winner: String,
    #[serde(default)]
    csv_file: Option<String>,
    #[serde(default)]
    teams: BattleReportTeams,
    #[serde(default)]
    observers: Vec<BattleReportTeamPlayer>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportAnnouncement {
    id: Value,
    #[serde(default)]
    content: String,
    #[serde(default, alias = "created_at")]
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportHistoryResponse {
    #[serde(default)]
    matches: Vec<BattleReportMatch>,
    #[serde(default)]
    tier_changes: Vec<Value>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportReportsResponse {
    #[serde(default)]
    reports: Vec<BattleReportAnnouncement>,
}

#[derive(Debug, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct BattleReportPayload {
    matches: Vec<BattleReportMatch>,
    tier_changes: Vec<Value>,
    reports: Vec<BattleReportAnnouncement>,
    live_sessions: Vec<LiveMatchSession>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NetworkSnapshot {
    traffic: [[u64; 2]; 5],
    connected: bool,
    status: String,
    mode: String,
    virtual_ip: String,
    adapter_name: String,
    tx_total_bytes: Option<u64>,
    rx_total_bytes: Option<u64>,
    tx_fallback_bps: Option<f64>,
    rx_fallback_bps: Option<f64>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateCheckResult {
    current_launcher_version: String,
    current_game_version: String,
    latest_version: String,
    chain_versions: Vec<String>,
    has_launcher_update: bool,
    has_game_update: bool,
    can_update: bool,
    notes: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateReleaseNote {
    version: String,
    notes: String,
    published_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateRunResult {
    ok: bool,
    target_version: String,
    applied_versions: Vec<String>,
    restart_required: bool,
    launcher_stage_ready: bool,
    message: String,
    notes: Vec<String>,
    release_notes: Vec<UpdateReleaseNote>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateStatusEvent {
    stage: String,
    message: String,
    progress: f32,
    version: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct LauncherRecordingContentItem {
    #[serde(rename = "type")]
    item_type: String,
    title: String,
    game: String,
    file_name: String,
    file_path: String,
    file_size: String,
    file_size_kb: u64,
    duration: String,
    created_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LatestRelease {
    version: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ReleasePackage {
    manifest_url: String,
    package_url: String,
    package_sha256: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HistoryPayload {
    #[serde(default)]
    history: Vec<HistoryRelease>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameUpdateCatalog {
    schema_version: u32,
    channel: String,
    latest: LatestRelease,
    history: Vec<HistoryRelease>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HistoryRelease {
    release_id: String,
    version: String,
    #[serde(default)]
    published_at: String,
    #[serde(default)]
    notes: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseManifest {
    #[serde(default)]
    version: String,
    #[serde(default)]
    base_version: Option<String>,
    root_dir_name: String,
    package_file_name: String,
    package_sha256: String,
    #[serde(default)]
    delete_list: Vec<String>,
    #[serde(default)]
    files: Vec<ManifestFile>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestFile {
    path: String,
    size: u64,
    sha256: String,
}

#[derive(Debug, Deserialize)]
struct LoginResponse {
    success: bool,
    message: Option<String>,
    user: Option<LoginUser>,
    token: Option<String>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LoginUser {
    #[serde(default)]
    id: i64,
    username: String,
    #[serde(default)]
    avatar: String,
}

#[derive(Debug, Deserialize)]
struct ProfileResponse {
    success: bool,
    message: Option<String>,
    user: Option<LegacyProfile>,
}

#[derive(Debug, Deserialize)]
struct RuntimeSummaryResponse {
    success: bool,
    #[serde(default)]
    total_seconds: i64,
    #[serde(default)]
    total_starts: i64,
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
struct LegacyProfile {
    id: i64,
    username: String,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    register_time: String,
    #[serde(default)]
    last_login: String,
    #[serde(default, deserialize_with = "deserialize_boolish")]
    is_online: bool,
    #[serde(default)]
    last_seen: String,
    #[serde(default)]
    total_runtime_seconds: i64,
    #[serde(default)]
    ip: String,
    #[serde(default)]
    signature: String,
    #[serde(default)]
    combat_power: i64,
    #[serde(default)]
    rank_tier: String,
    #[serde(default)]
    rank_wins: i64,
}

fn deserialize_boolish<'de, D>(deserializer: D) -> std::result::Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Bool(flag) => flag,
        Value::Number(number) => number.as_i64().unwrap_or(0) != 0,
        Value::String(text) => {
            let lower = text.trim().to_ascii_lowercase();
            matches!(lower.as_str(), "1" | "true" | "yes" | "on")
        }
        _ => false,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum JsonRequestErrorKind {
    AuthInvalid,
    Transport,
    Http,
    Decode,
}

#[derive(Debug)]
struct JsonRequestError {
    kind: JsonRequestErrorKind,
    label: String,
    detail: String,
}

impl JsonRequestError {
    fn new(
        kind: JsonRequestErrorKind,
        label: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        Self {
            kind,
            label: label.into(),
            detail: detail.into(),
        }
    }

    fn is_auth_invalid(&self) -> bool {
        self.kind == JsonRequestErrorKind::AuthInvalid
    }
}

impl fmt::Display for JsonRequestError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.is_auth_invalid() {
            write!(f, "{AUTH_INVALID_PREFIX} {}: {}", self.label, self.detail)
        } else {
            write!(f, "{}: {}", self.label, self.detail)
        }
    }
}

impl std::error::Error for JsonRequestError {}

fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn close_action_is_minimize<R: Runtime>(app: &AppHandle<R>) -> bool {
    load_config(app)
        .map(|config| config.close_action == "minimize")
        .unwrap_or(true)
}

fn create_tray<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    let show_item = MenuItemBuilder::with_id(MENU_SHOW_MAIN_WINDOW, "显示主窗口").build(app)?;
    let exit_item = MenuItemBuilder::with_id(MENU_EXIT_APP, "退出程序").build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&show_item)
        .item(&exit_item)
        .build()?;

    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("EE2X魔改版启动器")
        .show_menu_on_left_click(false);

    if let Some(icon) = app.default_window_icon().cloned() {
        tray = tray.icon(icon);
    }

    tray.build(app)?;
    Ok(())
}

static HOTKEY_ACCESS: Mutex<()> = Mutex::new(());

fn hotkey_store<R: Runtime>(app: &AppHandle<R>) -> Result<hotkeys::Store> {
    let root = editions::state_dir(app)?.join("hotkeys");
    if std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_some() {
        return Ok(hotkeys::Store::new(root));
    }
    let config = load_config(app)?;
    let expansion = !Path::new(&config.game_exe).file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("EE2.exe"));
    let name = if expansion { "Empire Earth II The Art of Supremacy" } else { "Empire Earth II" };
    let settings = PathBuf::from(std::env::var_os("APPDATA").ok_or_else(|| anyhow!("未找到游戏个人设置目录"))?)
        .join("Sierra").join(name).join("settings");
    Ok(hotkeys::Store::with_game(root, settings, PathBuf::from(&config.game_dir)))
}

#[tauri::command]
async fn load_hotkeys(app: AppHandle) -> Result<hotkeys::Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = HOTKEY_ACCESS.lock().map_err(|_| "快捷键设置锁异常".to_string())?;
        hotkey_store(&app).map_err(|e|e.to_string())?.load()
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn save_hotkeys(app: AppHandle, request: hotkeys::SaveRequest) -> Result<hotkeys::Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || save_game_hotkeys(&app, request)).await.map_err(|e|e.to_string())?
}

fn save_game_hotkeys<R: Runtime>(app: &AppHandle<R>, request: hotkeys::SaveRequest) -> Result<hotkeys::Snapshot, String> {
    let _guard = HOTKEY_ACCESS.lock().map_err(|_| "快捷键设置锁异常".to_string())?;
    let config = load_config(app).map_err(|e|e.to_string())?;
    if resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())? {
        return Err("请先退出游戏，再保存快捷键设置".into());
    }
    hotkey_store(app).map_err(|e|e.to_string())?.save_guarded(request, || {
        if resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())? {
            return Err("请先退出游戏，再保存快捷键设置".into());
        }
        Ok(())
    })
}

pub fn run() {
    #[cfg(windows)]
    if let Some(result) = isolated_vnt::run_helper() {
        if let Err(error) = result {
            eprintln!("启动测试 VNT 失败：{error}");
            std::process::exit(1);
        }
        return;
    }
    // 隔离候选的目录标记使直接双击EXE也使用独立资料并禁用正式安装包更新。
    if std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).filter(|value| !value.is_empty()).is_none() {
        if let Ok(root) = install_dir() {
            if read_json::<Value>(&root.join("launcher-profile.json")).ok()
                .is_some_and(|profile| profile["isolatedGameUpdate"].as_bool() == Some(true)) {
                std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, root.join("isolated-profile"));
            }
        }
    }
    let mut context = tauri::generate_context!();
    // 游戏引导只请求后台服务；普通桌面打开仍显示主窗口。
    let native_lobby_background = std::env::args().any(|arg| arg == "--native-lobby-background");
    if native_lobby_background {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
        }
    }
    if is_isolated_environment() {
        if let Some(port) = std::env::var("EE2X_GAME_UPDATE_DEBUG_PORT").ok().and_then(|value| value.parse::<u16>().ok()).filter(|port| *port >= 1024) {
            if let Some(window) = context.config_mut().app.windows.iter_mut().find(|window| window.label == "main") {
                window.additional_browser_args = Some(format!("--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"));
            }
        }
    }
    // 同一程序兼容旧模型版的既有账号资料；默认安装仍使用正式标识。
    // 标记由本机升级工具写入，只接受已知历史标识，不合并不同账号的数据。
    let legacy_model_profile = install_dir().ok().and_then(|root| read_json::<Value>(&root.join("launcher-profile.json")).ok())
        .and_then(|profile| profile["identifier"].as_str().map(str::to_owned))
        .filter(|identifier| ["com.ee2x.modlauncher.modelcandidate.modelpreview", "com.ee2x.modlauncher.modelpreview"].contains(&identifier.as_str()));
    if let Some(identifier) = legacy_model_profile.as_ref() { context.config_mut().identifier = identifier.clone(); }
    if install_dir().is_ok_and(|p| p.join("library").is_dir() && !p.join("edition-paths.json").is_file()) {
        context.config_mut().identifier = "com.ee2x.multilauncher".into();
        context.config_mut().product_name = Some("EE2X多版本启动器".into());
        if let Some(window) = context.config_mut().app.windows.first_mut() {
            window.title = "EE2X 多版本启动器".into();
        }
    }
    if let Some(directory) = std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV) {
        let suffix = format!("{:x}", Sha256::digest(directory.to_string_lossy().as_bytes()));
        context.config_mut().identifier = format!("{}.qa{}", context.config().identifier, &suffix[..12]);
    }
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|arg| arg == "--native-lobby-background") {
                show_main_window(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init());
    let builder = if is_isolated_environment() {
        builder
    } else {
        builder.plugin(tauri_plugin_updater::Builder::new().build())
    };
    builder.manage(PendingRestartState::default())
        .manage(SegraEngineState::default())
        .manage(settlement_vision::VisionShortcutState::default())
        .manage(settlement_vision::CaptureFeedbackState::default())
        .setup(move |app| {
            if let Some(window) = app.get_webview_window("main") {
                let demo_suffix = if std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_some() { " · 隔离验收" } else { "" };
                window.set_title(&format!("地球帝国魔改版启动器V{}{}", env!("CARGO_PKG_VERSION"), demo_suffix))?;
            }
            app.handle().plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                None::<Vec<&'static str>>,
            ))?;
            // 沙盘恢复默认开启，后台补齐依赖，不阻塞普通身份/大厅/战报任务。
            // 只有隔离验收跳过正式安装清理；模型功能属于统一主程序。
            if !editions::bundled() && legacy_model_profile.is_none() && std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_none() {
                let _ = cleanup_legacy_segra_autostart_entries();
                let _ = stop_legacy_segra_startup_processes();
                let cleanup_app = app.handle().clone();
                tauri::async_runtime::spawn_blocking(move || {cleanup_legacy_launcher_installations(&cleanup_app);});
            }
            let housekeeping_app = app.handle().clone();
            tauri::async_runtime::spawn(optional_plugins::prepare_default_sandbox(app.handle().clone()));
            tauri::async_runtime::spawn(async move {
                loop {
                    let handle = housekeeping_app.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || optional_plugins::housekeeping(&handle)).await;
                    tokio::time::sleep(Duration::from_secs(21600)).await;
                }
            });
            if resource_budget::enabled() { tauri::async_runtime::spawn(resource_budget::watch(app.handle().clone())); }
            if let Err(error) = settlement_vision::initialize(app.handle()) {
                eprintln!("截图结算初始化失败：{error}");
            }
            create_tray(&app.handle())?;
            tauri::async_runtime::spawn(retry_archived_endgame_probes(app.handle().clone()));
            let report_retry_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                    if AUTH_READY.load(Ordering::SeqCst) {
                        retry_archived_endgame_probes(report_retry_app.clone()).await;
                    }
                }
            });
            if native_lobby_background {
                let background_app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    // 与前端和本机通道共用auth_startup的恢复锁及同一会话。
                    let _ = auth_startup(background_app, false).await;
                });
            }
            if !is_isolated_environment() {
                tauri::async_runtime::spawn(native_lobby_bridge::run(app.handle().clone()));
            }
            tauri::async_runtime::spawn(launcher_session_heartbeat_loop(app.handle().clone()));
            tauri::async_runtime::spawn(reconcile_launcher_presence(app.handle().clone()));
            tauri::async_runtime::spawn(lobby::watch(app.handle().clone()));
            let identity_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                // 恢复对局需要账号身份；登录完成前执行会跳过全部绑定，使中途重开启动器的对局丢失战报。
                while !AUTH_READY.load(Ordering::Acquire) {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
                resume_pending_identity_bindings(identity_app.clone()).await;
                discover_current_live_match(identity_app.clone(), None).await;

            });
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_SHOW_MAIN_WINDOW => show_main_window(app),
            MENU_EXIT_APP => exit_launcher(app),
            _ => {}
        })
        .on_tray_icon_event(|app, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => show_main_window(app),
            _ => {}
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::Focused(active) = event { resource_budget::window_activity(window.app_handle(), *active); }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if close_action_is_minimize(&window.app_handle()) {
                    let _ = window.hide();
                } else {
                    exit_launcher(&window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            voice::voice_set_enabled,
            voice::voice_session,
            voice::voice_rooms,
            load_hotkeys,
            save_hotkeys,
            bootstrap_state,
            optional_plugins::set_optional_plugin,
            optional_plugins::start_model_resource_service,
            optional_plugins::read_cached_model,
            armory_cache::read_cached_armory_catalog,
            armory_cache::read_cached_armory_asset,
            armory_cache::read_cached_armory_asset_tag,
            armory_cache::model_source_store_status,
            armory_cache::report_armory_runtime,
            optional_plugins::prepare_model_resource,
            resource_budget::get_model_resource_budget,
            resource_budget::report_model_runtime,
            lobby::fetch_lobby_rooms,
            save_config,
            set_game_directory,
            editions::select_edition,
            load_game_display_settings,
            save_game_display_settings,
            game_audio::load_game_audio_settings,
            game_audio::save_game_audio_settings,
            game_audio::import_game_music,
            game_audio::delete_game_music,
            game_audio::set_game_music_enabled,
            game_audio::read_game_music,
            game_media::load_game_background_settings,
            game_media::prepare_game_background_tools,
            game_media::apply_game_background,
            game_media::restore_game_background,
            game_media::set_game_startup_animation,
            game_media::inspect_game_background_video,
            game_media::preview_game_background_frame,
            import_background_media,
            recording_status,
            recording_content,
            save_recording_config,
            open_recording_editor,
            start_game,
            settlement_vision::fetch_settlement_players,
            settlement_vision::fetch_settlement_name_aliases,
            settlement_vision::fetch_settlement_tiers,
            settlement_vision::record_settlement_match,
            settlement_vision::capture_vision_screenshot,
            settlement_vision::load_settlement_screenshot_capture,
            settlement_vision::recognize_vision_battle,
            settlement_vision::archive_vision_battle_csv,
            settlement_vision::list_unparsed_settlement_screenshots,
            settlement_vision::list_settlement_vision_records,
            settlement_vision::get_settlement_vision_record,
            settlement_vision::save_settlement_vision_record,
            settlement_vision::delete_settlement_vision_record,
            settlement_vision::submit_vision_battle_csv,
            settlement_vision::register_vision_settlement_shortcut,
            confirm_game_identity,
            fetch_identity_history,
            auth_startup,
            auth_set_auto_login,
            auth_login,
            auth_register,
            auth_logout,
            get_profile,
            update_avatar,
            change_password,
            fetch_online_players,
            fetch_battle_reports,
            fetch_player_archive,
            ensure_network,
            stop_network,
            network_status,
            report_online,
            check_updates,
            import_game_update_source,
            is_isolated_environment,
            run_update,
            finalize_update_restart,
            restart_self,
            open_rankings,
            open_matchmaking,
            open_live_lobby,
            open_config_directory,
            exit_app
        ])
        .run(context)
        .expect("error while running tauri application");
}

fn app_data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    if let Some(dir) = std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).filter(|value| !value.is_empty())
    {
        let path = PathBuf::from(dir);
        fs::create_dir_all(&path)?;
        return Ok(path);
    }
    let dir = app.path().app_data_dir()?;
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn pending_identity_path<R: Runtime>(app: &AppHandle<R>, lease_id: &str) -> Result<PathBuf> {
    if !lease_id.chars().all(|character| character.is_ascii_hexdigit()) {
        return Err(anyhow!("身份租约标识无效"));
    }
    let directory = app_data_dir(app)?.join(PENDING_IDENTITY_DIR);
    fs::create_dir_all(&directory)?;
    Ok(directory.join(format!("{lease_id}.json")))
}

fn save_pending_identity_binding<R: Runtime>(app: &AppHandle<R>, binding: &PendingIdentityBinding) -> Result<()> {
    let path = pending_identity_path(app, &binding.lease_id)?;
    write_json_atomic(&path, binding)
}

fn remove_pending_identity_binding<R: Runtime>(app: &AppHandle<R>, lease_id: &str) {
    if let Ok(path) = pending_identity_path(app, lease_id) {
        let _ = fs::remove_file(path);
    }
}

fn install_dir() -> Result<PathBuf> {
    if let Some(dir) = std::env::var_os(INSTALL_DIR_OVERRIDE_ENV).filter(|value| !value.is_empty())
    {
        let path = PathBuf::from(dir);
        fs::create_dir_all(&path)?;
        return Ok(path);
    }
    let exe = std::env::current_exe()?;
    exe.parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| anyhow!("无法解析启动器安装目录"))
}

fn config_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join(CONFIG_FILE))
}

fn user_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join(USER_FILE))
}

fn device_id_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join(DEVICE_ID_FILE))
}

fn release_state_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(editions::state_dir(app)?.join(RELEASE_STATE_FILE))
}

fn update_log_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(editions::state_dir(app)?.join(UPDATE_LOG_FILE))
}

fn append_identity_watch_log<R: Runtime>(app: &AppHandle<R>, message: impl AsRef<str>) {
    let Ok(path) = app_data_dir(app).map(|dir| dir.join(IDENTITY_WATCH_LOG_FILE)) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let line = format!("{} {}\n", Utc::now().to_rfc3339(), message.as_ref());
    if fs::metadata(&path).is_ok_and(|metadata| metadata.len() > 2 * 1024 * 1024) {
        let _ = fs::remove_file(path.with_extension("old.log"));
        let _ = fs::rename(&path, path.with_extension("old.log"));
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = file.write_all(line.as_bytes());
    }
}

fn report_identity_diagnostic(app: &AppHandle, action: &'static str, reason: &'static str,
    lease_id: Option<&str>, game_name: Option<&str>, local_slot: Option<i64>, game_pid: Option<u32>) {
    let app = app.clone();
    let lease_id = lease_id.map(str::to_owned);
    let game_name = game_name.map(str::to_owned);
    tauri::async_runtime::spawn(async move {
        let (Ok(Some(user)), Ok(config)) = (load_user(&app), load_config(&app)) else { return; };
        let _ = http_client().post(format!("{}/api/diagnostics/client", config.user_server_url.trim_end_matches('/')))
            .header("Authorization", format!("Bearer {}", user.token))
            .json(&json!({ "action": action, "reason": reason, "leaseId": lease_id,
                "gameName": game_name, "localSlot": local_slot, "gamePid": game_pid,
                "launcherVersion": env!("CARGO_PKG_VERSION") }))
            .metered().await;
    });
}

const DISCOVERY_DIAGNOSTIC_INTERVAL: Duration = Duration::from_secs(600);

/// 对局发现在申请租约之前失败时，服务器原本看不到任何痕迹。同一原因每 10 分钟最多上报一次。
fn report_discovery_issue(app: &AppHandle, reason: &'static str, game_pid: Option<u32>, detail: &str) {
    append_identity_watch_log(app, format!("live-match discovery {reason}: {detail}"));
    static LAST: OnceLock<Mutex<HashMap<&'static str, Instant>>> = OnceLock::new();
    let now = Instant::now();
    let Ok(mut last) = LAST.get_or_init(Default::default).lock() else { return };
    if last.get(reason).is_some_and(|at| now.duration_since(*at) < DISCOVERY_DIAGNOSTIC_INTERVAL) { return; }
    last.insert(reason, now);
    drop(last);
    report_identity_diagnostic(app, "live_discovery", reason, None, None, None, game_pid);
}

/// 候选脚本的报错文本归类为固定原因码。不在对局画面属于正常等待，返回 None 不上报。
fn candidate_failure_reason(stderr: &str) -> Option<&'static str> {
    const RULES: [(&str, &str); 8] = [
        ("not in an active or endgame screen", ""),
        ("Expected the bound game process", "no_compatible_process"),
        ("executable identity is ambiguous", "executable_ambiguous"),
        ("Local controller structure", "controller_layout_mismatch"),
        ("slot outside player range", "local_slot_invalid"),
        ("player pointers or ID disagree", "player_pointer_mismatch"),
        ("Candidate player name", "player_name_invalid"),
        ("Candidate changed during capture", "candidate_unstable"),
    ];
    match RULES.iter().find(|(needle, _)| stderr.contains(needle)) {
        Some((_, "")) => None,
        Some((_, reason)) => Some(reason),
        None => Some("candidate_probe_failed"),
    }
}

#[cfg(test)]
mod discovery_diagnostic_tests {
    #[test]
    fn classifies_candidate_failures() {
        use super::candidate_failure_reason as reason;
        assert_eq!(reason("Game is not in an active or endgame screen"), None);
        assert_eq!(reason("Expected the bound game process with a validated game layout"), Some("no_compatible_process"));
        assert_eq!(reason("Local controller structure or method differs"), Some("controller_layout_mismatch"));
        assert_eq!(reason("Candidate player name missing"), Some("player_name_invalid"));
        assert_eq!(reason("something new"), Some("candidate_probe_failed"));
    }
}

fn vnt_runtime_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let dir = app_data_dir(app)?.join(VNT_DIR);
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn vnt_config_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let path = app_data_dir(app)?.join(VNT_CONFIG_FILE);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    Ok(path)
}

fn vnt_launch_state_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let path = app_data_dir(app)?.join(VNT_LAUNCH_STATE_FILE);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    Ok(path)
}

fn segra_token_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let path = app_data_dir(app)?.join(SEGRA_TOKEN_FILE);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    Ok(path)
}

fn update_temp_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let dir = editions::state_dir(app)?.join("update").join("staging");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct LegacyLauncherCleanupReport {
    removed_items: Vec<String>,
    repaired_items: Vec<String>,
    warnings: Vec<String>,
}

#[cfg(windows)]
fn repair_launcher_desktop_shortcuts() -> Result<LegacyLauncherCleanupReport> {
    use base64::Engine;
    let launcher = std::env::current_exe()?;
    let launcher = launcher.to_string_lossy();
    // WScript.Shell uses ordinary Windows paths rather than Rust's extended path prefix.
    let launcher = if let Some(unc) = launcher.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        launcher.strip_prefix(r"\\?\").unwrap_or(&launcher).to_string()
    };
    let script = format!(
        "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);\n{}\n\
         Repair-LauncherDesktopShortcuts -LauncherPath '{}' -DesktopDirectories @(\
         [Environment]::GetFolderPath('DesktopDirectory'),\
         [Environment]::GetFolderPath('CommonDesktopDirectory')) | ConvertTo-Json -Compress",
        include_str!("../windows/repair-launcher-shortcuts.ps1"),
        powershell_quote(&launcher),
    );
    let encoded = base64::engine::general_purpose::STANDARD.encode(
        script.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>(),
    );
    let (success, output, error) = run_hidden_command_with_status(
        "powershell.exe",
        &["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded],
        None,
    )?;
    if !success {
        return Err(anyhow!("桌面快捷方式迁移失败：{error}"));
    }
    Ok(serde_json::from_str(&output)?)
}

fn remove_path_with_retries(path: &Path, label: &str) -> Result<()> {
    if !path.exists() {
        return Ok(());
    }
    clear_restrictive_attributes_recursive(path)?;
    let mut last_error = None;
    for attempt in 1..=3 {
        let result = if path.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        };
        match result {
            Ok(()) => return Ok(()),
            Err(error) => last_error = Some(error),
        }
        if attempt < 3 {
            std::thread::sleep(Duration::from_millis(150 * attempt));
        }
    }
    Err(anyhow!(
        "清理{label}失败: {}: {}",
        path.display(),
        last_error
            .map(|error| error.to_string())
            .unwrap_or_else(|| "未知错误".into())
    ))
}

fn append_legacy_launcher_cleanup_log<R: Runtime>(
    app: &AppHandle<R>,
    report: &LegacyLauncherCleanupReport,
) {
    if report.removed_items.is_empty() && report.repaired_items.is_empty() && report.warnings.is_empty() {
        return;
    }
    let Ok(path) = app_data_dir(app).map(|dir| dir.join(LEGACY_LAUNCHER_CLEANUP_LOG_FILE)) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let summary = format!(
        "{} removed=[{}] repaired=[{}] warnings=[{}]\n",
        Utc::now().to_rfc3339(),
        report.removed_items.join("；"),
        report.repaired_items.join("；"),
        report.warnings.join("；")
    );
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = file.write_all(summary.as_bytes());
    }
}

fn cleanup_legacy_launcher_installations<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(not(windows))]
    let _ = app;

    #[cfg(windows)]
    {
        let mut report = LegacyLauncherCleanupReport::default();
        // Updater installations can legitimately keep using a historical product directory.
        // Never remove installation directories (2.0.86 removed valid installations).
        // Only remove the exact obsolete desktop .lnk after verifying a working replacement.
        match repair_launcher_desktop_shortcuts() {
            Ok(shortcuts) => report = shortcuts,
            Err(error) => report.warnings.push(error.to_string()),
        }

        append_legacy_launcher_cleanup_log(app, &report);
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct IdentityLeaseResponse {
    success: bool,
    lease_id: String,
    status: String,
    expires_at: String,
    reused: bool,
    message: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PendingIdentityBinding {
    lease_id: String,
    game_root: String,
    game_pid: u32,
    exe_hash: String,
    created_at: String,
    #[serde(default)]
    owner_username: Option<String>,
    #[serde(default)]
    identity_sample: Option<Value>,
}

impl PendingIdentityBinding {
    fn applies_to_process(&self, pid: u32, parent: u32) -> bool {
        self.game_pid == pid || self.game_pid == parent
            || self.identity_sample.as_ref().and_then(|s| s["processId"].as_u64()) == Some(u64::from(pid))
    }
}


#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct IdentityNameHistoryEntry {
    name_type: String,
    name: String,
    first_seen_at: String,
    last_seen_at: String,
    is_current: i64,
    verified_by: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
struct IdentityHistoryResponse {
    success: bool,
    user_id: i64,
    current_launcher_name: String,
    launcher_names: Vec<IdentityNameHistoryEntry>,
    game_names: Vec<IdentityNameHistoryEntry>,
    message: Option<String>,
}

fn remove_update_artifact(path: &Path) -> Result<()> {
    remove_path_with_retries(path, "更新临时文件")
}

fn reset_update_temp_dir(path: &Path) -> Result<()> {
    remove_update_artifact(path)?;
    fs::create_dir_all(path)?;
    Ok(())
}

fn background_dir<R: Runtime>(app: &AppHandle<R>, kind: &str) -> Result<PathBuf> {
    let suffix = match kind {
        "image" => "img",
        "video" => "video",
        _ => return Err(anyhow!("不支持的背景类型: {kind}")),
    };
    let dir = app_data_dir(app)?.join(BACKGROUND_DIR).join(suffix);
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T> {
    let raw = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&raw)?)
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_vec_pretty(value)?)?;
    Ok(())
}

fn unique_sibling_path(path: &Path, marker: &str) -> Result<PathBuf> {
    let parent = path
        .parent()
        .ok_or_else(|| anyhow!("无法解析目标文件父目录: {}", path.display()))?;
    let name = path
        .file_name()
        .ok_or_else(|| anyhow!("无法解析目标文件名: {}", path.display()))?
        .to_string_lossy();
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    Ok(parent.join(format!(
        ".{name}.{marker}-{}-{nonce}.tmp",
        std::process::id()
    )))
}

#[cfg(windows)]
fn path_to_wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

#[cfg(windows)]
fn clear_restrictive_file_attributes(path: &Path) -> Result<()> {
    if !path.exists() {
        return Ok(());
    }
    let wide = path_to_wide(path);
    let attributes = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if attributes == INVALID_FILE_ATTRIBUTES {
        return Err(anyhow!(
            "读取 Windows 文件属性失败: {}: {}",
            path.display(),
            std::io::Error::last_os_error()
        ));
    }
    let normalized = attributes
        & !(FILE_ATTRIBUTE_READONLY | FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM);
    if normalized != attributes && unsafe { SetFileAttributesW(wide.as_ptr(), normalized) } == 0 {
        return Err(anyhow!(
            "清除 Windows 只读/隐藏/系统属性失败: {}: {}",
            path.display(),
            std::io::Error::last_os_error()
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn clear_restrictive_file_attributes(path: &Path) -> Result<()> {
    if path.is_file() {
        let metadata = path.metadata()?;
        if metadata.permissions().readonly() {
            let mut permissions = metadata.permissions();
            permissions.set_readonly(false);
            fs::set_permissions(path, permissions)?;
        }
    }
    Ok(())
}

fn clear_restrictive_attributes_recursive(path: &Path) -> Result<()> {
    if path.is_dir() {
        let entries = WalkDir::new(path)
            .contents_first(true)
            .into_iter()
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for entry in entries {
            clear_restrictive_file_attributes(entry.path())?;
        }
    } else {
        clear_restrictive_file_attributes(path)?;
    }
    Ok(())
}

#[cfg(windows)]
fn atomic_replace_file(source: &Path, destination: &Path) -> Result<()> {
    let source_wide = path_to_wide(source);
    let destination_wide = path_to_wide(destination);
    for attempt in 0..10 {
        let ok = if destination.exists() {
            clear_restrictive_file_attributes(destination)?;
            unsafe {
                ReplaceFileW(destination_wide.as_ptr(), source_wide.as_ptr(), std::ptr::null(),
                    REPLACEFILE_WRITE_THROUGH, std::ptr::null_mut(), std::ptr::null_mut())
            }
        } else {
            unsafe { MoveFileExW(source_wide.as_ptr(), destination_wide.as_ptr(), MOVEFILE_WRITE_THROUGH) }
        };
        if ok != 0 { return Ok(()); }
        let error = std::io::Error::last_os_error();
        // Windows临时共享冲突或暂时无法删除被替换文件；不对未知/部分移动失败做重试。
        if attempt < 9 && matches!(error.raw_os_error(), Some(5 | 32 | 33 | 1175))
            && source.is_file() {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        }
        return Err(anyhow!("Windows 原子替换失败: {} -> {}: {}", source.display(), destination.display(), error));
    }
    unreachable!()
}

#[cfg(not(windows))]
fn atomic_replace_file(source: &Path, destination: &Path) -> Result<()> {
    if destination.exists() {
        clear_restrictive_file_attributes(destination)?;
    }
    fs::rename(source, destination)?;
    Ok(())
}

fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = unique_sibling_path(path, "json")?;
    let result = (|| -> Result<()> {
        let bytes = serde_json::to_vec_pretty(value)?;
        let mut file = fs::File::create(&temp)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        atomic_replace_file(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn response_preview(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let compact = text
        .replace('\r', " ")
        .replace('\n', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    compact.chars().take(240).collect()
}

fn response_content_type(response: &reqwest::Response) -> String {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string()
}

fn message_indicates_auth_invalid(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("unauthorized")
        || lower.contains("forbidden")
        || lower.contains("token expired")
        || lower.contains("invalid token")
        || message.contains("未授权")
        || message.contains("认证失效")
        || message.contains("登录已过期")
        || message.contains("账号信息已失效")
        || message.contains("请重新登录")
}

fn request_error_detail(error: &reqwest::Error) -> String {
    let mut detail = error.to_string();
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        detail.push_str(": ");
        detail.push_str(&cause.to_string());
        source = cause.source();
    }
    detail
}

async fn send_json_request<T: DeserializeOwned>(
    label: &str,
    request: reqwest::RequestBuilder,
) -> Result<T, JsonRequestError> {
    read_json_response(label, request, false).await
}

async fn read_json_response<T: DeserializeOwned>(
    label: &str,
    request: reqwest::RequestBuilder,
    allow_repository_blob: bool,
) -> Result<T, JsonRequestError> {
    let response = request.metered().await.map_err(|error| {
        JsonRequestError::new(JsonRequestErrorKind::Transport, label, request_error_detail(&error))
    })?;
    let status = response.status();
    let content_type = response_content_type(&response);
    let bytes = response.bytes().await.map_err(|error| {
        JsonRequestError::new(JsonRequestErrorKind::Transport, label, request_error_detail(&error))
    })?;
    let preview = response_preview(bytes.as_ref());

    if !status.is_success() {
        let detail = format!(
            "HTTP {} content-type={} body={}",
            status.as_u16(),
            if content_type.is_empty() {
                "<empty>"
            } else {
                &content_type
            },
            preview
        );
        let kind = if status.as_u16() == 401 || status.as_u16() == 403 {
            JsonRequestErrorKind::AuthInvalid
        } else {
            JsonRequestErrorKind::Http
        };
        return Err(JsonRequestError::new(kind, label, detail));
    }

    let media_type = content_type.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if !(media_type.contains("json") || (allow_repository_blob && media_type == "application/octet-stream")) {
        return Err(JsonRequestError::new(
            JsonRequestErrorKind::Decode,
            label,
            format!(
                "error decoding response body (status={} content-type={} body={})",
                status.as_u16(),
                if content_type.is_empty() {
                    "<empty>"
                } else {
                    &content_type
                },
                preview
            ),
        ));
    }

    serde_json::from_slice::<T>(bytes.as_ref()).map_err(|error| {
        JsonRequestError::new(
            JsonRequestErrorKind::Decode,
            label,
            format!(
                "error decoding response body (status={} content-type={} body={} detail={})",
                status.as_u16(),
                content_type,
                preview,
                error
            ),
        )
    })
}

fn fallback_user_profile(session: &UserSession) -> UserProfile {
    UserProfile {
        id: 0,
        username: session.username.clone(),
        avatar: session.avatar.clone(),
        register_time: String::new(),
        last_login: session.login_time.clone(),
        is_online: true,
        last_seen: String::new(),
        total_runtime_seconds: 0,
        ip: String::new(),
        signature: String::new(),
        combat_power: 0,
        rank_tier: "-".into(),
        rank_wins: 0,
        partial: true,
        notice: String::new(),
    }
}

fn merge_legacy_profile(target: &mut UserProfile, profile: LegacyProfile) {
    target.id = profile.id;
    target.username = if profile.username.trim().is_empty() {
        target.username.clone()
    } else {
        profile.username
    };
    if !profile.avatar.trim().is_empty() {
        target.avatar = profile.avatar;
    }
    target.register_time = profile.register_time;
    target.last_login = if profile.last_login.trim().is_empty() {
        target.last_login.clone()
    } else {
        profile.last_login
    };
    target.is_online = profile.is_online;
    target.last_seen = profile.last_seen;
    target.total_runtime_seconds = profile.total_runtime_seconds;
    target.ip = profile.ip;
    target.signature = profile.signature;
    target.combat_power = profile.combat_power;
    target.rank_tier = if profile.rank_tier.trim().is_empty() {
        "-".into()
    } else {
        profile.rank_tier
    };
    target.rank_wins = profile.rank_wins;
}

fn load_config<R: Runtime>(app: &AppHandle<R>) -> Result<AppConfig> {
    let path = config_path(app)?;
    if !path.exists() {
        let config = AppConfig::default();
        write_json(&path, &config)?;
        return Ok(config);
    }
    let mut config: AppConfig = read_json(&path)?;
    let original = config.clone();
    normalize_config(&mut config);
    if config != original {
        write_json(&path, &config)?;
    }
    Ok(config)
}

fn save_config_file<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<AppConfig> {
    let mut config = config.clone();
    if editions::bundled() {
        let current = load_config(app)?;
        config.edition = current.edition;
        config.game_dir = current.game_dir;
        config.game_exe_path = current.game_exe_path;
        config.game_exe = current.game_exe;
    }
    normalize_config(&mut config);
    let path = config_path(app)?;
    write_json(&path, &config)?;
    apply_preferred_window_resolution(app, &config.preferred_resolution)?;
    Ok(config)
}

fn normalize_config(config: &mut AppConfig) {
    if !is_isolated_environment() { config.game_update_v2 = None; }
    // 正式客户端只读取魔搭；旧配置、别名地址和WebSocket均不能恢复原服务器。
    // 仅单元测试构建允许localhost镜像，正式二进制不包含该例外。
    #[cfg(test)]
    let local_fixture = reqwest::Url::parse(&config.update_server_http).ok()
        .and_then(|url| url.host_str().map(str::to_owned))
        .is_some_and(|host| matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1"));
    #[cfg(not(test))]
    let local_fixture = false;
    if editions::bundled() {
        config.update_server_http = editions::server(&config.edition).into();
        config.update_channel = "stable".into();
        config.game_update_v2 = None;
    } else if !local_fixture {
        // 迁移旧仓库时重置频道，已在独立仓库的有效频道保留用户设置。
        if config.update_server_http != DEFAULT_UPDATE_SERVER || !valid_update_segment(&config.update_channel) {
            config.update_channel = "stable".into();
        }
        config.update_server_http = DEFAULT_UPDATE_SERVER.into();
    }
    config.update_server_ws.clear();
    // VNTs 组网服务器由启动器统一管理，不允许沿用旧版配置或用户手工修改。
    config.network_server = DEFAULT_NETWORK_SERVER.into();
    if config.user_server_url.trim().trim_end_matches('/') == OLD_USER_SERVER { config.user_server_url = DEFAULT_USER_SERVER.into(); }
    if !config.optional_plugins_migrated {
        config.recording_plugin_enabled = false;
        config.recording_auto_record = false;
        config.optional_plugins_migrated = true;
    }
    if !config.live_default_enabled_migrated {
        config.live_sandbox_auto_start = true;
        config.live_default_enabled_migrated = true;
    }
    config.live_formal_launch_migrated = true;
    // 仅恢复一次旧默认关闭配置，后续尊重用户手动关闭。
    if !config.recording_plugin_enabled { config.recording_auto_record = false; }
    normalize_recording_config(config);
    normalize_settlement_config(config);
}

fn normalize_settlement_config(config: &mut AppConfig) {
    // 旧截图、OCR、CSV 与人工组队结算链路已退役，只保留字段用于读取旧配置。


    config.settlement_server_url = config
        .settlement_server_url
        .trim()
        .trim_end_matches('/')
        .to_string();
    if config.settlement_server_url.is_empty() {
        config.settlement_server_url = DEFAULT_SETTLEMENT_SERVER.into();
    }
    config.settlement_refresh_interval_seconds =
        config.settlement_refresh_interval_seconds.clamp(5, 120);
    config.settlement_min_team_size = config.settlement_min_team_size.clamp(1, 8);
    config.settlement_max_team_size = config
        .settlement_max_team_size
        .clamp(config.settlement_min_team_size, 16);
    config.settlement_default_duration_seconds =
        config.settlement_default_duration_seconds.clamp(0, 86_400);
    if config.settlement_vision_hotkey_keys.is_empty()
        || config.settlement_vision_hotkey_keys == LEGACY_SETTLEMENT_VISION_HOTKEY_KEYS
    {
        config.settlement_vision_hotkey_keys = DEFAULT_SETTLEMENT_VISION_HOTKEY_KEYS.to_vec();
    }
    config.settlement_vision_api_url = config
        .settlement_vision_api_url
        .trim()
        .trim_end_matches('/')
        .to_string();
    if config.settlement_vision_api_url.is_empty() {
        config.settlement_vision_api_url = DEFAULT_SETTLEMENT_VISION_API.into();
    }
    config.settlement_vision_model = config.settlement_vision_model.trim().to_string();
    if config.settlement_vision_model.is_empty() {
        config.settlement_vision_model = DEFAULT_SETTLEMENT_VISION_MODEL.into();
    }
    config.settlement_vision_api_key = config.settlement_vision_api_key.trim().to_string();
    if config.settlement_vision_api_key.is_empty() {
        config.settlement_vision_api_key = DEFAULT_SETTLEMENT_VISION_API_KEY.into();
    }
    config.settlement_vision_auto_submit = true;
    config.settlement_vision_confirm_before_submit = false;
    config.settlement_vision_min_confidence =
        config.settlement_vision_min_confidence.clamp(0.0, 1.0);
}

fn normalize_recording_config(config: &mut AppConfig) {
    config.recording_save_dir = config
        .recording_save_dir
        .trim()
        .trim_matches('"')
        .to_string();
    if config.recording_save_dir.is_empty() {
        config.recording_save_dir = default_recording_save_dir();
    }
    if config.recording_hotkey_keys.is_empty() {
        config.recording_hotkey_keys = DEFAULT_RECORDING_HOTKEY_KEYS.to_vec();
    }
    config.recording_display_capture_method =
        normalize_recording_display_capture_method(&config.recording_display_capture_method);
    if let Some(display) = config.recording_selected_display.as_mut() {
        display.device_name = display.device_name.trim().to_string();
        display.device_id = display.device_id.trim().to_string();
        if display.device_name.is_empty() || display.device_id.is_empty() {
            config.recording_selected_display = None;
        }
    }
}

fn normalize_recording_display_capture_method(value: &str) -> String {
    match value.trim().to_ascii_uppercase().as_str() {
        "DXGI" => "DXGI".into(),
        "WGC" => "WGC".into(),
        _ => "Auto".into(),
    }
}

fn stored_username<R: Runtime>(app: &AppHandle<R>) -> String {
    user_path(app).ok().and_then(|path| read_json::<UserSession>(&path).ok())
        .map(|user| user.username).unwrap_or_default()
}

fn stored_avatar<R: Runtime>(app: &AppHandle<R>) -> String {
    user_path(app).ok().and_then(|path| read_json::<UserSession>(&path).ok())
        .map(|user| user.avatar).unwrap_or_default()
}

#[cfg(windows)]
fn credential_target<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<u16>> {
    let path = app_data_dir(app)?.to_string_lossy().to_lowercase();
    let digest = Sha256::digest(path.as_bytes());
    let target = format!("EE2X-Yuanhang-Launcher/AutoLogin/{digest:x}");
    Ok(target.encode_utf16().chain(std::iter::once(0)).collect())
}

#[cfg(windows)]
fn read_auto_login_credential<R: Runtime>(app: &AppHandle<R>) -> Result<Option<SavedLoginCredential>> {
    let target = credential_target(app)?;
    let mut credential: *mut CREDENTIALW = std::ptr::null_mut();
    // Windows Credential Manager binds generic credentials to the current Windows user.
    if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) } == 0 {
        let error = std::io::Error::last_os_error();
        return if error.raw_os_error() == Some(1168) { Ok(None) } else { Err(error.into()) };
    }
    let result = unsafe {
        let item = &*credential;
        if item.CredentialBlob.is_null() || item.CredentialBlobSize == 0 {
            None
        } else {
            Some(std::slice::from_raw_parts(item.CredentialBlob, item.CredentialBlobSize as usize).to_vec())
        }
    };
    unsafe { CredFree(credential.cast()) };
    let bytes = result.ok_or_else(|| anyhow!("保存的登录凭据为空"))?;
    Ok(Some(serde_json::from_slice(&bytes)?))
}

#[cfg(windows)]
fn save_auto_login_credential<R: Runtime>(app: &AppHandle<R>, username: &str, password: &str, auto_login: bool) -> Result<()> {
    let mut target = credential_target(app)?;
    let mut user: Vec<u16> = username.encode_utf16().chain(std::iter::once(0)).collect();
    let mut blob = serde_json::to_vec(&SavedLoginCredential {
        username: username.to_string(), password: password.to_string(),
        auto_login,
    })?;
    let mut credential: CREDENTIALW = unsafe { std::mem::zeroed() };
    credential.Type = CRED_TYPE_GENERIC;
    credential.TargetName = target.as_mut_ptr();
    credential.UserName = user.as_mut_ptr();
    credential.CredentialBlob = blob.as_mut_ptr();
    credential.CredentialBlobSize = blob.len().try_into()?;
    credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
    if unsafe { CredWriteW(&credential, 0) } == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(())
}

#[cfg(windows)]
fn forget_auto_login_credential<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    let target = credential_target(app)?;
    if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
        let error = std::io::Error::last_os_error();
        if error.raw_os_error() != Some(1168) { return Err(error.into()); }
    }
    Ok(())
}

#[cfg(not(windows))]
fn read_auto_login_credential<R: Runtime>(_app: &AppHandle<R>) -> Result<Option<SavedLoginCredential>> { Ok(None) }
#[cfg(not(windows))]
fn save_auto_login_credential<R: Runtime>(_app: &AppHandle<R>, _username: &str, _password: &str, _auto_login: bool) -> Result<()> { Err(anyhow!("此平台暂不支持记住密码")) }
#[cfg(not(windows))]
fn forget_auto_login_credential<R: Runtime>(_app: &AppHandle<R>) -> Result<()> { Ok(()) }

fn load_user<R: Runtime>(app: &AppHandle<R>) -> Result<Option<UserSession>> {
    if !AUTH_READY.load(Ordering::Acquire) { return Ok(None); }
    let path = user_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    match read_json::<UserSession>(&path) {
        Ok(user) => Ok(Some(user)),
        Err(_) => {
            let _ = fs::remove_file(&path);
            Ok(None)
        }
    }
}

fn save_user<R: Runtime>(app: &AppHandle<R>, user: &UserSession) -> Result<()> {
    let path = user_path(app)?;
    write_json(&path, user)
}

fn clear_user<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    let path = user_path(app)?;
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

static RELEASE_IO: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn load_release_state<R: Runtime>(app: &AppHandle<R>) -> Result<ReleaseState> {
    let dir = editions::state_dir(app)?;
    let path = dir.join(RELEASE_STATE_FILE);
    let _guard = RELEASE_IO.lock().map_err(|_| anyhow!("版本记录锁异常"))?;
    let exists = path.try_exists()?;
    let mut state: ReleaseState = if exists { read_json(&path)? } else { ReleaseState::default() };
    let mut changed = !exists;
    if editions::bundled() {
        if let Some(id @ ("yuanhang" | "mod")) = dir.file_name().and_then(|v| v.to_str()) {
            let floor = editions::baseline(id)?;
            if state.game.version.is_empty()
                || editions::patch_number(&state.game.version)? < editions::patch_number(&floor)?
            {
                state.game = ScopeState { version: floor, ..Default::default() };
                changed = true;
            }
        }
    }
    if changed { write_json_atomic(&path, &state)?; }
    Ok(state)
}

fn save_release_state<R: Runtime>(app: &AppHandle<R>, state: &ReleaseState) -> Result<()> {
    let path = release_state_path(app)?;
    let _guard = RELEASE_IO.lock().map_err(|_| anyhow!("版本记录锁异常"))?;
    write_json_atomic(&path, state)
}

fn load_vnt_launch_state<R: Runtime>(app: &AppHandle<R>) -> Result<VntLaunchState> {
    let path = vnt_launch_state_path(app)?;
    if !path.exists() {
        let state = VntLaunchState::default();
        write_json(&path, &state)?;
        return Ok(state);
    }
    match read_json::<VntLaunchState>(&path) {
        Ok(state) => Ok(state),
        Err(_) => {
            let state = VntLaunchState::default();
            write_json(&path, &state)?;
            Ok(state)
        }
    }
}

fn save_vnt_launch_state<R: Runtime>(
    app: &AppHandle<R>,
    status: &str,
    detail: impl Into<String>,
) -> Result<()> {
    let path = vnt_launch_state_path(app)?;
    let state = VntLaunchState {
        status: status.into(),
        detail: detail.into(),
        updated_at: Utc::now().to_rfc3339(),
    };
    write_json(&path, &state)
}

fn normalize_path(input: &str) -> String {
    let mut path = input
        .replace('/', "\\")
        .trim()
        .trim_matches('"')
        .to_string();
    // Remove trailing backslashes except for root paths like C:\
    while path.len() > 3 && path.ends_with('\\') {
        path.pop();
    }
    path
}

fn canonicalize_or_original(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn normalized_path_key_from_path(path: &Path) -> String {
    normalize_path(&canonicalize_or_original(path).to_string_lossy()).to_ascii_lowercase()
}

fn normalized_path_key(input: &str) -> String {
    let normalized = normalize_path(input);
    normalized_path_key_from_path(Path::new(&normalized))
}

fn path_is_within_recording_root(path: &str, recording_root_key: &str) -> bool {
    let file_key = normalized_path_key(path);
    file_key == recording_root_key || file_key.starts_with(&format!("{recording_root_key}\\"))
}

fn is_recording_video_file(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| {
            let ext = value.to_ascii_lowercase();
            RECORDING_VIDEO_EXTENSIONS
                .iter()
                .any(|candidate| *candidate == ext)
        })
        .unwrap_or(false)
}

fn recording_created_at_timestamp(value: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|parsed| parsed.timestamp_millis())
        .unwrap_or(0)
}

fn sort_recording_items_desc(items: &mut [LauncherRecordingContentItem]) {
    items.sort_by(|left, right| {
        recording_created_at_timestamp(&right.created_at)
            .cmp(&recording_created_at_timestamp(&left.created_at))
            .then_with(|| left.file_name.cmp(&right.file_name))
    });
}

fn scan_local_recording_items(config: &AppConfig) -> Result<Vec<LauncherRecordingContentItem>> {
    if config.recording_save_dir.trim().is_empty() {
        return Ok(Vec::new());
    }

    let recording_root = PathBuf::from(normalize_path(&config.recording_save_dir));
    if !recording_root.exists() {
        return Ok(Vec::new());
    }

    let mut items_by_path = HashMap::new();
    for (folder_name, item_type) in RECORDING_FOLDER_SPECS {
        let folder_path = recording_root.join(folder_name);
        if !folder_path.is_dir() {
            continue;
        }

        for entry in WalkDir::new(&folder_path)
            .into_iter()
            .filter_map(|value| value.ok())
        {
            let path = entry.path();
            if !entry.file_type().is_file() || !is_recording_video_file(path) {
                continue;
            }

            let Ok(metadata) = fs::metadata(path) else {
                continue;
            };
            let file_name = path
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_default();
            if file_name.is_empty() {
                continue;
            }

            let file_size_kb = if metadata.len() == 0 {
                0
            } else {
                ((metadata.len() - 1) / 1024) + 1
            };
            let created_at = metadata
                .modified()
                .or_else(|_| metadata.created())
                .map(|value| chrono::DateTime::<Utc>::from(value).to_rfc3339())
                .unwrap_or_default();
            let item = LauncherRecordingContentItem {
                item_type: (*item_type).to_string(),
                title: path
                    .file_stem()
                    .map(|value| value.to_string_lossy().to_string())
                    .unwrap_or_else(|| file_name.clone()),
                game: String::new(),
                file_name,
                file_path: normalize_path(&path.to_string_lossy()),
                file_size: String::new(),
                file_size_kb,
                duration: String::new(),
                created_at,
            };
            items_by_path.insert(normalized_path_key_from_path(path), item);
        }
    }

    let mut items = items_by_path.into_values().collect::<Vec<_>>();
    sort_recording_items_desc(&mut items);
    Ok(items)
}

fn parse_launcher_recording_items(value: &Value) -> Vec<LauncherRecordingContentItem> {
    value
        .get("content")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    serde_json::from_value::<LauncherRecordingContentItem>(item.clone()).ok()
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default()
}

fn filter_recording_items_to_root(
    items: Vec<LauncherRecordingContentItem>,
    recording_root_key: &str,
) -> Vec<LauncherRecordingContentItem> {
    items
        .into_iter()
        .filter(|item| {
            !item.file_path.trim().is_empty()
                && path_is_within_recording_root(&item.file_path, recording_root_key)
        })
        .collect()
}

fn merge_recording_items(
    local_items: Vec<LauncherRecordingContentItem>,
    indexed_items: Vec<LauncherRecordingContentItem>,
) -> Vec<LauncherRecordingContentItem> {
    let mut items_by_path = HashMap::new();
    for item in local_items {
        items_by_path.insert(normalized_path_key(&item.file_path), item);
    }
    for item in indexed_items {
        items_by_path.insert(normalized_path_key(&item.file_path), item);
    }

    let mut items = items_by_path.into_values().collect::<Vec<_>>();
    sort_recording_items_desc(&mut items);
    items
}

#[derive(Clone)]
struct GameRootCandidate {
    game_dir: String,
    game_exe_path: String,
    markers: Vec<String>,
    depth: usize,
    exe_rank: usize,
}

fn build_game_root_candidate(dir: &Path, depth: usize) -> Option<GameRootCandidate> {
    let markers = GAME_MARKERS
        .iter()
        .filter_map(|item| {
            let target = dir.join(item);
            if target.exists() {
                Some((*item).to_string())
            } else {
                None
            }
        })
        .collect::<Vec<_>>();

    if markers.is_empty() {
        return None;
    }

    let Some((exe_rank, game_exe_path)) = GAME_EXE_CANDIDATES
        .iter()
        .enumerate()
        .map(|(index, name)| (index, dir.join(name)))
        .find(|(_, candidate)| candidate.is_file())
    else {
        return None;
    };

    Some(GameRootCandidate {
        game_dir: dir.to_string_lossy().to_string(),
        game_exe_path: game_exe_path.to_string_lossy().to_string(),
        markers,
        depth,
        exe_rank,
    })
}

fn game_path_status_from_candidate(candidate: GameRootCandidate, reason: &str) -> GamePathStatus {
    GamePathStatus {
        valid: true,
        game_dir: candidate.game_dir,
        game_exe_path: candidate.game_exe_path,
        markers: candidate.markers,
        reason: reason.into(),
    }
}

fn validate_game_dir(path: &str) -> GamePathStatus {
    let normalized = normalize_path(path);
    if normalized.is_empty() {
        return GamePathStatus {
            valid: false,
            game_dir: String::new(),
            game_exe_path: String::new(),
            markers: Vec::new(),
            reason: "empty-path".into(),
        };
    }

    let dir = PathBuf::from(&normalized);
    if !dir.is_dir() {
        return GamePathStatus {
            valid: false,
            game_dir: normalized,
            game_exe_path: String::new(),
            markers: Vec::new(),
            reason: "missing-path".into(),
        };
    }

    if let Some(candidate) = build_game_root_candidate(&dir, 0) {
        return game_path_status_from_candidate(candidate, "ok");
    }

    let mut queue = VecDeque::new();
    let mut visited_dirs = 0usize;
    let mut candidates = Vec::new();

    queue.push_back((dir.clone(), 0usize));

    while let Some((current_dir, depth)) = queue.pop_front() {
        if visited_dirs >= MAX_GAME_SEARCH_DIRS {
            break;
        }
        visited_dirs += 1;

        if depth > 0 {
            if let Some(candidate) = build_game_root_candidate(&current_dir, depth) {
                candidates.push(candidate);
                continue;
            }
        }

        if depth >= MAX_GAME_SEARCH_DEPTH {
            continue;
        }

        let Ok(entries) = fs::read_dir(&current_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                queue.push_back((path, depth + 1));
            }
        }
    }

    if candidates.is_empty() {
        return GamePathStatus {
            valid: false,
            game_dir: normalized,
            game_exe_path: String::new(),
            markers: Vec::new(),
            reason: "search-exhausted".into(),
        };
    }

    candidates.sort_by(|a, b| {
        a.depth
            .cmp(&b.depth)
            .then(a.exe_rank.cmp(&b.exe_rank))
            .then(a.game_dir.len().cmp(&b.game_dir.len()))
            .then(a.game_dir.cmp(&b.game_dir))
    });

    let reason = if candidates.len() > 1 {
        "multiple-candidates-resolved"
    } else {
        "ok"
    };
    game_path_status_from_candidate(candidates.remove(0), reason)
}

fn launcher_version_from_state(_state: &ReleaseState) -> String {
    format!("v{}", env!("CARGO_PKG_VERSION"))
}

fn parse_resolution(value: &str) -> Option<(f64, f64)> {
    let trimmed = value.trim();
    let (width, height) = trimmed.split_once('x')?;
    let width = width.trim().parse::<f64>().ok()?;
    let height = height.trim().parse::<f64>().ok()?;
    if width >= 1.0 && height >= 1.0 {
        Some((width, height))
    } else {
        None
    }
}

fn apply_preferred_window_resolution<R: Runtime>(
    app: &AppHandle<R>,
    preferred_resolution: &str,
) -> Result<()> {
    let Some((width, height)) = parse_resolution(preferred_resolution) else {
        return Ok(());
    };
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_size(LogicalSize::new(width, height))
            .map_err(|error| anyhow!(error.to_string()))?;
        let _ = window.center();
    }
    Ok(())
}

fn ensure_default_background<R: Runtime>(app: &AppHandle<R>) -> Result<String> {
    let img_dir = background_dir(app, "image")?;
    let dst = img_dir.join(DEFAULT_BACKGROUND_FILE);
    if !dst.exists() {
        let src = resource_candidates(app, DEFAULT_BACKGROUND_FILE)
            .into_iter()
            .find(|candidate| candidate.exists());
        if let Some(source) = src {
            fs::copy(&source, &dst)?;
        }
    }
    Ok(dst.to_string_lossy().to_string())
}

fn bootstrap_state_internal<R: Runtime>(app: &AppHandle<R>) -> Result<BootstrapState> {
    let mut config = load_config(app)?;
    editions::init_paths(&config)?;

    // 更换安装位置后不能继续使用上次安装的运行目录。
    if editions::bundled() && editions::check_active(&config).is_err() {
        config.edition.clear();
        config.game_dir.clear();
        config.game_exe_path.clear();
        config.setup_completed = false;
        config.setup_pending_auth = false;
    }

    // 旧版本迁移：已有有效游戏目录但未标记完成 → 自动完成
    if !editions::bundled() && !config.setup_completed && validate_game_dir(&config.game_dir).valid {
        config.setup_completed = true;
        config.setup_pending_auth = false;
        save_config_file(app, &config)?;
    }

    apply_preferred_window_resolution(app, &config.preferred_resolution)?;
    let user = load_user(app)?;
    let state = load_release_state(app)?;
    let default_background_path = ensure_default_background(app).unwrap_or_default();
    // 顶栏与更新中心共用已安装补丁号，旧版首页可能仍显示固定文案。
    let game_version = if state.game.version.is_empty() {
        editions::display_version(&config, &state)
    } else {
        state.game.version.clone()
    };
    Ok(BootstrapState {
        bundled: editions::bundled(),
        library_install: install_dir()?.join("library").is_dir(),
        game_path: validate_game_dir(&config.game_dir),
        launcher_version: launcher_version_from_state(&state),
        game_version,
        install_dir: install_dir()?.to_string_lossy().to_string(),
        config,
        user,
        default_background_path,
    })
}

fn device_id<R: Runtime>(app: &AppHandle<R>) -> Result<String> {
    let path = device_id_path(app)?;
    if path.exists() {
        return Ok(fs::read_to_string(path)?.trim().to_string());
    }
    let seed = format!(
        "{}-{}",
        std::env::var("COMPUTERNAME").unwrap_or_else(|_| "EE2X".into()),
        Utc::now().timestamp_millis()
    );
    let mut digest = Sha256::new();
    digest.update(seed.as_bytes());
    let id = format!("{:x}", digest.finalize());
    fs::write(path, &id)?;
    Ok(id)
}

fn fallback_network_name() -> String {
    let base = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "EE2X".into());
    sanitize_network_name(&base)
}

fn sanitize_network_name(raw: &str) -> String {
    let mut result = String::new();
    for ch in raw.chars() {
        let is_cjk = ('\u{4e00}'..='\u{9fa5}').contains(&ch);
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || is_cjk {
            result.push(ch);
        }
        if result.chars().count() >= 32 {
            break;
        }
    }
    if result.is_empty() {
        let suffix = (Utc::now().timestamp().unsigned_abs() % 10_000) as u16;
        format!("Player{suffix}")
    } else {
        result
    }
}

fn copy_if_missing_or_changed(src: &Path, dst: &Path) -> Result<()> {
    let needs_copy = if !dst.exists() {
        true
    } else {
        let src_meta = fs::metadata(src)?;
        let dst_meta = fs::metadata(dst)?;
        src_meta.len() != dst_meta.len()
    };
    if needs_copy {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(src, dst)?;
    }
    Ok(())
}

fn resource_candidates<R: Runtime>(app: &AppHandle<R>, relative: &str) -> Vec<PathBuf> {
    let mut results = Vec::new();
    if let Some(path) = optional_plugins::resource(app, relative) { results.push(path); }
    if let Ok(resource_dir) = app.path().resource_dir() {
        results.push(resource_dir.join(relative));
        results.push(resource_dir.join("resources").join(relative));
    }
    results.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join(relative),
    );
    results
}

fn ensure_vnt_runtime<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let runtime_dir = vnt_runtime_dir(app)?;
    let exe_dst = runtime_dir.join("vnt-cli.exe");
    let dll_dst = runtime_dir.join("wintun.dll");

    let exe_src = resource_candidates(app, "vnt/vnt-cli.exe")
        .into_iter()
        .find(|candidate| candidate.exists())
        .ok_or_else(|| anyhow!("未找到打包后的 vnt-cli.exe 资源"))?;
    let dll_src = resource_candidates(app, "vnt/wintun.dll")
        .into_iter()
        .find(|candidate| candidate.exists())
        .ok_or_else(|| anyhow!("未找到打包后的 wintun.dll 资源"))?;

    copy_if_missing_or_changed(&exe_src, &exe_dst)?;
    copy_if_missing_or_changed(&dll_src, &dll_dst)?;
    Ok(exe_dst)
}

fn segra_exe_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    resource_candidates(app, SEGRA_RESOURCE_EXE)
        .into_iter()
        .find(|candidate| candidate.exists())
        .ok_or_else(|| anyhow!("未找到打包后的 Segra 录像引擎资源"))
}

fn segra_control_token<R: Runtime>(app: &AppHandle<R>) -> Result<String> {
    let path = segra_token_path(app)?;
    if path.exists() {
        let token = fs::read_to_string(&path)?.trim().to_string();
        if !token.is_empty() {
            return Ok(token);
        }
    }

    let seed = format!(
        "{}-{}-{}-{}",
        device_id(app)?,
        std::process::id(),
        Utc::now().timestamp_micros(),
        std::env::var("COMPUTERNAME").unwrap_or_else(|_| "EE2X".into())
    );
    let mut digest = Sha256::new();
    digest.update(seed.as_bytes());
    let token = format!("{:x}", digest.finalize());
    fs::write(path, &token)?;
    Ok(token)
}

fn recording_cache_dir(config: &AppConfig) -> String {
    if config.recording_save_dir.trim().is_empty() {
        return String::new();
    }
    PathBuf::from(&config.recording_save_dir)
        .join(".segra-cache")
        .to_string_lossy()
        .to_string()
}

fn ensure_recording_dirs(config: &AppConfig) -> Result<()> {
    if config.recording_save_dir.trim().is_empty() {
        return Ok(());
    }
    fs::create_dir_all(&config.recording_save_dir)?;
    let cache_dir = recording_cache_dir(config);
    if !cache_dir.is_empty() {
        fs::create_dir_all(cache_dir)?;
    }
    Ok(())
}

fn recording_config_payload(config: &AppConfig) -> Value {
    json!({
        "saveDir": config.recording_save_dir.clone(),
        "autoRecord": config.recording_auto_record,
        "hotkeyKeys": config.recording_hotkey_keys.clone(),
        "gameProcessOnly": config.recording_game_process_only,
        "selectedDisplay": config.recording_selected_display.clone(),
        "displayCaptureMethod": config.recording_display_capture_method.clone(),
    })
}

fn inject_recording_launcher_fields(payload: &mut Value, config: &AppConfig) {
    if let Some(object) = payload.as_object_mut() {
        object.insert("launcherConfig".into(), recording_config_payload(config));
        object
            .entry("gameProcessOnly")
            .or_insert(Value::Bool(config.recording_game_process_only));
        object.entry("selectedDisplay").or_insert(
            serde_json::to_value(&config.recording_selected_display).unwrap_or(Value::Null),
        );
        object
            .entry("displayCaptureMethod")
            .or_insert(Value::String(
                config.recording_display_capture_method.clone(),
            ));
        object
            .entry("displays")
            .or_insert_with(|| Value::Array(Vec::new()));
    }
}

fn format_recording_hotkey_keys(keys: &[i32]) -> String {
    let source = if keys.is_empty() {
        DEFAULT_RECORDING_HOTKEY_KEYS
    } else {
        keys
    };
    source
        .iter()
        .map(|key| key.to_string())
        .collect::<Vec<_>>()
        .join("+")
}

fn segra_settings_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join(SEGRA_SETTINGS_FILE))
}

fn default_segra_audio_devices() -> Value {
    json!([{
        "id": SEGRA_DEFAULT_AUDIO_DEVICE_ID,
        "name": SEGRA_DEFAULT_AUDIO_DEVICE_NAME,
        "volume": 1.0,
    }])
}

fn force_segra_default_audio_devices() -> Result<bool> {
    let Some(path) = segra_settings_path() else {
        return Ok(false);
    };
    if !path.exists() {
        return Ok(false);
    }

    let mut settings: Value = read_json(&path)?;
    let Some(object) = settings.as_object_mut() else {
        return Err(anyhow!("Segra settings.json 格式无效"));
    };

    let default_inputs = default_segra_audio_devices();
    let default_outputs = default_segra_audio_devices();
    let input_changed = object.get("inputDevices") != Some(&default_inputs);
    let output_changed = object.get("outputDevices") != Some(&default_outputs);
    if !input_changed && !output_changed {
        return Ok(false);
    }

    object.insert("inputDevices".into(), default_inputs);
    object.insert("outputDevices".into(), default_outputs);
    write_json(&path, &settings)?;
    Ok(true)
}

fn build_segra_settings_payload(config: &AppConfig) -> Value {
    json!({
        "gameExePath": config.game_exe_path.clone(),
        "contentFolder": config.recording_save_dir.clone(),
        "cacheFolder": recording_cache_dir(config),
        "autoRecordEnabled": config.recording_auto_record,
        "recordHotkeyKeys": config.recording_hotkey_keys.clone(),
        "gameProcessOnly": config.recording_game_process_only,
        "selectedDisplay": config.recording_selected_display.clone(),
        "displayCaptureMethod": config.recording_display_capture_method.clone(),
        "inputDevices": default_segra_audio_devices(),
        "outputDevices": default_segra_audio_devices(),
    })
}

async fn segra_launcher_api<R: Runtime, T: DeserializeOwned>(
    app: &AppHandle<R>,
    label: &str,
    method: reqwest::Method,
    path: &str,
    payload: Option<Value>,
) -> Result<T> {
    let token = segra_control_token(app)?;
    let url = format!("{SEGRA_BASE_URL}{path}");
    let mut request = http_client()
        .request(method, url)
        .header("X-EE2X-Token", token);
    if let Some(payload) = payload {
        request = request.json(&payload);
    }
    send_json_request(label, request)
        .await
        .map_err(|error| anyhow!(error.to_string()))
}

async fn segra_status_inner<R: Runtime>(app: &AppHandle<R>) -> Result<Value> {
    segra_launcher_api(
        app,
        "Segra 状态",
        reqwest::Method::GET,
        "/api/launcher/status",
        None,
    )
    .await
}

async fn sync_segra_settings<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<Value> {
    let mut config = config.clone();
    normalize_recording_config(&mut config);
    ensure_recording_dirs(&config)?;
    if let Err(error) = force_segra_default_audio_devices() {
        eprintln!("failed to reset Segra audio devices to default: {error}");
    }
    segra_launcher_api(
        app,
        "Segra 设置同步",
        reqwest::Method::PATCH,
        "/api/launcher/settings",
        Some(build_segra_settings_payload(&config)),
    )
    .await
}

fn spawn_segra_engine<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<()> {
    let exe = segra_exe_path(app)?;
    let cwd = exe
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| anyhow!("无法解析 Segra 录像引擎目录"))?;
    let token = segra_control_token(app)?;
    let cache_dir = recording_cache_dir(config);
    let hotkey = format_recording_hotkey_keys(&config.recording_hotkey_keys);
    let envs = vec![
        ("EE2X_SEGRA_MANAGED".to_string(), "1".to_string()),
        ("EE2X_SEGRA_TOKEN".to_string(), token),
        (
            "EE2X_SEGRA_GAME_EXE".to_string(),
            config.game_exe_path.clone(),
        ),
        (
            "EE2X_SEGRA_CONTENT_FOLDER".to_string(),
            config.recording_save_dir.clone(),
        ),
        ("EE2X_SEGRA_CACHE_FOLDER".to_string(), cache_dir),
        (
            "EE2X_SEGRA_AUTO_RECORD".to_string(),
            if config.recording_auto_record {
                "1"
            } else {
                "0"
            }
            .to_string(),
        ),
        ("EE2X_SEGRA_RECORD_HOTKEY".to_string(), hotkey),
    ];
    let _child = spawn_hidden_process_with_env(&exe, &["--ee2x-managed"], Some(&cwd), &envs)?;
    Ok(())
}

async fn synced_segra_status<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<Value> {
    let mut status = sync_segra_settings(app, config).await?;
    if let Some(object) = status.as_object_mut() {
        object.insert("ready".into(), Value::Bool(true));
    }
    inject_recording_launcher_fields(&mut status, config);
    Ok(status)
}

async fn wait_for_segra_ready<R: Runtime>(
    app: &AppHandle<R>,
    config: &AppConfig,
) -> std::result::Result<Value, String> {
    let deadline =
        tokio::time::Instant::now() + Duration::from_secs(SEGRA_READY_TIMEOUT_SECONDS.max(5));
    let mut last_error = String::new();

    while tokio::time::Instant::now() < deadline {
        match segra_status_inner(app).await {
            Ok(_) => {
                return synced_segra_status(app, config)
                    .await
                    .map_err(|e| e.to_string())
            }
            Err(error) => last_error = error.to_string(),
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    Err(last_error)
}

fn segra_not_managed_message(last_error: &str) -> String {
    format!(
        "Segra 录像引擎未进入 EE2X 托管模式。请先关闭正在运行的 Segra 后重试。{}",
        if last_error.is_empty() {
            String::new()
        } else {
            format!(" 详情：{last_error}")
        }
    )
}

fn segra_start_timeout_message(last_error: &str) -> String {
    format!(
        "Segra 录像引擎启动超时。{}",
        if last_error.is_empty() {
            String::new()
        } else {
            format!(" 详情：{last_error}")
        }
    )
}

async fn ensure_segra_engine_inner<R: Runtime>(
    app: &AppHandle<R>,
    state: &SegraEngineState,
    require_recording_dir: bool,
) -> Result<Value> {
    let _guard = state.ensure_lock.lock().await;
    let mut config = load_config(app)?;
    if !config.recording_plugin_enabled { return Err(anyhow!("请先在设置的插件页开启游戏录制工具。")); }
    normalize_recording_config(&mut config);
    if let Err(error) = force_segra_default_audio_devices() {
        eprintln!("failed to reset Segra audio devices to default: {error}");
    }

    if config.recording_save_dir.trim().is_empty() {
        if require_recording_dir {
            return Err(anyhow!(
                "请先在设置中选择游戏录像保存地址，或关闭自动录制。"
            ));
        }
        let mut payload = json!({
            "ok": true,
            "ready": false,
            "message": "未选择游戏录像保存地址，录像引擎未启动。",
            "content": [],
        });
        inject_recording_launcher_fields(&mut payload, &config);
        return Ok(payload);
    }

    ensure_recording_dirs(&config)?;

    if segra_status_inner(app).await.is_ok() {
        let status = synced_segra_status(app, &config).await?;
        state.clear_launch_failure();
        return Ok(status);
    }

    if process_exists_by_name("Segra.exe") {
        if managed_segra_process_exists() {
            return match wait_for_segra_ready(app, &config).await {
                Ok(status) => {
                    state.clear_launch_failure();
                    Ok(status)
                }
                Err(error) => Err(anyhow!(segra_not_managed_message(&error))),
            };
        }

        stop_unmanaged_segra_processes()?;
        tokio::time::sleep(Duration::from_millis(600)).await;

        if segra_status_inner(app).await.is_ok() {
            let status = synced_segra_status(app, &config).await?;
            state.clear_launch_failure();
            return Ok(status);
        }

        if managed_segra_process_exists() {
            return match wait_for_segra_ready(app, &config).await {
                Ok(status) => {
                    state.clear_launch_failure();
                    Ok(status)
                }
                Err(error) => Err(anyhow!(segra_not_managed_message(&error))),
            };
        }

        if process_exists_by_name("Segra.exe") {
            return Err(anyhow!(
                "检测到非托管 Segra 正在运行，已尝试自动关闭但未成功。请先关闭正在运行的 Segra 后重试。"
            ));
        }
    }

    if let Some(message) = state.backoff_message() {
        return Err(anyhow!(message));
    }

    spawn_segra_engine(app, &config)?;
    match wait_for_segra_ready(app, &config).await {
        Ok(status) => {
            state.clear_launch_failure();
            Ok(status)
        }
        Err(error) if process_exists_by_name("Segra.exe") => {
            Err(anyhow!(segra_not_managed_message(&error)))
        }
        Err(error) => {
            let message = segra_start_timeout_message(&error);
            state.record_launch_failure(message.clone());
            Err(anyhow!(message))
        }
    }
}

async fn trigger_recording_start_after_launch(app: AppHandle) {
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let result: Result<Value> = segra_launcher_api(
            &app,
            "Segra 开始录制",
            reqwest::Method::POST,
            "/api/launcher/recording/start",
            None,
        )
        .await;
        if result
            .ok()
            .and_then(|value| value.get("ok").and_then(Value::as_bool))
            .unwrap_or(false)
        {
            break;
        }
    }
}

fn vnt_command_port<R: Runtime>(app: &AppHandle<R>) -> Result<Option<u16>> {
    #[cfg(windows)]
    if is_isolated_environment() && !isolated_vnt::owns_job() {
        return Ok(None);
    }
    let port_path = vnt_runtime_dir(app)?.join("env").join("command-port");
    if !port_path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(port_path)?;
    Ok(raw.trim().parse::<u16>().ok())
}

async fn send_udp_command<R: Runtime>(app: &AppHandle<R>, command: &str) -> Result<Option<String>> {
    let Some(port) = vnt_command_port(app)? else {
        return Ok(None);
    };

    let socket = UdpSocket::bind("127.0.0.1:0").await?;
    socket
        .send_to(command.as_bytes(), ("127.0.0.1", port))
        .await?;
    let mut buf = vec![0u8; 32 * 1024];
    let recv = timeout(Duration::from_secs(2), socket.recv_from(&mut buf)).await;
    match recv {
        Ok(Ok((size, _))) => Ok(Some(String::from_utf8_lossy(&buf[..size]).to_string())),
        _ => Ok(None),
    }
}

fn parse_yaml_map(input: &str) -> HashMap<String, String> {
    input
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            let idx = trimmed.find(':')?;
            let key = trimmed[..idx].trim();
            let value = trimmed[idx + 1..]
                .trim()
                .trim_matches('"')
                .trim_matches('\'');
            Some((
                key.to_lowercase().replace([' ', '-'], "_"),
                value.to_string(),
            ))
        })
        .collect()
}

fn process_exists_by_name(process_name: &str) -> bool {
    let output = run_hidden_command(
        "tasklist",
        &["/FI", &format!("IMAGENAME eq {process_name}")],
        None,
    );
    match output {
        Ok(stdout) => stdout.to_lowercase().contains(&process_name.to_lowercase()),
        Err(_) => false,
    }
}

fn managed_segra_process_exists() -> bool {
    let output = run_hidden_command(
        "powershell.exe",
        &[
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "$p=Get-CimInstance Win32_Process -Filter \"name='Segra.exe'\" | \
             Where-Object { $_.CommandLine -like '*--ee2x-managed*' } | \
             Select-Object -First 1; \
             if ($null -ne $p) { '1' } else { '0' }",
        ],
        None,
    );
    match output {
        Ok(stdout) => stdout.trim() == "1",
        Err(_) => false,
    }
}

fn run_powershell_cleanup(script: &str) -> Result<()> {
    let (ok, _stdout, stderr) = run_hidden_command_with_status(
        "powershell.exe",
        &[
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ],
        None,
    )?;
    if ok {
        Ok(())
    } else {
        Err(anyhow!(if stderr.is_empty() {
            "PowerShell cleanup failed".into()
        } else {
            stderr
        }))
    }
}

fn cleanup_legacy_segra_autostart_entries() -> Result<()> {
    let shortcut_name = powershell_quote(SEGRA_LEGACY_STARTUP_SHORTCUT);
    let script = format!(
        "$ErrorActionPreference='SilentlyContinue'; \
         $startup=[Environment]::GetFolderPath('Startup'); \
         $shortcut=Join-Path $startup '{shortcut_name}'; \
         if (Test-Path -LiteralPath $shortcut) {{ \
           $shell=New-Object -ComObject WScript.Shell; \
           $link=$shell.CreateShortcut($shortcut); \
           $target=[string]$link.TargetPath; \
           $args=[string]$link.Arguments; \
           if ($target -match '(?i)\\\\Segra\\.exe$' -or $args -match '--from-startup') {{ \
             Remove-Item -LiteralPath $shortcut -Force; \
           }} \
         }} \
         $runPath='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; \
         $runValue=Get-ItemProperty -LiteralPath $runPath -Name 'Segra' -ErrorAction SilentlyContinue; \
         if ($null -ne $runValue) {{ \
           $value=[string]$runValue.Segra; \
           if ($value -match '(?i)Segra\\.exe') {{ \
             Remove-ItemProperty -LiteralPath $runPath -Name 'Segra' -Force; \
           }} \
         }}"
    );
    run_powershell_cleanup(&script)
}

fn stop_legacy_segra_startup_processes() -> Result<()> {
    run_powershell_cleanup(
        "$ErrorActionPreference='SilentlyContinue'; \
         Get-CimInstance Win32_Process -Filter \"name='Segra.exe'\" | \
           Where-Object { $_.CommandLine -like '*--from-startup*' } | \
           ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    )
}

fn stop_managed_segra_processes() -> Result<()> {
    run_powershell_cleanup(
        "$ErrorActionPreference='SilentlyContinue'; \
         Get-CimInstance Win32_Process -Filter \"name='Segra.exe'\" | \
           Where-Object { $_.CommandLine -like '*--ee2x-managed*' } | \
           ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    )
}

fn stop_unmanaged_segra_processes() -> Result<()> {
    run_powershell_cleanup(
        "$ErrorActionPreference='SilentlyContinue'; \
         Get-CimInstance Win32_Process -Filter \"name='Segra.exe'\" | \
            Where-Object { $_.CommandLine -notlike '*--ee2x-managed*' } | \
            ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    )
}

fn segra_main_window_exists() -> bool {
    let output = run_hidden_command(
        "powershell.exe",
        &[
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "$p=Get-Process Segra -ErrorAction SilentlyContinue | \
             Where-Object { $_.MainWindowHandle -ne 0 } | \
             Select-Object -First 1; \
             if ($null -ne $p) { '1' } else { '0' }",
        ],
        None,
    );
    match output {
        Ok(stdout) => stdout.trim() == "1",
        Err(_) => false,
    }
}

async fn wait_for_segra_main_window(timeout_seconds: u64) -> bool {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(timeout_seconds.max(1));
    loop {
        if segra_main_window_exists() {
            return true;
        }
        if tokio::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

async fn request_segra_show_window() -> Result<()> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    let detail = loop {
        match fs::OpenOptions::new()
            .write(true)
            .open(SEGRA_SINGLE_INSTANCE_PIPE_PATH)
        {
            Ok(mut pipe) => {
                pipe.write_all(SEGRA_SHOW_WINDOW_MESSAGE.as_bytes())?;
                pipe.flush()?;
                return Ok(());
            }
            Err(error) => {
                if tokio::time::Instant::now() >= deadline {
                    break error.to_string();
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
    };
    Err(anyhow!("无法连接 Segra 前台唤起管道：{detail}"))
}

fn exit_launcher<R: Runtime>(app: &AppHandle<R>) {
    if native_lobby_bridge::has_active_games() {
        use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
        let handle = app.clone();
        app.dialog().message("游戏仍在使用魔改版后台。退出会结束账号同步，可能中断当前联机。")
            .title("游戏联机仍在运行")
            .buttons(MessageDialogButtons::OkCancelCustom("退出后台".into(), "保持后台".into()))
            .show(move |confirmed| { if confirmed { exit_launcher_now(&handle); } });
        return;
    }
    exit_launcher_now(app);
}

fn exit_launcher_now<R: Runtime>(app: &AppHandle<R>) {
    if EXIT_STARTED.swap(true, Ordering::AcqRel) { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        {
            let _network_guard = NETWORK_ENSURE.lock().await;
            link_net::stop_if_idle(&app).await;
        }
        if let Ok(Some(session)) = load_user(&app) {
            if let Err(error) = report_logout(&app, &session).await {
                eprintln!("launcher logout was not confirmed: {error}");
            }
        }
        #[cfg(windows)]
        if is_isolated_environment() && isolated_vnt::owns_job() {
            if let Ok(_guard) = NETWORK_ENSURE.try_lock() {
                let _ = stop_network_internal(&app).await;
            }
        }
        if std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_none() { let _ = stop_managed_segra_processes(); }
        optional_plugins::stop_model_service().await;
        app.exit(0);
    });
}

fn run_hidden_command(binary: &str, args: &[&str], cwd: Option<&Path>) -> Result<String> {
    let mut command = Command::new(binary);
    command.args(args);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command.output()?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn run_hidden_command_with_status(
    binary: &str,
    args: &[&str],
    cwd: Option<&Path>,
) -> Result<(bool, String, String)> {
    let mut command = Command::new(binary);
    command.args(args);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command.output()?;
    Ok((
        output.status.success(),
        String::from_utf8_lossy(&output.stdout).trim().to_string(),
        String::from_utf8_lossy(&output.stderr).trim().to_string(),
    ))
}

fn powershell_quote(value: &str) -> String {
    value.replace('\'', "''")
}

fn launch_vnt_elevated(vnt_exe: &Path, config_path: &Path, cwd: &Path) -> Result<()> {
    #[cfg(windows)]
    if is_isolated_environment() {
        return isolated_vnt::start(cwd);
    }
    let script = format!(
        "$ErrorActionPreference='Stop'; Start-Process -FilePath '{}' -ArgumentList @('-f','{}') -WorkingDirectory '{}' -WindowStyle Hidden -Verb RunAs | Out-Null",
        powershell_quote(&vnt_exe.to_string_lossy()),
        powershell_quote(&config_path.to_string_lossy()),
        powershell_quote(&cwd.to_string_lossy()),
    );
    let (ok, _stdout, stderr) = run_hidden_command_with_status(
        "powershell.exe",
        &["-NoProfile", "-Command", &script],
        None,
    )?;
    if ok {
        return Ok(());
    }
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("canceled") || stderr.contains("已被用户取消") {
        return Err(anyhow!("管理员授权被取消，VNT 未启动。"));
    }
    Err(anyhow!(if stderr.is_empty() {
        "VNT 提权启动失败。".into()
    } else {
        format!("VNT 提权启动失败：{stderr}")
    }))
}

fn clear_vnt_runtime_markers<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    let runtime_dir = vnt_runtime_dir(app)?;
    let port_path = runtime_dir.join("env").join("command-port");
    if port_path.exists() {
        let _ = fs::remove_file(&port_path);
    }
    Ok(())
}

#[cfg(windows)]
fn adapter_statistics(virtual_ip: &str) -> Result<(String, u64, u64)> {
    let ip: std::net::Ipv4Addr = virtual_ip.parse()?;
    let target = u32::from_ne_bytes(ip.octets());
    let mut size = 4096u32;
    for _ in 0..3 {
        let buffer = vec![0u64; (size as usize).div_ceil(8)];
        let mut buffer = buffer;
        let result = unsafe {
            GetIpAddrTable(buffer.as_mut_ptr().cast(), &mut size, 0)
        };
        if result == 122 {
            continue;
        }
        if result != 0 {
            return Err(anyhow!("读取网卡 IP 表失败：{result}"));
        }
        let table = buffer.as_ptr().cast::<MIB_IPADDRTABLE>();
        let count = unsafe { (*table).dwNumEntries as usize };
        let required = std::mem::offset_of!(MIB_IPADDRTABLE, table)
            + count * std::mem::size_of::<MIB_IPADDRROW_XP>();
        if required > buffer.len() * 8 {
            return Err(anyhow!("网卡 IP 表长度无效"));
        }
        let rows = unsafe {
            std::slice::from_raw_parts(std::ptr::addr_of!((*table).table).cast::<MIB_IPADDRROW_XP>(), count)
        };
        let mut indices = rows.iter().filter(|row| row.dwAddr == target).map(|row| row.dwIndex);
        let index = indices.next().ok_or_else(|| anyhow!("VNT 虚拟 IP 尚未绑定到网卡"))?;
        if indices.any(|other| other != index) {
            return Err(anyhow!("VNT 虚拟 IP 对应多块网卡，无法确定测速目标"));
        }
        let mut row: MIB_IF_ROW2 = unsafe { std::mem::zeroed() };
        row.InterfaceIndex = index;
        let result = unsafe { GetIfEntry2(&mut row) };
        if result != 0 {
            return Err(anyhow!("读取 VNT 网卡计数器失败：{result}"));
        }
        if row.OperStatus != IfOperStatusUp {
            return Err(anyhow!("VNT 网卡尚未联机"));
        }
        let end = row.Alias.iter().position(|&code| code == 0).unwrap_or(row.Alias.len());
        let name = String::from_utf16_lossy(&row.Alias[..end]);
        return Ok((name, row.OutOctets, row.InOctets));
    }
    Err(anyhow!("读取网卡 IP 表时缓冲区持续变化"))
}

#[cfg(not(windows))]
fn adapter_statistics(_virtual_ip: &str) -> Result<(String, u64, u64)> {
    Err(anyhow!("网卡测速仅支持 Windows"))
}

#[cfg(all(test, windows))]
mod adapter_statistics_tests {
    use super::adapter_statistics;

    #[test]
    fn reads_only_interface_with_requested_ip() {
        let (name, _, _) = adapter_statistics("127.0.0.1").expect("loopback interface not found");
        assert!(!name.is_empty());
        assert!(adapter_statistics("203.0.113.253").is_err());
    }

    #[test]
    fn distinguishes_multiple_vnt_interfaces_when_configured() {
        let Ok(ips) = std::env::var("EE2X_TEST_VNT_IPS") else { return };
        let names = ips
            .split(',')
            .map(|ip| {
                let (name, tx, rx) = adapter_statistics(ip.trim()).expect("VNT IP not found");
                println!("{ip}: {name}, tx={tx}, rx={rx}");
                name
            })
            .collect::<Vec<_>>();
        assert!(names.len() >= 2);
        assert_ne!(names[0], names[1]);
    }
}

async fn network_status_internal<R: Runtime>(app: &AppHandle<R>) -> Result<NetworkSnapshot> {
    let Some(user) = load_user(app)? else {
        return Ok(NetworkSnapshot {
            traffic: traffic::totals(),
            connected: false,
            status: "未登录".into(),
            mode: "TUN".into(),
            virtual_ip: String::new(),
            adapter_name: String::new(),
            tx_total_bytes: None,
            rx_total_bytes: None,
            tx_fallback_bps: None,
            rx_fallback_bps: None,
        });
    };
    Ok(link_net::snapshot(app, user.user_id as i64))
}

async fn wait_for_network_ready<R: Runtime>(
    app: &AppHandle<R>,
    timeout_seconds: u64,
) -> Result<NetworkSnapshot> {
    let command_port = vnt_runtime_dir(app)?.join("env").join("command-port");
    let deadline = tokio::time::Instant::now() + Duration::from_secs(timeout_seconds.max(3));

    loop {
        let snapshot = network_status_internal(app).await?;
        if snapshot.connected {
            return Ok(snapshot);
        }
        if tokio::time::Instant::now() >= deadline {
            if !snapshot.virtual_ip.is_empty() && snapshot.virtual_ip != "0.0.0.0" {
                return Err(anyhow!("VNT 已取得虚拟 IP {}，但本机网卡未就绪。", snapshot.virtual_ip));
            }
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }

    if !command_port.exists() {
        return Err(anyhow!("VNT 启动失败：未生成 command-port。"));
    }
    if send_udp_command(app, "info").await?.is_none() {
        return Err(anyhow!("VNT 启动失败：本机 VNT 控制端口无响应，请检查虚拟网卡是否被其他实例占用。"));
    }
    Err(anyhow!("VNT 启动超时：客户端未取得虚拟 IP。"))
}

fn write_vnt_config<R: Runtime>(
    app: &AppHandle<R>,
    config: &AppConfig,
    session: &UserSession,
) -> Result<PathBuf> {
    let path = vnt_config_path(app)?;
    let preferred_name = if session.username.trim().is_empty() {
        fallback_network_name()
    } else {
        session.username.clone()
    };
    let device_name = sanitize_network_name(&preferred_name);
    let mut body = format!(
        "tap: false\nserver_address: {}\ntoken: game-net\nname: {}\ndevice_id: {}\nuse_channel: relay\n",
        config.network_server,
        device_name,
        device_id(app)?
    );
    if is_isolated_environment() {
        static CONNECTION: AtomicU64 = AtomicU64::new(1);
        let sequence = CONNECTION.fetch_add(1, Ordering::Relaxed);
        body.push_str(&format!("device_name: ee2x-qa-{}-{sequence}\n", std::process::id()));
    }
    fs::write(&path, body)?;
    Ok(path)
}

fn spawn_hidden_process(binary: &Path, args: &[&str], cwd: Option<&Path>) -> Result<Child> {
    spawn_hidden_process_with_env(binary, args, cwd, &[])
}

fn spawn_visible_process(binary: &Path, args: &[&str], cwd: Option<&Path>) -> Result<Child> {
    let mut command = Command::new(binary);
    command
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .stdin(Stdio::null());
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    Ok(command.spawn()?)
}

fn spawn_hidden_process_with_env(
    binary: &Path,
    args: &[&str],
    cwd: Option<&Path>,
    envs: &[(String, String)],
) -> Result<Child> {
    let mut command = Command::new(binary);
    command
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .stdin(Stdio::null());
    for (key, value) in envs {
        command.env(key, value);
    }
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(command.spawn()?)
}

#[tauri::command]
fn bootstrap_state(app: AppHandle) -> Result<BootstrapState, String> {
    bootstrap_state_internal(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_config(app: AppHandle, config: AppConfig) -> Result<AppConfig, String> {
    if config.recording_plugin_enabled && !optional_plugins::installed(&app, "recording") { return Err("录制插件尚未补齐。".into()); }
    // 默认开启时依赖可在后台准备，不能阻止用户保存其他设置。手动开启仍走插件命令校验。
    if config.live_sandbox_auto_start && !load_config(&app).map_err(|e| e.to_string())?.live_sandbox_auto_start
        && !optional_plugins::installed(&app, "sandbox") { return Err("沙盘插件尚未补齐。".into()); }
    save_config_file(&app, &config).map_err(|e| e.to_string())
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameDisplaySettings {
    window_mode: u8,
    resolution_group: u8,
}

fn game_display_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let config = load_config(app).map_err(|error| error.to_string())?;
    let status = validate_game_dir(&config.game_dir);
    if !status.valid {
        return Err("请先在普通设置中选择有效的游戏目录。".into());
    }
    Ok(PathBuf::from(status.game_dir).join("UnofficialVersionConfig.txt"))
}

fn display_setting_value(content: &str, key: &str) -> Result<u8, String> {
    let value = content
        .lines()
        .find_map(|line| line.trim().strip_prefix(&format!("{key}=")))
        .ok_or_else(|| format!("游戏配置缺少 {key} 参数。"))?;
    value.trim().parse::<u8>().map_err(|_| format!("游戏配置的 {key} 参数无效。"))
}

fn parse_game_display_settings(content: &str) -> Result<GameDisplaySettings, String> {
    let settings = GameDisplaySettings {
        window_mode: display_setting_value(content, "UseWindowedMode")?,
        resolution_group: display_setting_value(content, "ScreenResolutionsGroup")?,
    };
    if settings.window_mode > 2 || !(settings.resolution_group <= 21 || settings.resolution_group == 99) {
        return Err("游戏显示配置包含不支持的参数值。".into());
    }
    Ok(settings)
}

fn replace_game_display_settings(content: &str, settings: &GameDisplaySettings) -> String {
    content
        .split_inclusive('\n')
        .map(|line| {
            let ending = if line.ends_with("\r\n") { "\r\n" } else if line.ends_with('\n') { "\n" } else { "" };
            let body = line.trim_end_matches(['\r', '\n']);
            if body.trim().starts_with("UseWindowedMode=") {
                format!("UseWindowedMode={}{}", settings.window_mode, ending)
            } else if body.trim().starts_with("ScreenResolutionsGroup=") {
                format!("ScreenResolutionsGroup={}{}", settings.resolution_group, ending)
            } else {
                line.to_string()
            }
        })
        .collect()
}

#[cfg(test)]
mod game_display_settings_tests {
    use super::*;

    #[test]
    fn changes_only_display_keys_and_keeps_original_line_endings() {
        let original = "UseWindowedMode=2\r\nOtherOption=7\r\nScreenResolutionsGroup=21\r\n\r\nInformation=keep";
        let current = parse_game_display_settings(original).unwrap();
        assert_eq!((current.window_mode, current.resolution_group), (2, 21));
        let updated = replace_game_display_settings(original, &GameDisplaySettings {
            window_mode: 0,
            resolution_group: 6,
        });
        assert_eq!(updated, "UseWindowedMode=0\r\nOtherOption=7\r\nScreenResolutionsGroup=6\r\n\r\nInformation=keep");
        assert_eq!(parse_game_display_settings(&updated).unwrap().resolution_group, 6);
    }

    #[test]
    fn rejects_missing_and_invalid_keys() {
        assert!(parse_game_display_settings("UseWindowedMode=2\n").is_err());
        assert!(parse_game_display_settings("UseWindowedMode=8\nScreenResolutionsGroup=21\n").is_err());
    }
}

#[tauri::command]
fn load_game_display_settings(app: AppHandle) -> Result<GameDisplaySettings, String> {
    let path = game_display_config_path(&app)?;
    let content = fs::read_to_string(path).map_err(|error| format!("读取游戏显示配置失败：{error}"))?;
    parse_game_display_settings(&content)
}

#[tauri::command]
fn save_game_display_settings(app: AppHandle, settings: GameDisplaySettings) -> Result<GameDisplaySettings, String> {
    if settings.window_mode > 2 || !(settings.resolution_group <= 21 || settings.resolution_group == 99) {
        return Err("不支持的游戏显示设置。".into());
    }
    let path = game_display_config_path(&app)?;
    let content = fs::read_to_string(&path).map_err(|error| format!("读取游戏显示配置失败：{error}"))?;
    parse_game_display_settings(&content)?;
    let updated = replace_game_display_settings(&content, &settings);
    fs::write(&path, updated).map_err(|error| format!("保存游戏显示配置失败：{error}"))?;
    Ok(settings)
}

#[tauri::command]
fn set_game_directory(app: AppHandle, path: String) -> Result<BootstrapState, String> {
    if editions::bundled() { return Err("请使用更换版本管理游戏目录".into()); }
    let status = validate_game_dir(&path);
    if !status.valid {
        return Err(
            "未在所选目录及其下级目录中找到有效的游戏根目录。需要存在 EE2X.exe / EE2.exe 与 UnofficialVersionConfig.txt、zips_ee2x 等根目录标记。"
                .into(),
        );
    }

    let mut config = load_config(&app).map_err(|e| e.to_string())?;
    config.game_dir = status.game_dir.clone();
    config.game_exe_path = status.game_exe_path.clone();
    config.game_exe = Path::new(&status.game_exe_path)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "EE2X.exe".into());
    save_config_file(&app, &config).map_err(|e| e.to_string())?;

    // 直接构建 BootstrapState，不触发 bootstrap_state_internal 中的迁移逻辑
    // 因为此时处于首次运行向导流程中，setupCompleted 应由向导步骤控制
    apply_preferred_window_resolution(&app, &config.preferred_resolution)
        .map_err(|e| e.to_string())?;
    let user = load_user(&app).map_err(|e| e.to_string())?;
    let state = load_release_state(&app).map_err(|e| e.to_string())?;
    let default_background_path = ensure_default_background(&app).unwrap_or_default();
    // 顶栏与更新中心共用已安装补丁号，旧版首页可能仍显示固定文案。
    let game_version = if state.game.version.is_empty() {
        editions::display_version(&config, &state)
    } else {
        state.game.version.clone()
    };
    Ok(BootstrapState {
        bundled: editions::bundled(),
        library_install: install_dir().map_err(|e| e.to_string())?.join("library").is_dir(),
        game_path: validate_game_dir(&config.game_dir),
        launcher_version: launcher_version_from_state(&state),
        game_version,
        install_dir: install_dir()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .to_string(),
        config,
        user,
        default_background_path,
    })
}

#[tauri::command]
fn import_background_media(app: AppHandle, path: String, kind: String) -> Result<String, String> {
    let source = PathBuf::from(path.trim());
    if !source.is_file() {
        return Err("背景文件不存在。".into());
    }

    let ext = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_else(|| "dat".into());
    let timestamp = Utc::now().format("%Y%m%d-%H%M%S").to_string();
    let filename = format!("bg-{timestamp}.{ext}");
    let target_dir = background_dir(&app, &kind).map_err(|e| e.to_string())?;
    let target_path = target_dir.join(filename);
    fs::copy(&source, &target_path).map_err(|e| e.to_string())?;
    Ok(target_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn recording_status(app: AppHandle) -> Result<Value, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    if !config.recording_plugin_enabled || config.recording_save_dir.trim().is_empty() {
        let mut payload = json!({
            "ok": true,
            "ready": false,
            "message": "未选择游戏录像保存地址，录像功能暂未启用。",
            "content": [],
        });
        inject_recording_launcher_fields(&mut payload, &config);
        return Ok(payload);
    }

    match segra_status_inner(&app).await {
        Ok(mut status) => {
            if let Ok(mut synced) = sync_segra_settings(&app, &config).await {
                if let Some(object) = synced.as_object_mut() {
                    object.insert("ready".into(), Value::Bool(true));
                }
                inject_recording_launcher_fields(&mut synced, &config);
                Ok(synced)
            } else {
                if let Some(object) = status.as_object_mut() {
                    object.insert("ready".into(), Value::Bool(true));
                }
                inject_recording_launcher_fields(&mut status, &config);
                Ok(status)
            }
        }
        Err(error) => {
            let mut payload = json!({
                "ok": true,
                "ready": false,
                "message": error.to_string(),
                "content": [],
            });
            inject_recording_launcher_fields(&mut payload, &config);
            Ok(payload)
        }
    }
}

#[tauri::command]
async fn recording_content(
    app: AppHandle,
    segra_state: State<'_, SegraEngineState>,
) -> Result<Value, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    if !config.recording_plugin_enabled || config.recording_save_dir.trim().is_empty() {
        return Ok(json!({
            "ok": true,
            "content": [],
            "status": {
                "ok": true,
                "ready": false,
                "message": "未选择游戏录像保存地址，录像功能暂未启用。",
            },
        }));
    }

    let recording_root = PathBuf::from(normalize_path(&config.recording_save_dir));
    let recording_root_key = normalized_path_key_from_path(&recording_root);
    let local_items = scan_local_recording_items(&config).map_err(|e| e.to_string())?;

    let mut status = match ensure_segra_engine_inner(&app, &segra_state, false).await {
        Ok(status) => status,
        Err(error) => json!({
            "ok": true,
            "ready": false,
            "message": error.to_string(),
        }),
    };
    inject_recording_launcher_fields(&mut status, &config);

    let mut merged_items = local_items;
    if status
        .get("ready")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        match segra_launcher_api(
            &app,
            "Segra 录像列表",
            reqwest::Method::GET,
            "/api/launcher/content",
            None,
        )
        .await
        {
            Ok(content) => {
                let indexed_items = filter_recording_items_to_root(
                    parse_launcher_recording_items(&content),
                    &recording_root_key,
                );
                merged_items = merge_recording_items(merged_items, indexed_items);
            }
            Err(error) => {
                if let Some(object) = status.as_object_mut() {
                    object.insert("message".into(), Value::String(error.to_string()));
                }
            }
        }
    }

    Ok(json!({
        "ok": true,
        "content": merged_items,
        "status": status,
    }))
}

#[tauri::command]
async fn save_recording_config(
    app: AppHandle,
    save_dir: String,
    auto_record: bool,
    hotkey_keys: Vec<i32>,
    game_process_only: bool,
    selected_display: Option<RecordingDisplay>,
    display_capture_method: String,
) -> Result<AppConfig, String> {
    let mut config = load_config(&app).map_err(|e| e.to_string())?;
    config.recording_save_dir = save_dir;
    config.recording_auto_record = auto_record;
    config.recording_hotkey_keys = hotkey_keys;
    config.recording_game_process_only = game_process_only;
    config.recording_selected_display = selected_display;
    config.recording_display_capture_method = display_capture_method;
    let saved = save_config_file(&app, &config).map_err(|e| e.to_string())?;

    if !saved.recording_save_dir.trim().is_empty() && segra_status_inner(&app).await.is_ok() {
        let _ = sync_segra_settings(&app, &saved).await;
    }

    Ok(saved)
}

#[tauri::command]
async fn open_recording_editor(
    app: AppHandle,
    segra_state: State<'_, SegraEngineState>,
) -> Result<bool, String> {
    ensure_segra_engine_inner(&app, &segra_state, true)
        .await
        .map_err(|e| e.to_string())?;

    let pipe_result = request_segra_show_window().await;
    if pipe_result.is_ok() && wait_for_segra_main_window(SEGRA_WINDOW_READY_TIMEOUT_SECONDS).await {
        return Ok(true);
    }

    let exe = segra_exe_path(&app).map_err(|e| e.to_string())?;
    let cwd = exe
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "无法解析 Segra 录像编辑器目录".to_string())?;
    spawn_visible_process(&exe, &[], Some(&cwd)).map_err(|e| e.to_string())?;
    if wait_for_segra_main_window(SEGRA_WINDOW_READY_TIMEOUT_SECONDS).await {
        return Ok(true);
    }

    let detail = match pipe_result {
        Ok(_) => "已发送 SHOW_WINDOW 管道消息并回退尝试可见启动 Segra.exe，但前台窗口仍未出现。".to_string(),
        Err(error) => format!(
            "发送 SHOW_WINDOW 管道消息失败：{}；且回退尝试可见启动 Segra.exe 后，前台窗口仍未出现。",
            error
        ),
    };
    Err(format!("Segra 前台窗口未成功拉起。{detail}"))
}

fn launch_nonce(device: &str, pid: u32) -> String {
    let mut digest = Sha256::new();
    digest.update(device.as_bytes());
    digest.update(pid.to_le_bytes());
    digest.update(Utc::now().timestamp_nanos_opt().unwrap_or_default().to_le_bytes());
    format!("{:x}", digest.finalize())
}

async fn create_game_identity_lease_inner(
    app: &AppHandle,
    game_pid: u32,
    exe_path: &Path,
) -> Result<IdentityLeaseResponse, String> {
    let session = load_user(app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "当前未登录，无法创建游戏身份租约。".to_string())?;
    let config = load_config(app).map_err(|error| error.to_string())?;
    let device = device_id(app).map_err(|error| error.to_string())?;
    let exe_hash = sha256_file(exe_path).map_err(|error| error.to_string())?;
    let url = format!(
        "{}/api/identity/lease",
        config.user_server_url.trim_end_matches('/')
    );
    let response: IdentityLeaseResponse = send_json_request(
        "创建游戏身份租约",
        http_client()
            .post(url)
            .header("Authorization", format!("Bearer {}", session.token))
            .json(&json!({
                "deviceId": device,
                "launchNonce": launch_nonce(&device, game_pid),
                "exeHash": exe_hash,
                "gamePid": game_pid,
            })),
    )
    .await
    .map_err(|error| error.to_string())?;
    if response.success {
        Ok(response)
    } else {
        Err(response.message.unwrap_or_else(|| "创建游戏身份租约失败。".into()))
    }
}

async fn confirm_game_identity_inner(
    app: &AppHandle,
    lease_id: &str,
    game_name: &str,
) -> Result<Value, String> {
    let session = load_user(app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "当前未登录，无法确认游戏身份。".to_string())?;
    let config = load_config(app).map_err(|error| error.to_string())?;
    let response: Value = send_json_request(
        "确认游戏身份",
        http_client()
            .post(format!(
                "{}/api/identity/lease/{}/confirm",
                config.user_server_url.trim_end_matches('/'),
                lease_id
            ))
            .header("Authorization", format!("Bearer {}", session.token))
            .json(&json!({ "gameName": game_name })),
    )
    .await
    .map_err(|error| error.to_string())?;
    Ok(response)
}

#[tauri::command]
async fn confirm_game_identity(
    app: AppHandle,
    lease_id: String,
    game_name: String,
) -> Result<Value, String> {
    let lease_id = lease_id.trim();
    let game_name = game_name.trim();
    if lease_id.is_empty() || game_name.is_empty() {
        return Err("身份租约和游戏名称不能为空。".into());
    }
    confirm_game_identity_inner(&app, lease_id, game_name).await
}

#[tauri::command]
async fn fetch_identity_history(app: AppHandle) -> Result<IdentityHistoryResponse, String> {
    let session = load_user(&app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "当前未登录。".to_string())?;
    let config = load_config(&app).map_err(|error| error.to_string())?;
    let response: IdentityHistoryResponse = send_json_request(
        "读取身份历史",
        http_client()
            .get(format!(
                "{}/api/user/identity-history",
                config.user_server_url.trim_end_matches('/')
            ))
            .header("Authorization", format!("Bearer {}", session.token)),
    )
    .await
    .map_err(|error| error.to_string())?;
    if response.success {
        Ok(response)
    } else {
        Err(response.message.unwrap_or_else(|| "读取身份历史失败。".into()))
    }
}

async fn submit_endgame_probe(
    app: &AppHandle,
    lease_id: &str,
    exe_hash: &str,
    probe: &Value,
    outbox_event: Option<&Value>,
) -> Result<Value, String> {
    let session = load_user(app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "当前未登录，无法提交真实赛后数据。".to_string())?;
    let config = load_config(app).map_err(|error| error.to_string())?;
    if outbox_event.and_then(|event| event.get("ownerUsername")).and_then(Value::as_str)
        .is_some_and(|owner| owner != session.username) {
        return Err("赛后归档属于其他账号，等待原账号登录后补传。".into());
    }
    let initial_participants = outbox_event.and_then(|event| event.get("initialParticipants"))
        .and_then(Value::as_array).cloned()
        .unwrap_or_else(|| load_initial_match_roster(app, lease_id).unwrap_or_default());
    let stream_id = outbox_event.and_then(|event| event.get("streamId")).and_then(Value::as_str);
    let sequence = outbox_event.and_then(|event| event.get("sequence")).and_then(Value::as_u64);
    let observed_at = outbox_event.and_then(|event| event.get("observedAt").or_else(|| event.get("archivedAt"))).cloned()
        .unwrap_or_else(|| Value::String(Utc::now().to_rfc3339()));
    let source_players = probe
        .get("players")
        .and_then(Value::as_array)
        .ok_or_else(|| "赛后探针未返回玩家数据。".to_string())?;
    let players = source_players
        .iter()
        .map(|player| {
            json!({
                "playerId": player.get("playerId").cloned().unwrap_or(Value::Null),
                "gameName": player.get("name").cloned().unwrap_or(Value::Null),
                "isComputer": player.get("isComputer").cloned().unwrap_or(Value::Bool(false)),
                "isObserver": player.get("isObserver").cloned().unwrap_or(Value::Bool(false)),
                "playerType": player.get("playerType").cloned().unwrap_or(Value::Null),
                "aiDifficulty": player.get("aiDifficulty").cloned().unwrap_or(Value::Null),
                "teamId": player.get("teamCandidate").cloned().unwrap_or(Value::Null),
                "defeated": player.get("defeated").cloned().unwrap_or(Value::Bool(false)),
                "stats": {
                    "eliminationEvidence": player.get("eliminationEvidence").cloned().unwrap_or(Value::Null),
                    "civilizationRaw": player.get("civilizationRaw").cloned().unwrap_or(Value::Null),
                    "civilizationSchemaVersion": player.get("civilizationSchemaVersion").cloned().unwrap_or(Value::Null),
                    "statsSchemaVersion": player.get("statsSchemaVersion").cloned().unwrap_or(Value::Null),
                    "gameScore": player.get("gameScore").cloned().unwrap_or(Value::Null),
                    "militaryScore": player.get("militaryScore").cloned().unwrap_or(Value::Null),
                    "economyScore": player.get("economyScore").cloned().unwrap_or(Value::Null),
                    "imperialScore": player.get("imperialScore").cloned().unwrap_or(Value::Null),
                    "totalScore": player.get("totalScore").cloned().unwrap_or(Value::Null),
                    "rawCrownScores": player.get("rawCrownScores").cloned().unwrap_or(Value::Null),
                    "detailedStats": player.get("detailedStats").cloned().unwrap_or(Value::Null)
                }
            })
        })
        .collect::<Vec<_>>();
    let mut payload = json!({
                "leaseId": lease_id,
                "probeSchemaVersion": if stream_id.is_some() {
                    if source_players.iter().filter(|player| !player.get("isObserver").and_then(Value::as_bool).unwrap_or(false))
                        .all(|player| player.get("eliminationEvidence").is_some_and(|value| !value.is_null())) { 5 } else { 4 }
                } else { 3 },
                "streamId": stream_id,
                "sequence": sequence,
                "exeHash": exe_hash,
                "localSlot": probe.get("localSlot").cloned().unwrap_or(Value::Null),
                "localGameName": probe.get("localGameName").cloned().unwrap_or(Value::Null),
                "localGamePid": probe.get("processId").cloned().unwrap_or(Value::Null),
                "gameExeHash": probe.get("executableHash").cloned().unwrap_or(Value::Null),
                "localIdentityValidation": probe.get("localIdentityValidation").cloned().unwrap_or(Value::Null),
                "observedAt": observed_at,
                "durationSeconds": probe.get("durationSeconds").cloned().unwrap_or(Value::Null),
                "teamOutcomeResolved": probe.get("teamOutcomeResolved").cloned().unwrap_or(Value::Bool(false)),
                "teamOutcomes": probe.get("teams").cloned().unwrap_or(Value::Array(Vec::new())),
                "outcomeSource": if probe.get("teamOutcomeResolved").and_then(Value::as_bool).unwrap_or(false) { "inferred_defeated" } else { "unresolved" },
                "initialParticipants": initial_participants,
                "matchEvidence": outbox_event.and_then(|event| event.get("matchEvidence")).cloned().unwrap_or(Value::Null),
                "gameInfoCopies": probe.get("matchingGameInfoCopies").cloned().unwrap_or(Value::Null),
                "networkSession": probe.get("networkSession").cloned().unwrap_or(Value::Null),
                "networkNodeCount": probe.get("networkNodeCount").cloned().unwrap_or(Value::Null),
                "sessionMode": probe.get("sessionMode").cloned().unwrap_or(Value::Null),
                "matchComposition": probe.get("matchComposition").cloned().unwrap_or(Value::Null),
                "players": players
    });
    if outbox_event.is_some_and(|event| event["probeRoundStream"] == true) {
        payload["probeRoundStream"] = Value::Bool(true);
    }
    let response: Value = send_json_request(
        "提交真实赛后数据",
        http_client()
            .post(format!(
                "{}/api/matches/probe",
                config.user_server_url.trim_end_matches('/')
            ))
            .header("Authorization", format!("Bearer {}", session.token))
            .json(&payload),
    )
    .await
    .map_err(|error| error.to_string())?;
    Ok(response)
}

fn match_roster_path<R: Runtime>(app: &AppHandle<R>, lease_id: &str) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join(MATCH_ROSTER_DIR).join(format!("{lease_id}.json")))
}

fn load_initial_match_roster<R: Runtime>(app: &AppHandle<R>, lease_id: &str) -> Result<Vec<Value>> {
    let path = match_roster_path(app, lease_id)?;
    if !path.exists() { return Ok(Vec::new()); }
    let snapshot: Value = serde_json::from_slice(&fs::read(path)?)?;
    Ok(snapshot.get("participants").and_then(Value::as_array).cloned().unwrap_or_default())
}

async fn report_logout<R: Runtime>(app: &AppHandle<R>, session: &UserSession) -> Result<(), String> {
    let config = load_config(app).map_err(|error| error.to_string())?;
    let response = http_client()
        .post(format!("{}/api/logout", config.user_server_url.trim_end_matches('/')))
        .timeout(Duration::from_secs(3))
        .json(&json!({ "username": session.username, "token": session.token, "sessionId": session.session_id }))
        .metered().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("服务器返回 HTTP {}", response.status()));
    }
    Ok(())
}

fn live_room_id<R: Runtime>(app: &AppHandle<R>, lease_id: &str) -> Option<String> {
    let snapshot: Value = read_json(&match_roster_path(app, lease_id).ok()?).ok()?;
    let room_id = snapshot.pointer("/matchEvidence/room/rooms/0/id")?.as_str()?.trim().to_ascii_uppercase();
    (room_id.len() == 16 && room_id.chars().all(|character| character.is_ascii_hexdigit())).then_some(room_id)
}

fn save_initial_match_roster<R: Runtime>(app: &AppHandle<R>, lease_id: &str, participants: &[Value], sample: &Value) -> Result<()> {
    let path = match_roster_path(app, lease_id)?;
    if path.exists() { return Ok(()); }
    let room = lobby::room_evidence(&sample["processId"]);
    if let (Some(ticket), Some(room_id), Some(owner)) = (
        room["startTicket"].as_str(), room.pointer("/rooms/0/id").and_then(Value::as_str), load_user(app)?
    ) {
        let pending = app_data_dir(app)?.join(OPENING_OUTBOX_DIR).join(format!("{lease_id}.json"));
        write_json_atomic(&pending, &json!({
            "owner": owner.username, "leaseId": lease_id, "body": {
                "startTicket": ticket, "roomId": room_id, "players": participants,
                "localSlot": sample["localSlot"], "localGameName": sample["localGameName"],
                "localGamePid": sample["processId"], "gameExeHash": sample["executableHash"],
                "localIdentityValidation": sample["localIdentityValidation"]
            }
        }))?;
    }
    write_json_atomic(&path, &json!({
        "schemaVersion": 1,
        "capturedAt": Utc::now().to_rfc3339(),
        "participants": participants,
        "matchEvidence": {
            "schemaVersion": "match-evidence-1-unverified",
            "room": room,
            "processId": sample["processId"], "processStartedAt": sample["processStartedAt"],
            "gameInstance": sample["gameInstance"], "gameSeconds": sample["durationSeconds"],
            "details": sample["details"]
        }
    }))
}

fn archive_endgame_probe<R: Runtime>(
    app: &AppHandle<R>,
    lease_id: &str,
    launch_exe_hash: &str,
    probe: &Value,
) -> Result<(String, PathBuf)> {
    let roster = match_roster_path(app, lease_id)?;
    let opening = if roster.exists() { read_json::<Value>(&roster).ok() } else { None };
    let owner = pending_identity_path(app, lease_id).ok()
        .and_then(|path| read_json::<PendingIdentityBinding>(&path).ok())
        .and_then(|binding| binding.owner_username)
        .or_else(|| load_user(app).ok().flatten().map(|user| user.username));
    persist_endgame_probe(&app_data_dir(app)?.join(ENDGAME_ARCHIVE_DIR), lease_id, launch_exe_hash,
        probe, opening.as_ref(), owner)
}

fn persist_endgame_probe(root: &Path, lease_id: &str, launch_exe_hash: &str, probe: &Value,
    opening: Option<&Value>, owner: Option<String>) -> Result<(String, PathBuf)> {
    if !lease_id.chars().all(|character| character.is_ascii_hexdigit()) {
        return Err(anyhow!("赛后归档租约标识无效"));
    }
    let probe_bytes = serde_json::to_vec(probe)?;
    let probe_hash = format!("{:x}", Sha256::digest(&probe_bytes));
    let archive_path = root
        .join(lease_id)
        .join(format!("probe-{}.json", &probe_hash[..16]));
    let _guard = ENDGAME_ARCHIVE_LOCK.lock().map_err(|_| anyhow!("赛后归档写入中断"))?;
    if archive_path.exists() {
        return Ok((probe_hash, archive_path));
    }
    let directory = archive_path.parent().ok_or_else(|| anyhow!("缺少归档目录"))?;
    fs::create_dir_all(directory)?;
    let sequence = endgame_delivery::next_sequence(directory)?;
    let mut stream = Sha256::new();
    stream.update(lease_id.as_bytes());
    let stream_id = format!("{:x}", stream.finalize());
    let initial = opening.and_then(|value| value["participants"].as_array()).map(Vec::as_slice).unwrap_or(&[]);
    let known_opening = endgame_delivery::matches_opening(probe, initial);
    let archive = json!({
        "schemaVersion": 3,
        "probeRoundStream": known_opening,
        "archivedAt": Utc::now().to_rfc3339(),
        "leaseId": lease_id,
        "launchExeHash": launch_exe_hash,
        "probeSha256": probe_hash,
        "streamId": stream_id,
        "sequence": sequence,
        "observedAt": Utc::now().to_rfc3339(),
        "deliveryStatus": "pending",
        "ownerUsername": owner,
        "initialParticipants": initial,
        "matchEvidence": opening.and_then(|value| value.get("matchEvidence")),
        "probe": probe
    });
    write_json_atomic(&archive_path, &archive)?;
    Ok((probe_hash, archive_path))
}

fn mark_endgame_archive_received(path: &Path, archive: &Value, response: &Value) -> Result<()> {
    let mut updated = archive.clone();
    let status = if response["verificationStatus"] == "pending_identity" {
        "pending_identity"
    } else {
        "accepted"
    };
    updated["deliveryStatus"] = json!(status);
    updated["receivedAt"] = Value::String(Utc::now().to_rfc3339());
    if let Some(fingerprint) = response.get("matchFingerprint") {
        updated["matchFingerprint"] = fingerprint.clone();
    }
    write_json_atomic(path, &updated)
}

async fn retry_opening_claims(app: &AppHandle) {
    let (Ok(root), Ok(Some(session)), Ok(config)) = (app_data_dir(app),load_user(app),load_config(app)) else { return };
    let Ok(entries) = fs::read_dir(root.join(OPENING_OUTBOX_DIR)) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|v| v.to_str()) != Some("json") { continue; }
        let Ok(event) = read_json::<Value>(&path) else { continue };
        if event["owner"].as_str() != Some(session.username.as_str()) { continue; }
        let Some(lease) = event["leaseId"].as_str() else { continue };
        let url = format!("{}/api/identity/lease/{lease}/opening",config.user_server_url.trim_end_matches('/'));
        let Ok(response) = http_client().post(url).bearer_auth(&session.token)
            .json(&event["body"]).metered().await else { continue };
        if response.status().is_success() && response.json::<Value>().await.is_ok_and(|ack| ack["success"] == true) {
            let _ = fs::remove_file(path);
        }
    }
}

async fn retry_archived_endgame_probes(app: AppHandle) {
    if ENDGAME_RETRY_ACTIVE.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() { return; }
    struct RetryGuard;
    impl Drop for RetryGuard {
        fn drop(&mut self) { ENDGAME_RETRY_ACTIVE.store(false, Ordering::SeqCst); }
    }
    let _retry_guard = RetryGuard;
    retry_opening_claims(&app).await;
    let root = match app_data_dir(&app) {
        Ok(path) => path.join(ENDGAME_ARCHIVE_DIR),
        Err(error) => {
            eprintln!("locate endgame archive failed: {error}");
            return;
        }
    };
    if !root.exists() { return; }
    for entry in WalkDir::new(root).into_iter().filter_map(Result::ok) {
        if !entry.file_type().is_file() || entry.path().extension().and_then(|value| value.to_str()) != Some("json") { continue; }
        let archive: Value = match fs::read(entry.path()).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()) {
            Some(value) => value,
            None => continue,
        };
        let Some(lease_id) = archive.get("leaseId").and_then(Value::as_str) else { continue; };
        let Some(exe_hash) = archive.get("launchExeHash").and_then(Value::as_str) else { continue; };
        let Some(probe) = archive.get("probe") else { continue; };
        if archive.get("deliveryStatus").and_then(Value::as_str) == Some("accepted") { continue; }
        match submit_endgame_probe(&app, lease_id, exe_hash, probe, Some(&archive)).await {
            Ok(response) if response.get("success").and_then(Value::as_bool).unwrap_or(false) => {
                if let Err(error) = mark_endgame_archive_received(entry.path(), &archive, &response) {
                    eprintln!("mark submitted endgame archive failed: {error}");
                }
            }
            Ok(_) => {}
            Err(error) => eprintln!("retry archived endgame probe failed: {error}"),
        }
    }
}

fn pending_identity_binding_is_active(app: &AppHandle, lease_id: &str) -> bool {
    pending_identity_path(app, lease_id)
        .and_then(|path| read_json::<PendingIdentityBinding>(&path))
        .map(|binding| load_user(app).ok().flatten().is_some_and(|user|
            binding.owner_username.as_deref().map_or(true, |owner| owner == user.username)))
        .unwrap_or(false)
}

// This key is local to the process; it must never be used as a cross-client room ID.
// A changed local candidate is not evidence of a new match. Rotating the lease on
// that signal previously let a viewed opponent become this account's new identity.
fn identity_sample_changed(previous: &Value, next: &Value) -> bool {
    ["processId", "processStartedAt", "gameInstance", "executableHash"]
        .iter().any(|key| previous.get(*key) != next.get(*key))
        || next.get("durationSeconds").and_then(Value::as_f64).unwrap_or(0.0) + 1.0
            < previous.get("durationSeconds").and_then(Value::as_f64).unwrap_or(0.0)
}

fn identity_candidate_changed(previous: &Value, next: &Value) -> bool {
    ["localSlot", "localGameName"].iter().any(|key| previous.get(*key) != next.get(*key))
}

#[cfg(test)]
mod match_identity_tests {
    use super::*;

    #[test]
    fn settled_result_screen_is_not_a_new_match() {
        assert!(is_settled_result_screen(200, 200, Some("0xBE46F0")));
        assert!(!is_settled_result_screen(200, 200, Some("0xBE4724")));
        assert!(!is_settled_result_screen(0, 200, Some("0xBE46F0")));
        assert!(!is_settled_result_screen(200, 201, Some("0xBE46F0")));
        assert!(!is_settled_result_screen(200, 200, None));
    }

    #[test]
    fn pending_identity_archive_can_be_replayed_after_acceptance() {
        let path = std::env::temp_dir().join(format!("ee2x-receipt-{}.json", std::process::id()));
        let archive = json!({"streamId":"test-stream","sequence":1,"deliveryStatus":"pending"});
        mark_endgame_archive_received(&path,&archive,&json!({"verificationStatus":"pending_identity"})).unwrap();
        let pending: Value = read_json(&path).unwrap();
        assert_eq!(pending["deliveryStatus"],"pending_identity");
        mark_endgame_archive_received(&path,&pending,&json!({"success":true,"accepted":false})).unwrap();
        let complete: Value = read_json(&path).unwrap();
        assert_eq!(complete["deliveryStatus"],"accepted");
        assert_eq!(complete["streamId"],archive["streamId"]);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn stale_pending_pid_does_not_block_the_new_process() {
        let mut binding = PendingIdentityBinding {
            lease_id: "old".into(), game_root: "test".into(), game_pid: 12,
            exe_hash: "hash".into(), created_at: String::new(), owner_username: None, identity_sample: None,
        };
        assert!(binding.applies_to_process(12, 1));
        assert!(binding.applies_to_process(13, 12));
        assert!(!binding.applies_to_process(42, 41));
        binding.identity_sample = Some(json!({"processId":42}));
        assert!(binding.applies_to_process(42, 41));
    }

    #[test]
    fn same_game_candidate_jump_is_quarantined_and_new_match_rotates() {
        let before = json!({"processId": 12, "processStartedAt": "start-a", "gameInstance": "game-a",
            "localSlot": 1, "localGameName": "江委员长", "executableHash": "hash-a", "durationSeconds": 100.0});
        let mut after = before.clone();
        after["durationSeconds"] = json!(110.0);
        assert!(!identity_sample_changed(&before, &after));
        // Pauses and tiny measurement jitter do not create leases.
        after["durationSeconds"] = json!(99.5);
        assert!(!identity_sample_changed(&before, &after));
        after["durationSeconds"] = json!(1.0);
        assert!(identity_sample_changed(&before, &after));
        for (key, value) in [("localSlot", json!(2)), ("localGameName", json!("江"))] {
            after = before.clone(); after[key] = value;
            assert!(!identity_sample_changed(&before, &after), "{key}");
            assert!(identity_candidate_changed(&before, &after), "{key}");
        }
        for (key, value) in [("processStartedAt", json!("start-b")), ("processId", json!(13)),
            ("gameInstance", json!("game-b")), ("executableHash", json!("hash-b"))] {
            after = before.clone(); after[key] = value;
            assert!(identity_sample_changed(&before, &after), "{key}");
        }
    }
}

async fn retire_live_identity(app: &AppHandle, lease_id: &str, game_pid: u32) {
    // Cancel the old watchers before any network wait or discovery of a new lease.
    remove_pending_identity_binding(app, lease_id);
    close_live_match(app, lease_id).await;
    if let (Ok(Some(user)), Ok(config)) = (load_user(app), load_config(app)) {
        let _ = http_client().post(format!("{}/api/identity/lease/{}/close", config.user_server_url.trim_end_matches('/'), lease_id))
            .header("Authorization", format!("Bearer {}", user.token)).metered().await;
    }
    append_identity_watch_log(app, format!("retired stale match identity pid={game_pid} lease={lease_id}"));
    if let Ok(config) = load_config(app) {
        tauri::async_runtime::spawn(wait_for_next_match_start(app.clone(), config.game_dir, game_pid));
    }
}

async fn wait_for_next_match_start(app: AppHandle, game_root: String, game_pid: u32) {
    let script = match resource_candidates(&app, "presence/Read-CurrentMatch.ps1")
        .into_iter()
        .find(|path| path.exists())
    {
        Some(path) => path,
        None => {
            append_identity_watch_log(&app, "next-match watcher stopped: live probe resource missing");
            return;
        }
    };
    append_identity_watch_log(&app, format!("next-match watcher started pid={game_pid}"));
    for _ in 0..21600 {
        tokio::time::sleep(Duration::from_secs(2)).await;
        if !resource_budget::bound_game_running(Path::new(&game_root), game_pid) {

            return;
        }
        if has_running_identity_binding(&app) {
            return;
        }
        let mut command = tokio::process::Command::new("powershell.exe");
        command
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&script)
            .arg("-GameRoot")
            .arg(&game_root)
            .arg("-LiveSample")
            .arg("-GamePid")
            .arg(game_pid.to_string());
        #[cfg(windows)]
        command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
        let Ok(output) = command.output().await else { continue; };
        if !output.status.success() {
            continue;
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let Some(start) = stdout.find('{') else { continue; };
        let Ok(sample) = serde_json::from_str::<Value>(&stdout[start..]) else { continue; };
        let phase = sample.get("phase").and_then(Value::as_str);
        if phase.is_some_and(|value| value != "endgame") { SETTLED_GAME_PID.store(0, Ordering::Release); }
        if !matches!(phase, Some("playing") | Some("playing_candidate")) {

            continue;
        }
        append_identity_watch_log(&app, format!("next-match watcher detected playing pid={game_pid}"));
        schedule_live_match_discovery(app.clone(), Some(game_pid));
        return;
    }

}

async fn watch_endgame_probe(
    app: AppHandle,
    game_root: String,
    lease_id: String,
    exe_hash: String,
    game_pid: u32,
) {
    let script = match resource_candidates(&app, "endgame/Read-EndgameScore.ps1")
        .into_iter()
        .find(|candidate| candidate.exists())
    {
        Some(path) => path,
        None => {
            eprintln!("endgame probe resource is missing");
            return;
        }
    };
    append_identity_watch_log(&app, format!("endgame watcher started lease={} script={}", lease_id, script.display()));
    let mut missing_process_checks = 0u8;
    let mut probe_error_logged = false;
    let mut last_archived_result = None;
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        if !pending_identity_binding_is_active(&app, &lease_id) { return; }
        if !resource_budget::bound_game_running(Path::new(&game_root), game_pid) {
            missing_process_checks = missing_process_checks.saturating_add(1);
            if missing_process_checks >= 3 {
                return;
            }
            continue;
        }
        missing_process_checks = 0;
        let mut command = tokio::process::Command::new("powershell.exe");
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ])
            .arg(&script)
            .arg("-GameRoot")
            .arg(&game_root)
            .arg("-GamePid")
            .arg(game_pid.to_string());
        #[cfg(windows)]
        {
            command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
        }
        let output = command.output().await;
        let Ok(output) = output else {
            if !probe_error_logged {
                append_identity_watch_log(&app, "endgame probe command failed");
                probe_error_logged = true;
            }
            continue;
        };
        if !output.status.success() {
            if !probe_error_logged {
                let stderr = String::from_utf8_lossy(&output.stderr).replace(['\r', '\n'], " ");
                append_identity_watch_log(&app, format!("endgame probe exit={} stderr={}", output.status, stderr.trim()));
                probe_error_logged = true;
            }
            continue;
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let Some(json_start) = stdout.find('{') else { continue };
        let Ok(probe) = serde_json::from_str::<Value>(&stdout[json_start..]) else { continue };
        if probe.get("phase").and_then(Value::as_str) != Some("endgame") { continue; }
        if !pending_identity_binding_is_active(&app, &lease_id) { return; }
        let binding = pending_identity_path(&app, &lease_id).and_then(|path| read_json::<PendingIdentityBinding>(&path));
        if let Ok(binding) = binding {
            if binding.identity_sample.as_ref().is_some_and(|previous|
                identity_sample_changed(previous, &probe) || identity_candidate_changed(previous, &probe)) {
                append_identity_watch_log(&app, "endgame sample belongs to a different match; waiting for new identity");
                continue;
            }
        }
        let signature = endgame_delivery::result_signature(&probe);
        if signature.is_some() && signature == last_archived_result { continue; }
        let (_probe_hash, archive_path) = match archive_endgame_probe(&app, &lease_id, &exe_hash, &probe) {
            Ok(value) => value,
            Err(error) => {
                eprintln!("archive endgame probe failed: {error}");
                append_identity_watch_log(&app, format!("endgame archive failed: {error}"));
                report_identity_diagnostic(&app, "endgame_archive", "archive_failed", Some(&lease_id), None, None, Some(game_pid));
                continue;
            }
        };
        let archive: Value = match fs::read(&archive_path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()) {
            Some(value) => value,
            None => continue,
        };
        last_archived_result = signature;
        match submit_endgame_probe(&app, &lease_id, &exe_hash, &probe, Some(&archive)).await {
            Ok(response) if response.get("success").and_then(Value::as_bool).unwrap_or(false) => {
                if let Err(error) = mark_endgame_archive_received(&archive_path, &archive, &response) {
                    eprintln!("mark submitted endgame archive failed: {error}");
                }
                // 首次收件可能只是中途状态。保留监听，继续归档接下来发生变化的终局证据。
                if response["scored"] != true && probe["teamOutcomeResolved"] != true { continue; }
                SETTLED_GAME_PID.store(game_pid, Ordering::Release);
                close_live_match(&app, &lease_id).await;
                remove_pending_identity_binding(&app, &lease_id);

                let next_match_app = app.clone();
                let next_match_game_root = game_root.clone();
                tauri::async_runtime::spawn(wait_for_next_match_start(
                    next_match_app,
                    next_match_game_root,
                    game_pid,
                ));
                return;
            }
            Ok(_) => {
                report_identity_diagnostic(&app, "endgame_submit", "rejected", Some(&lease_id), None, None, Some(game_pid));
                continue;
            }
            Err(error) => {
                eprintln!("submit endgame probe failed: {error}");
                report_identity_diagnostic(&app, "endgame_submit", "request_failed", Some(&lease_id), None, None, Some(game_pid));
            }
        }
    }
}

async fn close_live_match(app: &AppHandle, lease_id: &str) {
    let session = match load_user(app) {
        Ok(Some(value)) => value,
        _ => return,
    };
    let config = match load_config(app) {
        Ok(value) => value,
        Err(_) => return,
    };
    let response = http_client()
        .post(format!("{}/api/live-match/close", config.user_server_url.trim_end_matches('/')))
        .header("Authorization", format!("Bearer {}", session.token))
        .json(&json!({ "leaseId": lease_id }))
        .metered()
        .await;
    if let Err(error) = response {
        eprintln!("close live match failed: {error}");
    }
}

fn presence_http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("EE2X-Yuanhang-Launcher/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(6))
            .build()
            .expect("presence http client")
    })
}

fn presence_wake() -> &'static tokio::sync::Notify {
    static WAKE: OnceLock<tokio::sync::Notify> = OnceLock::new();
    WAKE.get_or_init(tokio::sync::Notify::new)
}

pub(crate) fn wake_presence() {
    presence_wake().notify_one();
}

async fn report_launcher_presence(app: &AppHandle, launcher_status: &str) -> bool {
    let session = match load_user(app) {
        Ok(Some(value)) => value,
        _ => return true,
    };
    let config = match load_config(app) {
        Ok(value) => value,
        Err(_) => return false,
    };
    let response = presence_http_client()
        .post(format!("{}/api/user/heartbeat", config.user_server_url.trim_end_matches('/')))
        .json(&json!({
            "username": session.username,
            "token": session.token,
            "sessionId": session.session_id,
            "launcherStatus": launcher_status,
            "gameVersion": load_release_state(app).ok().map(|state| state.game.version),
            "gameEdition": config.edition,
            "launcherVersion": format!("v{}", env!("CARGO_PKG_VERSION")),
        }))
        .metered()
        .await;
    match response {
        Ok(value) if value.status().is_success() => true,
        Ok(value) if value.status().as_u16() == 401 || value.status().as_u16() == 409 => {
            let still_current = load_user(app)
                .ok()
                .flatten()
                .is_some_and(|current| current.token == session.token);
            if still_current && AUTH_READY.swap(false, Ordering::AcqRel) {
                let _ = app.emit(
                    "auth-session-invalid",
                    json!({
                        "username": session.username,
                        "message": "服务器登录状态已失效，请重新输入密码。"
                    }),
                );
            }
            true
        }
        Ok(value) => {
            eprintln!("launcher presence rejected: HTTP {}", value.status());
            false
        }
        Err(error) => {
            eprintln!("launcher presence request failed: {error}");
            false
        }
    }
}

fn presence_status(phase: &str) -> Option<&'static str> {
    presence::status_for_phase(phase)
}

async fn reconcile_launcher_presence(app: AppHandle) {
    let mut previous_evidence = String::new();
    let mut last_discovery = Instant::now() - Duration::from_secs(30);
    loop {
        let game_dir = load_config(&app)
            .map(|config| PathBuf::from(config.game_dir))
            .unwrap_or_default();
        let sample = tokio::task::spawn_blocking(move || presence::probe_game_presence(&game_dir))
            .await
            .unwrap_or(presence::PresenceSample {
                phase: "offline",
                status: "在线",
                process_id: None,
                screen_vtable: None,
                reason: "probe_join_fallback",
            });
        let evidence = sample.evidence_json();
        if evidence != previous_evidence {
            append_identity_watch_log(&app, format!("presence evidence: {evidence}"));
            previous_evidence = evidence;
        }
        let fresh_status = lobby::fresh_phase()
            .as_deref()
            .and_then(presence_status);
        // 刚从内存读到的画面最新，大厅采集结果可能是几秒前的，只在读不到时使用。
        let status = if sample.reason.starts_with("screen_class") || sample.process_id.is_none() { sample.status }
            else { fresh_status.unwrap_or(sample.status) };
        let reported = report_launcher_presence(&app, status).await;
        // 即便状态页暂未识别/超时，登录后仍能接管晚开的真实对局进程。
        if last_discovery.elapsed() >= Duration::from_secs(30) {
            last_discovery = Instant::now();
            if load_user(&app).ok().flatten().is_some() {
                if let Ok(config) = load_config(&app) {
                    match resource_budget::capture_process(Path::new(&config.game_dir)) {
                        Ok(Some((pid, parent))) => {
                            if !has_identity_binding_for(&app, Some((pid, parent))) {
                                tauri::async_runtime::spawn(discover_current_live_match(app.clone(), Some(pid)));
                            }
                        }
                        // 状态按全部 EE2X.exe 判断，发现只看设置的目录：两者不一致时对局卡片会静默缺失。
                        Ok(None) if sample.phase == "playing" => report_discovery_issue(&app,
                            "game_outside_configured_dir", sample.process_id, &config.game_dir),
                        Err(error) if sample.phase == "playing" => report_discovery_issue(&app,
                            "process_capture_failed", sample.process_id, &error.to_string()),
                        _ => {}
                    }
                }
            }
        }
        let delay = if reported {
            Duration::from_secs(5)
        } else {
            Duration::from_secs(2)
        };
        tokio::select! {
            _ = tokio::time::sleep(delay) => {}
            _ = presence_wake().notified() => {}
        }
    }
}

async fn live_upload_authorization(app: &AppHandle, lease_id: &str, round_id: &str, game_pid: u32) -> Result<(String, String, i64)> {
    let session = load_user(&app)?.ok_or_else(|| anyhow!("直播身份会话不可用"))?;
    let config = load_config(&app)?;
    let response = timeout(Duration::from_secs(5), http_client()
        .post(format!("{}/api/live-match/authorize", config.user_server_url.trim_end_matches('/')))
        .header("Authorization", format!("Bearer {}", session.token))
        .json(&json!({ "leaseId": lease_id, "roundId": round_id, "gamePid": game_pid })).metered()).await??;
    if !response.status().is_success() { return Err(anyhow!("直播授权 HTTP {}", response.status())); }
    let authorization: Value = response.json().await?;
    let ticket = authorization.get("ticket").and_then(Value::as_str).ok_or_else(|| anyhow!("直播授权缺少凭证"))?;
    let receiver_url = authorization.get("receiverUrl").and_then(Value::as_str).ok_or_else(|| anyhow!("直播接收地址缺失"))?;
    let expires_at = authorization.get("expiresAt").and_then(Value::as_str)
        .and_then(|value| chrono::DateTime::parse_from_rfc3339(value).ok())
        .ok_or_else(|| anyhow!("直播凭证期限无效"))?;
    Ok((ticket.to_owned(), receiver_url.to_owned(), expires_at.timestamp_millis()))
}

fn maybe_start_isolated_live_sidecar(app: AppHandle, game_root: String, lease_id: String,
    round_id: String, local_match_id: String, game_pid: u32) {
    if !load_config(&app).is_ok_and(|config| config.live_sandbox_auto_start) { return; }
    if round_id.len() != 64 || !round_id.bytes().all(|byte| byte.is_ascii_hexdigit()) { return; }
    let Some(executable) = resource_candidates(&app, "live/live_sidecar.exe").into_iter().find(|path| path.is_file()) else { return; };
    let Some(pwsh_path) = resource_candidates(&app, "live/pwsh/pwsh.exe").into_iter().find(|path| path.is_file()) else { return; };
    // 采集脚本随启动器更新。旧离线插件中的脚本要求 PowerShell 7.5，但随包运行时为 7.4。
    let Some(probe_script) = resource_candidates(&app, "resources/live/Read-LiveTelemetry.ps1")
        .into_iter().find(|path| path.is_file()) else {
        append_identity_watch_log(&app, "沙盘直播探针缺失，请修复启动器");
        return;
    };
    static SIDECARS: OnceLock<Mutex<HashMap<String, (bool, Instant)>>> = OnceLock::new();
    let key = format!("{lease_id}:{round_id}");
    let registry = SIDECARS.get_or_init(|| Mutex::new(HashMap::new()));
    {
        let Ok(mut slots) = registry.lock() else { return; };
        if slots.get(&key).is_some_and(|(running, last)| *running || last.elapsed() < Duration::from_secs(30)) { return; }
        slots.insert(key.clone(), (true, Instant::now()));
    }
    tauri::async_runtime::spawn(async move {
        let result: Result<()> = async {
            let (ticket, receiver_url, mut expires_at_ms) =
                live_upload_authorization(&app, &lease_id, &round_id, game_pid).await?;
            let spool = app_data_dir(&app)?.join("runtime/live-outbox");
            let payload = json!({ "roundId": round_id, "localMatchId": local_match_id,
                "ticket": ticket, "receiverUrl": receiver_url,
                "gameRoot": game_root, "gamePid": game_pid, "pwshPath": pwsh_path,
                "probeScript": probe_script,
                "spoolDirectory": spool, "expiresAtMs": expires_at_ms });
            let mut command = tokio::process::Command::new(executable);
            command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
            #[cfg(windows)] command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
            command.kill_on_drop(true);
            let mut child = command.spawn()?;
            if let Some(pipe) = child.stdout.take() { tokio::spawn(traffic::watch_live(pipe)); }
            use tokio::io::AsyncWriteExt;
            let mut stdin = child.stdin.take().ok_or_else(|| anyhow!("直播采集管道未创建"))?;
            stdin.write_all(format!("{payload}\n").as_bytes()).await?;
            append_identity_watch_log(&app, format!("isolated live sidecar started pid={game_pid} round={round_id}"));
            let status = loop {
                tokio::select! {
                    result = child.wait() => break result?,
                    _ = tokio::time::sleep(Duration::from_secs(5)) => {
                        if !pending_identity_binding_is_active(&app, &lease_id)
                            || load_user(&app).ok().flatten().is_none()
                            || !load_config(&app).is_ok_and(|config| config.live_sandbox_auto_start) {
                            let _ = child.kill().await;
                            return Ok(());
                        }
                        if Utc::now().timestamp_millis() >= expires_at_ms - 60_000 {
                            match live_upload_authorization(&app, &lease_id, &round_id, game_pid).await {
                                Ok((next_ticket, next_url, expires)) if next_url == receiver_url => {
                                    let update = json!({"ticket":next_ticket,"expiresAtMs":expires});
                                    stdin.write_all(format!("{update}\n").as_bytes()).await?;
                                    expires_at_ms = expires;
                                    append_identity_watch_log(&app, format!("live upload renewed pid={game_pid} round={round_id}"));
                                }
                                _ => append_identity_watch_log(&app, format!("live upload renewal pending round={round_id}")),
                            }
                        }
                    }
                }
            };
            if !status.success() { return Err(anyhow!("直播侧车退出 {status}")); }
            Ok(())
        }.await;
        if let Err(error) = result { append_identity_watch_log(&app, format!("isolated live sidecar: {error}")); }
        if let Some(registry) = SIDECARS.get() {
            if let Ok(mut slots) = registry.lock() { slots.insert(key, (false, Instant::now())); }
        }
    });
}

fn roster_probe_failure(stderr: &[u8]) -> &'static str {
    let error = String::from_utf8_lossy(stderr);
    if error.contains("bound game process") || error.contains("executable identity is ambiguous") {
        "runtime_missing_or_ambiguous"
    } else if error.contains("OpenProcess") {
        "runtime_open_failed"
    } else if error.contains("Game is not in an active") || error.contains("Game screen changed") {
        "screen_transition"
    } else if error.contains("Candidate") || error.contains("Local player") || error.contains("Local controller") {
        "local_slot_unavailable"
    } else {
        "roster_probe_failed"
    }
}

#[cfg(test)]
mod roster_probe_reason_tests {
    use super::roster_probe_failure;

    #[test]
    fn distinguishes_process_selection_from_slot_and_screen_errors() {
        assert_eq!(roster_probe_failure(b"Expected the bound game process with a validated game layout"), "runtime_missing_or_ambiguous");
        assert_eq!(roster_probe_failure(b"OpenProcess failed: 5"), "runtime_open_failed");
        assert_eq!(roster_probe_failure(b"Candidate changed during capture"), "local_slot_unavailable");
        assert_eq!(roster_probe_failure(b"Game screen changed during local identity read"), "screen_transition");
        assert_eq!(roster_probe_failure(b"unrecognized failure"), "roster_probe_failed");
    }
}

async fn watch_live_match(
    app: AppHandle,
    game_root: String,
    lease_id: String,
    initial_sequence: i64,
    game_pid: u32,
) {
    // Presence must use the small, validated roster probe. Full sandbox evidence has
    // stricter safety gates and must not hide an otherwise valid in-progress match.
    let script = match resource_candidates(&app, "presence/Read-CurrentMatch.ps1").into_iter().find(|path| path.exists()) {
        Some(path) => path, None => return,
    };
    let mut sequence = initial_sequence;
    let mut last_probe_failure = None;
    let mut confirmed_player: Option<(Value, Value, Value)> = None;
    let mut logged_name_conflict = false;
    let mut last_full_signature: Option<String> = None;
    let mut last_room_fingerprint: Option<String> = None;
    let mut previous_live_result = None;
    let mut archived_live_result = None;

    loop {
        tokio::time::sleep(Duration::from_secs(5)).await;
        if !pending_identity_binding_is_active(&app, &lease_id) {
            return;
        }
        if !resource_budget::bound_game_running(Path::new(&game_root), game_pid) {
            remove_pending_identity_binding(&app, &lease_id);
            if confirmed_player.is_none() {
                report_identity_diagnostic(&app, "live_discovery", "launch_process_ended_before_slot",
                    Some(&lease_id), None, None, Some(game_pid));
                schedule_live_match_discovery(app.clone(), Some(game_pid));
            }
            close_live_match(&app, &lease_id).await;
            return;
        }
        let mut command = tokio::process::Command::new("powershell.exe");
        command.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&script).arg("-GameRoot").arg(&game_root).arg("-LiveSample")
            .arg("-GamePid").arg(game_pid.to_string());
        #[cfg(windows)] command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
        command.kill_on_drop(true);
        let sample = match timeout(Duration::from_secs(20), command.output()).await {
            Err(_) => Err("roster_probe_timeout"),
            Ok(Err(_)) => Err("roster_probe_spawn_failed"),
            Ok(Ok(output)) if !output.status.success() => Err(roster_probe_failure(&output.stderr)),
            Ok(Ok(output)) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                stdout.find('{').and_then(|start| serde_json::from_str::<Value>(&stdout[start..]).ok())
                    .ok_or("roster_probe_invalid_json")
            }
        };
        let sample = match sample {
            Ok(value) => value,
            Err(reason) => {
                if last_probe_failure != Some(reason) {
                    report_identity_diagnostic(&app, "live_roster_read", reason, Some(&lease_id), None, None, Some(game_pid));
                    append_identity_watch_log(&app, format!("本局身份读取暂未完成：{reason} pid={game_pid}"));
                    last_probe_failure = Some(reason);
                }
                continue;
            }
        };
        if !pending_identity_binding_is_active(&app, &lease_id) { return; }
        if sample.get("phase").and_then(Value::as_str) == Some("between_matches") {
            let was_playing = confirmed_player.is_some() || pending_identity_path(&app, &lease_id)
                .and_then(|path| read_json::<PendingIdentityBinding>(&path))
                .map(|binding| binding.identity_sample.is_some()).unwrap_or(false);
            if was_playing {
                retire_live_identity(&app, &lease_id, game_pid).await;
                return;
            }
        }
        if !matches!(
            sample.get("phase").and_then(Value::as_str),
            Some("playing") | Some("playing_candidate") | Some("local_identity")
        ) {

            continue;
        }

        let players = sample.get("players").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().filter_map(|player| {
            Some(json!({ "slot": player.get("playerId")?.as_i64()?, "name": player.get("name")?.as_str()?,
                "teamId": player.get("teamCandidate")?.to_string().trim_matches('"'),
                "isComputer": player.get("isComputer").and_then(Value::as_bool).unwrap_or(false),
                "aiDifficulty": player.get("aiDifficulty").cloned().unwrap_or(Value::Null),
                "isObserver": player.get("isObserver").and_then(Value::as_bool).unwrap_or(false) }))
        }).collect::<Vec<_>>();
        let game_seconds = sample.get("durationSeconds").and_then(Value::as_f64).unwrap_or(-1.0);
        let identity_only = sample["phase"] == "local_identity";
        if !identity_only && (players.is_empty() || game_seconds < 0.0) { continue; }
        if last_probe_failure.take().is_some() {
            report_identity_diagnostic(&app, "live_roster_read", "sample_recovered", Some(&lease_id),
                sample["localGameName"].as_str(), sample["localSlot"].as_i64(), Some(game_pid));
        }
        let Ok(mut binding) = pending_identity_path(&app, &lease_id)
            .and_then(|path| read_json::<PendingIdentityBinding>(&path)) else { return; };
        let legacy_roster = binding.identity_sample.is_none()
            && match_roster_path(&app, &lease_id).map(|path| path.exists()).unwrap_or(false);
        if !identity_only && (legacy_roster || binding.identity_sample.as_ref().is_some_and(|previous| identity_sample_changed(previous, &sample))) {
            retire_live_identity(&app, &lease_id, game_pid).await;
            return;
        }
        if binding.identity_sample.as_ref().is_some_and(|previous| identity_candidate_changed(previous, &sample)) {
            report_identity_diagnostic(&app, "live_identity_binding", "candidate_conflict", Some(&lease_id),
                sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
            continue;
        }
        let session = match load_user(&app) { Ok(Some(value)) => value, _ => return };
        let config = match load_config(&app) { Ok(value) => value, Err(_) => return };
        let player_key = (sample["processId"].clone(), sample["localSlot"].clone(), sample["localGameName"].clone());
        if confirmed_player.as_ref() != Some(&player_key) {
            let confirmation = http_client().post(format!("{}/api/identity/lease/{}/local-player",
                config.user_server_url.trim_end_matches('/'), lease_id))
                .header("Authorization", format!("Bearer {}", session.token))
                .json(&json!({ "gameName": sample.get("localGameName"), "localSlot": sample.get("localSlot"),
                    "gamePid": sample.get("processId"), "gameExeHash": sample.get("executableHash"),
                    "players": &players, "startTicket": lobby::room_evidence(&sample["processId"])["startTicket"],
                    "validation": sample.get("localIdentityValidation") })).metered().await;
            match confirmation {
                Ok(response) if response.status().is_success() => { confirmed_player = Some(player_key); }
                Ok(response) if matches!(response.status().as_u16(), 403 | 404 | 409) => {
                    if response.status().as_u16() == 409 && response.json::<Value>().await
                        .is_ok_and(|body| body["code"] == "GAME_NAME_ACCOUNT_CONFLICT") {
                        if !logged_name_conflict {
                            append_identity_watch_log(&app, format!("live identity GAME_NAME_ACCOUNT_CONFLICT pid={game_pid}"));
                            logged_name_conflict = true;
                        }
                        // 等下一次完整开局采样和同房来源，继续使用本次租约。
                        continue;
                    }
                    report_identity_diagnostic(&app, "live_identity_confirm", "lease_rejected", Some(&lease_id),
                        sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
                    retire_live_identity(&app, &lease_id, game_pid).await;
                    return;
                }
                Ok(response) => {
                    append_identity_watch_log(&app, format!("live identity confirmation HTTP {}", response.status()));
                    report_identity_diagnostic(&app, "live_identity_confirm", "http_error", Some(&lease_id),
                        sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
                    continue;
                }
                Err(error) => {
                    append_identity_watch_log(&app, format!("live identity confirmation failed: {error}"));
                    report_identity_diagnostic(&app, "live_identity_confirm", "network_error", Some(&lease_id),
                        sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
                    continue;
                }
            }
        }
        if !pending_identity_binding_is_active(&app, &lease_id) { return; }
        if identity_only { continue; }
        binding.owner_username = Some(session.username.clone());
        binding.identity_sample = Some(json!({
            "processId": sample.get("processId"), "processStartedAt": sample.get("processStartedAt"),
            "gameInstance": sample.get("gameInstance"), "localSlot": sample.get("localSlot"),
            "localGameName": sample.get("localGameName"), "executableHash": sample.get("executableHash"),
            "durationSeconds": game_seconds
        }));
        if let Err(error) = save_pending_identity_binding(&app, &binding) {
            append_identity_watch_log(&app, format!("persist live identity failed: {error}"));
            report_identity_diagnostic(&app, "live_identity_binding", "persist_failed", Some(&lease_id),
                sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
            continue;
        }
        if let Err(error) = save_initial_match_roster(&app, &lease_id, &players, &sample) {
            append_identity_watch_log(&app, format!("match roster snapshot failed: {error}"));
        }
        if sample["teamOutcomeResolved"] == true {
            let roster = load_initial_match_roster(&app, &lease_id).unwrap_or_default();
            let signature = endgame_delivery::live_terminal_signature(&sample, &roster);
            if signature.is_some() && signature == previous_live_result && signature != archived_live_result {
                match archive_endgame_probe(&app, &lease_id, &binding.exe_hash, &sample) {
                    Ok(_) => {
                        archived_live_result = signature.clone();
                        tauri::async_runtime::spawn(retry_archived_endgame_probes(app.clone()));
                    }
                    Err(error) => append_identity_watch_log(&app, format!("直播终局证据归档失败：{error}")),
                }
            }
            previous_live_result = signature;
        } else {
            previous_live_result = None;
        }
        let room_id = live_room_id(&app, &lease_id);
        let start_ticket = match_roster_path(&app, &lease_id).ok()
            .and_then(|p| read_json::<Value>(&p).ok())
            .and_then(|v| v.pointer("/matchEvidence/room/startTicket")?.as_str().map(str::to_owned));
        let full_signature = json!({
            "players": &players, "details": sample.get("details"), "roomId": &room_id,
            "localSlot": sample.get("localSlot"), "localGameName": sample.get("localGameName")
        }).to_string();
        let use_pulse = last_full_signature.as_ref() == Some(&full_signature)
            && last_room_fingerprint.is_some();
        sequence += 1;
        let response = if use_pulse {
            http_client().post(format!("{}/api/live-match/pulse", config.user_server_url.trim_end_matches('/')))
                .header("Authorization", format!("Bearer {}", session.token)).json(&json!({
                    "leaseId": lease_id, "roomFingerprint": last_room_fingerprint,
                    "sequence": sequence, "gameSeconds": game_seconds,
                    "localSlot": sample.get("localSlot"), "localGameName": sample.get("localGameName"),
                    "localGamePid": sample.get("processId")
                })).metered().await
        } else {
            http_client().post(format!("{}/api/live-match/heartbeat", config.user_server_url.trim_end_matches('/')))
                .header("Authorization", format!("Bearer {}", session.token)).json(&json!({
                "leaseId": lease_id, "sequence": sequence, "gameSeconds": game_seconds, "players": players,
                "details": sample.get("details"),
                "roomId": room_id, "startTicket": start_ticket,
                "identityProtocol": 2, "localSlot": sample.get("localSlot"), "localGameName": sample.get("localGameName"),
                "localGamePid": sample.get("processId"), "gameExeHash": sample.get("executableHash"),
                "localIdentityValidation": sample.get("localIdentityValidation") })).metered().await
        };
        match response {
            Ok(value) if value.status().is_success() => {
                if let Ok(body) = value.json::<Value>().await {
                    if !use_pulse {
                        if body.get("accepted").and_then(Value::as_bool) == Some(true) {
                            last_room_fingerprint = body.get("roomFingerprint").and_then(Value::as_str).map(str::to_owned);
                            last_full_signature = last_room_fingerprint.as_ref().map(|_| full_signature);
                        }
                    }
                    if let Some(round_id) = body.get("roundId").and_then(Value::as_str) {
                        if let (Some(started), Some(instance), Some(hash)) = (
                            sample.get("processStartedAt").and_then(Value::as_str),
                            sample.get("gameInstance").and_then(Value::as_str),
                            sample.get("executableHash").and_then(Value::as_str)) {
                            let local_match_id = format!("{:x}", Sha256::digest(format!("{started}|{instance}|{hash}").as_bytes()));
                            // The launcher PID can be a wrapper that starts the actual game process.
                            // The identity lease is confirmed with the PID observed in this sample.
                            if let Some(live_pid) = sample.get("processId").and_then(Value::as_u64)
                                .and_then(|pid| u32::try_from(pid).ok()) {
                                maybe_start_isolated_live_sidecar(app.clone(), game_root.clone(), lease_id.clone(),
                                    round_id.to_owned(), local_match_id, live_pid);
                            }
                        }
                    }
                }
            }
            Ok(value) if matches!(value.status().as_u16(), 403 | 409) => {
                report_identity_diagnostic(&app, "live_heartbeat", "lease_rejected", Some(&lease_id),
                    sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
                retire_live_identity(&app, &lease_id, game_pid).await;
                return;
            }
            Ok(value) => {
                eprintln!("live match heartbeat rejected: HTTP {}", value.status());
                report_identity_diagnostic(&app, "live_heartbeat", "http_error", Some(&lease_id),
                    sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
            }
            Err(error) => {
                eprintln!("live match heartbeat request failed: {error}");
                report_identity_diagnostic(&app, "live_heartbeat", "network_error", Some(&lease_id),
                    sample.get("localGameName").and_then(Value::as_str), sample.get("localSlot").and_then(Value::as_i64), Some(game_pid));
            }
        }
    }
}

fn has_running_identity_binding(app: &AppHandle) -> bool {
    has_identity_binding_for(app, None)
}

fn has_identity_binding_for(app: &AppHandle, process: Option<(u32, u32)>) -> bool {
    let Ok(Some(user)) = load_user(app) else { return false };
    let Ok(directory) = app_data_dir(app).map(|path| path.join(PENDING_IDENTITY_DIR)) else { return false };
    WalkDir::new(directory).max_depth(1).into_iter().filter_map(Result::ok).any(|entry| {
        if !entry.file_type().is_file() || entry.path().extension().and_then(|v| v.to_str()) != Some("json") {
            return false;
        }
        let Ok(binding) = read_json::<PendingIdentityBinding>(entry.path()) else { return false };
        if binding.owner_username.as_ref().is_some_and(|owner| owner != &user.username) { return false; }
        match process {
            Some((pid, parent)) => binding.applies_to_process(pid, parent),
            None => resource_budget::bound_game_running(Path::new(&binding.game_root), binding.game_pid),
        }
    })
}

fn schedule_live_match_discovery(app: AppHandle, expected_game_pid: Option<u32>) {
    let discovery: std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>> = Box::pin(async move {
        for _ in 0..60 {
            if has_running_identity_binding(&app) || load_user(&app).ok().flatten().is_none() { return; }
            discover_current_live_match(app.clone(), expected_game_pid).await;
            if has_running_identity_binding(&app) { return; }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
    tauri::async_runtime::spawn(discovery);
}

fn executable_belongs_to_game_root(root: &Path, executable: &Path) -> bool {
    let (Ok(root), Ok(executable)) = (root.canonicalize(), executable.canonicalize()) else { return false };
    let prefix = format!("{}\\", root.to_string_lossy().trim_end_matches('\\').to_lowercase());
    executable.to_string_lossy().to_lowercase().starts_with(&prefix)
}

async fn discover_current_live_match(app: AppHandle, expected_game_pid: Option<u32>) {
    // 启动恢复、登录与presence可能同时触发，整个发现/绑定过程只能有一个执行者。
    static DISCOVERY: AsyncMutex<()> = AsyncMutex::const_new(());
    let Ok(_guard) = DISCOVERY.try_lock() else { return; };
    if load_user(&app).ok().flatten().is_none() || (expected_game_pid.is_none() && has_running_identity_binding(&app)) {
        return;
    }
    let config = match load_config(&app) {
        Ok(config) => config,
        Err(error) => {
            report_discovery_issue(&app, "config_load_failed", expected_game_pid, &error.to_string());
            return;
        }
    };
    if !validate_game_dir(&config.game_dir).valid {
        report_discovery_issue(&app, "invalid_game_dir", expected_game_pid, &config.game_dir);
        return;
    }
    let script = match resource_candidates(&app, "endgame/Read-CompatibleLocalCandidate.ps1")
        .into_iter()
        .find(|candidate| candidate.exists())
    {
        Some(path) => path,
        None => {
            report_discovery_issue(&app, "candidate_script_missing", expected_game_pid, "Read-CompatibleLocalCandidate.ps1");
            return;
        }
    };
    let mut command = tokio::process::Command::new("powershell.exe");
    command
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&script)
        .arg("-GameRoot")
        .arg(&config.game_dir);
    if let Some(game_pid) = expected_game_pid {
        command.arg("-GamePid").arg(game_pid.to_string());
    }
    #[cfg(windows)] command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
    command.kill_on_drop(true);
    let output = match timeout(Duration::from_secs(20), command.output()).await {
        Ok(Ok(output)) if output.status.success() => output,
        Ok(Ok(output)) => {
            let stderr = String::from_utf8_lossy(&output.stderr).replace(['\r', '\n'], " ");
            match candidate_failure_reason(&stderr) {
                Some(reason) => report_discovery_issue(&app, reason, expected_game_pid, stderr.trim()),
                None => append_identity_watch_log(&app, format!("live-match discovery skipped: {}", stderr.trim())),
            }
            return;
        }
        Ok(Err(error)) => {
            report_discovery_issue(&app, "candidate_command_failed", expected_game_pid, &error.to_string());
            return;
        }
        Err(_) => {
            report_discovery_issue(&app, "candidate_timeout", expected_game_pid, "20s");
            return;
        }
    };
    let stdout = String::from_utf8_lossy(&output.stdout);
    let Some(json_start) = stdout.find('{') else {
        report_discovery_issue(&app, "candidate_output_empty", expected_game_pid, "");
        return;
    };
    let candidate: Value = match serde_json::from_str(&stdout[json_start..]) {
        Ok(candidate) => candidate,
        Err(error) => {
            report_discovery_issue(&app, "candidate_json_invalid", expected_game_pid, &error.to_string());
            return;
        }
    };
    let Some(game_pid) = candidate.get("processId").and_then(Value::as_u64).and_then(|pid| u32::try_from(pid).ok()) else {
        report_discovery_issue(&app, "candidate_missing_pid", expected_game_pid, "");
        return;
    };
    let screen = candidate.get("screenVtable").and_then(Value::as_str);
    if is_settled_result_screen(SETTLED_GAME_PID.load(Ordering::Acquire), game_pid, screen) { return; }
    let Some(executable_path) = candidate.get("executablePath").and_then(Value::as_str).map(PathBuf::from) else { return; };
    let root = Path::new(&config.game_dir);
    if !executable_path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.eq_ignore_ascii_case("EE2X.exe"))
        || !executable_belongs_to_game_root(root, &executable_path) {
        report_discovery_issue(&app, "executable_outside_game_dir", Some(game_pid), &executable_path.to_string_lossy());
        return;
    }
    // 仅绑定本次探针验证的运行件；在两个真实对局进程并存时继续等待明确归属。
    let (actual, parent) = match resource_budget::capture_process(root) {
        Ok(Some(found)) => found,
        Ok(None) => {
            report_discovery_issue(&app, "process_capture_missing", Some(game_pid), &config.game_dir);
            return;
        }
        Err(error) => {
            report_discovery_issue(&app, "process_capture_failed", Some(game_pid), &error.to_string());
            return;
        }
    };
    if actual != game_pid {
        report_discovery_issue(&app, "process_capture_mismatch", Some(game_pid), &format!("captured={actual}"));
        return;
    }
    if has_identity_binding_for(&app, Some((actual, parent))) { return; }
    let lease = match create_game_identity_lease_inner(&app, game_pid, &executable_path).await {
        Ok(lease) => lease,
        Err(error) => {
            append_identity_watch_log(&app, format!("live-match discovery lease failed: {error}"));
            report_identity_diagnostic(&app, "live_discovery", "lease_failed", None, None, None, Some(game_pid));
            return;
        }
    };
    let exe_hash = match sha256_file(&executable_path) {
        Ok(hash) => hash,
        Err(error) => {
            report_discovery_issue(&app, "exe_hash_failed", Some(game_pid), &error.to_string());
            return;
        }
    };
    if let Err(error) = save_pending_identity_binding(&app, &PendingIdentityBinding {
        lease_id: lease.lease_id.clone(),
        game_root: config.game_dir.clone(),
        game_pid,
        exe_hash: exe_hash.clone(),
        created_at: Utc::now().to_rfc3339(),
        owner_username: load_user(&app).ok().flatten().map(|user| user.username),
        identity_sample: None,
    }) {
        report_discovery_issue(&app, "binding_persist_failed", Some(game_pid), &error.to_string());
        return;
    }
    append_identity_watch_log(&app, format!("live-match discovery attached pid={game_pid} lease={}", lease.lease_id));
    tauri::async_runtime::spawn(watch_endgame_probe(app.clone(), config.game_dir.clone(), lease.lease_id.clone(), exe_hash, game_pid));
    tauri::async_runtime::spawn(watch_live_match(app, config.game_dir, lease.lease_id, 0, game_pid));
}

async fn resume_pending_identity_bindings(app: AppHandle) {
    let directory = match app_data_dir(&app) {
        Ok(path) => path.join(PENDING_IDENTITY_DIR),
        Err(error) => {
            eprintln!("locate pending identity bindings failed: {error}");
            return;
        }
    };
    if !directory.exists() { return; }
    for entry in WalkDir::new(directory).max_depth(1).into_iter().filter_map(Result::ok) {
        if !entry.file_type().is_file() || entry.path().extension().and_then(|value| value.to_str()) != Some("json") { continue; }
        let binding: PendingIdentityBinding = match read_json(entry.path()) {
            Ok(value) => value,
            Err(_) => continue,
        };
        if !pending_identity_binding_is_active(&app, &binding.lease_id) { continue; }
        if !resource_budget::bound_game_running(Path::new(&binding.game_root), binding.game_pid) {
            remove_pending_identity_binding(&app, &binding.lease_id);
        } else {
            tauri::async_runtime::spawn(watch_endgame_probe(
                app.clone(), binding.game_root.clone(), binding.lease_id.clone(), binding.exe_hash.clone(), binding.game_pid,
            ));
            tauri::async_runtime::spawn(watch_live_match(
                app.clone(), binding.game_root, binding.lease_id, Utc::now().timestamp_millis(), binding.game_pid,
            ));
        }
    }
}

#[tauri::command]
async fn start_game(
    app: AppHandle,
    segra_state: State<'_, SegraEngineState>,
) -> Result<HashMap<String, Value>, String> {
    let _operation = game_update_v2::GAME_OPERATION.try_lock().map_err(|_| "游戏正在启动或更新，请稍后重试。")?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    if editions::bundled() { editions::check_active(&config).map_err(|e| e.to_string())?; }
    game_update_v2::ensure_recovered(&app, &config).await?;
    let status = validate_game_dir(&config.game_dir);
    if !status.valid {
        return Ok(HashMap::from([
            ("ok".into(), Value::Bool(false)),
            (
                "error".into(),
                Value::String("请先选择有效的 Empire Earth II 游戏根目录。".into()),
            ),
        ]));
    }
    // 升级首次启动可能仍在准备组件或等待防火墙授权，不能让游戏抢先进入大厅。
    if config.auto_connect && load_user(&app).map_err(|e| e.to_string())?.is_some() {
        ensure_network(app.clone()).await.map_err(|error| {
            format!("联机尚未就绪：{error} 请重试启动游戏，无需重开启动器。单机游戏可在设置中关闭自动联机。")
        })?;
    }
    if config.recording_auto_record {
        ensure_segra_engine_inner(&app, &segra_state, true)
            .await
            .map_err(|e| e.to_string())?;
    }
    let exe_path = PathBuf::from(status.game_exe_path);
    let cwd = exe_path
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "无法解析游戏目录".to_string())?;
    resource_budget::before_game_launch(&app);
    let game_pid = startup_screen::start_game(&exe_path, &cwd)
        .await
        .map_err(|e| e.to_string())?;
    let mut result = HashMap::from([
        ("ok".into(), Value::Bool(true)),
        ("gamePid".into(), Value::Number(game_pid.into())),
    ]);
    if load_user(&app).ok().flatten().is_some() {
        match create_game_identity_lease_inner(&app, game_pid, &exe_path).await {
            Ok(lease) => {
                result.insert("identityLeaseId".into(), Value::String(lease.lease_id.clone()));
                result.insert("identityLeaseExpiresAt".into(), Value::String(lease.expires_at));
                result.insert("identityStatus".into(), Value::String("pending".into()));
                let probe_exe_hash = sha256_file(&exe_path).map_err(|error| error.to_string())?;
                save_pending_identity_binding(&app, &PendingIdentityBinding {
                    lease_id: lease.lease_id.clone(),
                    game_root: config.game_dir.clone(),
                    game_pid,
                    exe_hash: probe_exe_hash.clone(),
                    created_at: Utc::now().to_rfc3339(),
                    owner_username: load_user(&app).ok().flatten().map(|user| user.username),
                    identity_sample: None,
                }).map_err(|error| {
                    append_identity_watch_log(&app, format!("game launch identity binding failed: {error}"));
                    report_identity_diagnostic(&app, "game_launch", "binding_persist_failed", Some(&lease.lease_id), None, None, Some(game_pid));
                    error.to_string()
                })?;
                let probe_app = app.clone();
                let probe_game_root = config.game_dir.clone();
                let probe_lease_id = lease.lease_id.clone();
                tauri::async_runtime::spawn(watch_endgame_probe(
                    probe_app,
                    probe_game_root,
                    probe_lease_id,
                    probe_exe_hash.clone(),
                    game_pid,
                ));
                tauri::async_runtime::spawn(watch_live_match(
                    app.clone(), config.game_dir.clone(), lease.lease_id, 0, game_pid,
                ));
            }
            Err(error) => {
                append_identity_watch_log(&app, format!("game launch identity lease failed: {error}"));
                report_identity_diagnostic(&app, "game_launch", "lease_failed", None, None, None, Some(game_pid));
                result.insert("identityStatus".into(), Value::String("unavailable".into()));
                result.insert("identityWarning".into(), Value::String(error));
            }
        }
    }
    if config.recording_auto_record {
        tauri::async_runtime::spawn(trigger_recording_start_after_launch(app.clone()));
    }
    Ok(result)
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    exit_launcher(&app);
}

fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("EE2X-Yuanhang-Launcher/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("http client")
}

#[tauri::command]
async fn auth_startup(app: AppHandle, force_login: bool) -> StartupAuthResult {
    let _guard = STARTUP_LOGIN.lock().await;
    let expected_generation = AUTH_GENERATION.load(Ordering::Acquire);
    if AUTH_READY.load(Ordering::Acquire) {
        return StartupAuthResult {
            status: "authenticated", username: stored_username(&app), avatar: stored_avatar(&app),
            auto_login: read_auto_login_credential(&app).ok().flatten().is_some_and(|saved| saved.auto_login),
            message: "服务器已记录本次登录。".into(),
        };
    }
    let previous_username = stored_username(&app);
    let previous_avatar = stored_avatar(&app);
    match read_auto_login_credential(&app) {
        Ok(Some(saved)) => {
            let username = saved.username.clone();
            let auto_login = saved.auto_login;
            // 隔离演示可展示已记住账号的页面，不改变用户保存的自动登录偏好。
            let preview_remembered = std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_some()
                && std::env::var_os("EE2X_YH_PREVIEW_REMEMBERED_LOGIN").is_some();
            if (!auto_login || preview_remembered) && !force_login {
                return StartupAuthResult {
                    status: "remembered", username, avatar: previous_avatar, auto_login,
                    message: String::new(),
                };
            }
            let method = if auto_login { "auto" } else { "one_click" };
            match auth_login_inner(app.clone(), saved.username, saved.password, true, auto_login, method.to_string(), Some(expected_generation)).await {
                Ok(_) => StartupAuthResult {
                    status: "authenticated", username, avatar: previous_avatar, auto_login,
                    message: "已自动登录，服务器已记录本次启动。".into(),
                },
                Err(error) if error == AUTH_SUPERSEDED || AUTH_GENERATION.load(Ordering::Acquire) != expected_generation.wrapping_add(1) => StartupAuthResult {
                    status: if AUTH_READY.load(Ordering::Acquire) { "authenticated" } else { "login_required" },
                    username: stored_username(&app), avatar: stored_avatar(&app), auto_login: false,
                    message: "账号状态已更新，已忽略旧的自动恢复请求。".into(),
                },
                Err(error) => StartupAuthResult {
                    status: "remembered", username, avatar: previous_avatar, auto_login,
                    message: format!("登录未完成：{error}。可重试或改用账号密码。"),
                },
            }
        }
        Ok(None) => StartupAuthResult {
            status: "login_required", username: previous_username, avatar: previous_avatar, auto_login: false,
            message: "本次更新需要重新输入一次账号密码，以刷新服务器登录状态。".into(),
        },
        Err(error) => StartupAuthResult {
            status: "login_required", username: previous_username, avatar: previous_avatar, auto_login: false,
            message: format!("读取系统登录凭据失败：{error}。请使用密码登录。"),
        },
    }
}

async fn launcher_session_heartbeat_loop(app: AppHandle) {
    loop {
        if let Ok(Some(session)) = load_user(&app) {
            if !session.session_id.is_empty() {
                if let Ok(config) = load_config(&app) {
                    let response = presence_http_client()
                        .post(format!("{}/api/user/session/heartbeat", config.user_server_url.trim_end_matches('/')))
                        .timeout(Duration::from_secs(5))
                        .json(&json!({
                            "username": session.username,
                            "token": session.token,
                            "sessionId": session.session_id,
                        }))
                        .metered().await;
                    match response {
                        Ok(value) if value.status().as_u16() == 401 || value.status().as_u16() == 409 => {
                            let still_current = load_user(&app).ok().flatten()
                                .is_some_and(|current| current.token == session.token);
                            if still_current && AUTH_READY.swap(false, Ordering::AcqRel) {
                                let _ = app.emit("auth-session-invalid", json!({
                                    "username": session.username,
                                    "message": "服务器登录状态已失效，请重新输入密码。"
                                }));
                            }
                        }
                        Ok(value) if value.status().is_success() || value.status().as_u16() == 404 => {}
                        Ok(value) => eprintln!("launcher session heartbeat rejected: HTTP {}", value.status()),
                        Err(error) => eprintln!("launcher session heartbeat failed: {error}"),
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(20)).await;
    }
}

#[tauri::command]
async fn auth_set_auto_login(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let _guard = STARTUP_LOGIN.lock().await;
    let saved = read_auto_login_credential(&app).map_err(|error| error.to_string())?
        .ok_or_else(|| "未找到已记住的登录账号。".to_string())?;
    save_auto_login_credential(&app, &saved.username, &saved.password, enabled)
        .map_err(|error| format!("保存自动登录设置失败：{error}"))?;
    Ok(enabled)
}

#[tauri::command]
async fn auth_login(
    app: AppHandle,
    username: String,
    password: String,
    remember_password: bool,
    auto_login: bool,
    login_method: String,
) -> Result<UserSession, String> {
    auth_login_inner(app, username, password, remember_password, auto_login, login_method, None).await
}

fn claim_auth_generation(generation: &AtomicU64, expected: Option<u64>) -> bool {
    match expected {
        Some(expected) => generation.compare_exchange(expected, expected.wrapping_add(1), Ordering::AcqRel, Ordering::Acquire).is_ok(),
        None => { generation.fetch_add(1, Ordering::AcqRel); true }
    }
}

async fn auth_login_inner(
    app: AppHandle,
    username: String,
    password: String,
    remember_password: bool,
    auto_login: bool,
    login_method: String,
    expected_generation: Option<u64>,
) -> Result<UserSession, String> {
    let _auth_guard = AUTH_MUTATION.lock().await;
    if !claim_auth_generation(&AUTH_GENERATION, expected_generation) {
        return Err(AUTH_SUPERSEDED.into());
    }
    if load_user(&app).ok().flatten().is_some_and(|user| user.username != username) && has_running_identity_binding(&app) {
        return Err("实局进行中，请先结束对局再切换账号".into());
    }
    if username.trim().is_empty() || password.is_empty() {
        return Err("请输入账号和密码。".into());
    }
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!("{}/api/login", config.user_server_url.trim_end_matches('/'));
    let payload = json!({
        "username": username,
        "password": password,
        "deviceId": device_id(&app).map_err(|error| error.to_string())?,
        "loginMethod": login_method,
        "computer_name": std::env::var("COMPUTERNAME").unwrap_or_default()
    });
    let body: LoginResponse = send_json_request("登录请求", http_client().post(url).timeout(Duration::from_secs(10)).json(&payload))
        .await
        .map_err(|e| e.to_string())?;
    if !body.success {
        return Err(body.message.unwrap_or_else(|| "登录失败".into()));
    }
    let user = body
        .user
        .ok_or_else(|| "登录响应缺少用户信息".to_string())?;
    let token = body.token.ok_or_else(|| "登录响应缺少 token".to_string())?;
    let session = UserSession {
        user_id: user.id,
        username: user.username,
        avatar: user.avatar,
        token,
        session_id: body.session_id.unwrap_or_default(),
        login_time: Utc::now().to_rfc3339(),
    };
    if remember_password {
        save_auto_login_credential(&app, &session.username, &password, auto_login)
            .map_err(|error| format!("登录成功，但保存系统凭据失败：{error}"))?;
    } else {
        forget_auto_login_credential(&app).map_err(|error| format!("清除旧自动登录凭据失败：{error}"))?;
    }
    save_user(&app, &session).map_err(|e| e.to_string())?;
    AUTH_READY.store(true, Ordering::Release);
    wake_presence();
    schedule_auto_connect(&app, &config);
    tauri::async_runtime::spawn(retry_archived_endgame_probes(app.clone()));
    schedule_live_match_discovery(app.clone(), None);
    native_lobby_bridge::notify_auth(&app);
    Ok(session)
}

#[tauri::command]
async fn auth_register(
    app: AppHandle,
    username: String,
    password: String,
    avatar: String,
) -> Result<UserSession, String> {
    let _auth_guard = AUTH_MUTATION.lock().await;
    AUTH_GENERATION.fetch_add(1, Ordering::AcqRel);
    if load_user(&app).ok().flatten().is_some() && has_running_identity_binding(&app) {
        return Err("实局进行中，请先结束对局再注册其他账号".into());
    }
    forget_auto_login_credential(&app).map_err(|error| format!("清除旧自动登录凭据失败：{error}"))?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!(
        "{}/api/register",
        config.user_server_url.trim_end_matches('/')
    );
    let payload = json!({
        "username": username,
        "password": password,
        "avatar": avatar,
        "deviceId": device_id(&app).map_err(|error| error.to_string())?,
        "computer_name": std::env::var("COMPUTERNAME").unwrap_or_default()
    });
    let body: LoginResponse = send_json_request("注册请求", http_client().post(url).json(&payload))
        .await
        .map_err(|e| e.to_string())?;
    if !body.success {
        return Err(body.message.unwrap_or_else(|| "注册失败".into()));
    }
    let user = body
        .user
        .ok_or_else(|| "注册响应缺少用户信息".to_string())?;
    let token = body.token.ok_or_else(|| "注册响应缺少 token".to_string())?;
    let session = UserSession {
        user_id: user.id,
        username: user.username,
        avatar: if user.avatar.trim().is_empty() {
            avatar
        } else {
            user.avatar
        },
        token,
        session_id: body.session_id.unwrap_or_default(),
        login_time: Utc::now().to_rfc3339(),
    };
    save_user(&app, &session).map_err(|e| e.to_string())?;
    AUTH_READY.store(true, Ordering::Release);
    wake_presence();
    schedule_auto_connect(&app, &config);
    tauri::async_runtime::spawn(retry_archived_endgame_probes(app.clone()));
    schedule_live_match_discovery(app.clone(), None);
    native_lobby_bridge::notify_auth(&app);
    Ok(session)
}

#[tauri::command]
async fn auth_logout(app: AppHandle) -> Result<bool, String> {
    let _auth_guard = AUTH_MUTATION.lock().await;
    AUTH_GENERATION.fetch_add(1, Ordering::AcqRel);
    let credential_error = forget_auto_login_credential(&app).err();
    let mut logout_error = None;
    if let Ok(Some(session)) = load_user(&app) {
        // Stop this account's workers while its token is still available for closing
        // live streams. A later login must acquire a new identity, even for the same user.
        if let Ok(directory) = app_data_dir(&app).map(|path| path.join(PENDING_IDENTITY_DIR)) {
            let leases: Vec<String> = WalkDir::new(directory).max_depth(1).into_iter().filter_map(Result::ok)
                .filter(|entry| entry.file_type().is_file())
                .filter_map(|entry| read_json::<PendingIdentityBinding>(entry.path()).ok())
                .filter(|binding| binding.owner_username.as_deref().map_or(true, |owner| owner == session.username))
                .map(|binding| binding.lease_id).collect();
            for lease_id in leases {
                remove_pending_identity_binding(&app, &lease_id);
                close_live_match(&app, &lease_id).await;
            }
        }
        logout_error = report_logout(&app, &session).await.err();
    }
    clear_user(&app).map_err(|e| e.to_string())?;
    AUTH_READY.store(false, Ordering::Release);
    native_lobby_bridge::notify_auth(&app);
    if let Some(error) = credential_error {
        return Err(format!("当前会话已退出，但清除自动登录凭据失败：{error}"));
    }
    if let Some(error) = logout_error {
        return Err(format!("已退出本机，但服务器离线记录未确认：{error}"));
    }
    Ok(true)
}

async fn fetch_runtime_summary_for_session(
    config: &AppConfig,
    session: &UserSession,
) -> Result<RuntimeSummaryResponse, JsonRequestError> {
    let url = format!(
        "{}/api/user/runtime/summary",
        config.user_server_url.trim_end_matches('/')
    );
    send_json_request(
        "运行时统计",
        http_client()
            .get(url)
            .header("Authorization", format!("Bearer {}", session.token)),
    )
    .await
}

#[tauri::command]
async fn get_profile(app: AppHandle) -> Result<UserProfile, String> {
    let session = load_user(&app)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "当前未登录".to_string())?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let mut profile = fallback_user_profile(&session);
    let mut notices = Vec::new();
    let profile_url = reqwest::Url::parse_with_params(
        &format!(
            "{}/api/user/profile",
            config.user_server_url.trim_end_matches('/')
        ),
        [
            ("username", session.username.as_str()),
            ("token", session.token.as_str()),
        ],
    )
    .map_err(|e| e.to_string())?;
    match send_json_request::<ProfileResponse>("个人资料", http_client().get(profile_url)).await
    {
        Ok(body) if body.success => {
            if let Some(user) = body.user {
                merge_legacy_profile(&mut profile, user);
                profile.partial = false;
            } else {
                notices.push("个人资料暂未加载：资料响应缺少用户信息。".into());
            }
        }
        Ok(body) => {
            let message = body
                .message
                .unwrap_or_else(|| "资料接口未返回成功状态".into());
            if message_indicates_auth_invalid(&message) {
                return Err(format!("{AUTH_INVALID_PREFIX} {message}"));
            }
            notices.push(format!("个人资料暂未加载：{message}"));
        }
        Err(error) => {
            if error.is_auth_invalid() {
                return Err(error.to_string());
            }
            eprintln!("get_profile profile fallback: {error}");
            notices.push("个人资料暂不可用，请稍后重试。".into());
        }
    }

    if profile.total_runtime_seconds <= 0 {
        match fetch_runtime_summary_for_session(&config, &session).await {
            Ok(summary) if summary.success => {
                profile.total_runtime_seconds = summary.total_seconds;
            }
            Ok(summary) => {
                if let Some(message) = summary.message.filter(|message| !message.trim().is_empty())
                {
                    notices.push(format!("运行时统计不可用：{message}"));
                } else {
                    let _ = summary.total_starts;
                }
            }
            Err(error) => {
                if error.is_auth_invalid() {
                    return Err(error.to_string());
                }
                eprintln!("get_profile runtime summary fallback: {error}");
                notices.push("在线时长暂不可用。".into());
            }
        }
    }

    profile.partial = !notices.is_empty();
    profile.notice = notices.join(" ");
    Ok(profile)
}

#[tauri::command]
async fn update_avatar(app: AppHandle, avatar: String) -> Result<String, String> {
    let mut session = load_user(&app)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "当前未登录".to_string())?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!(
        "{}/api/user/avatar/update",
        config.user_server_url.trim_end_matches('/')
    );
    let body: Value = send_json_request(
        "更新头像",
        http_client().post(url).json(&json!({
            "username": session.username,
            "token": session.token,
            "avatar": avatar
        })),
    )
    .await
    .map_err(|e| e.to_string())?;
    if !body.get("success").and_then(Value::as_bool).unwrap_or(false) {
        return Err(body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("头像更新失败")
            .to_string());
    }
    let saved_avatar = body
        .get("avatar")
        .and_then(Value::as_str)
        .unwrap_or(&avatar)
        .to_string();
    session.avatar = saved_avatar.clone();
    save_user(&app, &session).map_err(|e| e.to_string())?;
    Ok(saved_avatar)
}

#[tauri::command]
async fn change_password(
    app: AppHandle,
    old_password: String,
    new_password: String,
) -> Result<String, String> {
    let session = load_user(&app)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "当前未登录".to_string())?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!(
        "{}/api/user/change-password",
        config.user_server_url.trim_end_matches('/')
    );
    let body: Value = send_json_request(
        "修改密码",
        http_client().post(url).json(&json!({
            "username": session.username,
            "token": session.token,
            "oldPassword": old_password,
            "newPassword": new_password
        })),
    )
    .await
    .map_err(|e| e.to_string())?;
    if !body.get("success").and_then(Value::as_bool).unwrap_or(false) {
        return Err(body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("密码修改失败")
            .to_string());
    }
    let credential_error = forget_auto_login_credential(&app).err();
    clear_user(&app).map_err(|e| e.to_string())?;
    AUTH_READY.store(false, Ordering::Release);
    if let Some(error) = credential_error {
        return Err(format!("密码已修改，但清除旧自动登录凭据失败：{error}"));
    }
    Ok(body
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("密码修改成功，请重新登录")
        .to_string())
}

#[tauri::command]
async fn fetch_online_players(app: AppHandle) -> Result<Vec<OnlinePlayer>, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!(
        "{}/api/user/online/list",
        config.user_server_url.trim_end_matches('/')
    );
    let players: Vec<Value> = send_json_request("在线玩家列表", http_client().get(url))
        .await
        .map_err(|e| e.to_string())?;
    let mut result = players
        .into_iter()
        .map(|item| OnlinePlayer {
            launcher_version: item["launcher_version"].as_str().map(str::to_owned),
            game_version: item["game_version"].as_str().map(str::to_owned),
            game_edition: item["game_edition"].as_str().map(str::to_owned),
            username: item
                .get("username")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            avatar: item
                .get("avatar")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            combat_power: item
                .get("combat_power")
                .and_then(Value::as_i64)
                .unwrap_or(0),
            rank_tier: item
                .get("rank_tier")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            wins: item.get("wins").and_then(Value::as_i64).unwrap_or(0),
            losses: item.get("losses").and_then(Value::as_i64).unwrap_or(0),
            last_login: item
                .get("last_login")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            last_seen: item
                .get("last_seen")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            total_runtime_seconds: item
                .get("total_runtime_seconds")
                .and_then(Value::as_i64)
                .unwrap_or(0),
            launcher_status: item.get("launcher_status").and_then(Value::as_str).unwrap_or("在线").to_string(),
        })
        .collect::<Vec<_>>();
    result.sort_by(|a, b| b.combat_power.cmp(&a.combat_power));
    Ok(result)
}

fn battle_report_base_url(config: &AppConfig) -> Result<String, String> {
    let url = config.user_server_url.trim().trim_end_matches('/');
    reqwest::Url::parse(url).map_err(|error| format!("解析战报服务地址失败: {error}"))?;
    Ok(url.into())
}

#[tauri::command]
async fn fetch_player_archive(app: AppHandle) -> Result<Value, String> {
    let session = load_user(&app)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "当前未登录".to_string())?;
    if session.user_id <= 0 {
        return Err("当前账号缺少有效玩家 ID，请重新登录。".to_string());
    }
    let config = load_config(&app).map_err(|error| error.to_string())?;
    let base_url = battle_report_base_url(&config)?;
    send_json_request(
        "玩家档案",
        http_client().get(format!("{base_url}/api/players/{}/profile", session.user_id)),
    )
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn fetch_battle_reports(app: AppHandle) -> Result<BattleReportPayload, String> {
    let config = load_config(&app).map_err(|error| error.to_string())?;
    let base_url = battle_report_base_url(&config)?;
    let fallback_base_url = config.user_server_url.trim_end_matches('/');
    let history_read = async {
        match report_read::get_json::<BattleReportHistoryResponse>(
            "历史战报", &format!("{base_url}/api/admin/history"),
        ).await {
            Ok(response) => Ok(response),
            Err(error) if base_url != fallback_base_url => {
                append_identity_watch_log(&app, format!("fetch battle history fallback: {error}"));
                report_read::get_json("历史战报", &format!("{fallback_base_url}/api/admin/history")).await
            }
            Err(error) => Err(error),
        }
    };
    let reports_url = format!("{base_url}/api/admin/reports");
    let live_url = format!("{fallback_base_url}/api/live-match/sessions");
    let (history, reports, live_sessions) = tokio::join!(
        history_read,
        report_read::get_json::<BattleReportReportsResponse>("战报播报", &reports_url),
        report_read::get_json::<LiveMatchSessionsResponse>("进行中战报", &live_url),
    );
    let history = history.map_err(|error| {
        append_identity_watch_log(&app, format!("fetch battle history failed: {error}"));
        error.to_string()
    })?;
    let reports = match reports {
        Ok(response) => response.reports,
        Err(error) => {
            eprintln!("fetch_battle_reports reports fallback: {error}");
            Vec::new()
        }
    };
    let live_sessions = match live_sessions {
        Ok(response) => response.sessions,
        Err(error) => { eprintln!("fetch live sessions fallback: {error}"); Vec::new() }
    };
    Ok(BattleReportPayload {
        matches: history.matches,
        tier_changes: history.tier_changes,
        reports,
        live_sessions,
    })
}

// 更新重试、首次向导和资料请求都可能提前结束前端启动流程。登录成功即独立准备联机。
fn schedule_auto_connect(app: &AppHandle, config: &AppConfig) {
    let request = NETWORK_REQUEST.fetch_add(1, Ordering::AcqRel) + 1;
    if !config.auto_connect || is_isolated_environment() { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for delay in [0, 2, 5] {
            if delay > 0 { tokio::time::sleep(Duration::from_secs(delay)).await; }
            let _network_guard = NETWORK_ENSURE.lock().await;
            let _auth_guard = AUTH_MUTATION.lock().await;
            if NETWORK_REQUEST.load(Ordering::Acquire) != request
                || !AUTH_READY.load(Ordering::Acquire) || EXIT_STARTED.load(Ordering::Acquire)
                || !load_config(&app).is_ok_and(|cfg| cfg.auto_connect) { return; }
            if connect_locked(&app).await.is_ok() { return; }
        }
    });
}

#[tauri::command]
async fn ensure_network(app: AppHandle) -> Result<NetworkSnapshot, String> {
    let _network_guard = NETWORK_ENSURE.lock().await;
    let _auth_guard = AUTH_MUTATION.lock().await;
    connect_locked(&app).await
}

async fn connect_locked(app: &AppHandle) -> Result<NetworkSnapshot, String> {
    if EXIT_STARTED.load(Ordering::Acquire) { return Err("启动器正在退出".into()); }
    let session = load_user(app)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "未登录，不能连接联机网络".to_string())?;
    let current = link_net::snapshot(app, session.user_id as i64);
    if current.connected {
        return Ok(current);
    }

    link_net::notice("正在准备联机");
    link_net::start(app, &session).await.map_err(|e| {
        let error = e.to_string();
        link_net::notice(&error);
        error
    })?;
    let ready = link_net::snapshot(app, session.user_id as i64);
    if !ready.connected { return Err("联机组件未能保持连接。".into()); }
    Ok(ready)
}

#[tauri::command]
async fn stop_network(app: AppHandle) -> Result<bool, String> {
    let _network_guard = NETWORK_ENSURE.lock().await;
    NETWORK_REQUEST.fetch_add(1, Ordering::AcqRel);
    stop_network_internal(&app).await.map_err(|error| error.to_string())?;
    Ok(true)
}

async fn stop_network_internal<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    link_net::stop(app).await;
    Ok(())
}

#[tauri::command]
async fn network_status(app: AppHandle) -> Result<NetworkSnapshot, String> {
    network_status_internal(&app)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn report_online(app: AppHandle, virtual_ip: String) -> Result<bool, String> {
    let session = load_user(&app)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "未登录".to_string())?;
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let url = format!(
        "{}/api/user/online/report",
        config.user_server_url.trim_end_matches('/')
    );
    http_client()
        .post(url)
        .json(&json!({
            "token": session.token,
            "virtual_ip": virtual_ip
        }))
        .metered()
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}

fn is_channel_without_release(error: &JsonRequestError) -> bool {
    error.kind == JsonRequestErrorKind::Http
        && error.detail.contains("HTTP 404")
        && error.detail.contains("尚无版本")
}

fn is_game_update_dataset(server: &str) -> bool {
    reqwest::Url::parse(server.trim())
        .map(|url| {
            let endpoint = url.path().trim_end_matches('/');
            endpoint.starts_with("/api/v1/datasets/") && endpoint.ends_with("/repo")
        })
        .unwrap_or(false)
}

fn valid_update_segment(value: &str) -> bool {
    !value.is_empty()
        && value != "."
        && value != ".."
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

fn game_update_file_url(config: &AppConfig, relative: &str) -> Result<String> {
    let server = config.update_server_http.trim().trim_end_matches('/');
    if !relative.split('/').all(valid_update_segment) {
        return Err(anyhow!("游戏更新资源路径无效：{relative}"));
    }
    if !is_game_update_dataset(server) {
        return Ok(format!("{server}/{relative}"));
    }
    let mut url = reqwest::Url::parse(server)?;
    url.set_query(None);
    url.query_pairs_mut().extend_pairs([
        ("Source", "SDK"),
        ("Revision", "master"),
        ("FilePath", relative),
        ("View", "False"),
    ]);
    Ok(url.to_string())
}

async fn fetch_game_update_index(
    config: &AppConfig,
) -> Result<(Option<LatestRelease>, Vec<HistoryRelease>)> {
    if !is_game_update_dataset(&config.update_server_http) {
        #[cfg(not(test))]
        return Err(anyhow!("游戏更新源必须为魔搭，未请求原服务器。"));
        #[cfg(test)]
        {
        let Some(latest) = fetch_latest(config).await? else {
            return Ok((None, Vec::new()));
        };
        return Ok((Some(latest), fetch_history(config).await?));
        }
    }
    let url = game_update_file_url(config, &format!("updates/{}/catalog.json", config.update_channel))?;
    let catalog: GameUpdateCatalog = read_json_response("获取魔搭游戏更新索引", http_client().get(url), true)
        .await
        .map_err(|error| anyhow!(error.to_string()))?;
    let mut versions = std::collections::HashSet::new();
    if catalog.schema_version != 1
        || catalog.channel != config.update_channel
        || catalog.history.last().map(|entry| entry.version.as_str()) != Some(catalog.latest.version.as_str())
        || catalog.history.iter().any(|entry| {
            !valid_update_segment(&entry.release_id)
                || !valid_update_segment(&entry.version)
                || !versions.insert(entry.version.as_str())
        })
        || catalog.history.windows(2).any(|pair| pair[0].published_at > pair[1].published_at)
    {
        return Err(anyhow!("魔搭游戏更新索引的频道或版本链不一致。"));
    }
    Ok((Some(catalog.latest), catalog.history))
}

#[cfg(test)]
async fn fetch_latest(config: &AppConfig) -> Result<Option<LatestRelease>> {
    match send_json_request(
        "获取最新版本",
        http_client().get(format!(
            "{}/api/update/v1/channels/{}/latest",
            config.update_server_http.trim_end_matches('/'),
            config.update_channel
        )),
    )
    .await
    {
        Ok(release) => Ok(Some(release)),
        Err(error) if is_channel_without_release(&error) => Ok(None),
        Err(error) => Err(anyhow!(error.to_string())),
    }
}

#[cfg(test)]
async fn fetch_history(config: &AppConfig) -> Result<Vec<HistoryRelease>> {
    let payload: HistoryPayload = send_json_request(
        "获取版本历史",
        http_client().get(format!(
            "{}/api/update/v1/channels/{}/history?limit=0",
            config.update_server_http.trim_end_matches('/'),
            config.update_channel
        )),
    )
    .await
    .map_err(|e| anyhow!(e.to_string()))?;
    Ok(payload.history)
}

async fn fetch_manifest(url: &str) -> Result<ReleaseManifest> {
    read_json_response("获取更新清单", http_client().get(url), is_game_update_dataset(url))
        .await
        .map_err(|e| anyhow!(e.to_string()))
}

fn planned_updates(
    edition: &str,
    history: &[HistoryRelease],
    current: &str,
    latest: &str,
    force: bool,
) -> Result<Vec<HistoryRelease>, String> {
    if editions::bundled() {
        let floor = editions::baseline(edition).map_err(|e| e.to_string())?;
        return editions::update_chain(history, current, latest, force, &floor).map_err(|e| e.to_string());
    }
    Ok(build_chain(history, current, latest, force))
}

fn build_chain(
    history: &[HistoryRelease],
    current_version: &str,
    latest_version: &str,
    force: bool,
) -> Vec<HistoryRelease> {
    let mut ordered = history.to_vec();
    ordered.sort_by(|a, b| a.published_at.cmp(&b.published_at));
    if force || current_version.is_empty() {
        return ordered;
    }
    if current_version == latest_version {
        return Vec::new();
    }
    let version_parts = |value: &str| -> Option<Vec<u64>> {
        let parts = value.split('.').map(str::parse).collect::<Result<Vec<u64>, _>>().ok()?;
        (parts.len() == 3).then_some(parts)
    };
    if matches!((version_parts(current_version), version_parts(latest_version)), (Some(current), Some(latest)) if current > latest) {
        return Vec::new();
    }
    let index = ordered
        .iter()
        .position(|item| item.version == current_version);
    match index {
        Some(idx) => ordered.into_iter().skip(idx + 1).collect(),
        None => ordered,
    }
}

async fn release_package_for_version(
    config: &AppConfig,
    release: &HistoryRelease,
    scope: &str,
) -> Result<(ReleasePackage, ReleaseManifest)> {
    let directory = format!("updates/{}/releases/{}/{scope}", config.update_channel, release.release_id);
    let manifest_url = game_update_file_url(config, &format!("{directory}/release-manifest.json"))?;
    let manifest = fetch_manifest(&manifest_url).await?;
    if !valid_update_segment(&manifest.package_file_name)
        || !manifest.package_file_name.ends_with(".zip")
        || manifest.package_sha256.len() != 64
        || !manifest.package_sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(anyhow!("游戏更新清单的 ZIP 文件名或 SHA-256 无效：{}", release.version));
    }
    let package_url = game_update_file_url(config, &format!("{directory}/{}", manifest.package_file_name))?;
    Ok((ReleasePackage {
        manifest_url,
        package_url,
        package_sha256: manifest.package_sha256.to_ascii_lowercase(),
    }, manifest))
}

fn emit_update<R: Runtime>(
    app: &AppHandle<R>,
    stage: &str,
    message: impl Into<String>,
    progress: f32,
    version: Option<String>,
) {
    let message = message.into();
    if stage != "下载" || !message.contains(" bytes)") {
        append_update_log(app, stage, &message, version.as_deref());
    }
    let _ = app.emit(
        "update-status",
        UpdateStatusEvent {
            stage: stage.into(),
            message,
            progress,
            version,
        },
    );
}

fn append_update_log<R: Runtime>(
    app: &AppHandle<R>,
    stage: &str,
    message: &str,
    version: Option<&str>,
) {
    let Ok(path) = update_log_path(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return;
        }
    }
    let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) else {
        return;
    };
    let version = version.unwrap_or("-");
    let _ = writeln!(
        file,
        "{}\t{}\t{}\t{}",
        Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
        stage.replace(['\r', '\n', '\t'], " "),
        version.replace(['\r', '\n', '\t'], " "),
        message.replace(['\r', '\n', '\t'], " ")
    );
}

async fn download_file<R: Runtime>(
    app: &AppHandle<R>,
    url: &str,
    target: &Path,
    stage: &str,
    version: &str,
    expected_sha256: &str,
) -> Result<()> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    if target.is_file() && sha256_file(target)? == expected_sha256 {
        emit_update(
            app,
            stage,
            format!("已复用校验通过的更新包 {version}"),
            100.0,
            Some(version.to_string()),
        );
        return Ok(());
    }
    if target.exists() {
        clear_restrictive_file_attributes(target)?;
        fs::remove_file(target)?;
    }

    let part_path = target.with_extension(format!(
        "{}.part",
        target.extension().and_then(|item| item.to_str()).unwrap_or("download")
    ));
    let mut last_error = None;
    for attempt in 1..=DOWNLOAD_MAX_ATTEMPTS {
        if part_path.is_file() && sha256_file(&part_path)? == expected_sha256 {
            atomic_replace_file(&part_path, target)?;
            return Ok(());
        }
        emit_update(
            app,
            stage,
            format!("下载 {version}，第 {attempt}/{DOWNLOAD_MAX_ATTEMPTS} 次尝试"),
            0.0,
            Some(version.to_string()),
        );
        match download_file_attempt(app, url, &part_path, stage, version).await {
            Ok(()) => {
                let actual_sha256 = sha256_file(&part_path)?;
                if actual_sha256 == expected_sha256 {
                    atomic_replace_file(&part_path, target)?;
                    return Ok(());
                }
                let _ = fs::remove_file(&part_path);
                last_error = Some(anyhow!(
                    "下载包 SHA256 不匹配: 期望 {expected_sha256}，实际 {actual_sha256}"
                ));
            }
            Err(error) => last_error = Some(error),
        }
        if attempt < DOWNLOAD_MAX_ATTEMPTS {
            tokio::time::sleep(Duration::from_millis(500 * attempt as u64)).await;
        }
    }
    Err(last_error.unwrap_or_else(|| anyhow!("下载失败，未获得具体错误")))
}

async fn download_file_attempt<R: Runtime>(
    app: &AppHandle<R>,
    url: &str,
    part_path: &Path,
    stage: &str,
    version: &str,
) -> Result<()> {
    let existing = part_path.metadata().map(|item| item.len()).unwrap_or(0);
    let mut request = http_client().get(url);
    if existing > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={existing}-"));
    }
    let response = request.metered().await?;
    if response.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = fs::remove_file(part_path);
        return Err(anyhow!("服务器拒绝续传位置 {existing}，已清空断点并准备重试"));
    }
    let response = response.error_for_status()?;
    let resumed = existing > 0 && response.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let downloaded_base = if resumed { existing } else { 0 };
    let total = response
        .content_length()
        .map(|length| length + downloaded_base)
        .unwrap_or(0);
    let mut stream = response.bytes_stream();
    let mut options = fs::OpenOptions::new();
    options.create(true).write(true);
    if resumed {
        options.append(true);
    } else {
        options.truncate(true);
    }
    let mut file = options.open(part_path)?;
    let mut downloaded = downloaded_base;
    while let Some(chunk) = stream.next().await {
        let bytes = chunk?;
        file.write_all(&bytes)?;
        downloaded += bytes.len() as u64;
        let pct = if total == 0 {
            0.0
        } else {
            (downloaded as f32 / total as f32) * 100.0
        };
        emit_update(
            app,
            stage,
            format!("正在下载 {version} ({downloaded}/{total} bytes)"),
            pct.clamp(0.0, 100.0),
            Some(version.to_string()),
        );
    }
    file.sync_all()?;
    Ok(())
}

fn sha256_file(path: &Path) -> Result<String> {
    let mut file = fs::File::open(path)?;
    let mut digest = Sha256::new();
    let mut buffer = [0u8; 8192];
    loop {
        let size = file.read(&mut buffer)?;
        if size == 0 {
            break;
        }
        digest.update(&buffer[..size]);
    }
    Ok(format!("{:x}", digest.finalize()))
}

fn extract_zip(archive_path: &Path, target_dir: &Path) -> Result<()> {
    if target_dir.exists() {
        fs::remove_dir_all(target_dir)?;
    }
    fs::create_dir_all(target_dir)?;
    let file = fs::File::open(archive_path)?;
    let mut archive = ZipArchive::new(file)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        let outpath = target_dir.join(entry.mangled_name());
        if entry.name().ends_with('/') {
            fs::create_dir_all(&outpath)?;
        } else {
            if let Some(parent) = outpath.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut outfile = fs::File::create(&outpath)?;
            std::io::copy(&mut entry, &mut outfile)?;
        }
    }
    Ok(())
}

fn apply_manifest_overlay(
    extracted_root: &Path,
    target_root: &Path,
    manifest: &ReleaseManifest,
    version: &str,
) -> Result<()> {
    for key in manifest.delete_list.iter().chain(manifest.files.iter().map(|f| &f.path)) {
        anyhow::ensure!(editions::safe_relative(key), "更新路径越界：{key}");
        let mut path = target_root.to_path_buf();
        for component in Path::new(key).components() {
            path.push(component);
            anyhow::ensure!(!path.is_symlink(), "更新路径包含链接目录：{key}");
        }
    }
    for item in &manifest.delete_list {
        let normalized = item.replace('\\', "/");
        let target = target_root.join(&normalized);
        if target.is_dir() {
            clear_restrictive_attributes_recursive(&target).map_err(|error| {
                anyhow!(
                    "版本 {version} 删除前清除属性失败；相对路径={normalized}；目标={}；系统错误={error}",
                    target.display()
                )
            })?;
            fs::remove_dir_all(&target).map_err(|error| {
                anyhow!(
                    "版本 {version} 删除目录失败；相对路径={normalized}；目标={}；系统错误={error}",
                    target.display()
                )
            })?;
        } else if target.exists() {
            clear_restrictive_file_attributes(&target).map_err(|error| {
                anyhow!(
                    "版本 {version} 删除前清除属性失败；相对路径={normalized}；目标={}；系统错误={error}",
                    target.display()
                )
            })?;
            fs::remove_file(&target).map_err(|error| {
                anyhow!(
                    "版本 {version} 删除文件失败；相对路径={normalized}；目标={}；系统错误={error}",
                    target.display()
                )
            })?;
        }
    }

    for file in &manifest.files {
        let relative = file.path.replace('\\', "/");
        let src = extracted_root.join(&relative);
        if !src.is_file() {
            return Err(anyhow!(
                "版本 {version} 更新包缺少文件；相对路径={relative}；源={}",
                src.display()
            ));
        }
        let actual_size = src.metadata().map_err(|error| {
            anyhow!(
                "版本 {version} 读取源文件失败；相对路径={relative}；源={}；系统错误={error}",
                src.display()
            )
        })?.len();
        if actual_size != file.size {
            return Err(anyhow!(
                "版本 {version} 更新包文件大小不匹配；相对路径={relative}；源={}；期望={}；实际={actual_size}",
                src.display(),
                file.size
            ));
        }
        let actual_sha256 = sha256_file(&src).map_err(|error| {
            anyhow!(
                "版本 {version} 计算源文件哈希失败；相对路径={relative}；源={}；系统错误={error}",
                src.display()
            )
        })?;
        if actual_sha256 != file.sha256 {
            return Err(anyhow!(
                "版本 {version} 更新包文件哈希不匹配；相对路径={relative}；源={}；期望={}；实际={actual_sha256}",
                src.display(),
                file.sha256
            ));
        }
        let dst = target_root.join(&relative);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).map_err(|error| {
                anyhow!(
                    "版本 {version} 创建目标目录失败；相对路径={relative}；目标={}；系统错误={error}",
                    dst.display()
                )
            })?;
        }
        let temp = unique_sibling_path(&dst, "overlay")?;
        let replace_result = (|| -> Result<()> {
            fs::copy(&src, &temp).map_err(|error| {
                anyhow!(
                    "版本 {version} 写入临时文件失败；相对路径={relative}；源={}；目标={}；临时文件={}；系统错误={error}",
                    src.display(),
                    dst.display(),
                    temp.display()
                )
            })?;
            fs::OpenOptions::new()
                .write(true)
                .open(&temp)
                .map_err(|error| {
                    anyhow!(
                        "版本 {version} 打开临时文件进行落盘同步失败；相对路径={relative}；临时文件={}；系统错误={error}",
                        temp.display()
                    )
                })?
                .sync_all()
                .map_err(|error| {
                    anyhow!(
                        "版本 {version} 同步临时文件失败；相对路径={relative}；临时文件={}；系统错误={error}",
                        temp.display()
                    )
                })?;
            let temp_sha256 = sha256_file(&temp)?;
            if temp_sha256 != file.sha256 {
                return Err(anyhow!(
                    "版本 {version} 临时文件校验失败；相对路径={relative}；源={}；目标={}；临时文件={}；期望={}；实际={temp_sha256}",
                    src.display(),
                    dst.display(),
                    temp.display(),
                    file.sha256
                ));
            }
            atomic_replace_file(&temp, &dst).map_err(|error| {
                anyhow!(
                    "版本 {version} 原子覆盖失败；相对路径={relative}；源={}；目标={}；系统错误={error}",
                    src.display(),
                    dst.display()
                )
            })
        })();
        if replace_result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        replace_result?;
    }
    Ok(())
}

#[tauri::command]
fn is_isolated_environment() -> bool {
    std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_some_and(|value| !value.is_empty())
}

#[tauri::command]
async fn import_game_update_source(app: AppHandle, path: String) -> Result<AppConfig, String> {
    if !is_isolated_environment() { return Err("自定义游戏更新源仅在隔离测试模式可用。".into()); }
    let _operation = game_update_v2::GAME_OPERATION.try_lock().map_err(|_| "游戏正在启动或更新，请稍后重试。")?;
    let mut config = load_config(&app).map_err(|e| e.to_string())?;
    game_update_v2::ensure_recovered(&app, &config).await?;
    config.game_update_v2 = Some(game_update_v2::import_source(Path::new(&path))?);
    save_config_file(&app, &config).map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_updates(app: AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    let result = check_updates_inner(app.clone(), force).await;
    if let Err(error) = &result {
        append_update_log(&app, "错误", &format!("检查更新失败：{error}"), None);
    }
    result
}

async fn check_updates_inner<R: Runtime>(
    app: AppHandle<R>,
    force: bool,
) -> Result<UpdateCheckResult, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    if editions::bundled() { editions::check_active(&config).map_err(|e| e.to_string())?; }
    if config.game_update_v2.is_some() { return game_update_v2::check(&app, &config).await; }
    let state = load_release_state(&app).map_err(|e| e.to_string())?;
    let game_path = validate_game_dir(&config.game_dir);

    let current_launcher = launcher_version_from_state(&state);
    let current_game = if state.game.version.is_empty() { editions::display_version(&config, &state) } else { state.game.version.clone() };
    let (latest, history) = fetch_game_update_index(&config).await.map_err(|e| e.to_string())?;
    let Some(latest) = latest else {
        return Ok(UpdateCheckResult {
            current_launcher_version: current_launcher,
            current_game_version: current_game.clone(),
            latest_version: current_game,
            chain_versions: Vec::new(),
            has_launcher_update: false,
            has_game_update: false,
            can_update: false,
            notes: vec!["服务器当前没有游戏更新包，已跳过更新检查。".into()],
        });
    };
    let game_chain = planned_updates(&config.edition, &history, &state.game.version, &latest.version, force)?;
    let chain_versions = game_chain.iter().map(|item| item.version.clone()).collect();
    Ok(UpdateCheckResult {
        current_launcher_version: current_launcher,
        current_game_version: current_game,
        latest_version: latest.version.clone(),
        chain_versions,
        has_launcher_update: false,
        has_game_update: !game_chain.is_empty(),
        can_update: game_path.valid && !game_chain.is_empty(),
        notes: if !game_path.valid {
            vec!["当前游戏路径无效，无法同步游戏文件版本。".into()]
        } else {
            Vec::new()
        },
    })
}

#[tauri::command]
async fn run_update(
    app: AppHandle,
    force: bool,
    state: State<'_, PendingRestartState>,
) -> Result<UpdateRunResult, String> {
    let result = run_update_inner(app.clone(), force, &state).await;
    if let Err(error) = &result {
        append_update_log(&app, "错误", &format!("执行更新失败：{error}"), None);
        emit_update(&app, "错误", error, 0.0, None);
    }
    result
}

async fn run_update_inner<R: Runtime>(
    app: AppHandle<R>,
    force: bool,
    _state: &PendingRestartState,
) -> Result<UpdateRunResult, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    if config.game_update_v2.is_some() { return game_update_v2::run(&app, &config).await; }
    let _operation = game_update_v2::GAME_OPERATION.try_lock().map_err(|_| "游戏正在启动或更新，请稍后重试。")?;
    // 获取锁后重新读取，避免与选版同时发生时把旧更新写入新的版本记录。
    let config = if editions::bundled() {
        let selected = load_config(&app).map_err(|e| e.to_string())?;
        editions::check_active(&selected).map_err(|e| e.to_string())?;
        if resource_budget::game_running_in(Path::new(&selected.game_dir)).map_err(|e| e.to_string())? {
            return Err("请先退出当前游戏再更新".into());
        }
        selected
    } else { config };
    let mut release_state = load_release_state(&app).map_err(|e| e.to_string())?;
    let (latest, history) = fetch_game_update_index(&config).await.map_err(|e| e.to_string())?;
    let Some(latest) = latest else {
        if let Ok(temp_root) = update_temp_dir(&app) {
            let _ = remove_update_artifact(&temp_root);
        }
        return Ok(UpdateRunResult {
            ok: true,
            target_version: release_state.game.version.clone(),
            applied_versions: Vec::new(),
            restart_required: false,
            launcher_stage_ready: false,
            message: "服务器当前没有游戏更新包，已跳过更新。".into(),
            notes: Vec::new(),
            release_notes: Vec::new(),
        });
    };
    let path_status = validate_game_dir(&config.game_dir);
    let game_root = if path_status.valid {
        Some(PathBuf::from(path_status.game_dir.clone()))
    } else {
        None
    };

    emit_update(
        &app,
        "检查",
        "正在获取游戏版本链...",
        3.0,
        Some(latest.version.clone()),
    );

    let game_chain = planned_updates(
        &config.edition,
        &history,
        &release_state.game.version,
        &latest.version,
        force,
    )?;

    let mut notes = Vec::new();
    let temp_root = update_temp_dir(&app).map_err(|e| e.to_string())?;
    if let Err(error) = reset_update_temp_dir(&temp_root) {
        let warning = format!("历史更新临时文件清理失败，将继续本次更新：{error}");
        append_update_log(&app, "清理", &warning, Some(&latest.version));
        notes.push(warning);
    }

    if game_chain.is_empty() {
        let _ = remove_update_artifact(&temp_root);
        return Ok(UpdateRunResult {
            ok: true,
            target_version: if editions::bundled() { release_state.game.version } else { latest.version },
            applied_versions: Vec::new(),
            restart_required: false,
            launcher_stage_ready: false,
            message: "游戏文件已经是最新版本。".into(),
            notes,
            release_notes: Vec::new(),
        });
    }

    let mut release_notes = Vec::new();
    let mut applied_versions = Vec::new();
    let mut downloaded_packages = Vec::new();

    for (index, release) in game_chain.iter().enumerate() {
        let progress_base = 8.0 + (index as f32 * (42.0 / game_chain.len() as f32));
        emit_update(
            &app,
            "版本链",
            format!("准备下载 {}", release.version),
            progress_base,
            Some(release.version.clone()),
        );

        if let Some(root) = game_root.as_ref() {
            let (game_package, manifest) = release_package_for_version(&config, release, "game")
                .await
                .map_err(|e| e.to_string())?;
            if editions::bundled() {
                let expected = if index > 0 {
                    &game_chain[index - 1].version
                } else if force && history.len() >= 2
                    && editions::patch_number(&release_state.game.version).ok() == editions::patch_number(&release.version).ok()
                {
                    &history[history.len() - 2].version
                } else {
                    &release_state.game.version
                };
                if manifest.version != release.version
                    || manifest.base_version.as_deref().is_some_and(|v| {
                        editions::patch_number(v).ok() != editions::patch_number(expected).ok()
                    })
                {
                    return Err(format!("更新清单与补丁链不符，已停止 {expected} → {}", release.version));
                }
            }
            let package_path = temp_root.join(format!("game-{}.zip", release.version));
            emit_update(
                &app,
                "下载",
                format!("正在下载游戏更新 {}", release.version),
                progress_base + 8.0,
                Some(release.version.clone()),
            );
            download_file(
                &app,
                &game_package.package_url,
                &package_path,
                "下载",
                &release.version,
                &game_package.package_sha256,
            )
            .await
            .map_err(|e| e.to_string())?;
            if sha256_file(&package_path).map_err(|e| e.to_string())?
                != game_package.package_sha256
            {
                return Err(format!("游戏更新包 {} 校验失败", release.version));
            }
            downloaded_packages.push((
                release.clone(),
                game_package,
                manifest,
                package_path,
                root.clone(),
            ));
        } else {
            notes.push(format!(
                "{} 的 game 包已跳过：当前游戏路径无效。",
                release.version
            ));
        }
    }

    for (index, (release, game_package, manifest, package_path, root)) in
        downloaded_packages.iter().enumerate()
    {
        let progress_base = 52.0 + (index as f32 * (42.0 / downloaded_packages.len() as f32));
        let extract_dir = temp_root.join(format!("game-{}", release.version));
        emit_update(
            &app,
            "应用",
            format!("正在应用游戏更新 {}", release.version),
            progress_base,
            Some(release.version.clone()),
        );
        extract_zip(package_path, &extract_dir).map_err(|e| e.to_string())?;
        if !editions::safe_relative(&manifest.root_dir_name) { return Err("更新根目录无效".into()); }
        let target_root = extract_dir.join(&manifest.root_dir_name);
        apply_manifest_overlay(&target_root, root, manifest, &release.version)
            .map_err(|e| e.to_string())?;
        release_state.game = ScopeState {
            version: release.version.clone(),
            package_sha256: game_package.package_sha256.clone(),
            manifest_url: game_package.manifest_url.clone(),
            package_url: game_package.package_url.clone(),
            published_at: release.published_at.clone(),
        };
        save_release_state(&app, &release_state).map_err(|error| {
            format!(
                "版本 {} 已完成文件应用，但原子保存 release-state.json 失败：{error}",
                release.version
            )
        })?;
        for artifact in [package_path.as_path(), extract_dir.as_path()] {
            if let Err(error) = remove_update_artifact(artifact) {
                let warning = format!(
                    "版本 {} 更新完成，但临时文件清理失败：{error}",
                    release.version
                );
                append_update_log(&app, "清理", &warning, Some(&release.version));
                notes.push(warning);
            }
        }
        applied_versions.push(release.version.clone());
        release_notes.push(UpdateReleaseNote {
            version: release.version.clone(),
            notes: release.notes.clone(),
            published_at: release.published_at.clone(),
        });
    }

    emit_update(
        &app,
        "完成",
        format!("游戏更新完成，目标版本 {}", latest.version),
        100.0,
        Some(latest.version.clone()),
    );

    if let Err(error) = remove_update_artifact(&temp_root) {
        let warning = format!("更新完成，但 staging 目录清理失败：{error}");
        append_update_log(&app, "清理", &warning, Some(&latest.version));
        notes.push(warning);
    }

    Ok(UpdateRunResult {
        ok: true,
        target_version: latest.version,
        applied_versions,
        restart_required: false,
        launcher_stage_ready: false,
        message: "本次仅同步游戏文件，已生效，无需重启启动器。".into(),
        notes,
        release_notes,
    })
}

#[tauri::command]
fn finalize_update_restart(
    app: AppHandle,
    state: State<'_, PendingRestartState>,
) -> Result<bool, String> {
    let pending = state
        .pending
        .lock()
        .map_err(|_| "pending restart state poisoned".to_string())?
        .take();

    if let Some(pending) = pending {
        let script = pending.script_path.to_string_lossy().to_string();
        let _ = spawn_hidden_process(
            Path::new("powershell.exe"),
            &["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &script],
            None,
        )
        .map_err(|e| e.to_string())?;
        app.exit(0);
        return Ok(true);
    }

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let cwd = exe
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "无法解析当前启动器目录".to_string())?;
    spawn_hidden_process(&exe, &[], Some(&cwd)).map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(true)
}

#[tauri::command]
fn restart_self(app: AppHandle) -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let cwd = exe
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "无法解析当前启动器目录".to_string())?;
    spawn_hidden_process(&exe, &[], Some(&cwd)).map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(true)
}

#[tauri::command]
fn open_rankings() -> Result<bool, String> {
    run_hidden_command("cmd.exe", &["/C", "start", "", RANKINGS_URL], None)
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn open_config_directory(app: AppHandle) -> Result<bool, String> {
    let dir = app_data_dir(&app).map_err(|e| e.to_string())?;
    run_hidden_command("explorer.exe", &[dir.to_string_lossy().as_ref()], None)
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod battle_report_tests {
    use super::*;

    #[test]
    fn battle_report_accepts_numeric_string_and_missing_player_ids() {
        let history: BattleReportHistoryResponse = serde_json::from_str(r#"{
          "matches":[{"id":1,"date":1,"duration":1,"teams":{"team1":[
            {"id":8,"name":"真人","avatar":"/avatars/a.png"},
            {"id":"computer-2","name":"电脑玩家01","avatar":""},
            {"name":"大水蟹","avatar":"/avatars/b.png"}
          ],"team2":[]}}]
        }"#).expect("历史战报应兼容旧数据参与者 ID");
        let players = &history.matches[0].teams.team1;
        assert_eq!(players.len(), 3);
        assert_eq!(players[0].id.as_i64(), Some(8));
        assert_eq!(players[1].id.as_str(), Some("computer-2"));
        assert!(players[2].id.is_null());
    }
}

#[cfg(any())]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{
        ffi::OsString,
        fs::File,
        io::Write,
        net::TcpListener,
        process::{Child, Command, Stdio},
        time::{SystemTime, UNIX_EPOCH},
    };
    use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
    use zip::write::FileOptions;

    const TEST_ROOT_DIR_NAME: &str = "Empire Earth II";

    struct TempDirGuard {
        path: PathBuf,
    }

    impl TempDirGuard {
        fn new(prefix: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let path = std::env::temp_dir().join(format!("{prefix}-{nanos}"));
            fs::create_dir_all(&path).expect("failed to create temp dir");
            Self { path }
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    struct EnvGuard {
        key: &'static str,
        previous: Option<OsString>,
    }

    impl EnvGuard {
        fn set(key: &'static str, value: &Path) -> Self {
            let previous = std::env::var_os(key);
            std::env::set_var(key, value);
            Self { key, previous }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            if let Some(value) = &self.previous {
                std::env::set_var(self.key, value);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }

    struct ChildGuard {
        child: Child,
    }

    impl ChildGuard {
        fn new(child: Child) -> Self {
            Self { child }
        }
    }

    impl Drop for ChildGuard {
        fn drop(&mut self) {
            if self.child.try_wait().ok().flatten().is_none() {
                let _ = self.child.kill();
                let _ = self.child.wait();
            }
        }
    }

    fn build_test_app() -> tauri::App<MockRuntime> {
        mock_builder()
            .manage(PendingRestartState::default())
            .manage(SegraEngineState::default())
        .manage(settlement_vision::VisionShortcutState::default())
        .manage(settlement_vision::CaptureFeedbackState::default())
            .build(mock_context(noop_assets()))
            .expect("failed to build mock app")
    }

    fn write_text(path: &Path, content: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("failed to create parent dir");
        }
        fs::write(path, content).expect("failed to write text");
    }

    fn sha256_bytes(bytes: &[u8]) -> String {
        let mut digest = Sha256::new();
        digest.update(bytes);
        format!("{:x}", digest.finalize())
    }

    fn write_release_package(
        scope_dir: &Path,
        root_dir_name: &str,
        package_name: &str,
        files: &[(&str, &str)],
    ) {
        fs::create_dir_all(scope_dir).expect("failed to create scope dir");
        let package_path = scope_dir.join(package_name);
        let file = File::create(&package_path).expect("failed to create package zip");
        let mut archive = zip::ZipWriter::new(file);
        let options = FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let manifest_files = files
            .iter()
            .map(|(relative, content)| {
                let bytes = content.as_bytes();
                archive
                    .start_file(format!("{root_dir_name}/{relative}"), options)
                    .expect("failed to start zip entry");
                archive.write_all(bytes).expect("failed to write zip entry");
                json!({
                    "path": relative,
                    "size": bytes.len(),
                    "sha256": sha256_bytes(bytes),
                })
            })
            .collect::<Vec<_>>();
        archive.finish().expect("failed to finish zip");

        let package_bytes = fs::read(&package_path).expect("failed to read package zip");
        let manifest = json!({
            "rootDirName": root_dir_name,
            "packageFileName": package_name,
            "packageSha256": sha256_bytes(&package_bytes),
            "deleteList": [],
            "files": manifest_files,
        });
        fs::write(
            scope_dir.join("release-manifest.json"),
            serde_json::to_vec_pretty(&manifest).expect("failed to encode manifest"),
        )
        .expect("failed to write manifest");
    }

    fn write_history_endpoints(server_root: &Path) {
        let api_dir = server_root
            .join("api")
            .join("update")
            .join("v1")
            .join("channels")
            .join("stable");
        fs::create_dir_all(&api_dir).expect("failed to create api dir");
        write_text(
            &api_dir.join("latest"),
            &serde_json::to_string(&json!({ "version": "1.0.2" })).expect("latest json"),
        );
        write_text(
            &api_dir.join("history"),
            &serde_json::to_string(&json!({
                "history": [
                    {
                        "releaseId": "r1",
                        "version": "1.0.1",
                        "publishedAt": "2026-05-25T10:00:00Z"
                    },
                    {
                        "releaseId": "r2",
                        "version": "1.0.2",
                        "publishedAt": "2026-05-25T10:05:00Z"
                    }
                ]
            }))
            .expect("history json"),
        );
    }

    fn write_server_tree(server_root: &Path) {
        write_history_endpoints(server_root);

        let launcher_r1 = server_root
            .join("updates")
            .join("stable")
            .join("releases")
            .join("r1")
            .join("launcher");
        let game_r1 = server_root
            .join("updates")
            .join("stable")
            .join("releases")
            .join("r1")
            .join("game");
        let launcher_r2 = server_root
            .join("updates")
            .join("stable")
            .join("releases")
            .join("r2")
            .join("launcher");
        let game_r2 = server_root
            .join("updates")
            .join("stable")
            .join("releases")
            .join("r2")
            .join("game");

        write_release_package(
            &launcher_r1,
            "launcher-root",
            "launcher-r1.zip",
            &[
                ("smoke-launcher/live.txt", "launcher-1.0.1\n"),
                ("smoke-launcher/obsolete.txt", "launcher-obsolete-1.0.1\n"),
            ],
        );
        write_release_package(
            &game_r1,
            TEST_ROOT_DIR_NAME,
            "game-r1.zip",
            &[
                ("smoke-game/live.txt", "game-1.0.1\n"),
                ("smoke-game/obsolete.txt", "game-obsolete-1.0.1\n"),
            ],
        );
        write_release_package(
            &launcher_r2,
            "launcher-root",
            "launcher-r2.zip",
            &[("smoke-launcher/live.txt", "launcher-1.0.2\n")],
        );
        write_release_package(
            &game_r2,
            TEST_ROOT_DIR_NAME,
            "game-r2.zip",
            &[("smoke-game/live.txt", "game-1.0.2\n")],
        );
    }

    fn pick_free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .expect("failed to bind free port")
            .local_addr()
            .expect("failed to get local addr")
            .port()
    }

    async fn start_static_server(server_root: &Path) -> (ChildGuard, String) {
        let port = pick_free_port();
        let child = Command::new("python")
            .args([
                "-m",
                "http.server",
                &port.to_string(),
                "--bind",
                "127.0.0.1",
                "--directory",
                server_root.to_string_lossy().as_ref(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("failed to start http server");
        let guard = ChildGuard::new(child);
        let base_url = format!("http://127.0.0.1:{port}");
        for _ in 0..40 {
            match http_client()
                .get(format!("{base_url}/api/update/v1/channels/stable/latest"))
                .metered()
                .await
            {
                Ok(response) if response.status().is_success() => return (guard, base_url),
                _ => tokio::time::sleep(Duration::from_millis(100)).await,
            }
        }
        panic!("static update server did not become ready");
    }

    fn write_game_root(game_root: &Path) {
        fs::create_dir_all(game_root.join("zips_ee2x")).expect("failed to create zips_ee2x");
        fs::create_dir_all(game_root.join("Unofficial Patch Files"))
            .expect("failed to create Unofficial Patch Files");
        write_text(
            &game_root.join("UnofficialVersionConfig.txt"),
            "base-config\n",
        );
        write_text(&game_root.join("EE2X.exe"), "");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn tauri_launcher_update_smoke_applies_game_and_stages_launcher() {
        let temp = TempDirGuard::new("ee2x-tauri-update");
        let server_root = temp.path.join("server");
        let install_dir = temp.path.join("install-root");
        let app_data_dir = temp.path.join("appdata");
        let game_root = temp.path.join(TEST_ROOT_DIR_NAME);

        write_server_tree(&server_root);
        fs::create_dir_all(&install_dir).expect("failed to create install dir");
        write_text(&install_dir.join("bootstrap.txt"), "seed-launcher\n");
        write_game_root(&game_root);

        let (_server, base_url) = start_static_server(&server_root).await;
        let _install_override = EnvGuard::set(INSTALL_DIR_OVERRIDE_ENV, &install_dir);
        let _appdata_override = EnvGuard::set(APP_DATA_DIR_OVERRIDE_ENV, &app_data_dir);

        let app = build_test_app();
        let mut config = AppConfig::default();
        config.game_dir = game_root.to_string_lossy().to_string();
        config.game_exe_path = game_root.join("EE2X.exe").to_string_lossy().to_string();
        config.update_server_http = base_url;
        config.update_channel = "stable".into();
        save_config_file(&app.handle(), &config).expect("failed to save config");

        let mut release_state = ReleaseState::default();
        release_state.launcher.version = "1.0.0".into();
        release_state.game.version = "1.0.0".into();
        save_release_state(&app.handle(), &release_state).expect("failed to seed release state");

        let update_info = check_updates_inner(app.handle().clone(), false)
            .await
            .expect("check_updates failed");
        assert_eq!(update_info.latest_version, "1.0.2");
        assert_eq!(
            update_info.chain_versions,
            vec!["1.0.1".to_string(), "1.0.2".to_string()]
        );
        assert!(update_info.has_launcher_update);
        assert!(update_info.has_game_update);
        assert!(update_info.can_update);

        let result = run_update_inner(
            app.handle().clone(),
            false,
            &app.state::<PendingRestartState>(),
        )
        .await
        .expect("run_update failed");
        assert!(result.ok);
        assert_eq!(result.target_version, "1.0.2");
        assert_eq!(
            result.applied_versions,
            vec!["1.0.1".to_string(), "1.0.2".to_string()]
        );
        assert!(result.restart_required);
        assert!(result.launcher_stage_ready);

        assert_eq!(
            fs::read_to_string(game_root.join("smoke-game").join("live.txt"))
                .expect("missing game live.txt"),
            "game-1.0.2\n"
        );
        assert!(
            game_root.join("smoke-game").join("obsolete.txt").exists(),
            "v2 未显式删除时应保留 v1 的 obsolete 文件"
        );

        let saved_state = load_release_state(&app.handle()).expect("failed to load release state");
        assert_eq!(saved_state.launcher.version, "1.0.2");
        assert_eq!(saved_state.game.version, "1.0.2");

        let pending_script = app
            .state::<PendingRestartState>()
            .pending
            .lock()
            .expect("pending state poisoned")
            .as_ref()
            .map(|item| item.script_path.clone())
            .expect("missing pending restart script");
        assert!(
            pending_script.exists(),
            "restart script should exist after launcher update"
        );

        let staging_root = app_data_dir.join("update").join("staging");
        let stage_dir = fs::read_dir(&staging_root)
            .expect("missing staging root")
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.path())
            .find(|path| path.is_dir())
            .expect("missing launcher stage dir");
        assert_eq!(
            fs::read_to_string(stage_dir.join("smoke-launcher").join("live.txt"))
                .expect("missing staged launcher live.txt"),
            "launcher-1.0.2\n"
        );
        assert!(
            stage_dir
                .join("smoke-launcher")
                .join("obsolete.txt")
                .exists(),
            "v2 未显式删除时应保留 v1 的 launcher obsolete 文件"
        );
        assert_eq!(
            fs::read_to_string(stage_dir.join("bootstrap.txt")).expect("missing bootstrap seed"),
            "seed-launcher\n"
        );
    }
}

#[cfg(test)]
mod update_regression_tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let nonce = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let path = std::env::temp_dir().join(format!("{name}-{nonce}"));
            fs::create_dir_all(&path).expect("创建测试目录失败");
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = clear_restrictive_attributes_recursive(&self.0);
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    struct TestEnvGuard(&'static str, Option<std::ffi::OsString>);

    impl TestEnvGuard {
        fn set(key: &'static str, value: &Path) -> Self {
            let previous = std::env::var_os(key);
            std::env::set_var(key, value);
            Self(key, previous)
        }
    }

    impl Drop for TestEnvGuard {
        fn drop(&mut self) {
            if let Some(value) = self.1.as_ref() {
                std::env::set_var(self.0, value);
            } else {
                std::env::remove_var(self.0);
            }
        }
    }

    #[test]
    fn normalizes_old_game_source_to_dedicated_dataset() {
        let mut config = AppConfig::default();
        config.update_server_http = format!("{LEGACY_UPDATE_SERVER}/");
        config.update_server_ws = "ws://legacy.invalid".into();
        normalize_config(&mut config);
        assert_eq!(config.update_server_http, DEFAULT_UPDATE_SERVER);
        assert!(config.update_server_ws.is_empty());
        let url = reqwest::Url::parse(&game_update_file_url(&config, "updates/stable/catalog.json").unwrap()).unwrap();
        assert!(url.path().contains("/ee2x-mod-updates/"));
        assert!(url.query_pairs().any(|(key, value)| key == "FilePath" && value == "updates/stable/catalog.json"));
        assert!(game_update_file_url(&config, "updates/../catalog.json").is_err());
    }

    #[test]
    fn every_persisted_game_source_is_replaced_and_never_reenables_old_websocket() {
        for source in ["", LEGACY_UPDATE_SERVER, "https://115.231.35.105:3014", "http://old-server.invalid:3014",
            "https://www.modelscope.cn/api/v1/datasets/another-owner/other/repo"] {
            let mut config = AppConfig::default();
            config.update_server_http = source.into();
            config.update_channel = "legacy".into();
            config.update_server_ws = "ws://old-server.invalid:3014/api/update/v1/ws".into();
            config.game_dir = "D:/ExistingGame".into();
            config.user_server_url = "http://existing-account-service.invalid".into();
            normalize_config(&mut config);
            assert_eq!(config.update_server_http, DEFAULT_UPDATE_SERVER);
            assert_eq!(config.update_channel, "stable");
            assert!(config.update_server_ws.is_empty());
            assert_eq!(config.game_dir, "D:/ExistingGame");
            assert_eq!(config.user_server_url, "http://existing-account-service.invalid");
        }
    }

    #[test]
    fn partial_release_state_preserves_versions_and_defaults_missing_metadata() {
        let state: ReleaseState = serde_json::from_str(r#"{"launcher":{"version":"2.1.14"},"game":{"version":"8.62.2"}}"#).unwrap();
        assert_eq!(state.launcher.version, "2.1.14");
        assert_eq!(state.game.version, "8.62.2");
        assert!(state.game.package_sha256.is_empty());
        assert!(state.game.package_url.is_empty());
        assert!(state.game.manifest_url.is_empty());
        assert!(state.game.published_at.is_empty());
        let restored: ReleaseState = serde_json::from_value(serde_json::to_value(&state).unwrap()).unwrap();
        assert_eq!(restored.game.version, "8.62.2");
    }

    #[test]
    fn missing_release_scope_defaults_but_invalid_values_are_rejected() {
        let state: ReleaseState = serde_json::from_str(r#"{"game":{"version":"8.62.2"}}"#).unwrap();
        assert!(state.launcher.version.is_empty());
        assert_eq!(state.game.version, "8.62.2");
        let empty: ReleaseState = serde_json::from_str("{}").unwrap();
        assert!(empty.game.version.is_empty());
        assert!(serde_json::from_str::<ReleaseState>(r#"{"game":{"version":23}}"#).is_err());
        assert!(serde_json::from_str::<ReleaseState>(r#"{"game":{"packageSha256":false}}"#).is_err());
        assert!(serde_json::from_str::<ReleaseState>("{invalid json").is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "requires an isolated ModelScope-compatible mirror with real packages"]
    async fn modelscope_mirror_upgrades_two_real_game_releases() {
        let server = std::env::var("EE2X_TEST_GAME_MIRROR").expect("set EE2X_TEST_GAME_MIRROR");
        let temp = TempDir::new("ee2x-modelscope-mirror");
        let game_root = temp.0.join("Empire Earth II");
        let install_dir = temp.0.join("install-root");
        let app_dir = temp.0.join("appdata");
        for folder in ["zips_ee2x", "Unofficial Patch Files", "savegame"] {
            fs::create_dir_all(game_root.join(folder)).unwrap();
        }
        fs::write(game_root.join("EE2X.exe"), []).unwrap();
        fs::write(game_root.join("UnofficialVersionConfig.txt"), "base-config\n").unwrap();
        fs::write(game_root.join("savegame/local-marker.sav"), "user save\n").unwrap();
        fs::create_dir_all(&install_dir).unwrap();
        let _install_override = TestEnvGuard::set(INSTALL_DIR_OVERRIDE_ENV, &install_dir);
        let _appdata_override = TestEnvGuard::set(APP_DATA_DIR_OVERRIDE_ENV, &app_dir);

        let app = tauri::test::mock_builder()
            .manage(PendingRestartState::default())
            .manage(SegraEngineState::default())
        .manage(settlement_vision::VisionShortcutState::default())
        .manage(settlement_vision::CaptureFeedbackState::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let mut config = AppConfig::default();
        config.game_dir = game_root.to_string_lossy().into_owned();
        config.game_exe_path = game_root.join("EE2X.exe").to_string_lossy().into_owned();
        config.update_server_http = server;
        save_config_file(&app.handle(), &config).unwrap();

        let (latest, history) = fetch_game_update_index(&config).await.unwrap();
        let latest = latest.unwrap().version;
        let recent = &history[history.len() - 3..];
        let (baseline_package, baseline_manifest) =
            release_package_for_version(&config, &recent[0], "game").await.unwrap();
        let baseline_zip = temp.0.join("baseline.zip");
        download_file(
            &app.handle(), &baseline_package.package_url, &baseline_zip, "下载",
            &recent[0].version, &baseline_package.package_sha256,
        ).await.unwrap();
        let baseline_extract = temp.0.join("baseline");
        extract_zip(&baseline_zip, &baseline_extract).unwrap();
        apply_manifest_overlay(
            &baseline_extract.join(&baseline_manifest.root_dir_name),
            &game_root, &baseline_manifest, &recent[0].version,
        ).unwrap();

        let mut state = ReleaseState::default();
        state.game.version = recent[0].version.clone();
        save_release_state(&app.handle(), &state).unwrap();
        let info = check_updates_inner(app.handle().clone(), false).await.unwrap();
        let expected: Vec<_> = recent[1..].iter().map(|row| row.version.clone()).collect();
        assert_eq!(info.chain_versions, expected);
        assert!(info.can_update && info.has_game_update && !info.has_launcher_update);
        let result = run_update_inner(app.handle().clone(), false, &app.state::<PendingRestartState>())
            .await.unwrap();
        assert!(result.ok && !result.launcher_stage_ready);
        assert_eq!(result.applied_versions, expected);
        assert_eq!(result.target_version, latest);
        assert_eq!(load_release_state(&app.handle()).unwrap().game.version, latest);
        assert_eq!(fs::read_to_string(game_root.join("savegame/local-marker.sav")).unwrap(), "user save\n");
        let repeated = check_updates_inner(app.handle().clone(), false).await.unwrap();
        assert!(!repeated.has_game_update && repeated.chain_versions.is_empty());
    }

    fn manifest_for(relative: &str, content: &[u8]) -> ReleaseManifest {
        ReleaseManifest {
            version: String::new(),
            base_version: None,
            root_dir_name: "Empire Earth II".into(),
            package_file_name: "game.zip".into(),
            package_sha256: "package-sha256".into(),
            delete_list: Vec::new(),
            files: vec![ManifestFile {
                path: relative.into(),
                size: content.len() as u64,
                sha256: {
                    let mut digest = Sha256::new();
                    digest.update(content);
                    format!("{:x}", digest.finalize())
                },
            }],
        }
    }

    #[test]
    fn edition_overlay_keeps_other_game_intact() -> Result<()> {
        let temp = TempDir::new("edition-overlay");
        let base = &temp.0;
        let mg = base.join("MG/Empire Earth II");
        let yh = base.join("Empire Earth II");
        let source = base.join("extracted");
        fs::create_dir_all(&source)?;
        for (root, label) in [(&mg, "魔改版"), (&yh, "远航版")] {
            fs::create_dir_all(root.join("zips_ee2x"))?;
            fs::create_dir_all(root.join(format!("{label}启动界面")))?;
            fs::write(root.join(format!("{label}启动界面/启动地球帝国{label}.exe")), [])?;
            fs::write(root.join("EE2X.exe"), [])?;
        }
        write_json(&base.join("edition-paths.json"), &serde_json::json!({"mod":mg,"yuanhang":yh}))?;
        let name = "UnofficialVersionConfig.txt";
        fs::write(mg.join(name), b"old")?;
        fs::hard_link(mg.join(name), yh.join(name))?;
        for (id, other, repo) in [
            ("mod", &yh, "ee2x-mod-updates"),
            ("yuanhang", &mg, "ee2x-game-updates"),
            ("mod", &yh, "ee2x-mod-updates"),
        ] {
            let mut config = AppConfig::default();
            config.update_server_http = editions::server(id).into();
            let url = game_update_file_url(&config, "updates/stable/catalog.json")?;
            assert!(url.contains(&format!("/wanglili157/{repo}/repo?")));
            let root = editions::external(base, id)?.unwrap();
            let before = fs::read(other.join(name))?;
            fs::write(source.join(name), id)?;
            apply_manifest_overlay(&source, &root, &manifest_for(name, id.as_bytes()), "test")?;
            assert_eq!(fs::read(root.join(name))?, id.as_bytes());
            assert_eq!(fs::read(other.join(name))?, before);
        }
        write_json(&base.join("edition-paths.json"), &serde_json::json!({"mod":yh,"yuanhang":mg}))?;
        for id in ["mod", "yuanhang"] {
            assert!(editions::external(base, id).is_err());
        }
        Ok(())
    }

    #[test]
    #[ignore = "独占进程，测试多版本安装目录与配置覆盖变量"]
    fn edition_update_state_roundtrip() {
        let temp = TempDir::new("ee2x-editions");
        let install = temp.0.join("install");
        fs::create_dir_all(install.join("library")).unwrap();
        let _install = TestEnvGuard::set(INSTALL_DIR_OVERRIDE_ENV, &install);
        let _profile = TestEnvGuard::set(APP_DATA_DIR_OVERRIDE_ENV, &temp.0.join("profile"));
        let app = tauri::test::mock_builder()
            .build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let handle = app.handle();
        let mut config = AppConfig::default();
        let mut paths = Vec::new();
        for (id, version) in [("yuanhang", "8.63.09"), ("mod", "1.0.79")] {
            config.update_server_http = "https://www.modelscope.cn/api/v1/datasets/jiangjiang419/ee2x-game-updates/repo".into();
            config.update_channel = "old".into();
            config.edition = id.into();
            write_json_atomic(&config_path(handle).unwrap(), &config).unwrap();
            let selected = load_config(handle).unwrap();
            assert_eq!(selected.update_server_http, editions::server(id));
            let repo = if id == "yuanhang" { "ee2x-game-updates" } else { "ee2x-mod-updates" };
            assert_eq!(selected.update_server_http, format!("https://www.modelscope.cn/api/v1/datasets/wanglili157/{repo}/repo"));
            assert_eq!(selected.update_channel, "stable");
            let mut state = load_release_state(handle).unwrap();
            let floor = if id == "mod" { "1.0.78" } else { "8.63.08" };
            assert_eq!(state.game.version, floor);
            state.game.version = "1.0.0".into();
            save_release_state(handle, &state).unwrap();
            assert_eq!(load_release_state(handle).unwrap().game.version, floor);
            state.game.version = version.into();
            save_release_state(handle, &state).unwrap();
            paths.push(update_temp_dir(handle).unwrap());
        }
        assert_ne!(paths[0], paths[1]);
        assert_ne!(editions::server("mod"), editions::server("yuanhang"));
        config.edition = "yuanhang".into();
        write_json_atomic(&config_path(handle).unwrap(), &config).unwrap();
        assert_eq!(load_release_state(handle).unwrap().game.version, "8.63.09");
        assert_eq!(update_temp_dir(handle).unwrap(), paths[0]);
    }

    #[test]
    fn edition_overlay_detaches_shared_files() {
        let temp = TempDir::new("ee2x-shared");
        let base = &temp.0;
        let src = base.join("patch");
        let game = base.join("mod");
        fs::create_dir_all(&src).unwrap();
        fs::create_dir_all(&game).unwrap();
        let other = base.join("yuanhang.zip");
        fs::write(&other, b"original").unwrap();
        fs::hard_link(&other, game.join("assets.zip")).unwrap();
        fs::hard_link(&other, game.join("removed.zip")).unwrap();
        fs::write(src.join("assets.zip"), b"new").unwrap();
        let mut patch = manifest_for("assets.zip", b"new");
        patch.delete_list.push("removed.zip".into());
        apply_manifest_overlay(&src, &game, &patch, "1").unwrap();
        assert_eq!(fs::read(game.join("assets.zip")).unwrap(), b"new");
        assert!(!game.join("removed.zip").exists());
        patch.delete_list.push("../yuanhang.zip".into());
        assert!(apply_manifest_overlay(&src, &game, &patch, "2").is_err());
        assert_eq!(fs::read(other).unwrap(), b"original");
    }

    #[test]
    fn recognizes_channel_without_release_as_no_update() {
        let error = JsonRequestError::new(
            JsonRequestErrorKind::Http,
            "获取最新版本",
            "HTTP 404 content-type=application/json body={\"detail\":\"频道 stable 尚无版本。\"}",
        );
        assert!(is_channel_without_release(&error));
    }

    #[test]
    fn does_not_hide_unrelated_http_404() {
        let error = JsonRequestError::new(
            JsonRequestErrorKind::Http,
            "获取最新版本",
            "HTTP 404 content-type=application/json body={\"detail\":\"route not found\"}",
        );
        assert!(!is_channel_without_release(&error));
    }

    #[test]
    fn reset_update_temp_dir_removes_historical_packages() {
        let temp = TempDir::new("ee2x-update-cleanup");
        let staging = temp.0.join("update").join("staging");
        let extracted = staging.join("game-8.58.10");
        fs::create_dir_all(&extracted).unwrap();
        fs::write(staging.join("game-8.58.10.zip"), b"old-package").unwrap();
        fs::write(extracted.join("old-file.bin"), b"old-extracted-file").unwrap();

        reset_update_temp_dir(&staging).expect("历史更新临时文件应可清理");

        assert!(staging.is_dir());
        assert_eq!(fs::read_dir(&staging).unwrap().count(), 0);
    }

    #[test]
    fn remove_update_artifact_deletes_package_and_extract_dir() {
        let temp = TempDir::new("ee2x-update-artifact-cleanup");
        let package = temp.0.join("game-8.58.11.zip");
        let extracted = temp.0.join("game-8.58.11");
        fs::write(&package, b"package").unwrap();
        fs::create_dir_all(&extracted).unwrap();
        fs::write(extracted.join("payload.bin"), b"payload").unwrap();

        remove_update_artifact(&package).expect("更新包应可清理");
        remove_update_artifact(&extracted).expect("解压目录应可清理");

        assert!(!package.exists());
        assert!(!extracted.exists());
    }

    #[test]
    fn overlay_replaces_hidden_system_readonly_desktop_ini() {
        let temp = TempDir::new("ee2x-overlay-attributes");
        let extracted = temp.0.join("extracted");
        let target = temp.0.join("target");
        fs::create_dir_all(&extracted).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(extracted.join("desktop.ini"), b"new-content").unwrap();
        let destination = target.join("desktop.ini");
        fs::write(&destination, b"old-content").unwrap();

        #[cfg(windows)]
        {
            let wide = path_to_wide(&destination);
            let existing = unsafe { GetFileAttributesW(wide.as_ptr()) };
            assert_ne!(existing, INVALID_FILE_ATTRIBUTES);
            let ok = unsafe {
                SetFileAttributesW(
                    wide.as_ptr(),
                    existing
                        | FILE_ATTRIBUTE_READONLY
                        | FILE_ATTRIBUTE_HIDDEN
                        | FILE_ATTRIBUTE_SYSTEM,
                )
            };
            assert_ne!(ok, 0, "设置 Windows 特殊属性失败");
        }

        apply_manifest_overlay(
            &extracted,
            &target,
            &manifest_for("desktop.ini", b"new-content"),
            "8.56.0",
        )
        .expect("特殊属性文件应可原子覆盖");
        assert_eq!(fs::read(&destination).unwrap(), b"new-content");
    }

    #[cfg(windows)]
    #[test]
    fn atomic_replace_waits_for_short_lived_delete_sharing_conflict() {
        use std::os::windows::fs::OpenOptionsExt;
        let temp = TempDir::new("ee2x-transient-file-lock");
        let source = temp.0.join("replacement.tmp");
        let target = temp.0.join("existing.txt");
        fs::write(&source, b"new").unwrap();
        fs::write(&target, b"old").unwrap();
        let locked = fs::OpenOptions::new().read(true).share_mode(3).open(&target).unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(180));
            drop(locked);
        });
        atomic_replace_file(&source, &target).unwrap();
        release.join().unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert!(!source.exists());
    }

    #[cfg(windows)]
    #[test]
    fn atomic_replace_keeps_both_files_on_persistent_delete_sharing_conflict() {
        use std::os::windows::fs::OpenOptionsExt;
        let temp = TempDir::new("ee2x-persistent-file-lock");
        let source = temp.0.join("replacement.tmp");
        let target = temp.0.join("existing.txt");
        fs::write(&source, b"new").unwrap();
        fs::write(&target, b"old").unwrap();
        let locked = fs::OpenOptions::new().read(true).share_mode(3).open(&target).unwrap();
        assert!(atomic_replace_file(&source, &target).is_err());
        assert_eq!(fs::read(&source).unwrap(), b"new");
        assert_eq!(fs::read(&target).unwrap(), b"old");
        drop(locked);
    }

    #[test]
    fn completed_release_is_saved_before_next_release_fails() {
        let temp = TempDir::new("ee2x-release-state-chain");
        let extracted_855 = temp.0.join("extracted-855");
        let extracted_856 = temp.0.join("extracted-856");
        let target = temp.0.join("game");
        let state_path = temp.0.join("release-state.json");
        fs::create_dir_all(&extracted_855).unwrap();
        fs::create_dir_all(&extracted_856).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(extracted_855.join("version.txt"), b"8.55.0").unwrap();

        let mut state = ReleaseState::default();
        state.game.version = "8.54.1".into();
        write_json_atomic(&state_path, &state).unwrap();

        apply_manifest_overlay(
            &extracted_855,
            &target,
            &manifest_for("version.txt", b"8.55.0"),
            "8.55.0",
        )
        .unwrap();
        state.game.version = "8.55.0".into();
        write_json_atomic(&state_path, &state).unwrap();

        let failed = apply_manifest_overlay(
            &extracted_856,
            &target,
            &manifest_for("missing.txt", b"8.56.0"),
            "8.56.0",
        );
        assert!(failed.is_err());

        let saved: ReleaseState = read_json(&state_path).unwrap();
        assert_eq!(saved.game.version, "8.55.0");
    }

    #[test]
    fn legacy_screenshot_hotkey_migrates_to_f4_without_overwriting_custom_hotkey() {
        let mut legacy = AppConfig::default();
        legacy.settlement_vision_hotkey_keys = LEGACY_SETTLEMENT_VISION_HOTKEY_KEYS.to_vec();
        normalize_config(&mut legacy);
        assert_eq!(
            legacy.settlement_vision_hotkey_keys,
            DEFAULT_SETTLEMENT_VISION_HOTKEY_KEYS
        );

        let mut custom = AppConfig::default();
        custom.settlement_vision_hotkey_keys = vec![122];
        normalize_config(&mut custom);
        assert_eq!(custom.settlement_vision_hotkey_keys, vec![122]);
    }

    #[test]
    fn normalize_config_forces_managed_network_server() {
        let mut config = AppConfig::default();
        config.network_server = "old-vnts.example.invalid:1666".into();

        normalize_config(&mut config);

        assert_eq!(config.network_server, DEFAULT_NETWORK_SERVER);
    }

    #[test]
    fn sandbox_default_migration_restores_old_installs_and_preserves_later_choices() {
        assert!(AppConfig::default().live_sandbox_auto_start);
        for old_optional_marker in [true, false] {
            for old_live in [true, false] {
                let mut legacy: AppConfig = serde_json::from_value(json!({
                    "optionalPluginsMigrated": old_optional_marker,
                    "liveSandboxAutoStart": old_live,
                    "liveFormalLaunchMigrated": true
                })).unwrap();
                normalize_config(&mut legacy);
                assert!(legacy.live_sandbox_auto_start);
                assert!(legacy.live_default_enabled_migrated);
                legacy.live_sandbox_auto_start = false;
                let mut saved: AppConfig = serde_json::from_value(serde_json::to_value(&legacy).unwrap()).unwrap();
                normalize_config(&mut saved);
                assert!(!saved.live_sandbox_auto_start);
                normalize_config(&mut saved);
                assert!(!saved.live_sandbox_auto_start);
            }
        }
        let mut missing: AppConfig = serde_json::from_value(json!({})).unwrap();
        normalize_config(&mut missing);
        assert!(missing.live_sandbox_auto_start);
    }

}

#[cfg(test)]
mod presence_tests {
    #[test]
    fn maps_verified_screens_without_guessing_on_probe_errors() {
        for (phase, expected) in [("menu", Some("大厅")), ("offline", Some("在线")), ("lobby", Some("大厅")), ("room", Some("房间内")), ("singleplayer_setup", Some("人机局")), ("endgame", Some("大厅")), ("playing", Some("游戏中")), ("unknown", None), ("", None)] {
            assert_eq!(super::presence_status(phase), expected);
        }
    }
}

fn live_lobby_url(round_id: Option<&str>) -> Result<String, String> {
    match round_id.filter(|id| !id.is_empty()) {
        Some(id) if id.len() == 64 && id.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) =>
            Ok(format!("{LIVE_LOBBY_URL}?mode=live&round={id}")),
        Some(_) => Err("直播轮次标识无效，请刷新大厅后重试。".into()),
        None => Ok(LIVE_LOBBY_URL.into()),
    }
}

#[tauri::command]
fn open_live_lobby(round_id: Option<String>) -> Result<bool, String> {
    // 观看公开直播与本机是否启用采集无关。
    let url = live_lobby_url(round_id.as_deref())?;
    run_hidden_command("rundll32.exe", &["url.dll,FileProtocolHandler", &url], None)
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod live_lobby_url_tests {
    #[test]
    fn uses_only_the_exact_round_and_supports_legacy_lobby() {
        let id = "a".repeat(64);
        assert_eq!(super::live_lobby_url(Some(&id)).unwrap(), format!("{}?mode=live&round={id}", super::LIVE_LOBBY_URL));
        assert_eq!(super::live_lobby_url(None).unwrap(), super::LIVE_LOBBY_URL);
        for invalid in ["room-fingerprint", "https://example.com", "a&calc", &"A".repeat(64)] {
            assert!(super::live_lobby_url(Some(invalid)).is_err());
        }
    }
}

#[cfg(test)]
mod auth_session_tests {
    use super::{LoginResponse, UserSession};
    use serde_json::json;

    #[test]
    fn accepts_new_session_id_and_legacy_login_response() {
        let current: LoginResponse = serde_json::from_value(json!({
            "success": true, "token": "token", "sessionId": "11111111-1111-1111-1111-111111111111"
        })).unwrap();
        assert_eq!(current.session_id.as_deref(), Some("11111111-1111-1111-1111-111111111111"));
        let legacy: LoginResponse = serde_json::from_value(json!({ "success": true, "token": "old" })).unwrap();
        assert!(legacy.session_id.is_none());
    }

    #[test]
    fn old_saved_user_file_still_loads_without_session_id() {
        let old: UserSession = serde_json::from_value(json!({
            "userId": 7, "username": "player", "avatar": "", "token": "old", "loginTime": "2026-01-01T00:00:00Z"
        })).unwrap();
        assert!(old.session_id.is_empty());
    }
}

#[cfg(test)]
mod live_match_avatar_tests {
    use super::LiveMatchSessionsResponse;
    use serde_json::{json, to_value};

    #[test]
    fn keeps_verified_avatar_through_typed_live_session_response() {
        let response: LiveMatchSessionsResponse = serde_json::from_value(json!({
            "sessions": [{
                "sessionKey": "room", "gameSeconds": 10, "observedAt": "2026-09-24T00:00:00Z",
                "receivedAt": "2026-09-24T00:00:00Z",
                "players": [
                    { "slot": 1, "name": "player", "teamId": "0", "isComputer": false,
                      "isObserver": false, "accountId": 493, "accountName": "account",
                      "avatar": "/avatars/account.png", "identityStatus": "confirmed" },
                    { "slot": 2, "name": "computer", "teamId": "1", "isComputer": true,
                      "isObserver": false }
                ]
            }]
        })).unwrap();
        let verified = to_value(&response.sessions[0].players[0]).unwrap();
        let computer = to_value(&response.sessions[0].players[1]).unwrap();
        assert_eq!(verified["avatar"], "/avatars/account.png");
        assert_eq!(verified["identityStatus"], "confirmed");
        assert_eq!(computer["avatar"], "");
    }
}

#[tauri::command]
fn open_matchmaking() -> Result<bool, String> {
    run_hidden_command("cmd.exe", &["/C", "start", "", MATCHMAKING_URL], None)
        .map_err(|error| error.to_string())?;
    Ok(true)
}
