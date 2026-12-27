use super::*;
use anyhow::Context;
use std::collections::BTreeMap;

pub(super) fn bundled() -> bool {
    install_dir().is_ok_and(|p| p.join("library").is_dir() || p.join("edition-paths.json").is_file())
}

pub(super) fn init_paths(config: &AppConfig) -> Result<()> {
    if bundled() || is_isolated_environment() { return Ok(()); }
    let mut paths = BTreeMap::from([
        ("mod", PathBuf::from(r"D:\GAME\MG\Empire Earth II")),
        ("yuanhang", PathBuf::from(r"D:\game\Empire Earth II")),
    ]);
    let current = Path::new(&config.game_dir);
    for id in ["mod", "yuanhang"] {
        if current.is_absolute() && verify(current, id).is_ok() {
            paths.insert(id, current.to_owned());
        }
    }
    write_json_atomic(&install_dir()?.join("edition-paths.json"), &paths)
}

fn register(base: &Path, id: &str, path: &Path) -> Result<()> {
    anyhow::ensure!(matches!(id,"mod"|"yuanhang") && path.is_absolute(), "请选择游戏根目录");
    let file = base.join("edition-paths.json");
    let mut paths: BTreeMap<String, PathBuf> = read_json(&file)?;
    verify(path, id)?;
    let other = if id == "mod" { "yuanhang" } else { "mod" };
    let opposite = if id == "mod" { "远航版启动界面" } else { "魔改版启动界面" };
    let resolved = path.canonicalize()?;
    anyhow::ensure!(!path.join(opposite).exists() && paths.get(other).and_then(|p|p.canonicalize().ok()).as_ref()!=Some(&resolved), "两个版本不能共用同一游戏目录");
    paths.insert(id.into(),path.to_owned());
    write_json_atomic(&file,&paths)
}

// 本机已有游戏时直接使用已登记的目录，保持魔改版的账号与应用标识。
pub(super) fn external(base: &Path, id: &str) -> Result<Option<PathBuf>> {
    let file = base.join("edition-paths.json");
    if !file.try_exists()? { return Ok(None); }
    anyhow::ensure!(matches!(id, "mod" | "yuanhang"), "请选择游戏版本");
    let paths: BTreeMap<String, PathBuf> = read_json(&file)?;
    let path = paths.get(id).context("未登记此版本的游戏目录")?;
    anyhow::ensure!(path.is_absolute(), "游戏目录必须使用绝对路径");
    let opposite = if id == "mod" { "远航版启动界面" } else { "魔改版启动界面" };
    anyhow::ensure!(!path.join(opposite).exists(), "两个版本不能共用同一游戏目录");
    verify(path, id).with_context(|| format!("请检查游戏目录 {}", path.display()))?;
    Ok(Some(path.clone()))
}

// 补丁号按数值比较，兼容 8.63.08 和 8.63.8。拒绝空值、溢出和非数字。
pub(super) fn patch_number(version: &str) -> Result<[u64; 3]> {
    let invalid = || anyhow!("无效的游戏补丁版本：{version}");
    let mut parts = version.split('.');
    let mut result = [0; 3];
    for n in &mut result {
        let s = parts.next().ok_or_else(invalid)?;
        anyhow::ensure!(s.bytes().all(|b| b.is_ascii_digit()), "{}", invalid());
        *n = s.parse().map_err(|_| invalid())?;
    }
    anyhow::ensure!(parts.next().is_none(), "{}", invalid());
    Ok(result)
}

