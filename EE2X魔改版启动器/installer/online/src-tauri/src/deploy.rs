// 仅部署由 pack.py 创建且已固定完整 SHA-256 的 ZIP64 或 7z 整包。
pub fn guard(game: &Path) -> Result<()> {
    ensure!(
        !game.join("远航版启动界面").exists(),
        "此处是远航版，请为魔改版选择独立目录"
    );
    ensure!(
        !game.join("EE2X.exe").exists() || game.join("魔改版启动界面").is_dir(),
        "无法确认已有游戏为魔改版，请选择空目录"
    );
    for ancestor in game.ancestors().filter(|p| p.exists()) {
        ensure!(
            !ancestor.join("远航版启动界面").exists()
                && !ancestor.join("ee2x_yuanhang_launcher.exe").exists(),
            "不能安装到远航版目录或其子目录"
        );
        ensure!(
            fs::symlink_metadata(ancestor)?.file_attributes() & 0x400 == 0,
            "请选择普通目录，不能经过目录联接"
        );
    }
    Ok(())
}

fn object(path: &Path) -> Result<serde_json::Value> {
    if !path.try_exists()? {
        return Ok(json!({}));
    }
    let data = fs::read_to_string(path)?;
    let value: serde_json::Value = serde_json::from_str(data.trim_start_matches('\u{feff}'))
        .with_context(|| format!("原配置无法解析，已保留 {}", path.display()))?;
    ensure!(value.is_object(), "原配置格式不正确，已停止安装");
    Ok(value)
}

fn save(path: &Path, value: serde_json::Value) -> Result<()> {
    let dir = path.parent().context("配置路径无效")?;
    fs::create_dir_all(dir)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer_pretty(&mut file, &value)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

fn deploy(source: &Path, target: &Path, same_volume: bool) -> Result<()> {
    if target.try_exists()? {
        ensure!(
            fs::symlink_metadata(target)?.file_attributes() & 0x400 == 0,
            "不覆盖链接 {}",
            target.display()
        );
    }
    if source.is_dir() {
        if same_volume && !target.exists() {
            fs::create_dir_all(target.parent().context("缺少安装父目录")?)?;
            fs::rename(source, target)
                .with_context(|| format!("无法移动到 {}", target.display()))?;
            return Ok(());
        }
        fs::create_dir_all(target)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            deploy(&entry.path(), &target.join(entry.file_name()), same_volume)?;
        }
    } else if same_volume {
        fs::rename(source, target)
            .with_context(|| format!("请关闭游戏并检查 {}", target.display()))?;
    } else {
        let mut file = tempfile::NamedTempFile::new_in(target.parent().context("目标路径无效")?)?;
        std::io::copy(&mut File::open(source)?, &mut file)?;
        file.persist(target)
            .with_context(|| format!("请退出启动器后重试 {}", target.display()))?;
    }
    Ok(())
}

