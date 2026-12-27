use super::*;
static ENABLED: AtomicBool = AtomicBool::new(false);
static STARTED: AtomicBool = AtomicBool::new(false);
static GAME_ROOT: Mutex<String> = Mutex::new(String::new());
static PHASE: Mutex<(String, Option<Instant>)> = Mutex::new((String::new(), None));

pub(super) fn observe_phase(phase: &str) {
    *PHASE.lock().unwrap_or_else(|e|e.into_inner()) = (phase.into(), Some(Instant::now()));
}

#[tauri::command]
pub(super) fn voice_set_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled && load_user(&app).map_err(|e| e.to_string())?.is_none() {
        return Err("请先登录后开启语音".into());
    }
    if enabled {
        *GAME_ROOT.lock().map_err(|e|e.to_string())? = load_config(&app)
            .map_err(|e|e.to_string())?.game_dir.replace('/', "\\").to_lowercase();
    }
    ENABLED.store(enabled, Ordering::Release);
    if !STARTED.swap(true, Ordering::AcqRel) {
        // Win32只读取按键，不注册/吞掉游戏的T键；游戏失焦或松键立即发布false。
        std::thread::spawn(move || { let mut previous = String::new(); let mut last = Instant::now(); loop {
            if ENABLED.load(Ordering::Acquire) {
                let (pressed, in_game) = input_state();
                let (phase, at) = PHASE.lock().unwrap_or_else(|e|e.into_inner()).clone();
                let phase = if at.is_some_and(|at|at.elapsed() < Duration::from_secs(5)) { phase } else { "unknown".into() };
                let payload = json!({ "pressed": pressed, "inGame": in_game, "phase": phase });
                let fingerprint = payload.to_string();
                if fingerprint != previous || last.elapsed() >= Duration::from_millis(200) {
                    let _ = app.emit("voice-input", payload); previous = fingerprint; last = Instant::now();
                }
                std::thread::sleep(Duration::from_millis(20));
            } else { std::thread::sleep(Duration::from_millis(200)); }
        }});
    }
    Ok(())
}

#[cfg(windows)]
fn input_state() -> (bool, bool) {
    use windows_sys::Win32::{UI::{Input::KeyboardAndMouse::GetAsyncKeyState,
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId}},
        System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION},
        Foundation::CloseHandle};
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        if pid == 0 { return (false, false); }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return (false, false); }
        let mut path = vec![0u16; 32768]; let mut len = path.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 { return (false, false); }
        let image = String::from_utf16_lossy(&path[..len as usize]).to_lowercase();
        let root = GAME_ROOT.lock().unwrap_or_else(|e|e.into_inner());
        let in_game = game_image_allowed(&image, &root);
        (in_game && GetAsyncKeyState(0x54) < 0, in_game)
    }
}
#[cfg(not(windows))]
fn input_state() -> (bool, bool) { (false, false) }

