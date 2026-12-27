use super::*;
use std::sync::{Mutex, OnceLock};
use tokio::io::{AsyncBufReadExt, BufReader};

fn cache() -> &'static Mutex<Value> {
    static CACHE: OnceLock<Mutex<Value>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(json!({"rooms": [], "complete": false})))
}

fn last_room() -> &'static Mutex<Value> {
    static ROOM: OnceLock<Mutex<Value>> = OnceLock::new();
    ROOM.get_or_init(|| Mutex::new(Value::Null))
}

// 仅作为双端实测证据。SID尚未证明能区分连续两局，不能直接用作结算键。
pub fn room_evidence(process_id: &Value) -> Value {
    let Ok(room) = last_room().lock() else { return Value::Null; };
    let age = Utc::now().timestamp_millis() - room["sampledAt"].as_i64().unwrap_or(0);
    if room["processId"] == *process_id && (0..120000).contains(&age) { room.clone() } else { Value::Null }
}

// 同一大厅复用连接池，避免每两秒重新建立连接；请求总超时包含响应体读取。
fn lobby_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| reqwest::Client::builder()
        .user_agent(concat!("EE2X-Yuanhang-Launcher/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3)).timeout(Duration::from_secs(8))
        .build().expect("lobby http client"))
}

async fn read_remote<T: serde::de::DeserializeOwned>(app: &AppHandle, channel: &'static str,
    request: reqwest::RequestBuilder) -> Option<T> {
    let started = std::time::Instant::now();
    let result = async {
        let response = request.metered().await.map_err(|error|
            if error.is_timeout() { "timeout".to_string() } else { format!("transport: {error}") })?;
        let status = response.status();
        if !status.is_success() { return Err(format!("HTTP {}", status.as_u16())); }
        response.json::<T>().await.map_err(|error| format!("response decode: {error}"))
    }.await;
    match result {
        Ok(value) => Some(value),
        Err(error) => {
            // 仅记录端点类别、耗时和错误，不写入令牌或响应中的玩家数据。
            static LAST_LOG: OnceLock<Mutex<std::collections::HashMap<&'static str, std::time::Instant>>> = OnceLock::new();
            if let Ok(mut logs) = LAST_LOG.get_or_init(|| Mutex::new(std::collections::HashMap::new())).lock() {
                if logs.get(channel).is_none_or(|last| last.elapsed() >= Duration::from_secs(30)) {
                    logs.insert(channel, std::time::Instant::now());
                    append_identity_watch_log(app, format!("lobby {channel} failed after {}ms: {error}", started.elapsed().as_millis()));
                }
            }
            None
        }
    }
}

#[derive(Deserialize)]
struct RemoteRooms { rooms: Vec<Value> }

/// 刚读到的明确阶段；供较慢的状态循环优先采用，避免旧样本覆盖新状态。
pub(super) fn fresh_phase() -> Option<String> {
    let sample = cache().lock().ok()?;
    let age = chrono::Utc::now().timestamp_millis() - sample["sampledAt"].as_i64()?;
    if !(0..=3000).contains(&age) { return None; }
    sample["phase"].as_str().map(str::to_owned)
}

/// 阶段一变化就唤醒状态循环立即上报，不等待下一轮 5 秒轮询。
fn report_phase_change(app: &AppHandle, phase: &str) {
    static LAST: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
    if super::presence_status(phase).is_none() {
        return;
    }
    if super::load_user(app).ok().flatten().is_none() {
        return;
    }
    {
        let Ok(mut last) = LAST.lock() else { return; };
        if *last == phase { return; }
        *last = phase.to_owned();
    }
    super::wake_presence();
}