fn apply(root: &Path, game: &Path, install: &Path, cfg_path: &Path) -> Result<()> {
    guard(game)?;
    for path in [install, cfg_path] {
        for dir in path.ancestors().filter(|p| p.exists()) {
            ensure!(
                fs::symlink_metadata(dir)?.file_attributes() & 0x400 == 0
                    && !dir.join("远航版启动界面").exists()
                    && !dir.join("ee2x_yuanhang_launcher.exe").exists(),
                "启动器或配置目录指向其他安装位置，已停止"
            );
        }
    }
    let paths_file = install.join("edition-paths.json");
    let mut paths = object(&paths_file)?;
    let mut cfg = object(cfg_path)?;
    let content = root.join("game");
    let app = root.join("launcher");
    ensure!(
        app.join("ee2x_mod_launcher.exe").is_file()
            && content.join("EE2X.exe").is_file()
            && ["myconfig.cfg", "myconfig_EE2X.cfg", "myconfig_sim.cfg", "myconfig_sim_EE2X.cfg"]
                .iter().all(|name| content.join(name).metadata().is_ok_and(|m| m.is_file() && m.len() > 0))
            && content.join("zips_ee2x/EE2X_db.zip").is_file()
            && content
                .join("魔改版启动界面/启动地球帝国魔改版.exe")
                .is_file()
            && fs::read(content.join("魔改版启动界面/launcher-pid-v1"))? == b"1",
        "魔改版安装文件不完整"
    );
    let graphics = fs::read(content.join("UnofficialVersionConfig.txt"))?;
    let text = String::from_utf8_lossy(&graphics);
    for expected in [
        "DirectXWrapperMode=1",
        "EnableDirectX9Support=1",
        "UseD3D9On12InDirectX9=0",
    ] {
        ensure!(
            text.trim_start_matches('\u{feff}')
                .lines()
                .any(|line| line == expected),
            "安装包缺少 DX9 默认设置，请更新安装器"
        );
    }
    for path in [install.join("ee2x_mod_launcher.exe"), game.join("EE2X.exe")] {
        if path.exists() {
            OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(&path)
                .context("请退出游戏和启动器（包括系统托盘）后重试")?;
        }
    }
    deploy(&content, game, true)?;
    deploy(&app, install, false)?;
    for folder in [
        "savegame_SP",
        "savegame_MP",
        "screenshots",
        "playback",
        "logs",
        "CustomCivs",
        "CustomForces",
        "UserMusic",
        "tmp",
    ] {
        fs::create_dir_all(game.join(folder))?;
    }
    paths["mod"] = json!(game);
    if !paths["yuanhang"].is_string() {
        paths["yuanhang"] = json!(r"D:\game\Empire Earth II");
    }
    save(&paths_file, paths)?;
    cfg["gameDir"] = json!(game);
    cfg["gameExePath"] = json!(game.join("EE2X.exe"));
    cfg["gameExe"] = json!("EE2X.exe");
    cfg["edition"] = json!("mod");
    cfg["setupCompleted"] = json!(true);
    cfg["setupPendingAuth"] = json!(false);
    cfg["updateChannel"] = json!("stable");
    cfg["updateServerHttp"] =
        json!("https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo");
    cfg["updateServerWs"] = json!("");
    cfg["gameUpdateV2"] = serde_json::Value::Null;
    save(cfg_path, cfg)
}

pub fn unpack(app: &AppHandle, archive: &Path, work: &Path, game: &Path, log: &File) -> Result<()> {
    fs::write(
        work.join("7z.exe"),
        include_bytes!("../../../../src-tauri/resources/media-tools/7z.exe"),
    )?;
    fs::write(
        work.join("7z.dll"),
        include_bytes!("../../../../src-tauri/resources/media-tools/7z.dll"),
    )?;
    let mut cmd = Command::new(work.join("7z.exe"));
    cmd.args(["x", FORMAT, "-y", "-bso0", "-ounpacked"])
        .arg(archive);
    execute(app, work, log, "正在解压魔改版游戏与启动器", &mut cmd)?;
    let system = PathBuf::from(std::env::var_os("SystemRoot").context("系统目录不可用")?);
    let mut dx = Command::new(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"));
    dx.env(
        "EE_DX_SOURCE",
        work.join("unpacked/game/Unofficial Patch Files/DX9SupportForUP15"),
    )
    .env("EE_DX_WORK", work)
    .env_remove("EE_DX_CHECK")
    .args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        include_str!("dx9.ps1"),
    ]);
    execute(
        app,
        work,
        log,
        "正在检查 DX9，缺少组件时请允许微软安装程序运行",
        &mut dx,
    )?;
    progress(
        app,
        "install",
        "正在安装启动器并登记游戏目录",
        &game.display().to_string(),
        None,
        "",
    );
    apply(
        &work.join("unpacked"),
        game,
        launcher().parent().unwrap(),
        &config_file(app)?,
    )
}

