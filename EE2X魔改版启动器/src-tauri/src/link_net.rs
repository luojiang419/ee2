// 游戏专用联机组件：领取凭证，管理直连、中转和转发三个进程，并在游戏启动后载入房间公告截获模块。
// 联机服务器只负责联机；账号和用户数据仍由用户服务器管理。
use super::*;
use std::sync::atomic::AtomicU64;

const SERVER: &str = "https://129.204.32.182:27443/api/link/session";
const CERT: &[u8] = include_bytes!("../resources/link/server.crt");
const ISSUER: &str = "a0837ca5a80fd083e07484fe5b2ff0f23873262747b2db0e76ffd686b2ac816b";
const DIRECT: &str = "ee2x-net-direct.exe";
const RELAY: &str = "ee2x-net-relay.exe";
const LINK: &str = "ee2xlink.exe";
const INJECT: &str = "ee2x-lobby-hook.exe";
const FILES: [(&str, &str); 6] = [("easytier-core.exe", DIRECT), ("easytier-core.exe", RELAY), ("Packet.dll", "Packet.dll"),
    (LINK, LINK), (INJECT, INJECT), ("advhook.dll", "advhook.dll")];

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Route { host: String, port: u16, slots: u8, direct_name: String, direct_secret: String, relay_name: String, relay_secret: String }

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Session { user_id: i64, player_id: u8, membership_id: String, device_key: String, expires_at: i64, skew_ms: i64, route: Route }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Member { player_id: u8, device_key: String }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reply {
    player_id: u8, membership_id: String, issuer: String, server_time: i64,
    members: Vec<Member>, revoked: Vec<u8>, ticket: Option<String>, expires_at: Option<i64>, relay: Option<Route>,
}

enum Failure { Status(u16, String), Network(String) }
impl Failure {
    fn text(self) -> String { match self { Failure::Status(_, m) | Failure::Network(m) => m } }
}

static CURRENT: Mutex<Option<Session>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static NOTICE: Mutex<String> = Mutex::new(String::new());
static FIREWALL_PENDING: AtomicBool = AtomicBool::new(false);

fn current() -> Option<Session> { CURRENT.lock().ok()?.clone() }
pub(super) fn notice(text: &str) { if let Ok(mut slot) = NOTICE.lock() { *slot = text.into(); } }
fn directory<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let path = app_data_dir(app)?.join("runtime/link");
    fs::create_dir_all(&path)?;
    Ok(path)
}

#[cfg(windows)]
mod process {
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
    use windows_sys::Win32::System::Threading::*;

    pub fn named(names: &[&str]) -> Vec<(u32, String)> {
        let mut found = Vec::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE { return found; }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut more = Process32FirstW(snapshot, &mut entry);
            while more != 0 {
                let end = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                if let Some(hit) = names.iter().find(|n| n.eq_ignore_ascii_case(&name)) { found.push((entry.th32ProcessID, hit.to_string())); }
                more = Process32NextW(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
        }
        found
    }
    fn image(pid: u32) -> Option<PathBuf> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() { return None; }
            let mut text = [0u16; 1024];
            let mut size = text.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, text.as_mut_ptr(), &mut size);
            CloseHandle(handle);
            (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&text[..size as usize])))
        }
    }
    /// 只认本启动器目录里的进程，不碰玩家自己运行的同名程序。
    pub fn ours(directory: &Path, names: &[&str]) -> Vec<(u32, String)> {
        let wanted = directory.canonicalize().ok();
        named(names).into_iter().filter(|(pid, _)| wanted.is_some()
            && image(*pid).and_then(|p| p.parent()?.canonicalize().ok()) == wanted).collect()
    }
    pub fn stop(pid: u32) {
        unsafe {
            let handle = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, 0, pid);
            if handle.is_null() { return; }
            TerminateProcess(handle, 0);
            WaitForSingleObject(handle, 3000);
            CloseHandle(handle);
        }
    }
}
#[cfg(not(windows))]
mod process {
    use std::path::Path;
    pub fn named(_: &[&str]) -> Vec<(u32, String)> { Vec::new() }
    pub fn ours(_: &Path, _: &[&str]) -> Vec<(u32, String)> { Vec::new() }
    pub fn stop(_: u32) {}
}

