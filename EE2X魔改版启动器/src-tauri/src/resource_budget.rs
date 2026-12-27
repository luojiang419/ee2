//! 模型独立预算：原生枚举游戏，游戏时终止模型进程树，普通失焦只暂停绘制，不影响账号及赛后链路。
use super::*;

static GAME_RUNNING: AtomicBool = AtomicBool::new(true);
static WINDOW_ACTIVE: AtomicBool = AtomicBool::new(true);
static LAUNCH_GRACE: Mutex<Option<Instant>> = Mutex::new(None);
static GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static REVISION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
#[cfg(windows)]
static MODEL_JOBS: Mutex<Vec<isize>> = Mutex::new(Vec::new());

pub(super) fn enabled() -> bool { cfg!(feature = "model-experience") }
pub(super) fn generation() -> u64 { GENERATION.load(Ordering::Acquire) }
pub(super) fn suspended() -> bool {
    !enabled() || GAME_RUNNING.load(Ordering::Acquire)
}

#[tauri::command]
pub(super) fn get_model_resource_budget() -> Value {
    json!({"enabled":enabled(),"gameRunning":GAME_RUNNING.load(Ordering::Acquire),
        "suspended":suspended(),"paused":suspended()||!WINDOW_ACTIVE.load(Ordering::Acquire),"resourceGeneration":generation(),"windowActive":WINDOW_ACTIVE.load(Ordering::Acquire),"maxFps":60,"maxDpr":2,
        "workerCpuPercent":20,"workerMemoryMiB":512,"workerMaxProcesses":4,"mathThreads":1,"revision":REVISION.load(Ordering::Acquire)})
}

#[tauri::command]
pub(super) fn report_model_runtime(app:AppHandle,phase:String,model:Option<String>) {
    if !enabled() || !["mount","loading-model","model-loaded","compiling","compile-fallback","ready","failed","dispose"].contains(&phase.as_str()) {return;}
    let Ok(root)=app_data_dir(&app) else{return;};
    let model=model.filter(|id|id.len()<=100&&id.chars().all(|c|c.is_ascii_alphanumeric()||c=='-'));
    let path=root.join("runtime/model-lifecycle.json");
    let mut rows:Vec<Value>=read_json(&path).unwrap_or_default();
    rows.push(json!({"at":Utc::now(),"phase":phase,"model":model,"budget":get_model_resource_budget()}));
    if rows.len()>40 {rows.drain(..rows.len()-40);}
    let _=write_json_atomic(&path,&rows);
}

fn publish<R: Runtime>(app: &AppHandle<R>) {
    REVISION.fetch_add(1,Ordering::AcqRel);
    if suspended() { GENERATION.fetch_add(1,Ordering::AcqRel);terminate_jobs(); }
    let _ = app.emit("model-resource-budget", get_model_resource_budget());
}

pub(super) fn window_activity<R: Runtime>(app: &AppHandle<R>, active: bool) {
    if WINDOW_ACTIVE.swap(active, Ordering::AcqRel) != active { publish(app); }
}

pub(super) fn before_game_launch<R: Runtime>(app: &AppHandle<R>) {
    *LAUNCH_GRACE.lock().unwrap_or_else(|e|e.into_inner()) = Some(Instant::now()+Duration::from_secs(10));
    GAME_RUNNING.store(true,Ordering::Release);
    publish(app);
}