pub async fn watch(app: AppHandle) {
    loop {
        if let Err(error) = watch_process(&app).await {
            append_identity_watch_log(&app, format!("lobby probe: {error}"));
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
}

async fn watch_process(app: &AppHandle) -> Result<(), String> {
    let config = load_config(app).map_err(|e| e.to_string())?;
    let script = resource_candidates(app, "presence/Read-LobbyRooms.ps1").into_iter()
        .find(|p| p.exists()).ok_or("大厅采集资源缺失")?;
    let mut command = tokio::process::Command::new("powershell.exe");
    command.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(script).arg("-GameRoot").arg(&config.game_dir).arg("-Watch")
        .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
    #[cfg(windows)] command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("大厅采集输出不可用")?;
    let mut lines = BufReader::new(stdout).lines();
    let mut room_stream: Option<String> = None;
    let mut stream_owner = String::new();
    let mut sequence = 0u64;
    let mut legacy = false;
    let mut previous = String::new();
    let mut last_sent = std::time::Instant::now() - Duration::from_secs(60);
    let mut last_probe_error = std::time::Instant::now() - Duration::from_secs(60);
    loop {
        let line = tokio::time::timeout(Duration::from_secs(20), lines.next_line()).await
            .map_err(|_| "大厅采集超时")?.map_err(|e| e.to_string())?;
        let Some(line) = line else { break; };
        let Ok(mut sample) = serde_json::from_str::<Value>(&line) else { continue; };
        if sample["complete"] != true {
            if sample["error"].is_string() && last_probe_error.elapsed() >= Duration::from_secs(30) {
                let reason: String = sample["error"].as_str().unwrap_or_default().chars().take(200).collect();
                append_identity_watch_log(app, format!("lobby detail unavailable: {reason}"));
                last_probe_error = std::time::Instant::now();
            }
            continue;
        }
        let now = chrono::Utc::now().timestamp_millis();
        let sampled = sample["sampledAt"].as_i64().unwrap_or(now);
        if now - sampled > 3000 || sampled > now + 1000 { continue; }
        sample["sampledAt"] = json!(sampled);
        super::voice::observe_phase(sample["phase"].as_str().unwrap_or("unknown"));
        if sample["phase"] == "room" && sample["rooms"].as_array().is_some_and(|rooms| rooms.len() == 1 && rooms[0]["details"] == true) {
            let continuous = cache().lock().map_err(|e| e.to_string())?["phase"] == "room";
            let mut last = last_room().lock().map_err(|e| e.to_string())?;
            if continuous && last["processId"] == sample["processId"]
                && last.pointer("/rooms/0/id") == sample.pointer("/rooms/0/id") {
                sample["startTicket"] = last["startTicket"].clone();
            }
            *last = sample.clone();
        } else if matches!(sample["phase"].as_str(), Some("offline" | "lobby" | "menu")) {
            *last_room().lock().map_err(|e| e.to_string())? = Value::Null;
        }
        *cache().lock().map_err(|e| e.to_string())? = sample.clone();
        report_phase_change(app, sample["phase"].as_str().unwrap_or("unknown"));
        let Some(session) = load_user(app).map_err(|e| e.to_string())? else { continue; };
        let rooms = sample["rooms"].clone();
        if stream_owner != session.token {
            stream_owner = session.token.clone();
            room_stream = None;
            legacy = false;
            previous.clear();
        }
        let base = config.user_server_url.trim_end_matches('/');
        if room_stream.is_none() && !legacy {
            let opened = lobby_client().post(format!("{base}/api/lobby/rooms/stream"))
                .bearer_auth(&session.token).metered().await;
            match opened {
                Ok(r) if r.status().is_success() => {
                    room_stream = r.json::<Value>().await.ok()
                        .and_then(|v| v["stream"].as_str().map(str::to_owned));
                    if room_stream.is_none() { continue; }
                    sequence = 0;
                }
                Ok(r) if r.status().as_u16() == 404 => legacy = true,
                _ => continue,
            }
        }
        let fingerprint = format!("{}:{}:{}", session.username, sample["phase"], rooms);
        if fingerprint == previous && (legacy || sample["phase"] != "room" || sample["startTicket"].is_string()) && last_sent.elapsed() < Duration::from_secs(10) { continue; }
        sequence += 1;
        let mut payload = json!({"rooms": rooms, "phase": sample["phase"]});
        if let Some(stream) = &room_stream {
            payload["stream"] = json!(stream);
            payload["sequence"] = json!(sequence);
        }
        let response = lobby_client().post(format!("{base}/api/lobby/rooms/snapshot"))
            .bearer_auth(&session.token).json(&payload)
            .timeout(Duration::from_secs(3)).metered().await;
        let reason = match &response {
            Ok(response) => format!("HTTP {}", response.status().as_u16()),
            Err(error) if error.is_timeout() => "timeout".to_string(),
            Err(_) => "transport".to_string(),
        };
        let confirmed = match response {
            Ok(r) if r.status().is_success() && legacy => true,
            Ok(r) if r.status().is_success() => {
                if let Ok(ack) = r.json::<Value>().await {
                    let saved = ack["stream"].as_str() == room_stream.as_deref()
                        && ack["sequence"].as_u64() == Some(sequence);
                    if saved && sample["phase"] == "room" {
                        last_room().lock().map_err(|e| e.to_string())?["startTicket"] = ack["startTicket"].clone();
                    }
                    saved
                } else { false }
            }
            Ok(r) if r.status().as_u16() == 409 => {
                room_stream = None;
                previous.clear();
                false
            }
            _ => false,
        };
        if confirmed {
            previous = fingerprint;
            last_sent = std::time::Instant::now();
        } else {
            previous.clear();
            if last_probe_error.elapsed() >= Duration::from_secs(30) {
                append_identity_watch_log(app, format!("lobby snapshot upload failed: {reason}"));
                last_probe_error = std::time::Instant::now();
            }
            // 服务暂不可用时降频；前端仍可显示明确标注的本机实测数据。
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    }
    let _ = child.wait().await;
    Ok(())
}

#[tauri::command]
pub async fn fetch_lobby_rooms(app: AppHandle) -> Result<Value, String> {
    let config = load_config(&app).map_err(|e| e.to_string())?;
    let session = load_user(&app).map_err(|e| e.to_string())?;
    let base = config.user_server_url.trim_end_matches('/');
    let waiting = async {
        match session {
            Some(session) => read_remote::<RemoteRooms>(&app, "waiting",
                lobby_client().get(format!("{base}/api/lobby/rooms")).bearer_auth(session.token)).await,
            None => None,
        }
    };
    let live = read_remote::<LiveMatchSessionsResponse>(&app, "live",
        lobby_client().get(format!("{base}/api/live-match/sessions")));
    let (remote, live) = tokio::join!(waiting, live);
    // 网络等待期间可能已离房，合并时使用最新本机快照。
    let local = cache().lock().map_err(|e| e.to_string())?.clone();
    let now = chrono::Utc::now().timestamp_millis();
    let age = now - local["sampledAt"].as_i64().unwrap_or(0);
    let local_fresh = local["complete"] == true && (0..15000).contains(&age);
    let connected = remote.is_some();
    let mut rooms = remote.map(|remote| remote.rooms).unwrap_or_default();
    if local_fresh {
        for item in local["rooms"].as_array().into_iter().flatten() {
            let mut item = item.clone();
            item["updatedAt"] = local["sampledAt"].clone();
            item["stale"] = json!(false);
            if let Some(index) = rooms.iter().position(|r| r["id"] == item["id"]) {
                if item["details"] == true || rooms[index]["details"] != true {
                    // Local room details arrive without account data. Retain only avatar matches
                    // for the same slot, game name and player kind from the server response.
                    if let (Some(local_members), Some(remote_members)) =
                        (item["members"].as_array_mut(), rooms[index]["members"].as_array()) {
                        for member in local_members {
                            if let Some(remote) = remote_members.iter().find(|remote|
                                remote["slot"] == member["slot"] && remote["name"] == member["name"]
                                    && remote["kind"] == member["kind"]) {
                                member["avatar"] = remote["avatar"].clone();
                            }
                        }
                    }
                    rooms[index] = item;
                }
            } else { rooms.push(item); }
        }
    }
    let live_sessions = live.map(|value| value.sessions);
    Ok(json!({"rooms":rooms, "liveSessions":live_sessions, "connected":connected, "localFresh":local_fresh,
        "sampledAt":local["sampledAt"], "phase":local["phase"]}))
}