fn games() -> Vec<u32> { process::named(&["EE2X.exe", "EE2.exe"]).into_iter().map(|p| p.0).collect() }
fn running(directory: &Path, name: &str) -> bool { !process::ours(directory, &[name]).is_empty() }
fn stop_processes(directory: &Path) {
    for (pid, _) in process::ours(directory, &[LINK, DIRECT, RELAY, INJECT]) { process::stop(pid); }
}

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder().tls_built_in_root_certs(false).add_root_certificate(reqwest::Certificate::from_pem(CERT)?)
        .no_proxy().connect_timeout(Duration::from_secs(6)).timeout(Duration::from_secs(12)).build()?)
}

async fn call(token: &str, mut body: Value) -> std::result::Result<Reply, Failure> {
    body["protocol"] = json!("link-v1");
    let response = client().map_err(|e| Failure::Network(e.to_string()))?
        .post(SERVER).header("Authorization", format!("Bearer {token}")).json(&body).metered().await
        .map_err(|_| Failure::Network("无法连接联机服务器，请检查网络后重试。".into()))?;
    let status = response.status().as_u16();
    if status != 200 {
        let message = response.json::<Value>().await.ok().and_then(|v| v["message"].as_str().map(str::to_string));
        return Err(Failure::Status(status, message.unwrap_or_else(|| format!("联机服务器返回 HTTP {status}"))));
    }
    let reply: Reply = response.json().await.map_err(|_| Failure::Network("联机服务器回复无效。".into()))?;
    if !reply.issuer.eq_ignore_ascii_case(ISSUER) { return Err(Failure::Network("联机服务器身份不符，请更新启动器。".into())); }
    Ok(reply)
}

fn replace(path: &Path, text: &str) -> Result<()> {
    if fs::read_to_string(path).is_ok_and(|old| old == text) { return Ok(()); }
    let temporary = path.with_extension("new");
    fs::write(&temporary, text)?;
    fs::rename(temporary, path)?;
    Ok(())
}

fn save(directory: &Path, session: &Session, reply: &Reply) -> Result<()> {
    let mut members: Vec<String> = reply.members.iter().map(|m| format!("{} {}", m.player_id, m.device_key)).collect();
    members.extend(reply.revoked.iter().map(|id| format!("{id} -")));
    replace(&directory.join("members.txt"), &(members.join("\n") + "\n"))?;
    if let Some(ticket) = &reply.ticket { replace(&directory.join("ticket.txt"), ticket)?; }
    replace(&directory.join("session.json"), &serde_json::to_string(session)?)
}

fn spawn(directory: &Path, name: &str, log: &str, args: &[String]) -> Result<()> {
    let output = fs::File::create(directory.join(log))?;
    let mut command = Command::new(directory.join(name));
    command.args(args).current_dir(directory).stdin(Stdio::null()).stderr(output.try_clone()?).stdout(output);
    #[cfg(windows)] command.creation_flags(CREATE_NO_WINDOW);
    command.spawn().map_err(|error| anyhow!("联机组件 {name} 无法启动（可能被安全软件拦截）：{error}"))?;
    Ok(())
}

fn network_args(session: &Session, relay_only: bool) -> Vec<String> {
    // 仅直连开放双栈。系统禁用 IPv6 时沿用原 IPv4 参数。
    let ipv6 = !relay_only && std::net::UdpSocket::bind("[::]:0").is_ok()
        && std::net::TcpListener::bind("[::]:0").is_ok();
    transport_args(session, relay_only, ipv6)
}