fn game_image_allowed(image: &str, root: &str) -> bool {
    let image = image.trim_start_matches(r"\\?\");
    !root.is_empty() && image.starts_with(&format!("{}\\", root.trim_end_matches('\\')))
        && ["ee2.exe", "ee2x.exe", "empire earth ii.exe", "ee2x-win8-10.exe", "ee2.ee2x-windows8-fix.exe"]
            .contains(&image.rsplit('\\').next().unwrap_or(""))
}

// 房间控制和续签复用固定TLS端点，不接受前端自定义服务地址。
#[tauri::command]
pub(super) async fn voice_rooms(app: AppHandle, payload: Value) -> Result<Value, String> {
    let action = payload["action"].as_str().ok_or("缺少语音房间操作")?;
    if !["list", "create", "join", "invite", "invite-team", "decline", "kick", "leave"].contains(&action) {
        return Err("不支持的语音房间操作".into());
    }
    voice_request(app, payload, false).await
}

#[tauri::command]
pub(super) async fn voice_session(app: AppHandle, leave: bool, room_id: Option<String>, membership_id: Option<String>) -> Result<Value, String> {
    voice_request(app, json!({ "action": if leave { "leave" } else { "authorize" },
        "roomId": room_id, "membershipId": membership_id }), !leave).await
}

async fn voice_request(app: AppHandle, mut payload: Value, rewrite_url: bool) -> Result<Value, String> {
    let user = load_user(&app).map_err(|e|e.to_string())?.ok_or("请先登录")?;
    let config = load_config(&app).map_err(|e|e.to_string())?;
    payload["protocol"] = json!("rooms-v2");
    let request = if cfg!(test) && config.user_server_url.starts_with("http://127.0.0.1:") { http_client().post(format!("{}/api/voice/session", config.user_server_url.trim_end_matches('/'))) } else { super::voice_signal::authorization_request() };
    let response = request
        .header("X-EE2X-Voice-Transport", "pinned-v1").bearer_auth(&user.token).json(&payload)
        .timeout(Duration::from_secs(4)).metered().await.map_err(|_| "语音服务连接超时，请稍后重试")?;
    let status = response.status();
    let mut value: Value = response.json().await.map_err(|_| "语音服务尚未升级")?;
    if !status.is_success() { return Err(value["message"].as_str().unwrap_or("语音服务暂不可用").to_string()); }
    if rewrite_url { if let Some(url)=value["url"].as_str() { value["url"]=Value::String(super::voice_signal::client_url(url).await?); } }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "只读记录真实游戏前台和T键；须显式指定报告与游戏目录"]
    fn native_game_input_probe() {
        use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError},
            UI::{WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId}, Input::KeyboardAndMouse::GetAsyncKeyState},
            System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION}};
        let output = PathBuf::from(std::env::var_os("EE2X_VOICE_GAME_INPUT_REPORT").expect("独立报告路径"));
        assert!(!output.exists());
        let root = fs::canonicalize(std::env::var_os("EE2X_VOICE_GAME_ROOT").unwrap()).unwrap();
        *GAME_ROOT.lock().unwrap() = root.to_string_lossy().trim_start_matches(r"\\?\").to_lowercase();
        let started = Instant::now(); let mut events = Vec::new(); let mut previous = Value::Null;
        let (mut pressed, mut released, mut lost_focus) = (false, false, false);
        while started.elapsed() < Duration::from_secs(60) {
            let (talk, game) = input_state();
            let (pid, name, error, raw_t) = unsafe {
                let mut pid = 0; GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
                let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                let mut path = vec![0u16;32768]; let mut len = path.len() as u32;
                let ok = if handle.is_null() { 0 } else { QueryFullProcessImageNameW(handle,0,path.as_mut_ptr(),&mut len) };
                let error = if ok == 0 { GetLastError() } else { 0 };
                let name = if ok != 0 { String::from_utf16_lossy(&path[..len as usize]).rsplit('\\').next().unwrap_or("").to_string() } else { String::new() };
                if !handle.is_null() { CloseHandle(handle); }
                (pid, name, error, GetAsyncKeyState(0x54) < 0)
            };
            let state = json!({"game":game,"pressed":talk,"rawT":raw_t,"foregroundPid":pid,"imageName":name,"queryError":error});
            if state != previous { events.push(json!({"ms":started.elapsed().as_millis(),"state":state})); previous=state; }
            if pressed && !talk { released=true; } if pressed && !game { lost_focus=true; } pressed |= talk;
            fs::write(&output,serde_json::to_vec_pretty(&json!({"pressed":pressed,"released":released,"lostFocus":lost_focus,"events":events})).unwrap()).unwrap();
            if pressed && released && lost_focus { break; }
            std::thread::sleep(Duration::from_millis(20));
        }
        println!("game input pressed={pressed} released={released} lostFocus={lost_focus}");
        assert!(pressed && released && lost_focus, "必须观察到游戏内T按下、松开及切出游戏");
    }
    #[tauri::command]
    fn native_runtime_report(app: AppHandle, report: Value) -> Result<(), String> {
        let path = std::env::var_os("EE2X_VOICE_NATIVE_RUNTIME").ok_or("仅用于独立原生实传验收")?;
        fs::write(path, serde_json::to_vec_pretty(&report).unwrap()).map_err(|e| e.to_string())?;
        if report["done"] == true { app.exit(0); } Ok(())
    }
    #[test]
    #[ignore = "真实Tauri/Win32/系统音频及本机SFU；使用独立资料目录和合成账号"]
    fn native_runtime_voice_probe() {
        let output = PathBuf::from(std::env::var_os("EE2X_VOICE_NATIVE_RUNTIME").expect("独立输出路径"));
        assert!(!output.exists());
        let profile = output.with_extension("profile");
        assert!(!profile.exists()); fs::create_dir_all(&profile).unwrap();
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, &profile);
        let mut context = tauri::generate_context!();
        context.config_mut().identifier = "com.ee2x.voice-native-runtime".into();
        context.config_mut().build.dev_url = Some("http://127.0.0.1:1421".parse().unwrap());
        context.config_mut().app.windows.clear();
        let app = tauri::Builder::default().any_thread()
            .invoke_handler(tauri::generate_handler![native_runtime_report, voice_set_enabled, voice_session])
            .setup(|app| {
                let config: AppConfig = serde_json::from_value(json!({
                    "gameDir": std::env::var("EE2X_VOICE_GAME_ROOT").expect("真实游戏目录"),
                    "userServerUrl": "http://127.0.0.1:17883", "autoConnect": false,
                    "liveSandboxAutoStart": false, "recordingPluginEnabled": false
                }))?;
                write_json(&config_path(app.handle())?, &config)?;
                let user: UserSession = serde_json::from_value(json!({ "userId":1,"username":"原生语音测试",
                    "avatar":"","token":"test-player-1","sessionId":"native-voice-qa","loginTime":Utc::now().to_rfc3339() }))?;
                save_user(app.handle(), &user)?; AUTH_READY.store(true, Ordering::Release);
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("scripts/voice-native-qa.html".into()))
                    .title("原生游戏语音验证 · 合成账号 · 本地服务").inner_size(720.0, 520.0).build()?;
                if let Ok(phase) = std::env::var("EE2X_VOICE_NATIVE_PHASE_FIXTURE") {
                    std::thread::spawn(move || loop { observe_phase(&phase); std::thread::sleep(Duration::from_millis(300)); });
                } else { tauri::async_runtime::spawn(lobby::watch(app.handle().clone())); }
                let handle = app.handle().clone();
                std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(180)); handle.exit(0); });
                Ok(())
            }).build(context).unwrap();
        app.run_return(|_,_|{});
        ENABLED.store(false, Ordering::Release);
        let report: Value = read_json(&output).expect("原生窗口须写回实传报告");
        println!("{}", report);
        assert_eq!(report["connectedEver"], true);
        assert_eq!(report["nativeInputSeen"], true);
    }
    #[tauri::command]
    fn native_probe_report(app: AppHandle, report: Value) -> Result<(), String> {
        let path = std::env::var_os("EE2X_VOICE_NATIVE_PROBE").ok_or("仅用于显式本机验收")?;
        fs::write(path, serde_json::to_vec_pretty(&report).unwrap()).map_err(|e|e.to_string())?;
        app.exit(0); Ok(())
    }
    #[test]
    #[ignore = "需显式提供独立输出路径；只检测本机默认麦克风，不保存录音"]
    fn native_webview_microphone_probe() {
        let path = PathBuf::from(std::env::var_os("EE2X_VOICE_NATIVE_PROBE").expect("提供独立输出路径"));
        assert!(!path.exists(), "验收路径必须是新的文件");
        let mut context = tauri::generate_context!();
        context.config_mut().identifier = "com.ee2x.voice-native-probe".into();
        context.config_mut().build.dev_url = Some("http://127.0.0.1:1421".parse().unwrap());
        context.config_mut().app.windows.clear();
        let manual = std::env::var_os("EE2X_VOICE_NATIVE_PROBE_MANUAL").is_some();
        let timeout_ms = if manual { 180_000 } else { 8_000 };
        let app = tauri::Builder::default().any_thread()
            .invoke_handler(tauri::generate_handler![native_probe_report])
            .setup(move |app| {
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("index.html".into()))
                    .title("语音本机能力检测 · 不保存录音").inner_size(480.0, 320.0)
                    .initialization_script(r#"
                        window.addEventListener('DOMContentLoaded',()=>{setTimeout(async()=>{
                         const run=async()=>{
                          const permission=await navigator.permissions.query({name:'microphone'}).then(p=>p.state).catch(()=> 'unknown');
                          const probe = navigator.mediaDevices?.getUserMedia({audio:{deviceId:'default',echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}})
                            .then(stream=>{const s=stream.getAudioTracks()[0].getSettings();stream.getTracks().forEach(t=>t.stop());return {available:true,echoCancellation:s.echoCancellation,noiseSuppression:s.noiseSuppression,autoGainControl:s.autoGainControl,channelCount:s.channelCount,sampleRate:s.sampleRate};})
                            .catch(e=>({available:false,error:e.name}));
                          const microphone=await Promise.race([probe||Promise.resolve({available:false,error:'media-devices-unavailable'}),new Promise(r=>setTimeout(()=>r({available:false,error:'permission-or-device-timeout'}),PROBE_TIMEOUT))]);
                          await __TAURI_INTERNALS__.invoke('native_probe_report',{report:{origin:location.origin,secureContext:isSecureContext,permission,microphone}});
                         };
                         if(PROBE_MANUAL){
                          document.body.innerHTML='<main style="padding:28px;font:18px system-ui;color:#d9f6ed;background:#123039;height:100vh;box-sizing:border-box"><h2>检测系统默认麦克风</h2><p>仅读取设备能力，立即关闭采集，不保存录音，不上传声音。</p><button id="voice-probe-start" style="padding:12px 18px">检测麦克风</button><p>如果出现麦克风权限请求，请本人选择允许。</p></main>';
                          document.getElementById('voice-probe-start').onclick=run;
                         }else{await run();}
                        },100);},{once:true});
                    "#.replace("PROBE_TIMEOUT", &timeout_ms.to_string()).replace("PROBE_MANUAL", if manual { "true" } else { "false" })).build()?;
                let handle = app.handle().clone();
                std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(timeout_ms + 5000)); handle.exit(1); });
                Ok(())
            }).build(context).expect("构建独立原生测试窗口");
        let code = app.run_return(|_,_|{});
        assert_eq!(code, 0, "原生测试窗口未在期限内返回");
        let report: Value = read_json(&path).expect("原生窗口未返回能力信息；检查Vite 1421及本机WebView2运行环境");
        println!("{}", report);
        assert_eq!(report["secureContext"], true);
        assert_eq!(report["microphone"]["available"], true);
        assert_eq!(report["microphone"]["echoCancellation"], true);
    }
    #[test]
    fn only_configured_game_can_trigger_ptt() {
        assert!(game_image_allowed(r"g:\game\ee2x.exe", r"g:\game"));
        assert!(game_image_allowed(r"\\?\g:\game\bin\ee2.exe", r"g:\game"));
        for (image, root) in [(r"g:\game-other\ee2x.exe", r"g:\game"),
            (r"c:\fake\ee2x.exe", r"g:\game"), (r"g:\game\notepad.exe", r"g:\game"), ("ee2x.exe", "")] {
            assert!(!game_image_allowed(image, root));
        }
    }
}