pub(super) fn baseline(id: &str) -> Result<String> {
    let path = install_dir()?.join("library/baselines.json");
    // 2.0.14 及此前的双版本安装没有单独的基线文件。
    let versions: BTreeMap<String, String> = if path.try_exists()? {
        read_json(&path)?
    } else {
        serde_json::from_str(r#"{"yuanhang":"8.63.08","mod":"1.0.78"}"#)?
    };
    let version = versions.get(id).context("安装包缺少当前版本基线")?;
    patch_number(version)?;
    Ok(version.clone())
}

// 双版本安装只有增量更新。手动强制检查也不能回放基线以前的包。
pub(super) fn incremental_chain(
    history: &[HistoryRelease],
    current: &str,
    latest: &str,
) -> Result<Vec<HistoryRelease>> {
    let installed = patch_number(current)?;
    let target = patch_number(latest)?;
    if target <= installed {
        return Ok(Vec::new());
    }
    let mut found = false;
    let mut last = installed;
    let mut chain = Vec::new();
    for release in history {
        let next = patch_number(&release.version)?;
        if !found {
            found = next == installed;
            continue;
        }
        anyhow::ensure!(next > last && next <= target, "补丁链重复或降级，已停止更新");
        chain.push(release.clone());
        last = next;
    }
    anyhow::ensure!(found && last == target, "仓库缺少从 {current} 到 {latest} 的连续更新记录");
    Ok(chain)
}

// 已是最新版时只重装最后一个增量，不下载安装基线，也不允许降级。
pub(super) fn update_chain(
    history: &[HistoryRelease], current: &str, latest: &str, force: bool, floor: &str,
) -> Result<Vec<HistoryRelease>> {
    let chain = incremental_chain(history, current, latest)?;
    if force && patch_number(current)? == patch_number(latest)?
        && patch_number(latest)? > patch_number(floor)?
    {
        let last = history.last().context("缺少可重装的更新包")?;
        anyhow::ensure!(last.version == latest, "最新版本与更新目录不符");
        return Ok(vec![last.clone()]);
    }
    Ok(chain)
}

// 与游戏主菜单读取同一条文本。安装包初始版本与服务器补丁游标分开保存。
fn menu_version(root: &Path) -> Option<String> {
    let file = fs::File::open(root.join("zips_ee2x/EE2X_db.zip")).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let name = archive
        .file_names()
        .find(|n| {
            n.replace('\\', "/")
                .eq_ignore_ascii_case("EE2X_db/Text/dbtext_fe_widgets.utf8")
        })?
        .to_owned();
    let widgets = archive.by_name(&name).ok()?;
    let mut text = String::new();
    widgets
        .take(4 * 1024 * 1024)
        .read_to_string(&mut text)
        .ok()?;
    let line = text
        .lines()
        .find_map(|line| line.trim().strip_prefix("tx_fe_main_version,"))?;
    let label = line
        .trim()
        .trim_matches('"')
        .trim_start_matches("版本")
        .trim_start_matches(['：', ':'])
        .trim();
    (!label.is_empty() && label.len() <= 96).then(|| label.to_owned())
}

pub(super) fn display_version(config: &AppConfig, state: &ReleaseState) -> String {
    let release = &state.game.version;
    if config.edition.is_empty() || !bundled() {
        return release.clone();
    }
    let label = if config.edition == "mod" {
        "魔改版"
    } else {
        "远航版"
    };
    let menu = menu_version(Path::new(&config.game_dir));
    match menu {
        Some(text) if text.starts_with(label) => text,
        Some(text) => format!("{label} · {text}"),
        None if !release.is_empty() => format!("{label} {release}"),
        None => format!("{label}（版本未识别）"),
    }
}

pub(super) fn server(id: &str) -> &'static str {
    match id {
        "yuanhang" => {
            "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-game-updates/repo"
        }
        _ => DEFAULT_UPDATE_SERVER,
    }
}

pub(super) fn state_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf> {
    let mut dir = app_data_dir(app)?;
    if bundled() {
        let config = load_config(app)?;
        let id = match config.edition.as_str() {
            "mod" => "mod",
            "yuanhang" => "yuanhang",
            _ => "unselected",
        };
        dir = dir.join("editions").join(id);
        fs::create_dir_all(&dir)?;
    }
    Ok(dir)
}

