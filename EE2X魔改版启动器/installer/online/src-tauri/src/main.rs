#![windows_subsystem = "windows"]
#[cfg(feature = "full")]
mod full;
mod installed;
mod package;
use anyhow::{ensure, Context, Result};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{BufWriter, Read, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering::SeqCst},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(not(feature = "full"))]
mod catalog;
#[cfg(feature = "full")]
mod pinned {
    include!("release.rs");
}
#[cfg(not(feature = "full"))]
use catalog::current;
#[cfg(feature = "full")]
use pinned as offline;
#[cfg(feature = "full")]
fn current() -> &'static Offline {
    &Offline {
        size: offline::SIZE,
        expanded: offline::EXPANDED,
        package: offline::PACKAGE,
        url: offline::URL,
    }
}
#[cfg(feature = "full")]
struct Offline {
    size: u64,
    expanded: u64,
    package: &'static str,
    url: &'static str,
}
#[tauri::command]
async fn latest_release() -> Result<serde_json::Value, String> {
    #[cfg(feature = "full")]
    return Ok(json!(null));
    #[cfg(not(feature = "full"))]
    {
        let r = catalog::load()
            .await
            .map_err(|e| format!("无法获取最新整包，请检查网络后重试。{e}"))?;
        Ok(json!({"game":r.game,"launcher":r.launcher,"size":r.size}))
    }
}
#[cfg(test)]
fn load_test_release() {
    #[cfg(not(feature = "full"))]
    tauri::async_runtime::block_on(catalog::load()).unwrap();
}