pub(super) async fn watch(app: AppHandle) {
    loop {
        let handle=app.clone();
        let running=tauri::async_runtime::spawn_blocking(move || {
            load_config(&handle).and_then(|config|game_running_in(Path::new(&config.game_dir))).unwrap_or(true)
        }).await.unwrap_or(true);
        let grace=LAUNCH_GRACE.lock().unwrap_or_else(|e|e.into_inner()).is_some_and(|until|Instant::now()<until);
        let running=running||grace;
        if GAME_RUNNING.swap(running,Ordering::AcqRel)!=running { publish(&app); }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

pub(super) fn game_running_in(root: &Path) -> Result<bool> {
    Ok(game_process_in(root, ProcessQuery::Any)?.is_some())
}

// 入口程序可以在对局开始前退出。这里只判断是否继续轮询，身份仍由已有本机槽位探针校验。
pub(super) fn bound_game_running(root: &Path, launch_pid: u32) -> bool {
    game_process_in(root, ProcessQuery::Bound(launch_pid)).map(|found| found.is_some()).unwrap_or(true)
}

pub(super) fn capture_process(root: &Path) -> Result<Option<(u32, u32)>> {
    game_process_in(root, ProcessQuery::Capture)
}

#[derive(Clone, Copy)]
enum ProcessQuery { Any, Bound(u32), Capture }

#[cfg(windows)]
fn game_process_in(root: &Path, query: ProcessQuery) -> Result<Option<(u32, u32)>> {
    use windows_sys::Win32::{Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
        System::{Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW,
            PROCESSENTRY32W, TH32CS_SNAPPROCESS},
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION}}};
    if root.as_os_str().is_empty() { return Ok(None); }
    let root = root.to_string_lossy().trim_start_matches(r"\\?\").replace('/', "\\").to_lowercase();
    let prefix = format!("{}\\", root.trim_end_matches('\\'));
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE { return Err(anyhow!("无法枚举游戏进程")); }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut has = Process32FirstW(snapshot, &mut entry);
        let mut found = None;
        let mut capture = Vec::new();
        while has != 0 {
            let n = entry.szExeFile.iter().position(|v| *v == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..n]).to_lowercase();
            let ids = (entry.th32ProcessID, entry.th32ParentProcessID);
            let candidate = match query {
                ProcessQuery::Bound(pid) => {
                    if entry.th32ProcessID == pid { found = Some(ids); break; }
                    entry.th32ParentProcessID == pid && name == "ee2x.exe"
                }
                ProcessQuery::Capture => name == "ee2x.exe",
                ProcessQuery::Any => ["ee2.exe","ee2x.exe","empire earth ii.exe","ee2x-win8-10.exe",
                    "ee2.ee2x-windows8-fix.exe"].contains(&name.as_str()),
            };
            if candidate {
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, entry.th32ProcessID);
                if process.is_null() {
                    if matches!(query, ProcessQuery::Any) { found = Some(ids); break; }
                } else {
                    let mut buffer = vec![0u16; 32768];
                    let mut length = buffer.len() as u32;
                    let ok = QueryFullProcessImageNameW(process, 0, buffer.as_mut_ptr(), &mut length);
                    CloseHandle(process);
                    let image = String::from_utf16_lossy(&buffer[..length as usize]).trim_start_matches(r"\\?\").to_lowercase();
                    if ok != 0 && image.starts_with(&prefix) {
                        if matches!(query, ProcessQuery::Capture) {
                            let in_patch = image[prefix.len()..].starts_with("unofficial patch files\\");
                            capture.push((ids, in_patch));
                        } else { found = Some(ids); break; }
                    } else if ok == 0 && matches!(query, ProcessQuery::Any) {
                        found = Some(ids); break;
                    }
                }
            }
            has = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        // 同时存在根目录入口和补丁子进程时，只把已运行的子进程交给原身份探针。
        if matches!(query, ProcessQuery::Capture) {
            if capture.iter().any(|(_, in_patch)| *in_patch) { capture.retain(|(_, in_patch)| *in_patch); }
            return Ok(if capture.len() == 1 { Some(capture[0].0) } else { None });
        }
        Ok(found)
    }
}

#[cfg(not(windows))]
fn game_process_in(_root: &Path, _query: ProcessQuery) -> Result<Option<(u32, u32)>> { Ok(None) }

pub(super) fn terminate_jobs() {
    #[cfg(windows)]
    for job in MODEL_JOBS.lock().unwrap_or_else(|e|e.into_inner()).iter() {
        unsafe { windows_sys::Win32::System::JobObjects::TerminateJobObject(*job as _,0); }
    }
}

pub(super) struct ModelProcess {
    child: Child,
    #[cfg(windows)] job: isize,
}