#[cfg(test)]
mod deploy_tests {
    use super::*;
    #[test]
    fn edition_and_profile_isolation() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().join("解压目录");
        let game = tmp.path().join("MG/Empire Earth II");
        let app = tmp.path().join("本机 启动器");
        let cfg = tmp.path().join("config.json");
        save(&cfg, json!({"nickname":"保留","edition":"yuanhang"}))?;
        save(
            &app.join("edition-paths.json"),
            json!({"yuanhang":"E:/custom"}),
        )?;
        fs::create_dir_all(game.join("远航版启动界面"))?;
        assert!(guard(&game).is_err());
        assert!(guard(&game.join("MG/Empire Earth II")).is_err());
        fs::remove_dir(game.join("远航版启动界面"))?;
        for name in [
            "launcher/ee2x_mod_launcher.exe",
            "game/EE2X.exe",
            "game/zips_ee2x/EE2X_db.zip",
            "game/魔改版启动界面/启动地球帝国魔改版.exe",
            "game/魔改版启动界面/launcher-pid-v1",
        ] {
            let file = root.join(name);
            fs::create_dir_all(file.parent().unwrap())?;
            fs::write(file, b"1")?;
        }
        let config = root.join("game/UnofficialVersionConfig.txt");
        fs::write(&config, b"DirectXWrapperMode=2\r\n")?;
        assert!(apply(&root, &game, &app, &cfg).is_err());
        fs::write(
            &config,
            b"DirectXWrapperMode=1\r\nEnableDirectX9Support=1\r\nUseD3D9On12InDirectX9=0\r\n",
        )?;
        assert!(apply(&root, &game, &app, &cfg).is_err());
        for name in ["myconfig.cfg", "myconfig_EE2X.cfg", "myconfig_sim.cfg", "myconfig_sim_EE2X.cfg"] {
            fs::write(root.join("game").join(name), b"1")?;
        }
        apply(&root, &game, &app, &cfg)?;
        let v = object(&cfg)?;
        assert_eq!(v["nickname"], "保留");
        assert_eq!(v["gameDir"], json!(game));
        assert_eq!(v["edition"], "mod");
        assert_eq!(
            object(&app.join("edition-paths.json"))?["yuanhang"],
            "E:/custom"
        );
        assert!(game.join("savegame_SP").is_dir());
        Ok(())
    }
}

#[cfg(test)]
#[test]
#[ignore = "需要已验证整包和独立临时目录"]
fn staged_install() -> Result<()> {
    load_test_release();
    let archive = PathBuf::from(std::env::var_os("EE2X_VERIFIED_PACKAGE").context("未指定整包")?);
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path();
    let root = dir.join("unpacked");
    let game = dir.join("GAME/MG/Empire Earth II");
    let app = dir.join("启动器");
    let cfg = dir.join("profile/config.json");
    let digest = |path: &Path| -> Result<String> {
        let mut sha = Sha256::new();
        std::io::copy(&mut File::open(path)?, &mut sha)?;
        Ok(format!("{:x}", sha.finalize()))
    };
    ensure!(digest(&archive)? == archive_hash(), "整包校验失败");
    let exe = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../src-tauri/resources/media-tools/7z.exe");
    ensure!(
        Command::new(exe)
            .current_dir(dir)
            .args(["x", FORMAT, "-y", "-bso0", "-ounpacked"])
            .arg(archive)
            .status()?
            .success(),
        "解压失败"
    );
    let launcher = digest(&root.join("launcher/ee2x_mod_launcher.exe"))?;
    let db = digest(&root.join("game/zips_ee2x/EE2X_db.zip"))?;
    save(&cfg, json!({"autoConnect":true}))?;
    apply(&root, &game, &app, &cfg)?;
    assert_eq!(digest(&app.join("ee2x_mod_launcher.exe"))?, launcher);
    assert_eq!(digest(&game.join("zips_ee2x/EE2X_db.zip"))?, db);
    assert_eq!(object(&cfg)?["autoConnect"], true);
    assert_eq!(object(&cfg)?["gameDir"], json!(game));
    Ok(())
}