#[cfg(feature = "full")]
const ARCHIVE_HASH: &str = env!("EE2X_FULL_SHA");
fn archive_hash() -> &'static str {
    #[cfg(feature = "full")]
    return ARCHIVE_HASH;
    #[cfg(not(feature = "full"))]
    &current().hash
}
#[cfg(feature = "full")]
const FORMAT: &str = "-t7z";
#[cfg(not(feature = "full"))]
const FORMAT: &str = "-tzip";
fn archive_size() -> u64 {
    #[cfg(feature = "full")]
    {
        env!("EE2X_FULL_SIZE").parse().expect("完整包大小")
    }
    #[cfg(not(feature = "full"))]
    {
        current().size
    }
}
static BUSY: AtomicBool = AtomicBool::new(false);
static PAUSED: AtomicBool = AtomicBool::new(false);
static INSTALLING: AtomicBool = AtomicBool::new(false);
const HIDDEN: u32 = 0x08000000;
fn local() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").expect("LOCALAPPDATA"))
}
fn cache() -> PathBuf {
    local().join("EE2X-Mod-OnlineSetup")
}
fn launcher() -> PathBuf {
    local().join(r"EE2X魔改版启动器\ee2x_mod_launcher.exe")
}
fn progress(
    app: &AppHandle,
    stage: &str,
    title: &str,
    detail: &str,
    percent: Option<f64>,
    rate: &str,
) {
    let _ = app.emit(
        "progress",
        json!({"stage":stage,"title":title,"detail":detail,"percent":percent,"rate":rate}),
    );
}
fn free(path: &Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            dir: *const u16,
            free: *mut u64,
            total: *mut u64,
            available: *mut u64,
        ) -> i32;
    }
    let dir: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut n = 0;
    unsafe {
        GetDiskFreeSpaceExW(
            dir.as_ptr(),
            &mut n,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        );
    }
    n
}
fn size(p: &Path) -> u64 {
    fs::metadata(p).map(|m| m.len()).unwrap_or(0)
}
// 连续多次失败且期间没有新进度才放弃；低速只触发重连。
const RETRIES: u32 = 5;
const STALL_SECS: u64 = 30;
const STALL_BYTES: u64 = 256 * 1024;
const PROGRESS_RESET: u64 = 8 * 1024 * 1024;
// 不足 1 GB 时按 MB 显示，慢速网络下数字也能看出在动。
fn amount(n: u64) -> String {
    if n < 1_000_000_000 {
        format!("{:.1} MB", n as f64 / 1e6)
    } else {
        format!("{:.2} GB", n as f64 / 1e9)
    }
}
fn percent(n: u64) -> Option<f64> {
    Some(n as f64 * 100.0 / current().size as f64)
}
fn transfer(app: &AppHandle, n: u64, speed: f64) {
    let paused = PAUSED.load(SeqCst);
    let rate = if paused {
        "进度已保留".into()
    } else if speed > 0. && speed < 100_000. {
        format!("{:.0} KB/s　·　网络较慢", speed / 1000.)
    } else if speed > 0.0 {
        let seconds = ((current().size - n) as f64 / speed).ceil() as u64;
        format!(
            "{:.1} MB/s　·　剩余约 {}分{:02}秒",
            speed / 1e6,
            seconds / 60,
            seconds % 60
        )
    } else {
        "等待下载源响应…".into()
    };
    progress(
        app,
        if paused { "paused" } else { "download" },
        if paused {
            "下载已暂停"
        } else {
            "正在下载游戏"
        },
        &format!(
            "{} / {}　·　魔改版魔搭源",
            amount(n),
            amount(current().size)
        ),
        percent(n),
        &rate,
    )
}
fn connecting(app: &AppHandle, n: u64, secs: u64) {
    progress(
        app,
        "download",
        "正在连接下载源",
        &format!(
            "{} / {}　·　已等待 {} 秒",
            amount(n),
            amount(current().size),
            secs
        ),
        percent(n),
        if secs >= 10 {
            "连接较慢，请检查网络、DNS 或代理"
        } else {
            "连接魔搭中…"
        },
    )
}
// 连接类错误多为 DNS、代理或防火墙，给出可操作的提示。
fn hint(e: anyhow::Error) -> anyhow::Error {
    let network = e.chain().any(|c| {
        c.downcast_ref::<reqwest::Error>()
            .is_some_and(|r| r.is_connect() || r.is_timeout())
    });
    if network {
        anyhow::anyhow!(
            "无法连接下载源。请确认网络正常、DNS 为自动获取，并关闭代理软件退出后残留的系统代理，然后点击重试，进度已保留。"
        )
    } else {
        anyhow::anyhow!("{e}。已自动重试 {RETRIES} 次，进度已保留，请检查网络后点击重试。")
    }
}
fn offset(code: u16, range: &str, start: u64, total: u64) -> Result<u64> {
    match code {
        200 => Ok(0),
        206 if range == format!("bytes {}-{}/{}", start, total - 1, total) => Ok(start),
        _ => anyhow::bail!("下载源返回异常（HTTP {}），请稍后重试", code),
    }
}
async fn download(app: &AppHandle, p: &Path) -> Result<()> {
    let mut n = size(p);
    if n > current().size {
        fs::remove_file(p)?;
        n = 0;
    }
    if n == current().size {
        return Ok(());
    }
    transfer(app, n, 0.);
    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("EE2X-Installer/1.0")
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .build()?;
    let mut request = client.get(format!(
        "{}&download_nonce={}",
        current().url,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos()
    ));
    if n > 0 {
        request = request.header("Range", format!("bytes={n}-"));
    }
    let send = request.send();
    tokio::pin!(send);
    let waited = Instant::now();
    let mut ticker = tokio::time::interval(Duration::from_secs(1));
    let mut response = loop {
        tokio::select! {
            r = &mut send => break r.map_err(reqwest::Error::without_url).context("连接魔搭失败")?,
            _ = ticker.tick() => {
                if PAUSED.load(SeqCst) {
                    return Ok(());
                }
                connecting(app, n, waited.elapsed().as_secs());
            }
        }
    };
    n = offset(
        response.status().as_u16(),
        response
            .headers()
            .get("Content-Range")
            .and_then(|h| h.to_str().ok())
            .unwrap_or(""),
        n,
        current().size,
    )?;
    ensure!(
        response
            .content_length()
            .is_none_or(|v| v == current().size - n),
        "下载大小异常，请检查网络"
    );
    let file = OpenOptions::new()
        .create(true)
        .write(true)
        .append(n > 0)
        .truncate(n == 0)
        .open(p)?;
    let mut out = BufWriter::with_capacity(1024 * 1024, file);
    let (mut last, mut tick) = (n, Instant::now());
    let (mut baseline, mut started) = (n, Instant::now());
    // 定时刷新与数据到达无关，下载源停顿时界面也会显示速度归零。
    let mut ticker = tokio::time::interval(Duration::from_millis(750));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    while !PAUSED.load(SeqCst) && n < current().size {
        let next = response.chunk();
        tokio::pin!(next);
        let chunk = loop {
            tokio::select! {
                r = &mut next => break r.context("下载中断")?,
                _ = ticker.tick() => {
                    if PAUSED.load(SeqCst) {
                        break None;
                    }
                    let secs = tick.elapsed().as_secs_f64();
                    if secs > 0.5 {
                        transfer(app, n, (n - last) as f64 / secs);
                        last = n;
                        tick = Instant::now();
                    }
                    if started.elapsed().as_secs() >= STALL_SECS {
                        if n - baseline < STALL_BYTES {
                            out.flush()?;
                            anyhow::bail!("网络持续低速");
                        }
                        baseline = n;
                        started = Instant::now();
                    }
                }
            }
        };
        let Some(chunk) = chunk else {
            break;
        };
        ensure!(n + chunk.len() as u64 <= current().size, "下载内容超出预期");
        out.write_all(&chunk)
            .context("无法写入下载文件，请检查安装盘剩余空间")?;
        n += chunk.len() as u64;
    }
    out.flush()?;
    ensure!(
        PAUSED.load(SeqCst) || n == current().size,
        "下载中断，可继续下载"
    );
    Ok(())
}