impl ModelProcess {
    pub(super) fn spawn(command: &mut Command) -> Result<Self> {
        if suspended() { return Err(anyhow!("游戏运行中，模型任务已休眠")); }
        // 小模型转换不需要BLAS按机器核心数创建线程池；限制同时约束所有派生转换器。
        for name in ["OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS","NUMEXPR_NUM_THREADS","VECLIB_MAXIMUM_THREADS"] {command.env(name,"1");}
        #[cfg(windows)] command.creation_flags(CREATE_NO_WINDOW|0x00004000); // BELOW_NORMAL_PRIORITY_CLASS
        let mut child=command.spawn()?;
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::{Foundation::CloseHandle,System::JobObjects::*};
            unsafe {
                let job=CreateJobObjectW(std::ptr::null(),std::ptr::null());
                if job.is_null() {let _=child.kill();let _=child.wait();return Err(anyhow!("无法创建模型进程树约束"));}
                let mut limits:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=std::mem::zeroed();
                limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
                limits.JobMemoryLimit=512*1024*1024;limits.BasicLimitInformation.ActiveProcessLimit=4;
                let ok=SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits as *const _ as _,std::mem::size_of_val(&limits) as u32);
                let cpu=JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {ControlFlags:JOB_OBJECT_CPU_RATE_CONTROL_ENABLE|JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,Anonymous:JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 {CpuRate:2000}};
                let capped=SetInformationJobObject(job,JobObjectCpuRateControlInformation,&cpu as *const _ as _,std::mem::size_of_val(&cpu) as u32);
                if ok==0 || capped==0 || AssignProcessToJobObject(job,child.as_raw_handle() as _)==0 {CloseHandle(job);let _=child.kill();let _=child.wait();return Err(anyhow!("无法约束模型子进程，已拒绝运行"));}
                let job=job as isize;MODEL_JOBS.lock().unwrap_or_else(|e|e.into_inner()).push(job);
                let mut result=Self{child,job};
                if suspended(){let _=result.kill();return Err(anyhow!("模型任务因游戏启动已取消"));}
                Ok(result)
            }
        }
        #[cfg(not(windows))] { Ok(Self{child}) }
    }
    pub(super) fn take_stdin(&mut self)->Option<std::process::ChildStdin>{self.child.stdin.take()}
    pub(super) fn take_stdout(&mut self)->Option<std::process::ChildStdout>{self.child.stdout.take()}
    pub(super) fn id(&self)->u32{self.child.id()}
    pub(super) fn try_wait(&mut self)->std::io::Result<Option<std::process::ExitStatus>> {self.child.try_wait()}
    pub(super) fn wait(&mut self)->std::io::Result<std::process::ExitStatus> {self.child.wait()}
    pub(super) fn kill(&mut self)->std::io::Result<()> {
        #[cfg(windows)] unsafe { windows_sys::Win32::System::JobObjects::TerminateJobObject(self.job as _,0); }
        self.child.kill()
    }
}
impl Drop for ModelProcess {
    fn drop(&mut self) {
        let _=self.kill();let _=self.child.wait();
        #[cfg(windows)] {
            let mut jobs=MODEL_JOBS.lock().unwrap_or_else(|e|e.into_inner());jobs.retain(|job|*job!=self.job);
            unsafe {windows_sys::Win32::Foundation::CloseHandle(self.job as _);}
        }
    }
}

#[cfg(all(test,windows))]
mod tests {
    use super::*;
    use std::os::windows::{io::AsRawHandle,process::CommandExt};
    static TEST_LOCK:Mutex<()>=Mutex::new(());

    #[test]
    #[ignore = "由隔离子进程夹具调用"]
    fn fixture_wait() {
        if let Some(file)=std::env::var_os("EE2X_MODEL_CHILD_FILE") {
            let child=Command::new("ping.exe").args(["-t","127.0.0.1"]).creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
            fs::write(file,child.id().to_string()).unwrap();
        }
        std::thread::sleep(Duration::from_secs(60));
    }

    fn fixture_command()->Command {
        let mut command=Command::new(std::env::current_exe().unwrap());
        command.args(["--exact","resource_budget::tests::fixture_wait","--ignored","--nocapture"]);
        command
    }

    #[test]
    fn foreground_budget_never_overrides_game_suspend() {
        let _guard=TEST_LOCK.lock().unwrap();
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        assert!(!suspended());assert_eq!(get_model_resource_budget()["maxFps"],60);
        before_game_launch(app.handle());assert!(suspended());
        window_activity(app.handle(),false);window_activity(app.handle(),true);
        assert!(suspended(),"切回启动器不能在游戏运行期间恢复模型");
        GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
        assert!(!suspended());
        let before=generation();window_activity(app.handle(),false);assert!(!suspended());assert_eq!(get_model_resource_budget()["paused"],true);assert_eq!(generation(),before);
        window_activity(app.handle(),true);assert!(!suspended());assert_eq!(get_model_resource_budget()["paused"],false);assert_eq!(generation(),before);
    }

    #[test]
    #[ignore = "由入口退出隔离测试调用"]
    fn fixture_handoff_entry() {
        let executable = std::env::var_os("EE2X_TEST_HANDOFF_EXE").unwrap();
        Command::new(executable).args(["--exact", "resource_budget::tests::fixture_handoff_game", "--ignored"])
            .creation_flags(CREATE_NO_WINDOW).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
    }