// 仅复用静态资源。配置、存档、可编辑背景及玩家数据必须使用独立文件。
fn shareable(key: &str) -> bool {
    let key = key.to_lowercase();
    if key.starts_with("settings/")
        || key.ends_with("/md_intro.bik")
        || key.ends_with("/fe_loop_ee2x.bik")
    {
        return false;
    }
    matches!(
        Path::new(&key).extension().and_then(|s| s.to_str()),
        Some(
            "tga"
                | "dds"
                | "zip"
                | "cab"
                | "bik"
                | "mp3"
                | "map"
                | "scn"
                | "nifcache"
                | "nif"
                | "kf"
                | "aip"
                | "bmp"
                | "jpg"
                | "png"
                | "dll"
                | "exe"
                | "ico"
                | "svg"
        )
    )
}

pub(super) fn safe_relative(key: &str) -> bool {
    !key.is_empty()
        && !key.contains(':')
        && !key.starts_with('.')
        && Path::new(key)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
}

fn verify(root: &Path, id: &str) -> Result<()> {
    let label = match id {
        "yuanhang" => "远航版",
        "mod" => "魔改版",
        _ => return Err(anyhow!("请选择游戏版本")),
    };
    if !root.join("EE2X.exe").is_file()
        || !root
            .join(format!("{label}启动界面/启动地球帝国{label}.exe"))
            .is_file()
        || build_game_root_candidate(root, 0).is_none()
    {
        return Err(anyhow!("{label}文件不完整，请检查安装包"));
    }
    Ok(())
}

pub(super) fn check_active(config: &AppConfig) -> Result<()> {
    if let Some(expected) = external(&install_dir()?, &config.edition)? {
        anyhow::ensure!(Path::new(&config.game_dir) == expected && Path::new(&config.game_exe_path) == expected.join("EE2X.exe"), "游戏路径已变更，请重新选择版本");
        return Ok(());
    }
    let expected = install_dir()?.join("games").join(&config.edition);
    verify(&expected, &config.edition)?;
    if Path::new(&config.game_dir) != expected
        || fs::read_to_string(expected.join(".edition"))? != config.edition
    {
        return Err(anyhow!("版本目录不匹配，请重新选择版本"));
    }
    Ok(())
}

fn prepare(base: &Path, id: &str) -> Result<PathBuf> {
    anyhow::ensure!(matches!(id, "mod" | "yuanhang"), "未知版本");
    if let Some(path) = external(base, id)? { return Ok(path); }
    let library = base.join("library");
    let games = base.join("games");
    let target = games.join(id);
    let pending = target.join(".preparing");
    let ready = target.join(".edition");
    if target.exists() && (ready.exists() || !pending.is_file()) {
        verify(&target, id)?;
        anyhow::ensure!(
            fs::read_to_string(target.join(".edition"))? == id,
            "版本标记不匹配"
        );
        return Ok(target);
    }
    let manifests: BTreeMap<String, BTreeMap<String, String>> =
        read_json(&library.join("manifest.json"))?;
    let files = manifests
        .get(id)
        .ok_or_else(|| anyhow!("安装包缺少版本清单"))?;
    fs::create_dir_all(&games)?;
    // 只在全新或由本程序标记为未完成的目录写入；不触碰已发布的游戏文件。
    if !target.exists() {
        fs::create_dir(&target)?;
        fs::write(&pending, id)?;
    }
    anyhow::ensure!(fs::read_to_string(&pending)? == id, "准备中的版本不匹配");
    for (key, hash) in files {
        let path = Path::new(key);
        anyhow::ensure!(safe_relative(&key), "无效文件路径：{key}");
        let common = library.join("common").join(path);
        let source = if common.is_file() {
            common
        } else {
            library.join(id).join(path)
        };
        let dest = target.join(path);
        if dest.is_file() {
            if sha256_file(&dest)? == *hash {
                continue;
            }
            fs::remove_file(&dest)?;
        }
        fs::create_dir_all(dest.parent().unwrap())
            .with_context(|| format!("无法创建目录：{key}"))?;
        if shareable(key) {
            fs::hard_link(&source, &dest).with_context(|| {
                format!("无法共享 {key}，请将启动器安装到支持硬链接的 NTFS 磁盘")
            })?;
        } else {
            fs::copy(&source, &dest).with_context(|| format!("无法复制 {key}"))?;
        }
        anyhow::ensure!(
            sha256_file(&dest).with_context(|| format!("无法读取：{key}"))? == *hash,
            "文件校验失败：{key}"
        );
    }
    for folder in [
        "savegame_SP",
        "savegame_MP",
        "screenshots",
        "playback",
        "logs",
        "UserMusic",
        "tmp",
    ] {
        fs::create_dir_all(target.join(folder))?;
    }
    verify(&target, id)?;
    fs::write(&ready, id).context("无法写入版本标记")?;
    fs::remove_file(pending)?;
    Ok(target)
}