fn transport_args(session: &Session, relay_only: bool, ipv6: bool) -> Vec<String> {
    let route = &session.route;
    let (name, secret, net, port, rpc) = if relay_only { (&route.relay_name, &route.relay_secret, 78, 27100, 15899) }
        else { (&route.direct_name, &route.direct_secret, 77, 27000, 15889) };
    let mut args: Vec<String> = ["--network-name", name, "--network-secret", secret, "--no-tun", "--disable-ipv6", if ipv6 { "false" } else { "true" },
        "-i", &format!("10.{net}.0.{}", session.player_id), "--hostname", &format!("p{}", session.player_id),
        "-r", &format!("127.0.0.1:{rpc}"), "--console-log-level", "warn"].iter().map(|s| s.to_string()).collect();
    let server = format!("{}:{}", route.host, route.port);
    if relay_only { args.extend(["--disable-p2p".into(), "true".into(), "--no-listener".into(), "-p".into(), format!("tcp://{server}")]); }
    else {
        args.extend(["-l", "udp://0.0.0.0:0", "tcp://0.0.0.0:0"].map(String::from));
        if ipv6 { args.extend(["udp://[::]:0", "tcp://[::]:0"].map(String::from)); }
        args.push("-p".into());
        args.extend([format!("udp://{server}"), format!("tcp://{server}")]);
    }
    for id in (1..=route.slots).filter(|id| *id != session.player_id) {
        args.extend(["--port-forward".into(), format!("udp://127.0.0.1:{}/10.{net}.0.{id}:{port}", port + id as u16)]);
    }
    args
}

fn start_missing(directory: &Path, session: &Session) -> Result<()> {
    if !running(directory, DIRECT) { spawn(directory, DIRECT, "direct.log", &network_args(session, false))?; }
    if !running(directory, RELAY) { spawn(directory, RELAY, "relay.log", &network_args(session, true))?; }
    if !running(directory, LINK) {
        let peers = (1..=session.route.slots).map(|id| id.to_string()).collect::<Vec<_>>().join(",");
        let _ = fs::rename(directory.join("link.log"), directory.join("link-previous.log"));
        spawn(directory, LINK, "link.log", &["link", "--peers", &peers, "--key", "id.key", "--ticket", "ticket.txt", "--members", "members.txt",
            "--issuer", ISSUER, "--dual", "--clock-offset-ms", &session.skew_ms.to_string()].map(String::from))?;
    }
    Ok(())
}

fn prepare<R: Runtime>(app: &AppHandle<R>, directory: &Path) -> Result<()> {
    for (source, target) in FILES {
        let from = resource_candidates(app, &format!("link/{source}")).into_iter().find(|p| p.is_file())
            .ok_or_else(|| anyhow!("缺少联机组件 {source}，可能被安全软件删除，请重新安装启动器。"))?;
        let dest = directory.join(target);
        // 联机模块重新编译后大小可能不变，尤其是 advhook.dll。
        if matches!(target, LINK | INJECT | "advhook.dll") {
            if !dest.exists() || fs::read(&from)? != fs::read(&dest)? {
                fs::copy(&from, &dest)?;
            }
        } else {
            copy_if_missing_or_changed(&from, &dest)?;
        }
    }
    Ok(())
}

// 防火墙配置是辅助步骤，部分旧系统查询规则很慢。超时后让原任务继续，不重复提权。
async fn prepare_firewall(directory: &Path) {
    if directory.join("firewall-2").exists() || is_isolated_environment()
        || FIREWALL_PENDING.swap(true, Ordering::AcqRel) { return; }
    notice("正在配置联机");
    let path = directory.to_owned();
    let task = tokio::task::spawn_blocking(move || {
        allow_firewall(&path);
        FIREWALL_PENDING.store(false, Ordering::Release);
    });
    let _ = timeout(Duration::from_secs(8), task).await;
}