    #[test]
    #[ignore = "由入口退出隔离测试调用"]
    fn fixture_handoff_game() {
        let root = std::env::current_exe().unwrap().parent().unwrap().to_owned();
        fs::write(root.join("child-pid"), std::process::id().to_string()).unwrap();
        for _ in 0..200 {
            if root.join("stop").exists() { break; }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn exited_entry_keeps_only_its_own_game_in_the_configured_root() {
        let _guard = TEST_LOCK.lock().unwrap();
        let directory = std::env::temp_dir().join(format!("ee2x-entry-handoff-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let executable = directory.join("EE2X.exe");
        fs::copy(std::env::current_exe().unwrap(), &executable).unwrap();
        let mut entry = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "resource_budget::tests::fixture_handoff_entry", "--ignored"])
            .env("EE2X_TEST_HANDOFF_EXE", executable)
            .creation_flags(CREATE_NO_WINDOW).stdout(Stdio::null()).spawn().unwrap();
        let entry_pid = entry.id();
        assert!(entry.wait().unwrap().success());
        let pidfile = directory.join("child-pid");
        for _ in 0..100 {
            if pidfile.exists() { break; }
            std::thread::sleep(Duration::from_millis(50));
        }
        let child_pid: u32 = fs::read_to_string(pidfile).unwrap().parse().unwrap();
        assert_eq!(capture_process(&directory).unwrap(), Some((child_pid, entry_pid)));
        assert_eq!(capture_process(&directory.join("other-install")).unwrap(), None);
        assert!(bound_game_running(&directory, entry_pid));
        assert!(bound_game_running(&directory, child_pid));
        assert!(!bound_game_running(&directory.join("other-install"), entry_pid));
        assert!(!bound_game_running(&directory, u32::MAX));
        fs::write(directory.join("stop"), []).unwrap();
        for _ in 0..100 {
            if !bound_game_running(&directory, entry_pid) { break; }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!bound_game_running(&directory, entry_pid));
        fs::remove_dir_all(&directory).unwrap();
    }

    #[test]
    fn capture_discovers_a_late_game_and_waits_out_ambiguous_processes() {
        let _guard = TEST_LOCK.lock().unwrap();
        let root = std::env::temp_dir().join(format!("ee2x-late-{}", std::process::id()));
        let patch = root.join("Unofficial Patch Files").join("EnabledUP15Units");
        fs::create_dir_all(&patch).unwrap();
        assert_eq!(capture_process(&root).unwrap(), None);
        let start = |path: &Path| {
            let binary = path.join("EE2X.exe");
            if !binary.exists() { fs::copy(std::env::current_exe().unwrap(), &binary).unwrap(); }
            Command::new(binary).args(["--exact", "resource_budget::tests::fixture_wait", "--ignored"])
                .creation_flags(CREATE_NO_WINDOW).stdout(Stdio::null()).spawn().unwrap()
        };
        let mut entry = start(&root);
        let mut game = start(&patch);
        let game_id = Some((game.id(), std::process::id()));
        assert_eq!(capture_process(&root).unwrap(), game_id);
        let mut second = start(&patch);
        assert_eq!(capture_process(&root).unwrap(), None);
        second.kill().unwrap(); second.wait().unwrap();
        assert_eq!(capture_process(&root).unwrap(), game_id);
        game.kill().unwrap(); game.wait().unwrap();
        entry.kill().unwrap(); entry.wait().unwrap();
        assert_eq!(capture_process(&root).unwrap(), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn detects_external_game_and_excludes_other_roots() {
        let _guard=TEST_LOCK.lock().unwrap();
        let directory=std::env::temp_dir().join(format!("ee2x-budget-game-{}",std::process::id()));
        fs::create_dir_all(&directory).unwrap();let executable=directory.join("EE2X.exe");
        fs::copy(std::env::current_exe().unwrap(),&executable).unwrap();
        let mut child=Command::new(&executable).args(["--exact","resource_budget::tests::fixture_wait","--ignored"])
            .creation_flags(CREATE_NO_WINDOW).stdout(Stdio::null()).spawn().unwrap();
        let found=game_running_in(&directory).unwrap();let unrelated=game_running_in(&directory.join("unrelated")).unwrap();
        let _=child.kill();let _=child.wait();
        assert!(found);assert!(!unrelated);assert!(!game_running_in(&directory).unwrap());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn game_budget_rejects_new_workers_and_kills_descendants() {
        use windows_sys::Win32::{Foundation::CloseHandle,System::Threading::{GetPriorityClass,OpenProcess,WaitForSingleObject,PROCESS_SYNCHRONIZE}};
        let _guard=TEST_LOCK.lock().unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let pid_file=std::env::temp_dir().join(format!("ee2x-budget-child-{}.txt",std::process::id()));let _=fs::remove_file(&pid_file);
        let mut command=fixture_command();command.env("EE2X_MODEL_CHILD_FILE",&pid_file).stdout(Stdio::null());
        let mut process=ModelProcess::spawn(&mut command).unwrap();
        assert_eq!(unsafe{GetPriorityClass(process.child.as_raw_handle() as _)},0x4000);
        for _ in 0..100 {if pid_file.exists(){break;}std::thread::sleep(Duration::from_millis(30));}
        let pid:u32=fs::read_to_string(&pid_file).unwrap().parse().unwrap();
        let child_handle=unsafe{OpenProcess(PROCESS_SYNCHRONIZE,0,pid)};assert!(!child_handle.is_null());
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let before=generation();window_activity(app.handle(),false);
        assert!(!suspended());assert_eq!(generation(),before);
        assert_eq!(unsafe{WaitForSingleObject(child_handle,100)},258,"普通失焦不能杀死在途准备任务");
        window_activity(app.handle(),true);
        GAME_RUNNING.store(true,Ordering::Release);terminate_jobs();
        assert!(ModelProcess::spawn(&mut fixture_command()).is_err());
        assert_eq!(unsafe{WaitForSingleObject(child_handle,3000)},0);unsafe{CloseHandle(child_handle);}
        process.wait().unwrap();drop(process);let _=fs::remove_file(pid_file);
        GAME_RUNNING.store(false,Ordering::Release);
    }

    #[test]
    #[ignore = "显式执行真实运行时/资源的隔离集成测试"]
    fn native_model_bank_roundtrip_and_game_suspend() {
        let _guard=TEST_LOCK.lock().unwrap();
        let evidence=PathBuf::from(std::env::var("EE2X_MODEL_BUDGET_EVIDENCE").expect("请指定隔离证据目录"));
        let data=evidence.join("native-appdata");fs::create_dir_all(&data).unwrap();
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,&data);
        let plugin="89565a95a5d58c1c";
        let origin=PathBuf::from(std::env::var_os("APPDATA").unwrap()).join("com.ee2x.modlauncher/plugins/models").join(plugin);
        let destination=data.join("plugins/models").join(plugin);
        for entry in WalkDir::new(&origin).into_iter().filter_map(|e|e.ok()).filter(|e|e.file_type().is_file()) {
            let target=destination.join(entry.path().strip_prefix(&origin).unwrap());fs::create_dir_all(target.parent().unwrap()).unwrap();
            if !target.exists(){fs::copy(entry.path(),target).unwrap();}
        }
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let mut config=AppConfig::default();
        config.game_dir=std::env::var("EE2X_MODEL_BUDGET_GAME_DIR")
            .expect("请用 EE2X_MODEL_BUDGET_GAME_DIR 指定本机合法游戏目录");
        assert!(Path::new(&config.game_dir).join("EE2X.exe").is_file(),"测试游戏目录缺少 EE2X.exe");
        save_config_file(app.handle(),&config).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let result=tauri::async_runtime::block_on(async {
            let started=Instant::now();
            let url=optional_plugins::start_model_service_inner(app.handle().clone()).await.unwrap();
            let service_seconds=started.elapsed().as_secs_f64();
            let status:Value=reqwest::get(format!("{url}/__game-assets/status")).await.unwrap().json().await.unwrap();
            assert_eq!(status["mode"],"display-only");assert_eq!(status["sourceReads"],0);
            let bank=PathBuf::from(status["cacheRoot"].as_str().unwrap());assert!(!bank.starts_with(&config.game_dir));
            // 新设备的旧缓存可能已失效，先通过真实按需准备链路补齐背景。
            let background=std::env::var("EE2X_MODEL_TEST_ID").unwrap_or_else(|_|"game99a".into());
            let generation_before=generation();let background_started=Instant::now();
            window_activity(app.handle(),false);
            optional_plugins::prepare_model_resource_inner(app.handle().clone(),format!("/__game-assets/metadata/{background}"),"GET".into(),None).await.unwrap();
            assert!(!suspended());assert_eq!(generation(),generation_before);
            window_activity(app.handle(),true);
            let background_seconds=background_started.elapsed().as_secs_f64();
            let bytes=reqwest::get(format!("{url}/game-assets/{background}.glb")).await.unwrap().bytes().await.unwrap();
            let direct=optional_plugins::cached_background_bytes(app.handle(),&background,None).unwrap();assert_eq!(direct,bytes.as_ref());
            assert_eq!(&bytes[..4],b"glTF");
            let before=Instant::now();
            let prepared=optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__game-assets/import".into(),"POST".into(),Some("{\"id\":\"b09d0a05e3cb6ae57d68\"}".into())).await.unwrap();
            assert_eq!(prepared["id"],"game-b09d0a05e3cb6ae57d68");
            let prepared_seconds=before.elapsed().as_secs_f64();
            let metadata:Value=reqwest::get(format!("{url}/__game-assets/metadata/game-b09d0a05e3cb6ae57d68")).await.unwrap().json().await.unwrap();
            assert_eq!(metadata["id"],prepared["id"]);
            before_game_launch(app.handle());
            assert!(optional_plugins::start_model_service_inner(app.handle().clone()).await.is_err());
            assert!(optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__game-assets/metadata/f22".into(),"GET".into(),None).await.is_err());
            let dead=reqwest::Client::builder().timeout(Duration::from_secs(2)).build().unwrap().get(format!("{url}/__game-assets/status")).send().await.is_err();assert!(dead);
            optional_plugins::stop_model_service().await;
            json!({"passed":true,"bridge":"原生Rust实现与真实独立Python运行时，Tauri测试App未启动真实账号/联机服务", "bank":bank,"serviceSeconds":service_seconds,"prepareSeconds":prepared_seconds,"background":background,"backgroundPrepareSeconds":background_seconds,"preparedWhileUnfocused":true,"backgroundBytes":bytes.len(),"status":status,"gameSuspendedService":dead,"preparationBlockedDuringGame":true,"workerBudget":get_model_resource_budget()})
        });
        write_json(&evidence.join("native-bank-verification.json"),&result).unwrap();
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
        GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
    }

    #[test]
    fn cached_background_rejects_stale_source_corruption_and_game_reads() {
        let _guard=TEST_LOCK.lock().unwrap();
        let root=std::env::temp_dir().join(format!("ee2x-fast-model-test-{}",std::process::id()));
        assert!(!root.exists());fs::create_dir_all(root.join("game")).unwrap();
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,root.join("appdata"));
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let mut config=AppConfig::default();config.game_dir=root.join("game").to_string_lossy().into();save_config_file(app.handle(),&config).unwrap();
        let source=root.join("game/source.bin");fs::write(&source,b"source").unwrap();let stat=fs::metadata(&source).unwrap();
        let stamp=json!([["source.bin",stat.len(),stat.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64]]);
        let bank=optional_plugins::model_bank_path(app.handle(),&config).unwrap();let directory=bank.join("backgrounds/models/land/game99a");fs::create_dir_all(&directory).unwrap();
        let mut glb=b"glTF".to_vec();glb.extend(2u32.to_le_bytes());glb.extend(20u32.to_le_bytes());glb.extend([0u8;8]);
        fs::write(directory.join("model.glb"),&glb).unwrap();
        write_json(&directory.join("metadata.json"),&json!({"id":"game99a","source":"game","sourceStamp":stamp,"glbSha256":format!("{:x}",Sha256::digest(&glb))})).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        assert_eq!(optional_plugins::cached_background_bytes(app.handle(),"game99a",None).unwrap(),glb);
        assert!(!root.join("appdata/plugins").exists(),"缓存命中不应安装或准备Python运行时");
        let naval=bank.join("backgrounds/models/naval/type055");fs::create_dir_all(&naval).unwrap();
        fs::write(naval.join("model.glb"),&glb).unwrap();
        let mut naval_metadata:Value=read_json(&directory.join("metadata.json")).unwrap();naval_metadata["id"]=json!("type055");
        write_json(&naval.join("metadata.json"),&naval_metadata).unwrap();
        assert!(optional_plugins::cached_background_bytes(app.handle(),"type055",None).is_err(),"不能读取没有科技绑定的旧舰船缓存");
        naval_metadata["bindingRevision"]=json!("naval-tech-14-v1");write_json(&naval.join("metadata.json"),&naval_metadata).unwrap();
        assert_eq!(optional_plugins::cached_background_bytes(app.handle(),"type055",Some("naval-tech-14-v1")).unwrap(),glb);
        assert!(optional_plugins::cached_background_bytes(app.handle(),"type055",Some("obsolete-binding")).is_err());
        window_activity(app.handle(),false);
        assert_eq!(optional_plugins::cached_background_bytes(app.handle(),"type055",None).unwrap(),glb,"普通失焦允许完成受限缓存读取");
        window_activity(app.handle(),true);
        assert!(optional_plugins::cached_background_bytes(app.handle(),"../game99a",None).is_err());
        fs::write(&source,b"changed source").unwrap();assert!(optional_plugins::cached_background_bytes(app.handle(),"game99a",None).is_err());
        fs::write(&source,b"source").unwrap();
        let mut metadata:Value=read_json(&directory.join("metadata.json")).unwrap();let stat=fs::metadata(&source).unwrap();metadata["sourceStamp"]=json!([["source.bin",stat.len(),stat.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64]]);write_json(&directory.join("metadata.json"),&metadata).unwrap();
        let mut corrupt=glb.clone();corrupt[19]=1;fs::write(directory.join("model.glb"),corrupt).unwrap();assert!(optional_plugins::cached_background_bytes(app.handle(),"game99a",None).is_err());
        fs::write(directory.join("model.glb"),&glb).unwrap();before_game_launch(app.handle());
        assert!(optional_plugins::cached_background_bytes(app.handle(),"game99a",None).is_err());
        GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[ignore = "显式只读测量本机已准备背景，不启动模型服务"]
    fn native_fast_background_read_timing() {
        let _guard=TEST_LOCK.lock().unwrap();
        let data=PathBuf::from(std::env::var("EE2X_FAST_MODEL_APPDATA").expect("请显式指定模型资料目录"));
        let output=PathBuf::from(std::env::var("EE2X_MODEL_BUDGET_EVIDENCE").expect("请显式指定验收输出目录"));
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,&data);
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let ids=std::env::var("EE2X_FAST_MODEL_IDS").unwrap_or_else(|_|"tu160".into());
        let mut rows=Vec::new();for id in ids.split(',').filter(|id|!id.is_empty()) {
            for _ in 0..5 {let start=Instant::now();let bytes=optional_plugins::cached_background_bytes(app.handle(),id,None).unwrap();rows.push(json!({"id":id,"bytes":bytes.len(),"milliseconds":start.elapsed().as_secs_f64()*1000.0}));}
        }
        before_game_launch(app.handle());assert!(optional_plugins::cached_background_bytes(app.handle(),"tu160",None).is_err());
        fs::create_dir_all(&output).unwrap();write_json(&output.join("native-fast-read.json"),&json!({"passed":true,"rows":rows,"pythonServiceStarted":false,"readsBlockedDuringGame":true})).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
    }
    #[test]
    fn armory_cache_validates_catalog_sources_assets_and_game_budget() {
        let _guard=TEST_LOCK.lock().unwrap();
        let root=std::env::temp_dir().join(format!("ee2x-armory-cache-{}",std::process::id()));assert!(!root.exists());fs::create_dir_all(root.join("game")).unwrap();
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,root.join("appdata"));
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let mut config=AppConfig::default();config.game_dir=root.join("game").to_string_lossy().into();save_config_file(app.handle(),&config).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let bank=optional_plugins::model_bank_path(app.handle(),&config).unwrap();let public=bank.join("public/armory");fs::create_dir_all(public.join("icons")).unwrap();fs::create_dir_all(public.join("cache/requests")).unwrap();
        let game=Path::new(&config.game_dir);let source=game.join("one.nif");fs::write(&source,b"game original").unwrap();
        let mut stamp=json!([]);for name in ["zips/db.zip","zips/db_155.zip","zips_ee2x/EE2X_db.zip","zips_ee2x/EE2X_db_155.zip","zips_ee2x/EE2X_db_156.zip"]{stamp.as_array_mut().unwrap().push(json!([name,null,null]));}
        write_json(&public.join("source-state.json"),&json!({"database":stamp,"schema":3,"revision":"tech-relations-1","scripts":armory_cache::catalog_revision()})).unwrap();
        write_json(&bank.join("source-snapshot.json"),&json!({"fingerprint":armory_cache::fingerprint(game).unwrap()})).unwrap();
        let id="0123456789abcdef0123";let catalog=json!({"schema":3,"entryCount":1,"entries":[{"id":id,"icon":"/armory/icons/0123456789abcdef0123.png"}]});
        write_json(&public.join("catalog.json"),&catalog).unwrap();
        assert_eq!(armory_cache::cached_catalog(app.handle()).unwrap().0,catalog);
        window_activity(app.handle(),false);assert!(armory_cache::cached_catalog(app.handle()).is_ok());window_activity(app.handle(),true);
        fs::write(game.join("new.dds"),b"new source").unwrap();assert!(armory_cache::cached_catalog(app.handle()).is_err());fs::remove_file(game.join("new.dds")).unwrap();
        let stat=fs::metadata(public.join("catalog.json")).unwrap();let stamp=json!([stat.len(),stat.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64]);
        let src=fs::metadata(&source).unwrap();let sources=json!([["one.nif",src.len(),src.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64]]);
        let mut payload=vec![0x1f,0x8b];payload.extend([0u8;16]);let key="abcdef0123456789abcd";
        let request=format!("{:x}",Sha256::digest(json!([id,""]).to_string().as_bytes()));
        let marker=public.join(format!("cache/requests/{request}.json"));let asset=public.join(format!("cache/{key}.json.gz"));fs::write(&asset,&payload).unwrap();
        write_json(&marker,&json!({"revision":armory_cache::asset_revision(),"catalog":stamp,"sources":sources,"key":key,"sha256":format!("{:x}",Sha256::digest(&payload))})).unwrap();
        assert_eq!(armory_cache::cached_asset(app.handle(),id,"").unwrap(),payload);
        fs::write(&asset,b"corrupt").unwrap();assert!(armory_cache::cached_asset(app.handle(),id,"").is_err());fs::write(&asset,&payload).unwrap();
        fs::write(&source,b"changed game").unwrap();assert!(armory_cache::cached_asset(app.handle(),id,"").is_err());
        before_game_launch(app.handle());assert!(armory_cache::cached_catalog(app.handle()).is_err());assert!(armory_cache::cached_asset(app.handle(),id,"").is_err());
        GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[ignore = "显式只读测量本机完整武备档案和单位缓存"]
    fn native_armory_read_timing() {
        let _guard=TEST_LOCK.lock().unwrap();
        let data=PathBuf::from(std::env::var("EE2X_FAST_MODEL_APPDATA").expect("请指定资料目录"));
        let output=PathBuf::from(std::env::var("EE2X_MODEL_BUDGET_EVIDENCE").expect("请指定输出目录"));
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,&data);
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let mut rows=Vec::new();for _ in 0..3 {
            let start=Instant::now();let (catalog,_)=armory_cache::cached_catalog(app.handle()).unwrap();let catalog_ms=start.elapsed().as_secs_f64()*1000.0;
            let entry=catalog["entries"].as_array().unwrap().iter().find(|entry|entry["unitId"]=="LightInfantry"&&entry["epoch"]==1).unwrap();
            let start=Instant::now();let bytes=armory_cache::cached_asset(app.handle(),entry["id"].as_str().unwrap(),"").unwrap();
            rows.push(json!({"entries":catalog["entryCount"],"catalogMs":catalog_ms,"assetMs":start.elapsed().as_secs_f64()*1000.0,"assetBytes":bytes.len(),"unit":entry["unitId"]}));
        }
        fs::create_dir_all(&output).unwrap();write_json(&output.join("native-armory-read.json"),&json!({"passed":true,"pythonServiceStarted":false,"rows":rows})).unwrap();
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
    }

    #[test]
    #[ignore = "显式原生准备请求，仅操作已授权缓存路径"]
    fn native_prepare_requests() {
        let _guard=TEST_LOCK.lock().unwrap();
        let data=PathBuf::from(std::env::var("EE2X_FAST_MODEL_APPDATA").expect("请指定资料目录"));
        let output=PathBuf::from(std::env::var("EE2X_MODEL_BUDGET_EVIDENCE").expect("请指定输出目录"));
        let requests:Vec<Value>=serde_json::from_str(&std::env::var("EE2X_MODEL_PREPARE_REQUESTS").expect("请指定准备请求")).unwrap();
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,&data);
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        let mut rows=Vec::new();for request in requests {
            let started=Instant::now();let path=request["path"].as_str().unwrap();let body=request.get("body").map(|value|value.to_string());
            let result=tauri::async_runtime::block_on(optional_plugins::prepare_model_resource_inner(app.handle().clone(),path.into(),if body.is_some(){"POST"}else{"GET"}.into(),body));
            rows.push(json!({"path":path,"seconds":started.elapsed().as_secs_f64(),"result":result.as_ref().ok(),"error":result.as_ref().err()}));
            fs::create_dir_all(&output).unwrap();write_json(&output.join("native-preparation.json"),&json!({"rows":rows})).unwrap();assert!(result.is_ok(),"{:?}",result);
        }
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
    }

    #[test]
    #[ignore = "显式验证常驻转换进程在游戏启动时终止并恢复"]
    fn resident_worker_game_release_and_recovery() {
        use windows_sys::Win32::{Foundation::CloseHandle,System::Threading::{OpenProcess,WaitForSingleObject,PROCESS_SYNCHRONIZE}};
        let _guard=TEST_LOCK.lock().unwrap();
        let data=PathBuf::from(std::env::var("EE2X_FAST_MODEL_APPDATA").unwrap());
        let requests:Vec<Value>=serde_json::from_str(&std::env::var("EE2X_MODEL_PREPARE_REQUESTS").unwrap()).unwrap();
        let previous=std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,&data);
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        GAME_RUNNING.store(false,Ordering::Release);WINDOW_ACTIVE.store(true,Ordering::Release);
        tauri::async_runtime::block_on(async {
            let first=requests[0]["body"].to_string();
            optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__armory/load".into(),"POST".into(),Some(first.clone())).await.unwrap();
            let log=data.join("runtime/armory-preparation.json");let before:Vec<Value>=read_json(&log).unwrap();let pid=before.last().unwrap()["workerPid"].as_u64().unwrap() as u32;
            let handle=unsafe{OpenProcess(PROCESS_SYNCHRONIZE,0,pid)};assert!(!handle.is_null());
            let second=requests[1]["body"].to_string();let cloned=app.handle().clone();
            let (result,_)=tokio::join!(optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__armory/load".into(),"POST".into(),Some(second)),async{tokio::time::sleep(Duration::from_millis(50)).await;before_game_launch(&cloned);});
            assert!(result.is_err()||suspended());assert_eq!(unsafe{WaitForSingleObject(handle,3000)},0);unsafe{CloseHandle(handle);}
            assert!(optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__armory/load".into(),"POST".into(),Some(first.clone())).await.is_err());
            GAME_RUNNING.store(false,Ordering::Release);*LAUNCH_GRACE.lock().unwrap()=None;
            optional_plugins::prepare_model_resource_inner(app.handle().clone(),"/__armory/load".into(),"POST".into(),Some(first)).await.unwrap();
            let after:Vec<Value>=read_json(&log).unwrap();assert_ne!(after.last().unwrap()["workerPid"].as_u64().unwrap() as u32,pid);
        });
        if let Some(value)=previous{std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV,value);}else{std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);}
    }

}