#[tauri::command]
pub(super) async fn select_edition(app: AppHandle, id: String) -> Result<BootstrapState, String> {
    let _guard = game_update_v2::GAME_OPERATION
        .try_lock()
        .map_err(|_| "正在启动、更新或切换版本")?;
    let base = install_dir().map_err(|e| e.to_string())?;
    for name in ["mod", "yuanhang"] {
        let root = external(&base, name).ok().flatten().unwrap_or_else(|| base.join("games").join(name));
        if root.exists() && resource_budget::game_running_in(&root).map_err(|e| e.to_string())? {
            return Err("请先退出游戏再更换版本".into());
        }
    }
    if !matches!(id.as_str(), "mod" | "yuanhang") { return Err("请选择游戏版本".into()); }
    if base.join("edition-paths.json").is_file() && external(&base, &id).is_err() {
        use tauri_plugin_dialog::DialogExt;
        let app_handle = app.clone();
        let label = if id=="mod" { "魔改版" } else { "远航版" };
        let chosen = tauri::async_runtime::spawn_blocking(move || app_handle.dialog().file()
            .set_title(format!("请选择{label}游戏根目录（包含 EE2X.exe）"))
            .blocking_pick_folder()).await.map_err(|e|e.to_string())?;
        let Some(chosen) = chosen else { return Err("已取消选择，当前版本未变更".into()); };
        let root = chosen.into_path().map_err(|e|e.to_string())?;
        if resource_budget::game_running_in(&root).map_err(|e|e.to_string())? { return Err("请先退出游戏再更换版本".into()); }
        register(&base,&id,&root).map_err(|e| format!("请选择正确的{label}根目录：{e:#}"))?;
    }
    let choice = id.clone();
    let root = tauri::async_runtime::spawn_blocking(move || prepare(&base, &choice))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))?;
    let mut config = load_config(&app).map_err(|e| e.to_string())?;
    config.update_server_http = server(&id).into();
    config.update_channel = "stable".into();
    config.game_update_v2 = None;
    config.edition = id;
    config.game_dir = root.to_string_lossy().into_owned();
    config.game_exe = "EE2X.exe".into();
    config.game_exe_path = root.join("EE2X.exe").to_string_lossy().into_owned();
    if !config.setup_completed {
        config.setup_pending_auth = true;
    }
    config.setup_completed = true;
    write_json_atomic(&config_path(&app).map_err(|e| e.to_string())?, &config)
        .map_err(|e| e.to_string())?;
    wake_presence();
    bootstrap_state_internal(&app).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_games_keep_their_own_directories() -> Result<()> {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join(format!("edition-test-{}", Utc::now().timestamp_micros()));
        let a = base.join("MG/Empire Earth II");
        let b = base.join("Empire Earth II");
        for (root, label) in [(&a, "魔改版"), (&b, "远航版")] {
            fs::create_dir_all(root.join("zips_ee2x"))?;
            fs::create_dir_all(root.join(format!("{label}启动界面")))?;
            fs::write(root.join("EE2X.exe"), [])?;
            fs::write(root.join(format!("{label}启动界面/启动地球帝国{label}.exe")), [])?;
        }
        write_json(&base.join("edition-paths.json"), &serde_json::json!({"mod":a,"yuanhang":b}))?;
        assert_eq!(prepare(&base,"mod")?, a);
        assert_eq!(prepare(&base,"yuanhang")?, b);
        assert!(!base.join("games").exists());
        assert!(!a.join(".edition").exists());
        let moved = base.join("另一个目录");
        fs::rename(&b,&moved)?;
        assert!(prepare(&base,"yuanhang").is_err());
        assert!(register(&base,"yuanhang",&a).is_err());
        assert_eq!(prepare(&base,"mod")?,a);
        register(&base,"yuanhang",&moved)?;
        assert_eq!(prepare(&base,"yuanhang")?,moved);
        fs::create_dir(a.join("远航版启动界面"))?;
        assert!(prepare(&base,"mod").is_err());
        fs::remove_dir_all(base)?;
        Ok(())
    }

    #[test]
    fn bundled_patch_order() {
        let history = |versions: &[&str]| versions.iter().map(|v| HistoryRelease {
            version: v.to_string(), release_id: v.to_string(),
            published_at: String::new(), notes: String::new(),
        }).collect::<Vec<_>>();
        let mg = history(&["1.0.78", "2.0.0"]);
        for (current, latest, force, count) in [
            ("1.0.78", "2.0.0", true, 1), ("2.0.0", "2.0.0", true, 1),
            ("2.0.0", "2.0.0", false, 0), ("2.0.1", "2.0.0", true, 0),
            ("1.0.78", "1.0.78", true, 0),
        ] {
            let chain = update_chain(&mg, current, latest, force, "1.0.78").unwrap();
            assert_eq!(chain.len(), count);
            assert!(chain.iter().all(|r| r.version == "2.0.0"));
        }
        let h = history(&["8.63.3", "8.63.08", "8.63.09", "8.63.10"]);
        assert_eq!(incremental_chain(&h, "8.63.8", "8.63.10").unwrap().len(), 2);
        for current in ["8.63.10", "8.64.0"] {
            assert!(incremental_chain(&h, current, "8.63.10").unwrap().is_empty());
        }
        for current in ["", "8.63", "8.63.7", "invalid"] {
            assert!(incremental_chain(&h, current, "8.63.10").is_err());
        }
        for bad in ["1.0.76", "1.0.077"] {
            let h = history(&["1.0.77", bad, "1.0.78"]);
            assert!(incremental_chain(&h, "1.0.77", "1.0.78").is_err());
        }
    }
    #[test]
    #[ignore = "需要已生成的双版本安装素材"]
    fn roundtrip() -> Result<()> {
        let base = PathBuf::from(std::env::var("EE2X_EDITION_FIXTURE")?);
        let yh = prepare(&base, "yuanhang")?;
        let game = prepare(&base, "mod")?;
        let a = menu_version(&yh).expect("缺少远航版主菜单版本");
        let b = menu_version(&game).expect("缺少魔改版主菜单版本");
        println!("游戏版本 {a} / {b}");
        assert_ne!(a, b);
        assert_ne!(
            sha256_file(&yh.join("EE2X.exe"))?,
            sha256_file(&game.join("EE2X.exe"))?
        );
        assert!(!game.join("远航版启动界面").exists());
        assert!(!yh.join("魔改版启动界面").exists());
        assert_eq!(prepare(&base, "yuanhang")?, yh);
        assert_eq!(prepare(&base, "mod")?, game);
        assert!(prepare(&base, "../").is_err());
        Ok(())
    }
}