/// 首次使用时一次性加入防火墙规则；玩家拒绝也能联机，只是不再重复询问。
fn allow_firewall(directory: &Path) {
    let marker = directory.join("firewall-2");
    if marker.exists() || is_isolated_environment() { return; }
    // 先清掉同一程序的旧规则：玩家以前在弹窗里点过“取消”会留下阻止规则。
    // 提权启动的参数上限约 2000 字符，目录只写一次。
    let rules = format!("$ErrorActionPreference='Stop';$d='{}';foreach($n in '{DIRECT}','{RELAY}','{LINK}'){{$p=Join-Path $d $n;Get-NetFirewallApplicationFilter -Program $p -ea 0|Get-NetFirewallRule|Remove-NetFirewallRule;New-NetFirewallRule -DisplayName \"EE2X $n\" -Action Allow -Program $p|Out-Null}}",
        powershell_quote(&directory.to_string_lossy()));
    use base64::Engine;
    let utf16: Vec<u8> = rules.encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);
    let script = format!("$ErrorActionPreference='Stop'; $p=Start-Process powershell.exe -ArgumentList '-NoProfile','-EncodedCommand','{encoded}' -WindowStyle Hidden -Verb RunAs -Wait -PassThru; exit $p.ExitCode");
    let allowed = run_hidden_command_with_status("powershell.exe", &["-NoProfile", "-Command", &script], None).is_ok_and(|r| r.0);
    let _ = fs::write(marker, if allowed { "allowed" } else { "declined" });
}

async fn join(directory: &Path, token: &str, user_id: i64, device_key: String, known: Option<Route>) -> std::result::Result<Session, Failure> {
    let reply = call(token, json!({ "action": "join", "deviceKey": device_key })).await?;
    let (Some(_), Some(expires_at), Some(route)) = (&reply.ticket, reply.expires_at, reply.relay.clone().or(known)) else {
        return Err(Failure::Network("联机服务器没有返回完整凭证。".into()));
    };
    let session = Session { user_id, player_id: reply.player_id, membership_id: reply.membership_id.clone(), device_key, expires_at,
        skew_ms: reply.server_time - Utc::now().timestamp_millis(), route };
    save(directory, &session, &reply).map_err(|e| Failure::Network(e.to_string()))?;
    Ok(session)
}

async fn heartbeat(directory: &Path, token: &str, session: &mut Session) -> std::result::Result<(), Failure> {
    let reply = call(token, json!({ "action": "heartbeat", "membershipId": session.membership_id, "expiresAt": session.expires_at })).await?;
    if let (Some(_), Some(expires)) = (&reply.ticket, reply.expires_at) { session.expires_at = expires; }
    save(directory, session, &reply).map_err(|e| Failure::Network(e.to_string()))
}

// 进程创建成功时端口不一定已绑定。只看本次启动的日志前缀，避免反复读取整场日志。
// 两代游戏可能在同一局域网上使用不同的公告端口。单端口旧组件不能视为就绪。
fn dual_port_ready(log: &str, player: u8) -> bool {
    let marker = format!("STAGE link_ready id={player} peers=[");
    let Some((before, rest)) = log.split_once(&marker) else { return false };
    let Some((peers, _)) = rest.split_once(']') else { return false };
    let endpoints: std::collections::HashSet<_> = before.lines()
        .filter_map(|line| line.split_once("STAGE endpoint ").map(|(_, address)| address.trim()))
        .collect();
    !peers.is_empty() && peers.split(',').all(|peer| {
        let Ok(id) = peer.trim().parse::<u8>() else { return false };
        id != 0 && id != player && [16060, 26000].iter().all(|port|
            endpoints.contains(format!("127.0.1.{id}:{port}").as_str()))
    })
}

fn ready_for_player(directory: &Path, player: u8) -> bool {
    let Ok(file) = fs::File::open(directory.join("link.log")) else { return false };
    let mut prefix = Vec::new();
    if file.take(65536).read_to_end(&mut prefix).is_err() { return false; }
    dual_port_ready(&String::from_utf8_lossy(&prefix), player)
}

