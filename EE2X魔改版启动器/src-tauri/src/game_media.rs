//! 游戏原生 Bink 1 背景：所有转换先在暂存目录完成，验证后才替换原件。
use super::*;

const RAD_URL: &str = "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?Source=SDK&Revision=master&FilePath=media-tools/rad/1754fb784de787fb9/RADTools.7z&View=False";
const RAD_BYTES: u64 = 1_101_490;
const RAD_ARCHIVE_SHA256: &str = "1754fb784de787fb96cd601f97b4cb77bd645a843ece05cff4426998d7d57d5c";
const RAD_EXE_SHA256: &str = "b405986b11fdc214033bcf385f4c7c3d126a9899815391b96af955618139a1ce";
const FFMPEG_URL: &str = "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?Source=SDK&Revision=master&FilePath=media-tools/ffmpeg/9.0.2/ffmpeg-9.0.2-essentials_build.7z&View=False";
const FFMPEG_BYTES: u64 = 35_430_500;
const FFMPEG_ARCHIVE_SHA256: &str =
    "4705843ccaaf54257c16ad90f3e952ece33c17df964ecf7bfdbb0f49c7171077";
const FFMPEG_EXE_SHA256: &str = "3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec";
const FFPROBE_EXE_SHA256: &str = "f0d36ecbbdd3bcfac3efa078c96c7271c2e68b3810595552ac3b7f17e9a65c52";
const FFMPEG_SOURCE_URL: &str = "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?Source=SDK&Revision=master&FilePath=media-tools/ffmpeg/9.0.2/ffmpeg-946fcce07b-source.tar.gz&View=False";
static MEDIA_LOCK: AsyncMutex<()> = AsyncMutex::const_new(());

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Target {
    Startup,
    Menu,
}
impl Target {
    fn name(self) -> &'static str {
        match self {
            Self::Startup => "startup",
            Self::Menu => "menu",
        }
    }
    fn filename(self) -> &'static str {
        match self {
            Self::Startup => "md_intro.bik",
            Self::Menu => "fe_loop_EE2X.bik",
        }
    }
}
#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct SavedTarget {
    source_name: String,
    applied_sha256: String,
    original_sha256: String,
    original_existed: bool,
    original_saved: bool,
    relative_path: String,
    skip_intro_original: Option<Vec<u8>>,
    skip_intro_applied_sha256: String,
    up_intro_original: Option<Vec<u8>>,
}
#[derive(Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Manifest {
    game_dir: String,
    startup: SavedTarget,
    menu: SavedTarget,
}
impl Manifest {
    fn item(&self, target: Target) -> &SavedTarget {
        match target {
            Target::Startup => &self.startup,
            Target::Menu => &self.menu,
        }
    }
    fn item_mut(&mut self, target: Target) -> &mut SavedTarget {
        match target {
            Target::Startup => &mut self.startup,
            Target::Menu => &mut self.menu,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Item {
    target: Target,
    relative_path: String,
    available: bool,
    customized: bool,
    source_name: String,
    backup_available: bool,
    sha256: String,
    width: u32,
    height: u32,
    frame_rate: f64,
    duration: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Tools {
    ffmpeg_available: bool,
    bink_encoder_available: bool,
    license_accepted: bool,
    message: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Settings {
    game_dir: String,
    startup_animation_enabled: bool,
    startup: Item,
    menu: Item,
    tools: Tools,
}

fn progress<R: Runtime>(app: &AppHandle<R>, target: &str, stage: &str, percent: u8, message: &str) {
    let _ = app.emit(
        "game-background-progress",
        json!({"target":target,"stage":stage,"percent":percent,"message":message}),
    );
}
fn resource<R: Runtime>(app: &AppHandle<R>, name: &str) -> Result<PathBuf> {
    let relative = format!("resources/media-tools/{name}");
    let packaged = app.path().resource_dir()?.join(&relative);
    if packaged.is_file() {
        return Ok(packaged);
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(relative);
    if dev.is_file() {
        return Ok(dev);
    }
    Err(anyhow!("缺少视频工具资源：{name}"))
}
fn tools_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join("game-background-tools"))
}
pub(crate) fn find_tool<R: Runtime>(app: &AppHandle<R>, name: &str) -> Option<PathBuf> {
    if let Ok(dir) = tools_dir(app) {
        let p = dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    let output = hidden_command("where.exe").arg(name).output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .map(PathBuf::from)
        .find(|p| p.is_file())
}
fn hidden_command(binary: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut c = Command::new(binary);
    c.stdin(Stdio::null());
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c
}
fn conversion_workspace() -> Result<PathBuf> {
    let mut roots = vec![std::env::temp_dir()];
    if let Some(system) = std::env::var_os("SystemRoot") {
        roots.push(PathBuf::from(system).join("Temp"));
    }
    for root in roots {
        let directory = root.join(format!(
            "ee2x-media-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        if fs::create_dir(&directory).is_err() {
            continue;
        }
        if directory.to_string_lossy().is_ascii() {
            return Ok(directory);
        }
        #[cfg(windows)]
        {
            let source = path_to_wide(&directory);
            let mut result = vec![0u16; 32768];
            let count = unsafe {
                windows_sys::Win32::Storage::FileSystem::GetShortPathNameW(
                    source.as_ptr(),
                    result.as_mut_ptr(),
                    result.len() as u32,
                )
            };
            if count > 0 && (count as usize) < result.len() {
                let short = String::from_utf16_lossy(&result[..count as usize]);
                if short.is_ascii() {
                    return Ok(PathBuf::from(short));
                }
            }
        }
        let _ = fs::remove_dir(&directory);
    }
    Err(anyhow!(
        "无法创建兼容旧版视频编码器的临时目录，请检查 Windows 临时目录权限。"
    ))
}
fn license_accepted<R: Runtime>(app: &AppHandle<R>) -> bool {
    tools_dir(app)
        .ok()
        .map(|p| p.join("rad-license-accepted.json").is_file())
        .unwrap_or(false)
}
// 系统工具不受启动器管理。已有自管安装必须同时匹配版本、来源和两个文件的哈希。
fn managed_source(dir: &Path, name: &str, url: &str, hash: &str) -> bool {
    let Ok(source) = read_json::<Value>(&dir.join(name)) else { return false };
    source["url"] == url && source["sha256"] == hash
}

fn ffmpeg_ready<R: Runtime>(app: &AppHandle<R>) -> bool {
    if let Ok(dir) = tools_dir(app) {
        let files = [("ffmpeg.exe", FFMPEG_EXE_SHA256), ("ffprobe.exe", FFPROBE_EXE_SHA256)];
        if dir.join("ffmpeg-source.json").exists() || files.iter().any(|(name, _)| dir.join(name).exists()) {
            return managed_source(&dir, "ffmpeg-source.json", FFMPEG_URL, FFMPEG_ARCHIVE_SHA256)
                && files.iter().all(|(name, hash)| sha256_file(&dir.join(name)).is_ok_and(|h| h == *hash));
        }
    }
    find_tool(app, "ffmpeg.exe").is_some() && find_tool(app, "ffprobe.exe").is_some()
}

fn tool_status<R: Runtime>(app: &AppHandle<R>) -> Tools {
    let ff = ffmpeg_ready(app);
    let rad = tools_dir(app)
        .ok()
        .filter(|dir| managed_source(dir, "rad-source.json", RAD_URL, RAD_ARCHIVE_SHA256))
        .map(|d| d.join("radvideo64.exe"))
        .filter(|p| p.is_file())
        .and_then(|p| sha256_file(&p).ok())
        .map(|h| h.eq_ignore_ascii_case(RAD_EXE_SHA256))
        .unwrap_or(false);
    let accepted = license_accepted(app);
    Tools {
        ffmpeg_available: ff,
        bink_encoder_available: rad,
        license_accepted: accepted,
        message: if ff && rad && accepted {
            "转换工具已就绪；使用游戏兼容的 Bink 1 编码。"
        } else {
            "首次使用需同意 RAD Video Tools 个人非商业使用许可并准备转换工具。"
        }
        .into(),
    }
}
fn game_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let config = load_config(app)?;
    let status = validate_game_dir(&config.game_dir);
    if !status.valid {
        return Err(anyhow!("请先在普通设置中选择有效的游戏目录。"));
    }
    let root = fs::canonicalize(&status.game_dir)?;
    if !root.join("movies_ee2x").is_dir() {
        return Err(anyhow!(
            "此游戏目录缺少 movies_ee2x，暂不支持修改该版本的游戏背景。"
        ));
    }
    Ok(root)
}
fn storage<R: Runtime>(app: &AppHandle<R>, root: &Path) -> Result<PathBuf> {
    let key = format!(
        "{:x}",
        Sha256::digest(root.to_string_lossy().to_lowercase().as_bytes())
    );
    Ok(app_data_dir(app)?.join("game-backgrounds").join(key))
}
fn read_manifest(dir: &Path, root: &Path) -> Result<Manifest> {
    let path = dir.join("manifest.json");
    if !path.exists() {
        return Ok(Manifest {
            game_dir: root.to_string_lossy().into_owned(),
            ..Default::default()
        });
    }
    let value: Manifest = serde_json::from_slice(&fs::read(path)?)?;
    if value.game_dir != root.to_string_lossy() {
        return Err(anyhow!("背景备份对应的游戏目录不一致。"));
    }
    Ok(value)
}
fn backup_path(dir: &Path, target: Target) -> PathBuf {
    dir.join(format!("{}.original.bik", target.name()))
}
fn relative_path(root: &Path, target: Target, saved: &SavedTarget) -> Result<String> {
    let primary = format!("movies/{}", target.filename());
    let secondary = format!("movies_ee2x/{}", target.filename());
    // REA: 游戏两个播放器都优先打开 movies/，失败才回退 movies_EE2X/。
    if !saved.relative_path.is_empty() {
        if saved.relative_path != primary && saved.relative_path != secondary {
            return Err(anyhow!("背景备份目标路径无效。"));
        }
        if saved.relative_path == secondary && root.join(&primary).exists() {
            return Err(anyhow!(
                "movies 中出现了优先级更高的同名视频，请先处理游戏资源冲突。"
            ));
        }
        return Ok(saved.relative_path.clone());
    }
    Ok(if root.join(&primary).exists() {
        primary
    } else if root.join(&secondary).exists() {
        secondary
    } else if target == Target::Startup && root.join("movies").is_dir() {
        primary
    } else {
        secondary
    })
}
fn bink_info(path: &Path) -> Result<(u32, u32, f64, f64)> {
    let mut f = fs::File::open(path)?;
    let mut b = [0u8; 44];
    f.read_exact(&mut b)?;
    if &b[..3] != b"BIK" || ![b'b', b'd', b'f', b'g', b'h', b'i'].contains(&b[3]) {
        return Err(anyhow!("文件不是游戏兼容的 Bink 1 视频。"));
    }
    let u = |i| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    if u(4) as u64 + 8 != f.metadata()?.len()
        || u(8) == 0
        || u(20) == 0
        || u(24) == 0
        || u(28) == 0
        || u(32) == 0
    {
        return Err(anyhow!("Bink 视频头或文件长度无效。"));
    }
    let fps = u(28) as f64 / u(32) as f64;
    Ok((u(20), u(24), fps, u(8) as f64 / fps))
}
fn item(root: &Path, dir: &Path, target: Target, saved: &SavedTarget) -> Item {
    let relative =
        relative_path(root, target, saved).unwrap_or_else(|_| saved.relative_path.clone());
    let p = root.join(&relative);
    let hash = sha256_file(&p).unwrap_or_default();
    let info = bink_info(&p).unwrap_or_default();
    let backup_available = !saved.original_sha256.is_empty()
        && sha256_file(&backup_path(dir, target))
            .map(|h| h == saved.original_sha256)
            .unwrap_or(false)
        || !saved.original_existed && saved.original_saved;
    Item {
        target,
        relative_path: relative,
        available: p.is_file(),
        customized: !saved.applied_sha256.is_empty() && hash == saved.applied_sha256,
        source_name: saved.source_name.clone(),
        backup_available,
        sha256: hash,
        width: info.0,
        height: info.1,
        frame_rate: info.2,
        duration: info.3,
    }
}
fn settings<R: Runtime>(app: &AppHandle<R>) -> Result<Settings> {
    let root = game_root(app)?;
    let dir = storage(app, &root)?;
    let m = read_manifest(&dir, &root)?;
    Ok(Settings {
        game_dir: root.to_string_lossy().into_owned(),
        startup_animation_enabled: startup_animation_enabled(&root)?,
        startup: item(&root, &dir, Target::Startup, &m.startup),
        menu: item(&root, &dir, Target::Menu, &m.menu),
        tools: tool_status(app),
    })
}
fn ensure_game_stopped() -> Result<()> {
    for name in [
        "EE2X.exe",
        "EE2.exe",
        "EE2X.ICD",
        "EE2.ICD",
        "Empire Earth II.exe",
    ] {
        let out = hidden_command("tasklist")
            .args(["/FI", &format!("IMAGENAME eq {name}"), "/FO", "CSV", "/NH"])
            .output()?;
        if !out.status.success() {
            return Err(anyhow!("无法核实游戏是否已退出，请稍后重试。"));
        }
        if String::from_utf8_lossy(&out.stdout)
            .to_ascii_lowercase()
            .contains(&format!("\"{}\"", name.to_ascii_lowercase()))
        {
            return Err(anyhow!("请先退出游戏，再修改或恢复游戏背景。"));
        }
    }
    Ok(())
}
// 只改 ASCII 参数值，保留原文件编码、注释、空白和换行。
fn skip_intro(content: &[u8], value: &[u8]) -> Result<Vec<u8>> {
    replace_setting(content, b"s_skipIntro", value)
}
fn setting_is_zero(content: &[u8], key: &[u8]) -> Result<bool> {
    if replace_setting(content, key, b"0")? == content {
        return Ok(true);
    }
    if replace_setting(content, key, b"1")? == content {
        return Ok(false);
    }
    Err(anyhow!("启动动画配置值必须为0或1。"))
}
fn startup_animation_enabled(root: &Path) -> Result<bool> {
    let cfg = fs::read(root.join("myconfig_EE2X.cfg"))?;
    let up = fs::read(root.join("UnofficialVersionConfig.txt"))?;
    // 任一入口跳过影片时，实际都不会播放。
    let game = setting_is_zero(&cfg, b"s_skipIntro")?;
    let launcher = setting_is_zero(&up, b"SkipGameIntroVideos")?;
    Ok(game && launcher)
}
fn set_startup_animation_inner<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> Result<Settings> {
    ensure_game_stopped()?;
    let root = game_root(app)?;
    let cfg_path = root.join("myconfig_EE2X.cfg");
    let up_path = root.join("UnofficialVersionConfig.txt");
    let old_cfg = fs::read(&cfg_path)?;
    let old_up = fs::read(&up_path)?;
    // 两份配置全部通过验证后才开始写入。
    setting_is_zero(&old_cfg, b"s_skipIntro")?;
    setting_is_zero(&old_up, b"SkipGameIntroVideos")?;
    let digit = if enabled { b"0" } else { b"1" };
    let cfg = skip_intro(&old_cfg, digit)?;
    let up = replace_setting(&old_up, b"SkipGameIntroVideos", digit)?;
    let result = (|| {
        replace_bytes(&cfg_path, &cfg)?;
        replace_bytes(&up_path, &up)
    })();
    if let Err(error) = result {
        replace_bytes(&cfg_path, &old_cfg)?;
        replace_bytes(&up_path, &old_up)?;
        return Err(error);
    }
    settings(app)
}
#[tauri::command]
pub(crate) async fn set_game_startup_animation(
    app: AppHandle,
    enabled: bool,
) -> Result<Settings, String> {
    let _guard = MEDIA_LOCK.lock().await;
    tauri::async_runtime::spawn_blocking(move || set_startup_animation_inner(&app, enabled))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
fn replace_setting(content: &[u8], key: &[u8], value: &[u8]) -> Result<Vec<u8>> {
    let mut result = Vec::with_capacity(content.len());
    let mut matches = 0;
    for line in content.split_inclusive(|b| *b == b'\n') {
        let start = line
            .iter()
            .position(|b| !b.is_ascii_whitespace())
            .unwrap_or(line.len());
        let rest = &line[start..];
        if rest.starts_with(key) {
            let mut at = start + key.len();
            while line
                .get(at)
                .map(|b| b.is_ascii_whitespace() && *b != b'\n' && *b != b'\r')
                .unwrap_or(false)
            {
                at += 1;
            }
            if line.get(at) == Some(&b'=') {
                at += 1;
                while line
                    .get(at)
                    .map(|b| *b == b' ' || *b == b'\t')
                    .unwrap_or(false)
                {
                    at += 1;
                }
                let end = at + line[at..].iter().take_while(|b| b.is_ascii_digit()).count();
                if at == end {
                    return Err(anyhow!("s_skipIntro 参数格式无效，未修改游戏配置。"));
                }
                result.extend_from_slice(&line[..at]);
                result.extend_from_slice(value);
                result.extend_from_slice(&line[end..]);
                matches += 1;
                continue;
            }
        }
        result.extend_from_slice(line);
    }
    if matches != 1 {
        return Err(anyhow!(
            "游戏配置须包含唯一 s_skipIntro 参数，未修改游戏配置。"
        ));
    }
    Ok(result)
}
fn replace_bytes(path: &Path, bytes: &[u8]) -> Result<()> {
    let temp = unique_sibling_path(path, "background")?;
    fs::write(&temp, bytes)?;
    let result = atomic_replace_file(&temp, path);
    if temp.exists() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[tauri::command]
pub(crate) async fn load_game_background_settings(app: AppHandle) -> Result<Settings, String> {
    let _guard = MEDIA_LOCK.lock().await;
    tauri::async_runtime::spawn_blocking(move || settings(&app))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

async fn download<R: Runtime>(
    app: &AppHandle<R>,
    url: &str,
    path: &Path,
    max: u64,
    start: u8,
    end: u8,
    label: &str,
) -> Result<()> {
    let client = reqwest::Client::builder()
        .user_agent(concat!(
            "EE2X-Yuanhang-Launcher/",
            env!("CARGO_PKG_VERSION")
        ))
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(900))
        .build()?;
    // 魔塔会缓存带时效签名的重定向；每次刷新，避免过期签名导致403。
    #[cfg(test)]
    let url = super::mirror_tests::local_url(url);
    let separator = if url.contains('?') { '&' } else { '?' };
    let response = client
        .get(format!(
            "{url}{separator}download_nonce={}",
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ))
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .metered()
        .await?
        .error_for_status()?;
    let total = response.content_length().unwrap_or(max);
    if total > max {
        return Err(anyhow!("工具下载超过大小限制。"));
    }
    let mut stream = response.bytes_stream();
    let mut file = fs::File::create(path)?;
    let mut size = 0;
    while let Some(chunk) = stream.next().await {
        let bytes = chunk?;
        size += bytes.len() as u64;
        if size > max {
            return Err(anyhow!("工具下载超过大小限制。"));
        }
        file.write_all(&bytes)?;
        progress(
            app,
            "tools",
            "download",
            start + ((end - start) as u64 * size / total.max(size).max(1)) as u8,
            &format!(
                "正在从魔塔下载 {label}：{:.1} / {:.1} MB",
                size as f64 / 1_000_000.0,
                total as f64 / 1_000_000.0
            ),
        );
    }
    file.sync_all()?;
    Ok(())
}
fn verify_tool_file(path: &Path, bytes: u64, expected: &str) -> Result<()> {
    if fs::metadata(path)?.len() != bytes || !sha256_file(path)?.eq_ignore_ascii_case(expected) {
        return Err(anyhow!("转换工具大小或 SHA256 校验失败，请重试。"));
    }
    Ok(())
}
async fn download_tool<R: Runtime>(
    app: &AppHandle<R>,
    url: &str,
    path: &Path,
    bytes: u64,
    hash: &str,
    start: u8,
    end: u8,
    label: &str,
) -> Result<()> {
    // 已完整下载的包可在上次解压失败后复用；半包或坏包绝不用于安装。
    if verify_tool_file(path, bytes, hash).is_ok() {
        return Ok(());
    }
    let result = async {
        download(app, url, path, bytes, start, end, label).await?;
        verify_tool_file(path, bytes, hash)
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}
fn install_ffmpeg(archive: &Path, seven: &Path, dir: &Path) -> Result<()> {
    verify_tool_file(archive, FFMPEG_BYTES, FFMPEG_ARCHIVE_SHA256)?;
    let stage = dir.join(format!("ffmpeg-install-{}", Utc::now().timestamp_micros()));
    fs::create_dir(&stage)?;
    let result = (|| -> Result<()> {
        let mut cmd = hidden_command(seven);
        cmd.arg("e")
            .arg(archive)
            .arg(format!("-o{}", stage.display()))
            .args([
                "ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe",
                "ffmpeg-9.0.2-essentials_build/bin/ffprobe.exe",
                "ffmpeg-9.0.2-essentials_build/LICENSE",
                "ffmpeg-9.0.2-essentials_build/README.txt",
                "-y",
            ]);
        run(cmd, 180)?;
        for (name, expected) in [
            ("ffmpeg.exe", FFMPEG_EXE_SHA256),
            ("ffprobe.exe", FFPROBE_EXE_SHA256),
        ] {
            if !sha256_file(&stage.join(name))?.eq_ignore_ascii_case(expected) {
                return Err(anyhow!("{name} SHA256 校验失败，未安装工具。"));
            }
        }
        for name in ["ffmpeg.exe", "ffprobe.exe", "LICENSE", "README.txt"] {
            atomic_replace_file(&stage.join(name), &dir.join(name))?;
        }
        write_json_atomic(
            &dir.join("ffmpeg-source.json"),
            &json!({
                "version":"9.0.2", "url":FFMPEG_URL,"sha256":FFMPEG_ARCHIVE_SHA256,
                "upstream":"https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.7z",
                "source":FFMPEG_SOURCE_URL,"sourceCommit":"946fcce07b","license":"GPLv3"
            }),
        )
    })();
    // 此目录只包含本次校验后的工具暂存文件。
    for name in ["ffmpeg.exe", "ffprobe.exe", "LICENSE", "README.txt"] {
        let _ = fs::remove_file(stage.join(name));
    }
    let _ = fs::remove_dir(stage);
    result
}
fn run(mut command: Command, timeout_seconds: u64) -> Result<Vec<u8>> {
    // 输出写临时文件，避免进程 stderr 管道填满导致死锁。
    let log = std::env::temp_dir().join(format!(
        "ee2x-media-{}-{}.log",
        std::process::id(),
        Utc::now().timestamp_nanos_opt().unwrap_or_default()
    ));
    let file = fs::File::create(&log)?;
    command.stdout(Stdio::null()).stderr(Stdio::from(file));
    let mut child = command.spawn()?;
    let begin = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait()? {
            break s;
        }
        if begin.elapsed() > Duration::from_secs(timeout_seconds) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_file(&log);
            return Err(anyhow!("视频转换超时，原游戏文件未改动。"));
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    let output = fs::read(&log).unwrap_or_default();
    let _ = fs::remove_file(&log);
    if !status.success() {
        return Err(anyhow!(
            "转换工具执行失败：{}",
            String::from_utf8_lossy(&output)
                .chars()
                .take(1800)
                .collect::<String>()
        ));
    }
    Ok(output)
}
pub(crate) async fn ensure_audio_tools<R: Runtime>(app: &AppHandle<R>) -> Result<(PathBuf, PathBuf)> {
    let _lock = MEDIA_LOCK.lock().await;
    if !ffmpeg_ready(app) {
        let dir = tools_dir(app)?;
        fs::create_dir_all(&dir)?;
        let archive = dir.join("ffmpeg-download.7z");
        download_tool(app, FFMPEG_URL, &archive, FFMPEG_BYTES, FFMPEG_ARCHIVE_SHA256, 0, 90, "FFmpeg").await?;
        install_ffmpeg(&archive, &resource(app, "7z.exe")?, &dir)?;
        let _ = fs::remove_file(archive);
    }
    Ok((find_tool(app, "ffmpeg.exe").ok_or_else(||anyhow!("未找到音频转换工具"))?,
        find_tool(app, "ffprobe.exe").ok_or_else(||anyhow!("未找到音频读取工具"))?))
}
async fn prepare_tools<R: Runtime>(app: &AppHandle<R>, accept_rad_license: bool) -> Result<()> {
    if !accept_rad_license {
        return Err(anyhow!(
            "请阅读并同意 RAD Video Tools 个人非商业使用许可后再准备工具。"
        ));
    }
    let dir = tools_dir(app)?;
    fs::create_dir_all(&dir)?;
    let eula_sha = sha256_file(&resource(app, "licenses/RAD-Video-Tools-EULA.txt")?)?;
    write_json_atomic(
        &dir.join("rad-license-accepted.json"),
        &json!({"acceptedAt":Utc::now().to_rfc3339(),"source":"https://www.radgametools.com/bnkdown.htm","personalNonCommercialOnly":true,"radArchiveSha256":RAD_ARCHIVE_SHA256,"eulaSha256":eula_sha}),
    )?;
    let status = tool_status(app);
    if !status.ffmpeg_available {
        let archive = dir.join("ffmpeg-download.7z");
        download_tool(
            app,
            FFMPEG_URL,
            &archive,
            FFMPEG_BYTES,
            FFMPEG_ARCHIVE_SHA256,
            2,
            72,
            "FFmpeg",
        )
        .await?;
        progress(app, "tools", "extract", 74, "正在解压并校验 FFmpeg…");
        install_ffmpeg(&archive, &resource(app, "7z.exe")?, &dir)?;
        let _ = fs::remove_file(archive);
    }
    if !status.bink_encoder_available {
        let archive = dir.join("RADTools.7z");
        download_tool(
            app,
            RAD_URL,
            &archive,
            RAD_BYTES,
            RAD_ARCHIVE_SHA256,
            78,
            90,
            "RAD Video Tools",
        )
        .await?;
        progress(
            app,
            "tools",
            "extract",
            92,
            "正在解压并校验 RAD Video Tools…",
        );
        let unpack = dir.join("rad-download");
        fs::create_dir_all(&unpack)?;
        let seven = resource(app, "7z.exe")?;
        let mut cmd = hidden_command(&seven);
        cmd.arg("x")
            .arg(&archive)
            .arg(format!("-o{}", unpack.display()))
            .args(["-pRAD", "-y"]);
        run(cmd, 120)?;
        let mut cmd = hidden_command(&seven);
        cmd.arg("x")
            .arg(unpack.join("radtools.exe"))
            .arg(format!("-o{}", unpack.display()))
            .args(["radvideo64.exe", "-y"]);
        run(cmd, 120)?;
        let exe = unpack.join("radvideo64.exe");
        if !sha256_file(&exe)?.eq_ignore_ascii_case(RAD_EXE_SHA256) {
            return Err(anyhow!("RAD 编码器 SHA256 校验失败。"));
        }
        atomic_replace_file(&exe, &dir.join("radvideo64.exe"))?;
        write_json_atomic(
            &dir.join("rad-source.json"),
            &json!({"url":RAD_URL,"sha256":RAD_ARCHIVE_SHA256,"upstream":"https://www.radgametools.com/down/Bink/RADTools.7z"}),
        )?;
        let _ = fs::remove_file(archive);
        let _ = fs::remove_file(unpack.join("radtools.exe"));
        let _ = fs::remove_dir(&unpack);
    }
    progress(app, "tools", "complete", 100, "转换工具准备完成。");
    Ok(())
}
#[tauri::command]
pub(crate) async fn prepare_game_background_tools(
    app: AppHandle,
    accept_rad_license: bool,
) -> Result<Settings, String> {
    let _guard = MEDIA_LOCK.lock().await;
    async {
        prepare_tools(&app, accept_rad_license).await?;
        settings(&app)
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

fn probe(ffprobe: &Path, source: &Path) -> Result<Value> {
    let output = hidden_command(ffprobe)
        .args([
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(source)
        .output()?;
    if !output.status.success() {
        return Err(anyhow!("所选文件无法识别为有效图片或视频。"));
    }
    Ok(serde_json::from_slice(&output.stdout)?)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VideoEdit {
    in_point: f64,
    out_point: f64,
    zoom: f64,
    position_x: f64,
    position_y: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VideoInfo {
    source_path: String,
    duration: f64,
    width: u32,
    height: u32,
}
fn media_path(source: &str, video_only: bool) -> Result<PathBuf> {
    let path = fs::canonicalize(source)?;
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    let video = ["mp4", "mkv", "mov", "avi", "webm", "wmv", "m4v", "bik"].contains(&ext.as_str());
    let image = ["png", "jpg", "jpeg", "webp", "bmp"].contains(&ext.as_str());
    if !path.is_file()
        || fs::metadata(&path)?.len() > 64 * 1024 * 1024 * 1024
        || !video && (video_only || !image)
    {
        return Err(anyhow!("请选择不超过64GB的本地视频或受支持的图片。"));
    }
    Ok(path)
}
fn video_info(path: &Path, probe_data: &Value) -> Result<VideoInfo> {
    let stream = probe_data["streams"]
        .as_array()
        .and_then(|v| v.iter().find(|s| s["codec_type"] == "video"))
        .ok_or_else(|| anyhow!("所选文件没有画面。"))?;
    let mut width = stream["width"].as_u64().unwrap_or(0);
    let mut height = stream["height"].as_u64().unwrap_or(0);
    if width < 2 || height < 2 || width > 16384 || height > 16384 || width * height > 64_000_000 {
        return Err(anyhow!("视频尺寸无效或过大（最多6400万像素）。"));
    }
    let rotation = stream["side_data_list"]
        .as_array()
        .and_then(|list| list.iter().find_map(|v| v["rotation"].as_f64()))
        .or_else(|| {
            stream["tags"]["rotate"]
                .as_str()
                .and_then(|v| v.parse().ok())
        })
        .unwrap_or(0.0);
    if (rotation.abs().rem_euclid(180.0) - 90.0).abs() < 1.0 {
        std::mem::swap(&mut width, &mut height);
    }
    let duration = probe_data["format"]["duration"]
        .as_str()
        .and_then(|v| v.parse::<f64>().ok())
        .or_else(|| stream["duration"].as_str().and_then(|v| v.parse().ok()))
        .unwrap_or(0.0);
    if !duration.is_finite() || duration < 0.1 {
        return Err(anyhow!("无法读取有效视频时长。"));
    }
    Ok(VideoInfo {
        source_path: path.to_string_lossy().into_owned(),
        duration,
        width: width as u32,
        height: height as u32,
    })
}
impl VideoEdit {
    fn validate(&self, duration: f64) -> Result<()> {
        if ![
            self.in_point,
            self.out_point,
            self.zoom,
            self.position_x,
            self.position_y,
        ]
        .iter()
        .all(|v| v.is_finite())
            || self.in_point < 0.0
            || self.out_point > duration + 0.001
            || self.out_point - self.in_point < 0.1 - 1e-8
            || self.out_point - self.in_point > 180.0 + 1e-8
            || !(1.0..=4.0).contains(&self.zoom)
            || !(0.0..=1.0).contains(&self.position_x)
            || !(0.0..=1.0).contains(&self.position_y)
        {
            return Err(anyhow!(
                "裁剪参数无效：片段须为0.1至180秒且在源视频内，缩放为1至4倍，位置须在画面内。"
            ));
        }
        Ok(())
    }
    fn crop(&self, width: u32, height: u32) -> (u32, u32, u32, u32) {
        let base_w = (width as f64).min(height as f64 * 16.0 / 9.0);
        let w = ((base_w / self.zoom / 2.0).floor() as u32 * 2)
            .max(2)
            .min(width / 2 * 2);
        let h = ((base_w * 9.0 / 16.0 / self.zoom / 2.0).floor() as u32 * 2)
            .max(2)
            .min(height / 2 * 2);
        let x = (((width - w) as f64 * self.position_x / 2.0).floor() as u32) * 2;
        let y = (((height - h) as f64 * self.position_y / 2.0).floor() as u32) * 2;
        (w, h, x, y)
    }
    fn filter(&self, width: u32, height: u32) -> String {
        let (w, h, x, y) = self.crop(width, height);
        format!("crop={w}:{h}:{x}:{y},scale=1280:720,setsar=1,fps=24")
    }
}
#[tauri::command]
pub(crate) async fn inspect_game_background_video(
    app: AppHandle,
    source_path: String,
) -> Result<VideoInfo, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<VideoInfo> {
        let path = media_path(&source_path, true)?;
        let ffprobe = find_tool(&app, "ffprobe.exe")
            .ok_or_else(|| anyhow!("请先准备视频转换工具，再添加视频。"))?;
        let info = video_info(&path, &probe(&ffprobe, &path)?)?;
        app.asset_protocol_scope().allow_file(&path)?;
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub(crate) async fn preview_game_background_frame(
    app: AppHandle,
    source_path: String,
    time: f64,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || preview_frame_inner(&app, source_path, time))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
fn preview_frame_inner<R: Runtime>(
    app: &AppHandle<R>,
    source_path: String,
    time: f64,
) -> Result<String> {
    let path = media_path(&source_path, true)?;
    let ffprobe = find_tool(&app, "ffprobe.exe").ok_or_else(|| anyhow!("请先准备转换工具。"))?;
    let info = video_info(&path, &probe(&ffprobe, &path)?)?;
    if !time.is_finite() || time < 0.0 || time > info.duration {
        return Err(anyhow!("预览时间超出视频范围。"));
    }
    let dir = app_data_dir(&app)?.join("game-background-previews");
    fs::create_dir_all(&dir)?;
    let output = dir.join(format!(
        "frame-{}.jpg",
        Utc::now().timestamp_nanos_opt().unwrap_or_default()
    ));
    let ffmpeg = find_tool(&app, "ffmpeg.exe").ok_or_else(|| anyhow!("请先准备转换工具。"))?;
    let mut command = hidden_command(ffmpeg);
    command
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-ss",
            &time.min((info.duration - 0.05).max(0.0)).to_string(),
            "-i",
        ])
        .arg(path)
        .args([
            "-frames:v",
            "1",
            "-vf",
            "scale=1280:720:force_original_aspect_ratio=decrease",
            "-q:v",
            "3",
        ])
        .arg(&output);
    run(command, 60)?;
    if !output.is_file() {
        return Err(anyhow!("无法生成此时间点的预览画面。"));
    }
    app.asset_protocol_scope().allow_file(&output)?;
    // 只清理此功能自产的旧预览，最多保留32张；不接触原媒体和备份。
    let mut frames = fs::read_dir(&dir)?
        .filter_map(|v| v.ok())
        .filter(|v| v.file_name().to_string_lossy().starts_with("frame-"))
        .collect::<Vec<_>>();
    frames.sort_by_key(|v| v.file_name());
    let remove = frames.len().saturating_sub(32);
    for frame in frames.into_iter().take(remove) {
        let _ = fs::remove_file(frame.path());
    }
    Ok(output.to_string_lossy().into_owned())
}
fn apply_edited_inner<R: Runtime>(
    app: &AppHandle<R>,
    target: Target,
    source_path: String,
    image_duration: Option<f64>,
    video_edit: Option<VideoEdit>,
) -> Result<Settings> {
    ensure_game_stopped()?;
    let root = game_root(app)?;
    let dir = storage(app, &root)?;
    fs::create_dir_all(&dir)?;
    let mut manifest = read_manifest(&dir, &root)?;
    let tools = tool_status(app);
    if !tools.ffmpeg_available || !tools.bink_encoder_available || !tools.license_accepted {
        return Err(anyhow!("请先同意许可并完成转换工具准备。"));
    }
    let source = media_path(&source_path, false)?;
    let ext = source
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    let image = ["png", "jpg", "jpeg", "webp", "bmp"].contains(&ext.as_str());
    if !image && !["mp4", "mkv", "mov", "avi", "webm", "wmv", "m4v", "bik"].contains(&ext.as_str())
    {
        return Err(anyhow!("不支持此媒体格式。"));
    }
    let ffmpeg = find_tool(app, "ffmpeg.exe").unwrap();
    let ffprobe = find_tool(app, "ffprobe.exe").unwrap();
    let relative = relative_path(&root, target, manifest.item(target))?;
    let info = probe(&ffprobe, &source)?;
    let stream = info["streams"]
        .as_array()
        .and_then(|v| v.iter().find(|s| s["codec_type"] == "video"))
        .ok_or_else(|| anyhow!("所选文件没有画面。"))?;
    let w = stream["width"].as_u64().unwrap_or(0);
    let h = stream["height"].as_u64().unwrap_or(0);
    if w == 0 || h == 0 || w > 16384 || h > 16384 || w * h > 64_000_000 {
        return Err(anyhow!("图片或视频尺寸无效或过大（最多6400万像素）。"));
    }
    if image && video_edit.is_some() {
        return Err(anyhow!("图片不能使用视频裁剪参数。"));
    }
    let video = if !image {
        Some(video_info(&source, &info)?)
    } else {
        None
    };
    if let (Some(edit), Some(meta)) = (&video_edit, &video) {
        edit.validate(meta.duration)?;
    }
    let duration = if image {
        image_duration.unwrap_or(5.0)
    } else if let Some(edit) = &video_edit {
        edit.out_point - edit.in_point
    } else {
        info["format"]["duration"]
            .as_str()
            .and_then(|v| v.parse::<f64>().ok())
            .unwrap_or(0.0)
    };
    if !duration.is_finite()
        || duration < 0.1
        || duration > 180.0
        || image && !(1.0..=30.0).contains(&duration)
    {
        return Err(anyhow!(
            "视频时长须在 0.1 至 180 秒，图片显示时长须在 1 至 30 秒。"
        ));
    }
    // RAD Bink 1 仍通过 ANSI 路径读取媒体；用户路径由 FFmpeg/Rust 处理。
    let workspace = conversion_workspace()?;
    let result = (|| {
        progress(
            app,
            target.name(),
            "normalize",
            10,
            "正在调整画面尺寸、帧率和音频…",
        );
        let avi = workspace.join("normalized.avi");
        let bik = workspace.join("converted.bik");
        let mut cmd = hidden_command(&ffmpeg);
        cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]);
        if image {
            cmd.args(["-loop", "1"]);
        }
        if let Some(edit) = &video_edit {
            cmd.args(["-ss", &edit.in_point.to_string()]);
        }
        cmd.arg("-i").arg(&source).args(["-map", "0:v:0"]);
        if target == Target::Startup && !image {
            cmd.args(["-map", "0:a:0?"]);
        } else {
            cmd.arg("-an");
        }
        let filter = if let (Some(edit), Some(meta)) = (&video_edit, &video) {
            edit.filter(meta.width, meta.height)
        } else {
            "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=24".into()
        };
        cmd.args([
            "-t",
            &duration.to_string(),
            "-vf",
            &filter,
            "-c:v",
            "mjpeg",
            "-q:v",
            "2",
            "-pix_fmt",
            "yuvj420p",
            "-c:a",
            "pcm_s16le",
            "-ar",
            "44100",
            "-ac",
            "2",
            "-threads",
            "4",
            "-fs",
            "1800000000",
        ])
        .arg(&avi);
        run(cmd, 600)?;
        if fs::metadata(&avi)?.len() >= 1_800_000_000 {
            return Err(anyhow!(
                "视频转换中间文件超过1.8GB，请选用较短视频。原游戏文件未改动。"
            ));
        }
        progress(
            app,
            target.name(),
            "encode",
            45,
            "正在编码游戏兼容的 Bink 1 视频…",
        );
        let mut cmd = hidden_command("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(resource(app, "Encode-Bink1.ps1")?)
        .arg("-Encoder")
        .arg(tools_dir(app)?.join("radvideo64.exe"))
        .arg("-InputVideo")
        .arg(&avi)
        .arg("-OutputVideo")
        .arg(&bik);
        run(cmd, 930)?;
        let encoded = bink_info(&bik)?;
        if encoded.0 != 1280 || encoded.1 != 720 || (encoded.3 - duration).abs() > 0.1 {
            return Err(anyhow!("转换结果尺寸或时长验证失败，原游戏文件未改动。"));
        }
        progress(app, target.name(), "verify", 80, "正在逐帧验证转换结果…");
        let mut verify = hidden_command(&ffmpeg);
        verify
            .args(["-hide_banner", "-loglevel", "error", "-xerror", "-i"])
            .arg(&bik)
            .args(["-f", "null", "-"]);
        run(verify, 300)?;
        ensure_game_stopped()?;
        let destination = root.join(&relative);
        let previous = if destination.exists() {
            Some(fs::read(&destination)?)
        } else {
            None
        };
        let old_cfg = if target == Target::Startup {
            Some(fs::read(root.join("myconfig_EE2X.cfg"))?)
        } else {
            None
        };
        // 以当前游戏配置为准；更换媒体不会替用户开启或关闭播放。
        let intro_enabled = target == Target::Startup && startup_animation_enabled(&root)?;
        let intro_digit = if intro_enabled { b"0" } else { b"1" };
        let new_cfg = old_cfg
            .as_ref()
            .map(|c| skip_intro(c, intro_digit))
            .transpose()?;
        let old_up = if target == Target::Startup {
            Some(fs::read(root.join("UnofficialVersionConfig.txt"))?)
        } else {
            None
        };
        let new_up = old_up
            .as_ref()
            .map(|c| replace_setting(c, b"SkipGameIntroVideos", intro_digit))
            .transpose()?;
        let saved = manifest.item_mut(target);
        if !saved.original_saved {
            saved.original_existed = previous.is_some();
            if let Some(bytes) = &previous {
                let p = backup_path(&dir, target);
                replace_bytes(&p, bytes)?;
                saved.original_sha256 = sha256_file(&p)?;
            }
            saved.skip_intro_original = old_cfg.clone();
            saved.up_intro_original = old_up.clone();
            saved.original_saved = true;
            saved.relative_path = relative.clone();
        } else if saved.original_existed
            && sha256_file(&backup_path(&dir, target))? != saved.original_sha256
        {
            return Err(anyhow!("原始背景备份校验失败，已停止替换。"));
        }
        // 必须先持久化原件信息；意外退出后仍可恢复。
        write_json_atomic(&dir.join("manifest.json"), &manifest)?;
        let pending = unique_sibling_path(&destination, "bik")?;
        fs::copy(&bik, &pending)?;
        progress(app, target.name(), "apply", 95, "正在保存原始背景并应用…");
        atomic_replace_file(&pending, &destination)?;
        let apply_result = (|| {
            if let Some(bytes) = &new_cfg {
                replace_bytes(&root.join("myconfig_EE2X.cfg"), bytes)?;
            }
            if let Some(bytes) = &new_up {
                replace_bytes(&root.join("UnofficialVersionConfig.txt"), bytes)?;
            }
            let saved = manifest.item_mut(target);
            saved.source_name = source
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            saved.applied_sha256 = sha256_file(&destination)?;
            saved.skip_intro_applied_sha256 = new_cfg
                .as_ref()
                .map(|v| format!("{:x}", Sha256::digest(v)))
                .unwrap_or_default();
            write_json_atomic(&dir.join("manifest.json"), &manifest)
        })();
        if let Err(error) = apply_result {
            if let Some(bytes) = previous {
                replace_bytes(&destination, &bytes)?;
            } else {
                fs::remove_file(&destination)?;
            }
            if let Some(bytes) = old_cfg {
                replace_bytes(&root.join("myconfig_EE2X.cfg"), &bytes)?;
            }
            if let Some(bytes) = old_up {
                replace_bytes(&root.join("UnofficialVersionConfig.txt"), &bytes)?;
            }
            return Err(error);
        }
        progress(
            app,
            target.name(),
            "complete",
            100,
            "游戏背景已应用，下次启动游戏生效。",
        );
        settings(app)
    })();
    // 只清理本次创建的暂存文件，不触及用户媒体或备份。
    for name in ["normalized.avi", "converted.bik"] {
        let _ = fs::remove_file(workspace.join(name));
    }
    let _ = fs::remove_dir(workspace);
    result
}
#[tauri::command]
pub(crate) async fn apply_game_background(
    app: AppHandle,
    target: Target,
    source_path: String,
    image_duration: Option<f64>,
    video_edit: Option<VideoEdit>,
) -> Result<Settings, String> {
    let _guard = MEDIA_LOCK.lock().await;
    tauri::async_runtime::spawn_blocking(move || {
        apply_edited_inner(&app, target, source_path, image_duration, video_edit)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
fn restore_inner<R: Runtime>(app: &AppHandle<R>, target: Target) -> Result<Settings> {
    ensure_game_stopped()?;
    let root = game_root(app)?;
    let dir = storage(app, &root)?;
    let mut m = read_manifest(&dir, &root)?;
    let saved = m.item(target).clone();
    if !saved.original_saved {
        return Err(anyhow!("该背景没有可恢复的原件。"));
    }
    let destination = root.join(relative_path(&root, target, &saved)?);
    let previous = if destination.exists() {
        Some(fs::read(&destination)?)
    } else {
        None
    };
    let cfg_path = root.join("myconfig_EE2X.cfg");
    let old_cfg = if target == Target::Startup && saved.skip_intro_original.is_some() {
        Some(fs::read(&cfg_path)?)
    } else {
        None
    };
    let up_path = root.join("UnofficialVersionConfig.txt");
    let old_up = if target == Target::Startup && saved.up_intro_original.is_some() {
        Some(fs::read(&up_path)?)
    } else {
        None
    };
    // 恢复媒体同样保留当前播放开关，及分辨率等所有无关配置。
    let enabled = target == Target::Startup && startup_animation_enabled(&root)?;
    let digit = if enabled { b"0" } else { b"1" };
    let restored_cfg = old_cfg
        .as_ref()
        .map(|current| skip_intro(current, digit))
        .transpose()?;
    let restored_up = old_up
        .as_ref()
        .map(|current| replace_setting(current, b"SkipGameIntroVideos", digit))
        .transpose()?;
    if saved.original_existed {
        let backup = backup_path(&dir, target);
        if sha256_file(&backup)? != saved.original_sha256 {
            return Err(anyhow!("原始背景备份校验失败，未修改游戏。"));
        }
        let tmp = unique_sibling_path(&destination, "restore")?;
        fs::copy(backup, &tmp)?;
        atomic_replace_file(&tmp, &destination)?;
    } else if destination.exists() {
        fs::remove_file(&destination)?;
    }
    let result = (|| {
        if let Some(bytes) = &restored_cfg {
            replace_bytes(&cfg_path, bytes)?;
        }
        if let Some(bytes) = &restored_up {
            replace_bytes(&up_path, bytes)?;
        }
        *m.item_mut(target) = SavedTarget::default();
        write_json_atomic(&dir.join("manifest.json"), &m)
    })();
    if let Err(error) = result {
        if let Some(bytes) = previous {
            replace_bytes(&destination, &bytes)?;
        }
        if let Some(bytes) = old_cfg {
            replace_bytes(&cfg_path, &bytes)?;
        }
        if let Some(bytes) = old_up {
            replace_bytes(&up_path, &bytes)?;
        }
        return Err(error);
    }
    progress(app, target.name(), "complete", 100, "已恢复原始游戏背景。");
    settings(app)
}
#[tauri::command]
pub(crate) async fn restore_game_background(
    app: AppHandle,
    target: Target,
) -> Result<Settings, String> {
    let _guard = MEDIA_LOCK.lock().await;
    tauri::async_runtime::spawn_blocking(move || restore_inner(&app, target))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn apply_inner<R: Runtime>(
        app: &AppHandle<R>,
        target: Target,
        path: String,
        duration: Option<f64>,
    ) -> Result<Settings> {
        apply_edited_inner(app, target, path, duration, None)
    }
    #[test]
    fn clip_geometry_and_invalid_ranges() {
        let mut edit = VideoEdit {
            in_point: 202.0,
            out_point: 204.0,
            zoom: 2.0,
            position_x: 1.0,
            position_y: 0.5,
        };
        assert!(edit.validate(240.0).is_ok());
        assert_eq!(edit.crop(640, 360), (320, 180, 320, 90));
        edit.out_point = 400.0;
        assert!(edit.validate(240.0).is_err());
        edit.out_point = 202.0;
        assert!(edit.validate(240.0).is_err());
        edit.in_point = 0.0;
        edit.out_point = 181.0;
        assert!(edit.validate(240.0).is_err());
        edit.out_point = 1.0;
        edit.zoom = f64::NAN;
        assert!(edit.validate(240.0).is_err());
        edit.zoom = 1.0;
        edit.position_x = -0.1;
        assert!(edit.validate(240.0).is_err());
        edit.position_x = 1.0;
        edit.position_y = 0.0;
        assert_eq!(edit.crop(1080, 1920), (1080, 606, 0, 0));
        edit.position_y = 1.0;
        let (w, h, x, y) = edit.crop(1080, 1920);
        assert!(x + w <= 1080 && y + h <= 1920 && y == 1314);
    }
    #[test]
    fn video_probe_handles_rotation_and_long_duration() {
        let data = json!({"streams":[{"codec_type":"video","width":1920,"height":1080,"side_data_list":[{"rotation":-90}]}],"format":{"duration":"3600.125"}});
        let info = video_info(Path::new("portrait.mp4"), &data).unwrap();
        assert_eq!((info.width, info.height), (1080, 1920));
        assert_eq!(info.duration, 3600.125);
        assert!(video_info(
            Path::new("bad.mp4"),
            &json!({"streams":[],"format":{"duration":"9"}})
        )
        .is_err());
        assert!(setting_is_zero(b"s_skipIntro=3", b"s_skipIntro").is_err());
    }
    #[test]
    #[ignore = "需要隔离游戏与长视频夹具，验证真实裁剪和双配置开关"]
    fn edited_long_video_and_startup_toggle() {
        let evidence =
            PathBuf::from(std::env::var_os("EE2X_MEDIA_EDIT_EVIDENCE").expect("edit evidence"));
        let root = evidence.join("隔离游戏");
        let data = evidence.join("隔离用户数据");
        fs::create_dir_all(root.join("movies")).unwrap();
        fs::create_dir_all(root.join("movies_ee2x")).unwrap();
        fs::create_dir_all(&data).unwrap();
        let cfg = b"//\xff\xfe\r\ns_skipIntro=1 //keep\r\nresolution=42\r\n";
        let up = b"SkipGameIntroVideos=1\r\nScreenResolutionsGroup=6\r\n//\xff\r\n";
        fs::write(root.join("EE2X.exe"), b"fixture only").unwrap();
        fs::write(root.join("myconfig_EE2X.cfg"), cfg).unwrap();
        fs::write(root.join("UnofficialVersionConfig.txt"), up).unwrap();
        let original =
            fs::read(std::env::var_os("EE2X_MEDIA_TEST_ORIGINAL").expect("original fixture"))
                .unwrap();
        let destination = root.join("movies/md_intro.bik");
        fs::write(&destination, &original).unwrap();
        fs::write(root.join("movies_ee2x/fe_loop_EE2X.bik"), &original).unwrap();
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, &data);
        write_json(
            &data.join(CONFIG_FILE),
            &AppConfig {
                game_dir: root.to_string_lossy().into_owned(),
                ..Default::default()
            },
        )
        .unwrap();
        let app = tauri::test::mock_app();
        let app = app.handle();
        let tools = tools_dir(app).unwrap();
        fs::create_dir_all(&tools).unwrap();
        fs::copy(
            std::env::var_os("EE2X_MEDIA_TEST_RAD").unwrap(),
            tools.join("radvideo64.exe"),
        )
        .unwrap();
        fs::write(tools.join("rad-license-accepted.json"), b"{}").unwrap();
        assert!(
            set_startup_animation_inner(app, true)
                .unwrap()
                .startup_animation_enabled
        );
        assert!(
            !set_startup_animation_inner(app, false)
                .unwrap()
                .startup_animation_enabled
        );
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        fs::write(
            root.join("UnofficialVersionConfig.txt"),
            b"SkipGameIntroVideos=invalid",
        )
        .unwrap();
        assert!(set_startup_animation_inner(app, true).is_err());
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        fs::write(root.join("UnofficialVersionConfig.txt"), up).unwrap();
        let source = std::env::var("EE2X_MEDIA_TEST_LONG").unwrap();
        let ffprobe = find_tool(app, "ffprobe.exe").unwrap();
        let ffmpeg = find_tool(app, "ffmpeg.exe").unwrap();
        let metadata = video_info(
            Path::new(&source),
            &probe(&ffprobe, Path::new(&source)).unwrap(),
        )
        .unwrap();
        assert!(metadata.duration > 180.0);
        let preview = preview_frame_inner(app, source.clone(), 203.0).unwrap();
        assert!(Path::new(&preview).is_file());
        assert!(preview_frame_inner(app, source.clone(), -1.0).is_err());
        let edit = VideoEdit {
            in_point: 202.0,
            out_point: 204.0,
            zoom: 2.0,
            position_x: 1.0,
            position_y: 0.5,
        };
        let mut invalid = edit.clone();
        invalid.out_point = 400.0;
        assert!(
            apply_edited_inner(app, Target::Startup, source.clone(), None, Some(invalid)).is_err()
        );
        assert_eq!(fs::read(&destination).unwrap(), original);
        let state = apply_edited_inner(app, Target::Startup, source, None, Some(edit)).unwrap();
        let encoded_duration = state.startup.duration;
        assert!(!state.startup_animation_enabled);
        assert!((state.startup.duration - 2.0).abs() < 0.1);
        assert_eq!((state.startup.width, state.startup.height), (1280, 720));
        let result = probe(&ffprobe, &destination).unwrap();
        assert!(result["streams"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["codec_type"] == "audio"));
        let mut cmd = hidden_command(&ffmpeg);
        cmd.args(["-v", "error", "-i"]).arg(&destination).args([
            "-vf",
            "scale=1:1",
            "-frames:v",
            "1",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "-",
        ]);
        let decoded = cmd.output().unwrap();
        assert!(decoded.status.success());
        let pixel = &decoded.stdout;
        assert_eq!(pixel.len(), 3);
        assert!(
            pixel[1] > 100 && pixel[0] < 70 && pixel[2] < 70,
            "expected green selected after t=200 at right, got {pixel:?}"
        );
        fs::copy(&destination, evidence.join("裁剪结果.bik")).unwrap();
        let state = restore_inner(app, Target::Startup).unwrap();
        assert!(!state.startup_animation_enabled);
        assert_eq!(fs::read(&destination).unwrap(), original);
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        assert_eq!(
            fs::read(root.join("UnofficialVersionConfig.txt")).unwrap(),
            up
        );
        assert!(
            set_startup_animation_inner(app, true)
                .unwrap()
                .startup_animation_enabled
        );
        fs::write(evidence.join("native-edit-verification.json"),serde_json::to_vec_pretty(&json!({"passed":true,"sourceSeconds":metadata.duration,"inPoint":202,"outPoint":204,"crop":[320,180,320,90],"pixel":pixel,"outputSeconds":encoded_duration,"framePreview":preview,"switchBothConfigs":true,"malformedConfigProtected":true,"disabledPreservedOnApplyAndRestore":true,"originalGameUntouched":true})).unwrap()).unwrap();
    }
    #[test]
    fn bad_tool_archive_preserves_existing_installation() {
        let dir = std::env::temp_dir().join(format!(
            "ee2x-tool-check-{}",
            Utc::now().timestamp_nanos_opt().unwrap()
        ));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("ffmpeg.exe"), b"existing-ffmpeg").unwrap();
        fs::write(dir.join("ffprobe.exe"), b"existing-ffprobe").unwrap();
        let bad = dir.join("bad.7z");
        fs::write(&bad, b"truncated archive").unwrap();
        assert!(install_ffmpeg(&bad, &dir.join("never-run.exe"), &dir).is_err());
        assert_eq!(
            fs::read(dir.join("ffmpeg.exe")).unwrap(),
            b"existing-ffmpeg"
        );
        assert_eq!(
            fs::read(dir.join("ffprobe.exe")).unwrap(),
            b"existing-ffprobe"
        );
        // 大小相同但内容错误也必须拒绝，不能只校验Content-Length。
        assert!(verify_tool_file(&bad, 17, FFMPEG_ARCHIVE_SHA256).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
    #[tokio::test]
    #[ignore = "从魔塔真实下载并安装全部工具；需独立执行以隔离进程环境"]
    async fn modelscope_tools_download_install_reuse_and_repair() {
        let dir = std::env::temp_dir().join(format!(
            "ee2x-tool-download-{}",
            Utc::now().timestamp_millis()
        ));
        let original_path = std::env::var_os("PATH");
        let original_data = std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);
        fs::create_dir_all(&dir).unwrap();
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, dir.join("用户 数据"));
        std::env::set_var(
            "PATH",
            PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32"),
        );
        let app = tauri::test::mock_app();
        let app = app.handle();
        assert!(prepare_tools(app, false).await.is_err());
        prepare_tools(app, true).await.unwrap();
        let tools = tools_dir(app).unwrap();
        let ffmpeg = tools.join("ffmpeg.exe");
        let ffprobe = tools.join("ffprobe.exe");
        let rad = tools.join("radvideo64.exe");
        assert_eq!(sha256_file(&ffmpeg).unwrap(), FFMPEG_EXE_SHA256);
        assert_eq!(sha256_file(&ffprobe).unwrap(), FFPROBE_EXE_SHA256);
        assert_eq!(sha256_file(&rad).unwrap(), RAD_EXE_SHA256);
        let time = fs::metadata(&ffmpeg).unwrap().modified().unwrap();
        prepare_tools(app, true).await.unwrap();
        assert_eq!(fs::metadata(&ffmpeg).unwrap().modified().unwrap(), time);
        assert!(hidden_command(&ffmpeg)
            .arg("-version")
            .output()
            .unwrap()
            .status
            .success());
        assert!(hidden_command(&ffprobe)
            .arg("-version")
            .output()
            .unwrap()
            .status
            .success());
        // 少一个程序、编码器损坏时自动补齐；完整的已有安装直接复用。
        fs::remove_file(&ffprobe).unwrap();
        fs::write(&rad, b"corrupted").unwrap();
        prepare_tools(app, true).await.unwrap();
        let status = tool_status(app);
        assert!(
            status.ffmpeg_available && status.bink_encoder_available && status.license_accepted
        );
        assert_eq!(sha256_file(&ffprobe).unwrap(), FFPROBE_EXE_SHA256);
        assert_eq!(sha256_file(&rad).unwrap(), RAD_EXE_SHA256);
        assert!(!tools.join("ffmpeg-download.7z").exists());
        assert!(!tools.join("RADTools.7z").exists());
        if let Some(value) = original_path {
            std::env::set_var("PATH", value);
        }
        if let Some(value) = original_data {
            std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, value);
        } else {
            std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);
        }
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn skip_intro_preserves_bytes_and_rejects_ambiguous_config() {
        let original = b"//\xff\xfe\r\ns_skipIntro = 1 // keep\r\nresolution=42\n";
        assert_eq!(
            skip_intro(original, b"0").unwrap(),
            b"//\xff\xfe\r\ns_skipIntro = 0 // keep\r\nresolution=42\n"
        );
        assert!(skip_intro(b"s_skipIntro=1\ns_skipIntro=0", b"0").is_err());
        assert!(skip_intro(b"resolution=42", b"0").is_err());
    }
    #[test]
    fn startup_switch_persists_both_configs_without_video_tools() {
        let run = std::env::temp_dir().join(format!("ee2x-startup-switch-{}", Utc::now().timestamp_nanos_opt().unwrap()));
        let root = run.join("game");
        let data = run.join("appdata");
        fs::create_dir_all(root.join("movies_ee2x")).unwrap();
        fs::create_dir_all(&data).unwrap();
        fs::write(root.join("EE2X.exe"), b"isolated fixture").unwrap();
        let cfg = b"//\xff\xfe\r\ns_skipIntro=1 //keep\r\nresolution=42\r\n";
        let up = b"SkipGameIntroVideos=1\r\nScreenResolutionsGroup=6\r\n//\xff\r\n";
        fs::write(root.join("myconfig_EE2X.cfg"), cfg).unwrap();
        fs::write(root.join("UnofficialVersionConfig.txt"), up).unwrap();
        let previous = std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV);
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, &data);
        write_json(&data.join(CONFIG_FILE), &AppConfig { game_dir: root.to_string_lossy().into_owned(), ..Default::default() }).unwrap();
        let app = tauri::test::mock_app();
        assert!(set_startup_animation_inner(app.handle(), true).unwrap().startup_animation_enabled);
        assert!(startup_animation_enabled(&root).unwrap());
        assert!(!set_startup_animation_inner(app.handle(), false).unwrap().startup_animation_enabled);
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        assert_eq!(fs::read(root.join("UnofficialVersionConfig.txt")).unwrap(), up);
        fs::write(root.join("UnofficialVersionConfig.txt"), b"SkipGameIntroVideos=invalid").unwrap();
        assert!(set_startup_animation_inner(app.handle(), true).is_err());
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        if let Some(value) = previous { std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, value); }
        else { std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV); }
        fs::remove_dir_all(run).unwrap();
    }
    #[test]
    #[ignore = "需要显式提供 EE2X_MEDIA_TEST_RAD，使用官方编码器在隔离副本验证"]
    fn isolated_real_conversion_restore_and_recovery() {
        let rad =
            PathBuf::from(std::env::var_os("EE2X_MEDIA_TEST_RAD").expect("test RAD encoder path"));
        assert_eq!(sha256_file(&rad).unwrap().to_lowercase(), RAD_EXE_SHA256);
        let run_root = std::env::temp_dir().join(format!(
            "ee2x-background-qa-{}",
            Utc::now().timestamp_millis()
        ));
        let data = run_root.join("用户 数据");
        let root = run_root.join("游戏 副本");
        fs::create_dir_all(root.join("movies")).unwrap();
        fs::create_dir_all(root.join("movies_ee2x")).unwrap();
        fs::create_dir_all(&data).unwrap();
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, &data);
        fs::write(root.join("EE2X.exe"), b"isolated fixture, never executable").unwrap();
        let up=b"SkipGameIntroVideos=1\r\nUseWindowedMode=2\r\nScreenResolutionsGroup=21\r\n//keep\xff\n";
        let cfg = b"s_skipIntro=1 // off\r\ng_bFullscreen=0\r\n//keep\xfe\n";
        fs::write(root.join("UnofficialVersionConfig.txt"), up).unwrap();
        fs::write(root.join("myconfig_EE2X.cfg"), cfg).unwrap();
        let config = AppConfig {
            game_dir: root.to_string_lossy().into_owned(),
            ..Default::default()
        };
        write_json(&data.join(CONFIG_FILE), &config).unwrap();
        let app = tauri::test::mock_app();
        let app = app.handle();
        let tools = tools_dir(app).unwrap();
        fs::create_dir_all(&tools).unwrap();
        fs::copy(rad, tools.join("radvideo64.exe")).unwrap();
        fs::write(
            tools.join("rad-license-accepted.json"),
            b"{\"testOnly\":true}",
        )
        .unwrap();
        let ffmpeg = find_tool(app, "ffmpeg.exe").unwrap();
        let ffprobe = find_tool(app, "ffprobe.exe").unwrap();
        let image = run_root.join("测试 图片.png");
        let video = run_root.join("测试 视频 有声.mp4");
        let mut cmd = hidden_command(&ffmpeg);
        cmd.args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=teal:s=320x180",
            "-frames:v",
            "1",
        ])
        .arg(&image);
        run(cmd, 30).unwrap();
        let mut cmd = hidden_command(&ffmpeg);
        cmd.args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=320x180:r=24:d=2",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            "-shortest",
        ])
        .arg(&video);
        run(cmd, 30).unwrap();
        // 初始原件也是本次生成，绝不写实际游戏。
        let original_bik = std::env::var_os("EE2X_MEDIA_TEST_ORIGINAL")
            .map(PathBuf::from)
            .expect("generated original fixture");
        let original_bytes = fs::read(&original_bik).unwrap();
        fs::write(root.join("movies/md_intro.bik"), &original_bytes).unwrap();
        fs::write(root.join("movies_ee2x/fe_loop_EE2X.bik"), &original_bytes).unwrap();
        let before_cfg = fs::read(root.join("myconfig_EE2X.cfg")).unwrap();
        let state = apply_inner(
            app,
            Target::Menu,
            image.to_string_lossy().into_owned(),
            Some(3.0),
        )
        .unwrap();
        assert!(state.menu.customized && state.menu.backup_available);
        assert_eq!((state.menu.width, state.menu.height), (1280, 720));
        assert_eq!(state.menu.duration, 3.0);
        assert_eq!(
            fs::read(root.join("myconfig_EE2X.cfg")).unwrap(),
            before_cfg
        );
        let info = probe(&ffprobe, &root.join("movies_ee2x/fe_loop_EE2X.bik")).unwrap();
        assert!(!info["streams"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["codec_type"] == "audio"));
        let canonical = game_root(app).unwrap();
        let store = storage(app, &canonical).unwrap();
        let mut m = read_manifest(&store, &canonical).unwrap();
        let original_hash = m.menu.original_sha256.clone();
        // 模拟已替换视频而最后 applied 记录未落盘的意外中断。
        m.menu.applied_sha256.clear();
        write_json_atomic(&store.join("manifest.json"), &m).unwrap();
        apply_inner(
            app,
            Target::Menu,
            image.to_string_lossy().into_owned(),
            Some(1.0),
        )
        .unwrap();
        assert_eq!(
            read_manifest(&store, &canonical)
                .unwrap()
                .menu
                .original_sha256,
            original_hash
        );
        assert_eq!(
            fs::read(backup_path(&store, Target::Menu)).unwrap(),
            original_bytes
        );
        let hash = sha256_file(&root.join("movies_ee2x/fe_loop_EE2X.bik")).unwrap();
        let bad = run_root.join("损坏视频.mp4");
        fs::write(&bad, b"invalid video").unwrap();
        assert!(apply_inner(app, Target::Menu, bad.to_string_lossy().into_owned(), None).is_err());
        assert_eq!(
            sha256_file(&root.join("movies_ee2x/fe_loop_EE2X.bik")).unwrap(),
            hash
        );
        fs::write(backup_path(&store, Target::Menu), b"corrupt backup").unwrap();
        assert!(restore_inner(app, Target::Menu).is_err());
        assert_eq!(
            sha256_file(&root.join("movies_ee2x/fe_loop_EE2X.bik")).unwrap(),
            hash
        );
        fs::write(backup_path(&store, Target::Menu), &original_bytes).unwrap();
        restore_inner(app, Target::Menu).unwrap();
        assert_eq!(
            fs::read(root.join("movies_ee2x/fe_loop_EE2X.bik")).unwrap(),
            original_bytes
        );
        let state = apply_inner(
            app,
            Target::Startup,
            video.to_string_lossy().into_owned(),
            None,
        )
        .unwrap();
        assert!(state.startup.customized);
        assert_eq!(state.startup.relative_path, "movies/md_intro.bik");
        let result = probe(&ffprobe, &root.join("movies/md_intro.bik")).unwrap();
        assert!(result["streams"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["codec_name"] == "binkaudio_dct"));
        let new_up = fs::read(root.join("UnofficialVersionConfig.txt")).unwrap();
        assert!(new_up.starts_with(b"SkipGameIntroVideos=1"));
        assert!(fs::read(root.join("myconfig_EE2X.cfg"))
            .unwrap()
            .starts_with(b"s_skipIntro=1"));
        let changed = replace_setting(&new_up, b"ScreenResolutionsGroup", b"6").unwrap();
        fs::write(root.join("UnofficialVersionConfig.txt"), &changed).unwrap();
        let preserved = run_root.join("encoded-startup.bik");
        fs::copy(root.join("movies/md_intro.bik"), &preserved).unwrap();
        restore_inner(app, Target::Startup).unwrap();
        assert_eq!(
            fs::read(root.join("movies/md_intro.bik")).unwrap(),
            original_bytes
        );
        assert_eq!(fs::read(root.join("myconfig_EE2X.cfg")).unwrap(), cfg);
        assert_eq!(
            fs::read(root.join("UnofficialVersionConfig.txt")).unwrap(),
            replace_setting(up, b"ScreenResolutionsGroup", b"6").unwrap()
        );
        let root2 = run_root.join("second-game");
        fs::create_dir_all(&root2).unwrap();
        assert_ne!(
            storage(app, &canonical).unwrap(),
            storage(app, &root2).unwrap()
        );
        // 保存证据，调用方可用实际游戏 DLL 做额外兼容验证。
        fs::write(run_root.join("result.json"),serde_json::to_vec_pretty(&json!({"passed":true,"startup":preserved,"menuRecovery":true,"configPreserved":true,"originalNeverTouched":true})).unwrap()).unwrap();
        println!("隔离游戏背景验收：{}", run_root.display());
        std::env::remove_var(APP_DATA_DIR_OVERRIDE_ENV);
    }
}

#[cfg(test)]
pub(super) async fn mirror_prepare(app: &AppHandle<tauri::test::MockRuntime>) -> Result<()> {
    // 仅测试进程的临时资料目录，绝不写真实用户许可状态。
    prepare_tools(app, true).await?;
    let status = tool_status(app);
    assert!(status.ffmpeg_available && status.bink_encoder_available);
    Ok(())
}
