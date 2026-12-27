//! 游戏界面仅访问有限业务接口；账号 token 始终留在启动器进程。
use super::*;
use serde::Deserialize;
use std::sync::atomic::AtomicU64;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};

const API_VERSION: u32 = 1;
const MAX_REQUEST: usize = 16 * 1024;
const MAX_RESPONSE: usize = 1024 * 1024;
const BUILD_HASH: &str = "bd8b09b37bf9d0ffd92dc1948aaf19c057ce28e338212444b141602f6ff00e1d";
static REVISION: AtomicU64 = AtomicU64::new(1);
static ATTACHED: OnceLock<Mutex<HashMap<u32, Attachment>>> = OnceLock::new();
static RANKINGS_CACHE: AsyncMutex<Option<CachedSection>> = AsyncMutex::const_new(None);
static REPORTS_CACHE: AsyncMutex<Option<CachedSection>> = AsyncMutex::const_new(None);
static ROOMS_CACHE: AsyncMutex<Option<CachedSection>> = AsyncMutex::const_new(None);
static PLAYERS_CACHE: AsyncMutex<Option<CachedSection>> = AsyncMutex::const_new(None);

#[derive(Clone)]
struct DataSection { data: Value, available: bool, message: String, updated_at: Option<String>, stale: bool }
#[derive(Clone)]
struct CachedSection { key: String, attempted_at: Instant, section: DataSection }

// 同源读取共用一把刷新锁；失败缓存短暂退避，旧数据只按陈旧数据返回。
async fn cached_section<F, Fut>(cache: &AsyncMutex<Option<CachedSection>>, key: String,
    ttl: Duration, empty: Value, read: F) -> DataSection
where F: FnOnce() -> Fut, Fut: std::future::Future<Output = Result<Value, String>> {
    let mut entry = cache.lock().await;
    if let Some(old) = entry.as_ref().filter(|old| old.key == key) {
        let lifetime = if old.section.available { ttl } else { ttl.min(Duration::from_secs(5)) };
        if old.attempted_at.elapsed() < lifetime { return old.section.clone(); }
    }
    let previous = entry.as_ref().filter(|old| old.key == key).map(|old| old.section.clone());
    let section = match read().await {
        Ok(data) => DataSection { data, available: true, message: String::new(), updated_at: Some(Utc::now().to_rfc3339()), stale: false },
        Err(message) => DataSection { data: previous.as_ref().map(|old| old.data.clone()).unwrap_or(empty),
            available: false, message, updated_at: previous.as_ref().and_then(|old| old.updated_at.clone()),
            stale: previous.is_some_and(|old| old.updated_at.is_some()) },
    };
    *entry = Some(CachedSection { key, attempted_at: Instant::now(), section: section.clone() });
    section
}

fn numeric_field(row: &Value, name: &str) -> Value {
    row[name].as_i64().map(|value| json!(value)).unwrap_or(Value::Null)
}

fn rankings_projection(source: &Value, tier_source: &Value) -> Result<Value, String> {
    if source["success"] == false { return Err("排行榜服务拒绝读取".into()); }
    let users = source["users"].as_array().ok_or_else(|| "排行榜响应格式无效".to_string())?;
    let tiers = tier_source.as_array().or_else(|| tier_source["tiers"].as_array());
    let mut entries: Vec<Value> = users.iter().filter(|row| row["id"].as_i64().is_some_and(|id| id > 0)
        && row["username"].as_str().is_some_and(|name| !name.trim().is_empty())).map(|row| {
        // 全量账号接口还含IP/管理备注等；只允许展示字段越过游戏进程边界。
        let tier_name = row["rank_tier"].as_str().filter(|rank| !rank.is_empty()).and_then(|rank|
            tiers.and_then(|tiers| tiers.iter().find(|tier|
                tier["id"].as_str() == Some(rank) || tier["name"].as_str() == Some(rank)))
                .and_then(|tier| tier["name"].as_str()));
        json!({"userId":row["id"],"username":row["username"],"avatar":row["avatar"].as_str(),
            "rankTier":row["rank_tier"].as_str(),"rankTierName":tier_name,"rankPoints":numeric_field(row,"rank_points"),
            "combatPower":numeric_field(row,"combat_power"),"wins":numeric_field(row,"wins"),"losses":numeric_field(row,"losses")})
    }).collect();
    entries.sort_by(|a,b| b["combatPower"].as_i64().cmp(&a["combatPower"].as_i64())
        .then_with(|| a["userId"].as_i64().cmp(&b["userId"].as_i64())));
    let valid_users = entries.len();
    entries.truncate(100);
    for (index, row) in entries.iter_mut().enumerate() {
        row["position"] = if row["combatPower"].is_number() { json!(index + 1) } else { Value::Null };
    }
    Ok(json!({"entries":entries,"totalUsers":users.len(),"validUsers":valid_users,"tiersAvailable":tiers.is_some(),"limit":100,"scope":"all_users","sortBy":"combatPower"}))
}