#[cfg(test)]
#[test]
fn requires_both_game_ports_for_every_peer() {
    let log = "1 STAGE endpoint 127.0.1.3:26000\n2 STAGE endpoint 127.0.1.3:16060\n3 STAGE link_ready id=1 peers=[3] dup=false dual=true";
    assert!(dual_port_ready(log, 1));
    assert!(!dual_port_ready(log, 3));
    assert!(!dual_port_ready(&log.replace("16060", "26000"), 1));
    assert!(!dual_port_ready(&log.replace("[3]", "[3, 4]"), 1));
    assert!(!dual_port_ready(&log.replace("26000", "26001"), 1));
}

fn transport_running(directory: &Path) -> bool {
    running(directory, DIRECT) || running(directory, RELAY)
}

pub(super) async fn start(app: &AppHandle, user: &UserSession) -> Result<()> {
    let directory = directory(app)?;
    let user_id = user.user_id as i64;
    // 启动器重开时沿用仍在运行的组件，正在进行的对局不会断开。
    if let Some(mut old) = fs::read_to_string(directory.join("session.json")).ok().and_then(|s| serde_json::from_str::<Session>(&s).ok()) {
        if old.user_id == user_id && !games().is_empty() && running(&directory, LINK) && heartbeat(&directory, &user.token, &mut old).await.is_ok() {
            start_missing(&directory, &old)?;
            activate(app, old);
            return Ok(());
        }
    }
    GENERATION.fetch_add(1, Ordering::AcqRel);
    if let Ok(mut slot) = CURRENT.lock() { *slot = None; }
    stop_processes(&directory);
    prepare(app, &directory)?;
    prepare_firewall(&directory).await;
    notice("正在连接");
    let _ = fs::remove_file(directory.join("id.key"));
    let mut keygen = Command::new(directory.join(LINK));
    keygen.args(["keygen", "--out", "id.key"]).current_dir(&directory);
    #[cfg(windows)] keygen.creation_flags(CREATE_NO_WINDOW);
    let output = keygen.output().map_err(|e| anyhow!("联机组件无法运行（可能被安全软件拦截）：{e}"))?;
    let device_key = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if device_key.len() != 64 { return Err(anyhow!("联机组件没有生成设备密钥。")); }
    let session = join(&directory, &user.token, user_id, device_key, None).await.map_err(|e| anyhow!(e.text()))?;
    if let Err(error) = start_missing(&directory, &session) {
        stop_processes(&directory);
        return Err(error);
    }
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !running(&directory, LINK) || !transport_running(&directory) { break; }
        if ready_for_player(&directory, session.player_id) {
            activate(app, session);
            return Ok(());
        }
    }
    stop_processes(&directory);
    Err(anyhow!("联机组件未完成双端口初始化（16060 / 26000），请检查端口占用和 link.log。"))
}

fn activate(app: &AppHandle, session: Session) {
    if let Ok(mut slot) = CURRENT.lock() { *slot = Some(session); }
    notice("");
    let generation = GENERATION.fetch_add(1, Ordering::AcqRel) + 1;
    tauri::async_runtime::spawn(maintain(app.clone(), generation));
    tauri::async_runtime::spawn(watch_game(app.clone(), generation));
}

async fn maintain(app: AppHandle, generation: u64) {
    let Ok(directory) = directory(&app) else { return };
    loop {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let _guard = NETWORK_ENSURE.lock().await;
        if GENERATION.load(Ordering::Acquire) != generation || EXIT_STARTED.load(Ordering::Acquire) { return; }
        let (Some(mut session), Ok(Some(user))) = (current(), load_user(&app)) else { continue };
        if session.user_id != user.user_id as i64 { return; }
        let outcome = heartbeat(&directory, &user.token, &mut session).await;
        if GENERATION.load(Ordering::Acquire) != generation { return; }
        match outcome {
            Ok(()) => notice(""),
            Err(Failure::Status(409, _)) => {
                let before = session.player_id;
                match join(&directory, &user.token, session.user_id, session.device_key.clone(), Some(session.route.clone())).await {
                    Ok(next) => { if next.player_id != before { stop_processes(&directory); } session = next; }
                    Err(error) => notice(&error.text()),
                }
            }
            Err(Failure::Status(403, message)) => { notice(&message); stop(&app).await; return; }
            // 联机或账号服务器短暂故障时保留现有连接。
            Err(error) => notice(&error.text()),
        }
        if GENERATION.load(Ordering::Acquire) != generation { return; }
        if let Err(error) = start_missing(&directory, &session) { notice(&error.to_string()); }
        if let Ok(mut slot) = CURRENT.lock() { *slot = Some(session); }
    }
}