fn verify(app: &AppHandle, p: &Path) -> Result<File> {
    progress(
        app,
        "verify",
        "正在校验安装包",
        "下载完成，正在检查文件完整性",
        Some(0.),
        "SHA-256",
    );
    let mut f = package::locked(p)?;
    let mut h = Sha256::new();
    let mut buf = vec![0; 1024 * 1024];
    let mut n = 0u64;
    loop {
        let len = f.read(&mut buf)?;
        if len == 0 {
            break;
        }
        h.update(&buf[..len]);
        n += len as u64;
        if n.is_multiple_of(32 * 1024 * 1024) {
            progress(
                app,
                "verify",
                "正在校验安装包",
                "正在检查文件完整性",
                Some(n as f64 * 100. / archive_size() as f64),
                "SHA-256",
            );
        }
    }
    if format!("{:x}", h.finalize()) != archive_hash() {
        drop(f);
        fs::remove_file(p)?;
        anyhow::bail!("文件校验失败，已清除损坏的下载，请重试")
    }
    Ok(f)
}

fn shortcut(app: &AppHandle) -> Result<()> {
    let desktop = app.path().desktop_dir()?;
    let link = desktop.join("EE2X魔改版启动器.lnk");
    let ps = PathBuf::from(std::env::var_os("SystemRoot").context("系统目录不可用")?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let status = Command::new(ps)
        .creation_flags(HIDDEN)
        .env("EE_LINK", &link)
        .env("EE_TARGET", launcher())
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("shortcut.ps1"),
        ])
        .status()?;
    ensure!(
        status.success() && link.is_file(),
        "桌面快捷方式创建失败，请检查桌面写入权限"
    );
    Ok(())
}

fn config_file(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .config_dir()?
        .join(r"com.ee2x.modlauncher\config.json"))
}