fn report_time(row: &Value) -> Option<i64> {
    for key in ["date","createdAt","created_at","timestamp"] {
        if let Some(number) = row[key].as_f64().filter(|number| number.is_finite()) {
            return Some(if number.abs() < 100_000_000_000.0 { (number * 1000.0) as i64 } else { number as i64 });
        }
        if let Some(text) = row[key].as_str() {
            if let Ok(date) = chrono::DateTime::parse_from_rfc3339(text) { return Some(date.timestamp_millis()); }
            for format in ["%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S"] {
                if let Ok(date) = chrono::NaiveDateTime::parse_from_str(text, format) { return Some(date.and_utc().timestamp_millis()); }
            }
            if let Ok(date) = chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d") {
                return date.and_hms_opt(0,0,0).map(|date| date.and_utc().timestamp_millis());
            }
        }
    }
    None
}

fn battle_reports_projection(mut value: Value) -> Value {
    let mut totals = serde_json::Map::new();
    let mut unknown_dates = serde_json::Map::new();
    for key in ["matches","tierChanges","reports","liveSessions"] {
        if let Some(rows) = value[key].as_array_mut() {
            totals.insert(key.into(), json!(rows.len()));
            if key != "liveSessions" {
                unknown_dates.insert(key.into(), json!(rows.iter().filter(|row| report_time(row).is_none()).count()));
                rows.sort_by(|a,b| report_time(b).cmp(&report_time(a)));
            }
            rows.truncate(50);
        } else { totals.insert(key.into(), Value::Null); }
    }
    value["totals"] = Value::Object(totals);
    value["unknownDateCounts"] = Value::Object(unknown_dates);
    value["limitPerSection"] = json!(50);
    value["sortOrder"] = json!("newest_first_known_dates");
    value
}

fn normalized_room(row: &Value) -> Value {
    let details = row["details"] == true;
    let members = row["members"].as_array().filter(|_| details);
    let count = |kind: &str| members.map(|members| members.iter().filter(|member| member["kind"] == kind).count());
    let classified = members.is_some_and(|members| members.iter().all(|member|
        matches!(member["kind"].as_str(), Some("human" | "computer" | "observer"))));
    let dimensions = row["mapWidth"].as_u64().zip(row["mapHeight"].as_u64())
        .filter(|(width,height)| details && (1..=4096).contains(width) && (1..=4096).contains(height));
    let epochs = row["epochStart"].as_u64().zip(row["epochEnd"].as_u64())
        .filter(|(start,end)| details && *start >= 1 && *end <= 15 && start <= end);
    let known_text = |name: &str| row[name].as_str().filter(|value| details && !value.is_empty() && *value != "未知类型" && *value != "unknown");
    json!({"id":row["id"],"name":row["name"].as_str(),"details":details,"members":row["members"],"role":row["role"],
        "gameType":known_text("gameType"),"mapType":known_text("mapType"),
        "mapWidth":dimensions.map(|pair| pair.0),"mapHeight":dimensions.map(|pair| pair.1),
        "epochStart":epochs.map(|pair| pair.0),"epochEnd":epochs.map(|pair| pair.1),
        "memberCount":members.map(Vec::len),"humanCount":count("human"),"computerCount":count("computer"),"observerCount":count("observer"),
        "playerCount":if classified { Some(count("human").unwrap_or(0)+count("computer").unwrap_or(0)) } else { None },
        "maxPlayers":null,"passwordProtected":null,"pingMs":null,"updatedAt":row["updatedAt"],"stale":row["stale"]})
}

fn rooms_projection(mut value: Value) -> Value {
    if let Some(rooms) = value["rooms"].as_array_mut() {
        for room in rooms { *room = normalized_room(room); }
    }
    value
}

#[derive(Clone)]
struct Attachment { created: u64, path: PathBuf, nonce: String }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    api_version: u32,
    request_id: String,
    operation: String,
    #[serde(default)]
    payload: Value,
}

fn valid_request(request: &Request) -> bool {
    request.api_version == API_VERSION && !request.request_id.is_empty()
        && request.request_id.len() <= 128 && request.request_id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        && matches!(request.operation.as_str(), "GetState" | "Login" | "Register" | "EnsureNetwork" | "AttachGame" | "DetachGame")
        && (request.payload.is_object() || request.payload.is_null())
}