async fn watch_game(app: AppHandle, generation: u64) {
    let Ok(directory) = directory(&app) else { return };
    let mut handled: Vec<u32> = Vec::new();
    while GENERATION.load(Ordering::Acquire) == generation {
        let mut pids = games();
        pids.sort_unstable();
        if pids.is_empty() { handled.clear(); }
        if !pids.is_empty() && pids != handled {
            let mut command = tokio::process::Command::new(directory.join(INJECT));
            command.arg("20").current_dir(&directory).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
            #[cfg(windows)] command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
            match command.output().await {
                Ok(output) => {
                    let _ = fs::write(directory.join("hook.log"), format!("{} {:?} {}", Utc::now().to_rfc3339(), output.status.code(), String::from_utf8_lossy(&output.stdout)));
                    if output.status.success() { handled = pids; }
                }
                Err(error) => { let _ = fs::write(directory.join("hook.log"), error.to_string()); notice("房间公告模块无法运行，可能被安全软件拦截。"); }
            }
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

pub(super) async fn stop<R: Runtime>(app: &AppHandle<R>) {
    GENERATION.fetch_add(1, Ordering::AcqRel);
    let session = CURRENT.lock().ok().and_then(|mut slot| slot.take());
    if let (Some(session), Ok(Some(user))) = (session, load_user(app)) {
        let _ = timeout(Duration::from_secs(3), call(&user.token, json!({ "action": "leave", "membershipId": session.membership_id }))).await;
    }
    if let Ok(directory) = directory(app) { stop_processes(&directory); let _ = fs::remove_file(directory.join("session.json")); }
}

/// 退出启动器时：游戏仍在运行就保留联机，否则一并关闭。
pub(super) async fn stop_if_idle<R: Runtime>(app: &AppHandle<R>) { if games().is_empty() { stop(app).await; } }

// 进程重启后旧计数不能作为新会话的基线。
fn traffic_totals(directory: &Path, pid: u32) -> Option<(u64, u64)> {
    let data = fs::read_to_string(directory.join("traffic.dat")).ok()?;
    let mut fields = data.split_whitespace();
    if fields.next()?.parse::<u32>().ok()? != pid { return None; }
    let tx = fields.next()?.parse().ok()?;
    let rx = fields.next()?.parse().ok()?;
    fields.next().is_none().then_some((tx, rx))
}

pub(super) fn snapshot<R: Runtime>(app: &AppHandle<R>, user_id: i64) -> NetworkSnapshot {
    let session = current().filter(|s| s.user_id == user_id);
    let link = session.as_ref().and_then(|s| {
        let dir = directory(app).ok()?;
        let (pid, _) = process::ours(&dir, &[LINK]).into_iter().next()?;
        (transport_running(&dir) && ready_for_player(&dir, s.player_id)).then_some((dir, pid))
    });
    let connected = link.is_some();
    let totals = link.as_ref().and_then(|(dir, pid)| traffic_totals(dir, *pid));
    let notice = NOTICE.lock().map(|n| n.clone()).unwrap_or_default();
    NetworkSnapshot {
        traffic: traffic::totals(),
        connected,
        status: if connected { if notice.is_empty() { "已连接".into() } else { format!("已连接（{notice}）") } } else if !notice.is_empty() { notice } else { "未启动".into() },
        mode: "专用联机".into(),
        virtual_ip: session.map(|s| format!("127.0.1.{}", s.player_id)).unwrap_or_default(),
        adapter_name: link.map(|(_, pid)| format!("ee2xlink-{pid}")).unwrap_or_default(),
        tx_total_bytes: totals.map(|t| t.0), rx_total_bytes: totals.map(|t| t.1), tx_fallback_bps: None, rx_fallback_bps: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn traffic_requires_current_pid_and_complete_counters() {
        let dir = std::env::temp_dir().join(format!("ee2x-traffic-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("traffic.dat");
        fs::write(&path, "42 5000000000 73").unwrap();
        assert_eq!(traffic_totals(&dir, 42), Some((5000000000, 73)));
        assert_eq!(traffic_totals(&dir, 43), None);
        for bad in ["42 1", "42 -1 2", "42 1 2 3"] {
            fs::write(&path, bad).unwrap();
            assert_eq!(traffic_totals(&dir, 42), None);
        }
        fs::remove_file(path).unwrap();
        assert_eq!(traffic_totals(&dir, 42), None);
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn readiness_requires_matching_player_and_current_log() {
        let dir = std::env::temp_dir().join(format!("ee2x-ready-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("link.log");
        fs::write(&log, "STAGE identity_ok id=3\n").unwrap();
        assert!(!ready_for_player(&dir, 3));
        fs::write(&log, "STAGE link_ready id=30 peers=[1,2]\n").unwrap();
        assert!(!ready_for_player(&dir, 3));
        assert!(!ready_for_player(&dir, 30));
        fs::write(&log, "STAGE endpoint 127.0.1.1:26000\nSTAGE endpoint 127.0.1.1:16060\nSTAGE link_ready id=30 peers=[1]\n").unwrap();
        assert!(ready_for_player(&dir, 30));
        fs::remove_file(log).unwrap();
        assert!(!ready_for_player(&dir, 30));
        fs::remove_dir(dir).unwrap();
    }
    #[test]
    fn routes_every_slot_except_self_and_accepts_pinned_certificate() {
        let route = Route { host: "h".into(), port: 1, slots: 40, direct_name: "d".into(), direct_secret: "s".into(), relay_name: "r".into(), relay_secret: "t".into() };
        let session = Session { user_id: 1, player_id: 3, membership_id: "m".into(), device_key: "k".into(), expires_at: 0, skew_ms: 0, route };
        let args = network_args(&session, false);
        assert_eq!(args.iter().filter(|a| *a == "--port-forward").count(), 39);
        assert!(args.contains(&"udp://127.0.0.1:27040/10.77.0.40:27000".to_string()));
        assert!(!args.iter().any(|a| a.contains("10.77.0.3:")));
        assert!(network_args(&session, true).contains(&"udp://127.0.0.1:27101/10.78.0.1:27100".to_string()));
        let dual = transport_args(&session, false, true);
        let legacy = transport_args(&session, false, false);
        let relay = network_args(&session, true);
        assert!(dual.windows(2).any(|w| w == ["--disable-ipv6", "false"]));
        for proto in ["udp", "tcp"] {
            assert!(dual.contains(&format!("{proto}://[::]:0")));
            assert!(dual.contains(&format!("{proto}://0.0.0.0:0")));
        }
        for args in [&legacy, &relay] {
            assert!(args.windows(2).any(|w| w == ["--disable-ipv6", "true"]));
            assert!(!args.iter().any(|a| a.contains("[::]")));
        }
        assert!(relay.contains(&"--no-listener".to_string()));
        assert!(relay.windows(2).any(|w| w == ["--disable-p2p", "true"]));
        client().unwrap();
    }
    #[tokio::test]
    #[ignore = "需要访问联机服务器"]
    async fn server_certificate_and_login_check() {
        match call("invalid-token", json!({ "action": "join", "deviceKey": "1".repeat(64) })).await {
            Err(Failure::Status(401, _)) => {}
            Err(error) => panic!("{}", error.text()),
            Ok(_) => panic!("无效登录不应通过"),
        }
    }
}