#[tauri::command]
async fn pick_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选择安装位置，将自动创建 Empire Earth II")
            .pick_folder()
            .map(|p| p.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn inspect_install(app: AppHandle, dir: String) -> Result<serde_json::Value, String> {
    let path = config_file(&app).map_err(|e| e.to_string())?;
    let (game, _) = package::paths(&dir).map_err(|e| e.to_string())?;
    package::guard(&game).map_err(|e| e.to_string())?;
    Ok(installed::detect(&path, &game))
}

fn check_choice(app: &AppHandle, approved: &serde_json::Value, game: &Path) -> Result<()> {
    ensure!(
        &installed::detect(&config_file(app)?, game) == approved,
        "安装位置发生变化，请重新检查后确认。"
    );
    Ok(())
}
fn setup(app: &AppHandle, p: &Path, approved: &serde_json::Value, game: &Path) -> Result<()> {
    let package = verify(app, p)?;
    check_choice(app, approved, game)?;
    INSTALLING.store(true, SeqCst);
    let stage = p.parent().context("暂存路径无效")?;
    let log = File::create(cache().join("install.log"))?;
    writeln!(
        &log,
        "游戏目录 {}\n暂存目录 {}",
        game.display(),
        stage.display()
    )?;
    let work = tempfile::Builder::new()
        .prefix("unpack-")
        .tempdir_in(stage)?;
    package::unpack(app, p, work.path(), game, &log)?;
    drop(package);
    let cfg: serde_json::Value = serde_json::from_slice(&fs::read(config_file(app)?)?)?;
    ensure!(
        cfg["gameDir"].as_str().map(Path::new) == Some(game)
            && game.join("EE2X.exe").is_file()
            && fs::read(game.join("魔改版启动界面/launcher-pid-v1")).unwrap_or_default() == b"1",
        "游戏目录或启动文件校验失败"
    );
    shortcut(app)?;
    work.close().context("游戏已安装，临时文件清理失败")?;
    fs::remove_file(p).context("游戏已安装，暂存包清理失败")?;
    let _ = fs::remove_dir(stage);
    app.emit("progress",json!({"stage":"done","title":"安装完成","percent":100,"detail":"已创建桌面快捷方式，打开启动器即可登录","folder":game.display().to_string()}))?;
    Ok(())
}
#[tauri::command]
fn pause() {
    PAUSED.store(true, SeqCst);
}
#[tauri::command]
fn launch() -> Result<(), String> {
    let exe = launcher();
    Command::new(&exe)
        .current_dir(exe.parent().unwrap())
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn install(app: AppHandle, approved: serde_json::Value, dir: String) -> Result<(), String> {
    latest_release().await?;
    let (game, stage) = package::paths(&dir).map_err(|e| e.to_string())?;
    if BUSY.swap(true, SeqCst) {
        return Err("已有安装正在运行，请等待完成".into());
    }
    PAUSED.store(false, SeqCst);
    let p = stage.join(package::stage_name());
    let result = async {
        check_choice(&app, &approved, &game)?;
        fs::create_dir_all(cache())?;
        package::prepare(&game, &stage)?;
        if cfg!(feature = "full") {
            #[cfg(feature = "full")]
            {
                progress(
                    &app,
                    "verify",
                    "正在读取内置游戏和启动器",
                    "正在校验完整安装包",
                    None,
                    "",
                );
                full::extract(&stage, &p)?;
            }
        } else {
            // 同目录完整包只读使用。校验失败或清理时只能操作暂存副本。
            let local_zip = std::env::current_exe()?
                .with_file_name(current().package.trim_end_matches(".part"));
            if !p.exists() && local_zip.is_file() && size(&local_zip) == current().size {
                progress(
                    &app,
                    "verify",
                    "正在读取本地完整包",
                    "无需再次下载",
                    None,
                    "",
                );
                let mut source = package::locked(&local_zip)?;
                let mut copy = tempfile::NamedTempFile::new_in(&stage)?;
                std::io::copy(&mut source, &mut copy)?;
                copy.persist_noclobber(&p)?;
            }
            let mut failures = 0;
            while !PAUSED.load(SeqCst) {
                let before = size(&p);
                match download(&app, &p).await {
                    Ok(()) => break,
                    Err(_) if PAUSED.load(SeqCst) => break,
                    Err(e) if e.downcast_ref::<std::io::Error>().is_some() => return Err(e),
                    Err(e) => {
                        let n = size(&p);
                        // 本轮有明显进度说明网络可用，失败计数重新开始。
                        failures = if n >= before + PROGRESS_RESET {
                            1
                        } else {
                            failures + 1
                        };
                        if failures > RETRIES {
                            return Err(hint(e));
                        }
                        progress(
                            &app,
                            "download",
                            "正在重新连接",
                            &format!("已保留 {}　·　自动重试 {}/{}", amount(n), failures, RETRIES),
                            percent(n),
                            &e.to_string(),
                        );
                        tokio::time::sleep(Duration::from_secs(2 * u64::from(failures))).await;
                    }
                }
            }
        }
        if !PAUSED.load(SeqCst) {
            let a = app.clone();
            let path = p.clone();
            tauri::async_runtime::spawn_blocking(move || setup(&a, &path, &approved, &game))
                .await??;
        }
        Ok::<_, anyhow::Error>(())
    }
    .await;
    let installed = INSTALLING.swap(false, SeqCst);
    BUSY.store(false, SeqCst);
    if PAUSED.load(SeqCst) && result.is_ok() && !installed {
        transfer(&app, size(&p), 0.);
    }
    result.map_err(|e| {
        let log = cache().join("install.log");
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&log) {
            let _ = writeln!(f, "{} {e:#}", p.display());
            format!("{e:#}。日志 {}", log.display())
        } else {
            format!("{e:#}")
        }
    })
}
#[tauri::command]
fn full_mode() -> bool {
    cfg!(feature = "full")
}
#[cfg(feature = "full")]
use full::runtime;
#[cfg(not(feature = "full"))]
fn runtime() -> Result<()> {
    if tauri::webview_version().is_ok() {
        return Ok(());
    }
    fs::create_dir_all(cache())?;
    let exe = cache().join("MicrosoftEdgeWebview2Setup.exe");
    fs::write(&exe, include_bytes!("../bootstrap.exe"))?;
    Command::new(exe).args(["/install"]).status()?;
    tauri::webview_version()?;
    Ok(())
}
fn main() {
    #[cfg(feature = "full")]
    if std::env::args_os()
        .nth(1)
        .is_some_and(|a| a == "--verify-bundle")
    {
        std::process::exit(i32::from(full::verify_bundle().is_err()));
    }
    if runtime().is_err() {
        let msg: Vec<u16> = "Microsoft Edge WebView2 安装失败，请检查运行库后重试。\0"
            .encode_utf16()
            .collect();
        #[link(name = "user32")]
        extern "system" {
            fn MessageBoxW(w: isize, t: *const u16, c: *const u16, f: u32) -> i32;
        }
        unsafe {
            MessageBoxW(0, msg.as_ptr(), std::ptr::null(), 16);
        }
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .on_window_event(|_, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if INSTALLING.load(SeqCst) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            full_mode,
            latest_release,
            pick_folder,
            inspect_install,
            install,
            pause,
            launch
        ])
        .run(tauri::generate_context!())
        .expect("安装器启动失败");
}
#[test]
fn resume() {
    let total = 5000u64;
    assert_eq!(offset(200, "", 55, total).unwrap(), 0);
    assert_eq!(
        offset(206, &format!("bytes 55-{}/{}", total - 1, total), 55, total).unwrap(),
        55
    );
    assert!(offset(206, &format!("bytes 0-{}/{}", total - 1, total), 55, total).is_err());
    assert!(offset(403, "", 0, total).is_err());
}
#[test]
fn amounts() {
    assert_eq!(amount(0), "0.0 MB");
    assert_eq!(amount(32_116_070), "32.1 MB");
    assert_eq!(amount(999_949_999), "999.9 MB");
    assert_eq!(amount(1_000_000_000), "1.00 GB");
    assert!(amount(4_000_000_000).ends_with("GB"));
}

// 仅在一次性 Windows 虚拟机中显式运行，走正式的下载、校验和安装命令。
#[test]
#[ignore]
fn isolated_install() {
    use tauri::Listener;
    assert_eq!(std::env::var("EE2X_DISPOSABLE_VM").as_deref(), Ok("yes"));
    let dir = std::env::var("EE2X_TEST_DIR").unwrap();
    tauri::Builder::default()
        .any_thread()
        .setup(move |app| {
            let handle = app.handle().clone();
            app.listen("progress", |event| {
                let _ = writeln!(
                    OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open("progress.log")
                        .unwrap(),
                    "{}",
                    event.payload()
                );
            });
            tauri::async_runtime::spawn(async move {
                let result = async {
                    let approved = inspect_install(handle.clone(), dir.clone()).await?;
                    install(handle.clone(), approved, dir).await
                }
                .await;
                fs::write("result.log", format!("result={result:?}")).unwrap();
                std::io::stdout().flush().unwrap();
                handle.exit(i32::from(result.is_err()));
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap();
}

// 用同版整包作前缀，真实联网续传最后 1 MiB 并校验，不运行安装程序。
#[test]
#[ignore]
fn resume_from_public_source() {
    load_test_release();
    let source = File::open(std::env::var_os("EE2X_VERIFIED_PACKAGE").unwrap()).unwrap();
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join(package::stage_name());
    let prefix = current().size - (1 << 20);
    assert_eq!(
        std::io::copy(
            &mut source.take(prefix),
            &mut File::create_new(&path).unwrap()
        )
        .unwrap(),
        prefix
    );
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    tauri::Builder::default()
        .any_thread()
        .setup(move |app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let result = async {
                    download(&handle, &path).await?;
                    verify(&handle, &path)?;
                    Ok::<_, anyhow::Error>(())
                }
                .await;
                println!("公网续传和校验 {result:?}");
                drop(tmp);
                handle.exit(i32::from(result.is_err()));
            });
            Ok(())
        })
        .run(context)
        .unwrap();
}