async fn read_request<R: AsyncRead + Unpin>(reader: &mut R) -> Result<Request, String> {
    let mut bytes = Vec::with_capacity(1024);
    loop {
        let byte = reader.read_u8().await.map_err(|_| "请求未完整结束".to_string())?;
        if byte == b'\n' { break; }
        if bytes.len() >= MAX_REQUEST { return Err("请求超过16KiB限制".into()); }
        bytes.push(byte);
    }
    let request: Request = serde_json::from_slice(&bytes).map_err(|_| "请求格式无效".to_string())?;
    if !valid_request(&request) { return Err("协议版本或操作无效".into()); }
    Ok(request)
}

fn account_summary(user: &UserSession) -> Value {
    json!({"userId": user.user_id, "username": user.username, "avatar": user.avatar})
}

fn authenticated_account(ready: bool, user: Option<&UserSession>) -> Option<Value> {
    if ready { user.map(account_summary) } else { None }
}

pub(super) fn notify_auth(app: &AppHandle) {
    let revision = REVISION.fetch_add(1, Ordering::AcqRel) + 1;
    let session = load_user(app).ok().flatten();
    let user = authenticated_account(AUTH_READY.load(Ordering::Acquire), session.as_ref());
    let _ = app.emit("auth-session-updated", json!({"revision": revision, "user": user}));
}

/// 供生命周期管理判断真实游戏是否仍存活；不以入口父进程存活代替。
pub(super) fn has_active_games() -> bool {
    let Some(attached) = ATTACHED.get() else { return false; };
    let Ok(mut attached) = attached.lock() else { return true; };
    #[cfg(windows)]
    attached.retain(|pid, old| platform::process_identity(*pid).is_ok_and(|current|
        current.created == old.created && current.path == old.path));
    !attached.is_empty()
}

async fn state(app: &AppHandle, include_lobby: bool) -> Result<Value, String> {
    let user = load_user(app).map_err(|_| "无法读取当前账号".to_string())?;
    let account = authenticated_account(AUTH_READY.load(Ordering::Acquire), user.as_ref());
    let remembered = if account.is_none() { Some(json!({"username":stored_username(app)})) } else { None };
    let network = network_status_internal(app).await.map_err(|_| "无法读取联机网络状态".to_string())?;
    let unrequested = |data| DataSection { data, available:false, message:"未请求".into(), updated_at:None, stale:false };
    let empty_rankings = json!({"entries":[],"totalUsers":null,"scope":"all_users","limit":100});
    let empty_reports = json!({"matches":[],"tierChanges":[],"reports":[],"liveSessions":[]});
    let (rooms, players, rankings, reports) = if include_lobby {
        let config = load_config(app).map_err(|_| "无法读取大厅服务配置".to_string())?;
        let session_key = format!("{}:{}:{}", config.user_server_url, user.as_ref().map(|user| user.user_id).unwrap_or(0), AUTH_GENERATION.load(Ordering::Acquire));
        let rank_key = config.matchmaking_url.clone();
        let reports_key = format!("{}|{}", config.matchmaking_url, config.user_server_url);
        tokio::join!(
            cached_section(&ROOMS_CACHE, session_key.clone(), Duration::from_secs(3), Value::Null, || async {
                let value = timeout(Duration::from_secs(8), lobby::fetch_lobby_rooms(app.clone())).await
                    .map_err(|_| "房间读取超时".to_string())??;
                Ok(rooms_projection(value))
            }),
            cached_section(&PLAYERS_CACHE, session_key, Duration::from_secs(5), json!([]), || async {
                let players = timeout(Duration::from_secs(8), fetch_online_players(app.clone())).await
                    .map_err(|_| "在线玩家读取超时".to_string())??;
                serde_json::to_value(players).map_err(|_| "在线玩家格式无效".into())
            }),
            cached_section(&RANKINGS_CACHE, rank_key, Duration::from_secs(30), empty_rankings.clone(), || async {
                let base = battle_report_base_url(&config)?;
                let users_url = format!("{base}/api/admin/users");
                let tiers_url = format!("{base}/api/tiers");
                let (users, tiers) = tokio::join!(
                    timeout(Duration::from_secs(10), report_read::get_json::<Value>("全量战力排行榜", &users_url)),
                    timeout(Duration::from_secs(8), report_read::get_json::<Value>("段位名称", &tiers_url))
                );
                let users = users.map_err(|_| "排行榜读取超时".to_string())?.map_err(|_| "排行榜服务暂不可用".to_string())?;
                let tiers = tiers.ok().and_then(Result::ok).unwrap_or(Value::Null);
                rankings_projection(&users, &tiers)
            }),
            cached_section(&REPORTS_CACHE, reports_key, Duration::from_secs(10), empty_reports.clone(), || async {
                let reports = timeout(Duration::from_secs(12), fetch_battle_reports(app.clone())).await
                    .map_err(|_| "战报读取超时".to_string())?
                    .map_err(|_| "战报聚合服务暂不可用".to_string())?;
                serde_json::to_value(reports).map(battle_reports_projection).map_err(|_| "战报格式无效".into())
            })
        )
    } else { (unrequested(Value::Null), unrequested(json!([])), unrequested(empty_rankings), unrequested(empty_reports)) };
    let lobby_available = rooms.available && (rooms.data["connected"] == true || rooms.data["localFresh"] == true);
    let lobby_message = if !rooms.message.is_empty() { rooms.message.as_str() }
        else if !lobby_available { "暂无可信房间快照" }
        else if rooms.data["connected"] != true { "仅本机房间快照，远端未连接" } else { "" };
    Ok(json!({"authenticated":account.is_some(), "user":account,"rememberedAccount":remembered,
        "network":network, "lobby":rooms.data,"lobbyAvailable":lobby_available,"lobbyMessage":lobby_message,"lobbyStale":rooms.stale,"lobbyUpdatedAt":rooms.updated_at,
        "players":players.data,"playersAvailable":players.available,"playersMessage":players.message,"playersStale":players.stale,"playersUpdatedAt":players.updated_at,
        "rankings":rankings.data["entries"],"rankingsTotal":rankings.data["totalUsers"],"rankingsScope":"all_users","rankingsSortBy":"combatPower","rankingsLimit":100,
        "rankingsAvailable":rankings.available,"rankingsMessage":rankings.message,"rankingsStale":rankings.stale,"rankingsUpdatedAt":rankings.updated_at,"rankingsTiersAvailable":rankings.data["tiersAvailable"],
        "battleReports":reports.data,"battleReportsAvailable":reports.available,"battleReportsMessage":reports.message,"battleReportsStale":reports.stale,
        "battleReportsUpdatedAt":reports.updated_at,"battleReportsAnnouncementsAvailable":null,"launcherVersion":env!("CARGO_PKG_VERSION"),
        "revision":REVISION.load(Ordering::Acquire)}))
}

fn credential(payload: &Value, field: &str, max: usize) -> Result<String, String> {
    let value = payload[field].as_str().ok_or_else(|| "账号或密码格式无效".to_string())?;
    if value.is_empty() || value.len() > max || value.contains('\0') { return Err("账号或密码长度无效".into()); }
    Ok(value.to_string())
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::{ffi::c_void, os::windows::io::AsRawHandle};
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};

    type Handle = *mut c_void;
    #[repr(C)] struct SecurityAttributes { length: u32, descriptor: *mut c_void, inherit: i32 }
    #[repr(C)] struct SidAndAttributes { sid: *mut c_void, attributes: u32 }
    #[repr(C)] struct TokenUser { user: SidAndAttributes }
    #[repr(C)] #[derive(Default)] struct FileTime { low: u32, high: u32 }
    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(process: Handle, access: u32, token: *mut Handle) -> i32;
        fn GetTokenInformation(token: Handle, class: i32, data: *mut c_void, len: u32, needed: *mut u32) -> i32;
        fn ConvertSidToStringSidW(sid: *mut c_void, text: *mut *mut u16) -> i32;
        fn ConvertStringSecurityDescriptorToSecurityDescriptorW(text: *const u16, revision: u32, descriptor: *mut *mut c_void, size: *mut u32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> Handle;
        fn CloseHandle(handle: Handle) -> i32;
        fn LocalFree(pointer: *mut c_void) -> *mut c_void;
        fn GetNamedPipeClientProcessId(pipe: Handle, pid: *mut u32) -> i32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
        fn QueryFullProcessImageNameW(process: Handle, flags: u32, path: *mut u16, len: *mut u32) -> i32;
        fn GetProcessTimes(process: Handle, created: *mut FileTime, exited: *mut FileTime, kernel: *mut FileTime, user: *mut FileTime) -> i32;
        fn GetExitCodeProcess(process: Handle, code: *mut u32) -> i32;
    }
    struct OwnedHandle(Handle);
    impl Drop for OwnedHandle { fn drop(&mut self) { unsafe { CloseHandle(self.0); } } }

    pub(super) fn sid() -> Result<String, String> {
        unsafe {
            let mut token = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), 8, &mut token) == 0 { return Err("无法读取当前用户".into()); }
            let token = OwnedHandle(token);
            let mut needed = 0;
            GetTokenInformation(token.0, 1, std::ptr::null_mut(), 0, &mut needed);
            if needed == 0 || needed > 64 * 1024 { return Err("用户标识大小无效".into()); }
            // usize 对齐保证 TokenUser 指针有效。
            let mut storage = vec![0usize; (needed as usize + std::mem::size_of::<usize>() - 1) / std::mem::size_of::<usize>()];
            if GetTokenInformation(token.0, 1, storage.as_mut_ptr().cast(), needed, &mut needed) == 0 { return Err("无法读取用户标识".into()); }
            let user = &*storage.as_ptr().cast::<TokenUser>();
            let mut text: *mut u16 = std::ptr::null_mut();
            if ConvertSidToStringSidW(user.user.sid, &mut text) == 0 { return Err("无法转换用户标识".into()); }
            let mut len = 0;
            while *text.add(len) != 0 && len < 512 { len += 1; }
            let result = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
            LocalFree(text.cast());
            Ok(result)
        }
    }

    fn create_pipe(name: &str, owner_sid: &str, first: bool) -> Result<NamedPipeServer, String> {
        let sddl: Vec<u16> = format!("D:P(A;;GA;;;{owner_sid})").encode_utf16().chain(Some(0)).collect();
        let mut descriptor = std::ptr::null_mut();
        unsafe {
            if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), 1, &mut descriptor, std::ptr::null_mut()) == 0 {
                return Err("无法建立本用户管道权限".into());
            }
            let mut attributes = SecurityAttributes { length: std::mem::size_of::<SecurityAttributes>() as u32, descriptor, inherit: 0 };
            let result = ServerOptions::new().first_pipe_instance(first).reject_remote_clients(true).max_instances(16)
                .in_buffer_size(MAX_REQUEST as u32).out_buffer_size(64 * 1024)
                .create_with_security_attributes_raw(name, (&mut attributes as *mut SecurityAttributes).cast());
            LocalFree(descriptor);
            result.map_err(|error| format!("本机大厅管道不可用：{error}"))
        }
    }

    pub(super) fn process_identity(pid: u32) -> Result<Attachment, String> {
        unsafe {
            let raw = OpenProcess(0x1000, 0, pid);
            if raw.is_null() { return Err("无法核验游戏进程".into()); }
            let process = OwnedHandle(raw);
            let mut path = vec![0u16; 32768];
            let mut len = path.len() as u32;
            if QueryFullProcessImageNameW(process.0, 0, path.as_mut_ptr(), &mut len) == 0 { return Err("无法核验游戏路径".into()); }
            let (mut created, mut exited, mut kernel, mut user) = (FileTime::default(), FileTime::default(), FileTime::default(), FileTime::default());
            let mut exit_code = 0;
            if GetProcessTimes(process.0, &mut created, &mut exited, &mut kernel, &mut user) == 0
                || GetExitCodeProcess(process.0, &mut exit_code) == 0 || exit_code != 259 { return Err("游戏进程已退出".into()); }
            Ok(Attachment { created: ((created.high as u64) << 32) | created.low as u64,
                path: PathBuf::from(String::from_utf16_lossy(&path[..len as usize])), nonce: String::new() })
        }
    }

    fn allowed_game_path(root: &Path, identity: &Attachment) -> Result<(), String> {
        let root = fs::canonicalize(root).map_err(|_| "游戏目录不可用".to_string())?;
        let path = fs::canonicalize(&identity.path).map_err(|_| "游戏路径不可用".to_string())?;
        if !path.starts_with(&root) { return Err("客户端不在受信任游戏目录".into()); }
        if !path.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("EE2X.exe")) {
            return Err("客户端不是受支持的游戏载荷".into());
        }
        if !sha256_file(&path).map_err(|_| "无法核验游戏构建".to_string())?.eq_ignore_ascii_case(BUILD_HASH) {
            return Err("游戏构建未获准使用大厅桥接".into());
        }
        Ok(())
    }

    fn allowed_game(app: &AppHandle, identity: &Attachment) -> Result<(), String> {
        let config = load_config(app).map_err(|_| "无法读取游戏配置".to_string())?;
        let root = if std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV).is_some() {
            std::env::var_os("EE2X_YH_NATIVE_GAME_ROOT").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(&config.game_dir))
        } else { PathBuf::from(&config.game_dir) };
        allowed_game_path(&root, identity)
    }

    fn authorize(app: &AppHandle, pid: u32, request: &Request) -> Result<bool, String> {
        let identity = process_identity(pid)?;
        let attachments = ATTACHED.get_or_init(|| Mutex::new(HashMap::new()));
        if request.operation == "AttachGame" {
            if request.payload["gamePid"].as_u64() != Some(pid as u64) { return Err("登记PID与管道客户端不一致".into()); }
            let nonce = credential(&request.payload, "launchNonce", 128)?;
            if nonce.len() < 16 || !nonce.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') { return Err("启动随机值无效".into()); }
            allowed_game(app, &identity)?;
            let mut attached = attachments.lock().map_err(|_| "登记状态不可用".to_string())?;
            attached.retain(|pid, old| process_identity(*pid).is_ok_and(|current| current.created == old.created && current.path == old.path));
            if attached.len() >= 8 && !attached.contains_key(&pid) { return Err("游戏登记数量超过限制".into()); }
            let newly_attached = !attached.get(&pid).is_some_and(|old| old.created == identity.created && old.path == identity.path);
            attached.insert(pid, Attachment { nonce, ..identity });
            return Ok(newly_attached);
        }
        let attached = attachments.lock().map_err(|_| "登记状态不可用".to_string())?;
        let old = attached.get(&pid).ok_or_else(|| "请先登记游戏进程".to_string())?;
        if old.created != identity.created || old.path != identity.path { return Err("游戏进程身份已变化".into()); }
        Ok(false)
    }

    async fn dispatch(app: &AppHandle, pid: u32, request: &Request) -> Result<Value, String> {
        let newly_attached = authorize(app, pid, request)?;
        match request.operation.as_str() {
            "AttachGame" => {
                let nonce = ATTACHED.get().and_then(|map| map.lock().ok()).and_then(|map| map.get(&pid).map(|item| item.nonce.clone())).unwrap_or_default();
                if newly_attached {
                    let handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = auth_startup(handle.clone(), false).await;
                        if AUTH_READY.load(Ordering::Acquire) {
                            schedule_live_match_discovery(handle, Some(pid));
                        }
                    });
                }
                Ok(json!({"attached":true,"gamePid":pid,"launchNonce":nonce}))
            }
            "DetachGame" => {
                if let Some(attached) = ATTACHED.get() { if let Ok(mut attached) = attached.lock() { attached.remove(&pid); } }
                Ok(json!({"detached":true}))
            }
            "GetState" => state(app, request.payload["includeLobby"].as_bool().unwrap_or(false)).await,
            "Login" => {
                let username = credential(&request.payload, "username", 256)?;
                let password = credential(&request.payload, "password", 1024)?;
                let remember = request.payload["rememberPassword"].as_bool().unwrap_or(false);
                if load_user(app).ok().flatten().is_some_and(|user| user.username != username) && has_running_identity_binding(app) {
                    return Err("实局进行中，请先结束对局再切换账号".into());
                }
                auth_login(app.clone(), username, password, remember, remember && request.payload["autoLogin"].as_bool().unwrap_or(false), "password".into()).await?;
                state(app, false).await
            }
            "Register" => {
                let username = credential(&request.payload, "username", 256)?;
                let password = credential(&request.payload, "password", 1024)?;
                let session = auth_register(app.clone(), username, password.clone(), String::new()).await?;
                let mut warning = None;
                if request.payload["rememberPassword"].as_bool().unwrap_or(false) {
                    let _guard = AUTH_MUTATION.lock().await;
                    if !load_user(app).ok().flatten().is_some_and(|current| current.token == session.token) {
                        return Err("注册成功，但当前账号已发生变化，请重新读取状态".into());
                    }
                    if save_auto_login_credential(app, &session.username, &password, false).is_err() {
                        warning = Some("注册成功，但记住密码保存失败，请在启动器内重新设置");
                    }
                }
                let mut result = state(app, false).await?;
                if let Some(warning) = warning { result["warning"] = json!(warning); }
                Ok(result)
            }
            "EnsureNetwork" => {
                if !AUTH_READY.load(Ordering::Acquire) { return Err("请先登录账号".into()); }
                let network = ensure_network(app.clone()).await?;
                Ok(json!({"network":network}))
            }
            _ => Err("操作不受支持".into()),
        }
    }

    async fn connection(app: AppHandle, mut pipe: NamedPipeServer) {
        let mut pid = 0;
        if unsafe { GetNamedPipeClientProcessId(pipe.as_raw_handle(), &mut pid) } == 0 || pid == 0 { return; }
        let request = match timeout(Duration::from_secs(5), read_request(&mut pipe)).await {
            Ok(Ok(request)) => request,
            _ => return,
        };
        let result = timeout(Duration::from_secs(60), dispatch(&app, pid, &request)).await;
        let response = match result {
            Ok(Ok(data)) => json!({"apiVersion":API_VERSION,"requestId":request.request_id,"success":true,"data":data}),
            Ok(Err(message)) => json!({"apiVersion":API_VERSION,"requestId":request.request_id,"success":false,"error":{"code":"REQUEST_REJECTED","message":message}}),
            Err(_) => json!({"apiVersion":API_VERSION,"requestId":request.request_id,"success":false,"error":{"code":"TIMEOUT","message":"请求处理超时，请查询当前状态后重试"}}),
        };
        if let Ok(mut bytes) = serde_json::to_vec(&response) {
            if bytes.len() > MAX_RESPONSE { return; }
            bytes.push(b'\n');
            let _ = timeout(Duration::from_secs(5), pipe.write_all(&bytes)).await;
        }
    }

    pub(super) async fn run(app: AppHandle) -> Result<(), String> {
        let owner_sid = sid()?;
        let name = format!(r"\\.\pipe\EE2X.Yuanhang.NativeLobby.v1.{owner_sid}");
        let permits = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
        let mut server = create_pipe(&name, &owner_sid, true)?;
        loop {
            server.connect().await.map_err(|_| "本机大厅管道连接失败".to_string())?;
            let next = create_pipe(&name, &owner_sid, false)?;
            let connected = std::mem::replace(&mut server, next);
            let Ok(permit) = permits.clone().try_acquire_owned() else { drop(connected); continue; };
            let handle = app.clone();
            tauri::async_runtime::spawn(async move { let _permit = permit; connection(handle, connected).await; });
        }
    }

    #[cfg(test)]
    mod transport_tests {
        use super::*;
        #[tokio::test]
        async fn sid_pipe_reports_real_client_and_transports_framed_json() {
            use tokio::net::windows::named_pipe::ClientOptions;
            let owner = sid().unwrap();
            let name = format!(r"\\.\pipe\EE2X.NativeLobby.Test.{}.{}", std::process::id(), chrono::Utc::now().timestamp_nanos_opt().unwrap());
            let mut server = create_pipe(&name, &owner, true).unwrap();
            let mut client = ClientOptions::new().open(&name).unwrap();
            timeout(Duration::from_secs(2), server.connect()).await.unwrap().unwrap();
            let mut pid = 0;
            assert_ne!(unsafe { GetNamedPipeClientProcessId(server.as_raw_handle(), &mut pid) }, 0);
            assert_eq!(pid, std::process::id());
            client.write_all(b"{\"apiVersion\":1,\"requestId\":\"t-1\",\"operation\":\"GetState\",\"payload\":{}}\n").await.unwrap();
            assert_eq!(timeout(Duration::from_secs(2), read_request(&mut server)).await.unwrap().unwrap().operation, "GetState");
            let identity = process_identity(pid).unwrap();
            assert!(allowed_game_path(identity.path.parent().unwrap(), &identity).is_err());
            server.write_all(b"{\"success\":false,\"error\":{\"code\":\"REQUEST_REJECTED\"}}\n").await.unwrap();
            drop(server);
            let mut response = Vec::new();
            // 服务端关闭单请求连接后，客户端仍能完整读取已写入的响应。
            let _ = timeout(Duration::from_secs(2), client.read_to_end(&mut response)).await.unwrap();
            assert!(response.ends_with(b"\n"));
            assert_eq!(serde_json::from_slice::<Value>(&response).unwrap()["error"]["code"], "REQUEST_REJECTED");
        }
    }
}

pub(super) async fn run(app: AppHandle) {
    #[cfg(windows)]
    if let Err(error) = platform::run(app).await { eprintln!("native lobby bridge: {error}"); }
    #[cfg(not(windows))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn parses_protocol_and_rejects_oversized_or_unknown_requests() {
        let mut valid = &b"{\"apiVersion\":1,\"requestId\":\"r-1\",\"operation\":\"GetState\",\"payload\":{}}\n"[..];
        assert_eq!(read_request(&mut valid).await.unwrap().operation, "GetState");
        let oversized = vec![b'x'; MAX_REQUEST + 1];
        assert!(matches!(read_request(&mut oversized.as_slice()).await, Err(message) if message.contains("16KiB")));
        let mut unknown = &b"{\"apiVersion\":1,\"requestId\":\"x\",\"operation\":\"RunCommand\"}\n"[..];
        assert!(read_request(&mut unknown).await.is_err());
    }
    #[test]
    fn public_account_never_serializes_tokens() {
        let session = UserSession { user_id:7,username:"player".into(),avatar:String::new(),token:"secret-token".into(),session_id:"private-session".into(),login_time:String::new() };
        let summary = account_summary(&session).to_string();
        assert!(!summary.contains("secret-token") && !summary.contains("private-session"));
        assert!(authenticated_account(false, Some(&session)).is_none());
        assert!(authenticated_account(true, Some(&session)).is_some());
        assert!(authenticated_account(true, None).is_none());
        assert_eq!(credential(&json!({"password":"a\u{0000}b"}), "password", 1024).unwrap_err(), "账号或密码长度无效");
    }
    #[test]
    fn stale_startup_cannot_claim_new_auth_generation() {
        let generation = AtomicU64::new(1);
        let captured_startup = generation.load(Ordering::Acquire);
        // 用户显式登录先取得认证锁并声明新意图，旧后台恢复随后才取得锁。
        assert!(claim_auth_generation(&generation, None));
        assert!(!claim_auth_generation(&generation, Some(captured_startup)));
        assert_eq!(generation.load(Ordering::Acquire), 2);
        // 新恢复可以领取当前代次，旧请求不能重复使用该代次。
        assert!(claim_auth_generation(&generation, Some(2)));
        assert!(!claim_auth_generation(&generation, Some(2)));
        assert_eq!(generation.load(Ordering::Acquire), 3);
    }
    #[test]
    fn full_ranking_keeps_offline_accounts_and_discards_private_columns() {
        let data = rankings_projection(&json!({"success":true,"users":[
            {"id":1,"username":"online","is_online":1,"combat_power":100,"wins":2},
            {"id":2,"username":"offline","is_online":0,"combat_power":800,"rank_tier":"S","rank_points":42,
                "token":"do-not-export","password":"private-hash","ip":"private-ip","remark":"private-note"},
            {"id":3,"username":"unrated"}
        ]}), &json!([{"id":"S","name":"S级"}])).unwrap();
        assert_eq!(data["totalUsers"], 3);
        assert_eq!(data["entries"][0]["username"], "offline");
        assert_eq!(data["entries"][0]["position"], 1);
        assert_eq!(data["entries"][0]["rankTierName"], "S级");
        assert!(data["entries"][2]["combatPower"].is_null());
        assert!(data["entries"][2]["wins"].is_null());
        assert!(!data.to_string().contains("private-") && !data.to_string().contains("do-not-export"));
        assert!(rankings_projection(&json!({"users":null}), &Value::Null).is_err());
    }
    #[test]
    fn battle_history_is_sorted_and_bounded_without_inventing_announcements() {
        let mut matches: Vec<_> = (0..70).map(|id| json!({"id":id,"date":1_700_000_000_000i64 + id * 1000})).collect();
        matches.push(json!({"id":"unknown-date"}));
        let output = battle_reports_projection(json!({"matches":matches,"tierChanges":[
            {"id":1,"date":"2026-01-01T00:00:00Z"}, {"id":2,"date":"2026-11-01T00:00:00Z"}],"reports":[],"liveSessions":[]}));
        assert_eq!(output["matches"].as_array().unwrap().len(), 50);
        assert_eq!(output["matches"][0]["id"], 69);
        assert_eq!(output["totals"]["matches"], 71);
        assert_eq!(output["tierChanges"][0]["id"], 2);
        assert_eq!(output["unknownDateCounts"]["matches"], 1);
        assert!(output["reports"].as_array().unwrap().is_empty());
    }
    #[test]
    fn room_summary_preserves_unknowns_instead_of_inventing_password_or_ping() {
        let summary = normalized_room(&json!({"id":"A","name":"observed","details":false,"members":[]}));
        for field in ["playerCount","memberCount","maxPlayers","passwordProtected","pingMs","mapWidth","mapHeight","epochStart","epochEnd"] {
            assert!(summary[field].is_null(), "{field}");
        }
        let details = normalized_room(&json!({"id":"B","name":"real","details":true,"mapType":"平原","gameType":"征服",
            "mapWidth":256,"mapHeight":128,"epochStart":1,"epochEnd":15,"members":[{"kind":"human"},{"kind":"computer"},{"kind":"observer"}]}));
        assert_eq!(details["playerCount"], 2);
        assert_eq!(details["memberCount"], 3);
        assert_eq!(details["epochEnd"], 15);
        let invalid = normalized_room(&json!({"details":true,"mapWidth":256,"epochStart":8,"epochEnd":2,"members":[{"kind":"unknown"}]}));
        assert!(invalid["playerCount"].is_null() && invalid["mapWidth"].is_null() && invalid["epochStart"].is_null());
    }
    #[tokio::test]
    async fn shared_cache_collapses_reads_and_marks_failed_refresh_stale() {
        use std::sync::atomic::AtomicUsize;
        let cache = AsyncMutex::new(None);
        let reads = AtomicUsize::new(0);
        let read = || async { reads.fetch_add(1, Ordering::SeqCst); tokio::task::yield_now().await; Ok(json!(["recorded"])) };
        let (first, second) = tokio::join!(
            cached_section(&cache,"source-a".into(),Duration::from_secs(30),json!([]),read),
            cached_section(&cache,"source-a".into(),Duration::from_secs(30),json!([]),read));
        assert!(first.available && second.available);
        assert_eq!(reads.load(Ordering::SeqCst), 1);
        let failed = cached_section(&cache,"source-a".into(),Duration::ZERO,json!([]),|| async { Err("unavailable".into()) }).await;
        assert!(!failed.available && failed.stale && failed.updated_at.is_some());
        assert_eq!(failed.data, json!(["recorded"]));
        let changed = cached_section(&cache,"source-b".into(),Duration::ZERO,json!([]),|| async { Err("unavailable".into()) }).await;
        assert!(!changed.available && !changed.stale && changed.updated_at.is_none());
        assert_eq!(changed.data, json!([]));
    }
    #[cfg(windows)]
    #[test]
    fn current_process_identity_and_sid_are_observable() {
        let current = platform::process_identity(std::process::id()).unwrap();
        assert!(current.created > 0 && current.path.is_absolute());
        assert!(platform::sid().unwrap().starts_with("S-1-"));
    }
}
