//! 只由 scripts/verify-local-mirror.py 在单独的测试进程里启用。
use super::*;
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri_plugin_updater::UpdaterExt;

pub(super) fn local_url(url: &str) -> String {
    let Ok(port) = std::env::var("EE2X_TEST_MIRROR_PORT") else {
        return url.to_owned();
    };
    assert!(url.starts_with(
        "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?"
    ));
    url.replacen(
        "https://www.modelscope.cn",
        &format!("http://127.0.0.1:{}", port.parse::<u16>().unwrap()),
        1,
    )
}

fn mock_launcher(config: &Value) -> tauri::App<tauri::test::MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.package_info_mut().version = config["version"].as_str().unwrap().parse().unwrap();
    let mut updater = config["plugins"]["updater"].clone();
    let url = local_url(updater["endpoints"][0].as_str().unwrap());
    assert!(url.starts_with("http://127.0.0.1:"));
    updater["endpoints"] = json!([url]);
    updater["dangerousInsecureTransportProtocol"] = json!(true);
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), updater);
    mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap()
}

#[tokio::test]
#[ignore = "需要本地模拟仓库与独立空白资料目录"]
async fn offline_repository() -> Result<()> {
    let root = PathBuf::from(std::env::var("EE2X_TEST_MIRROR_DIR")?);
    assert!(root.join("fixture.json").is_file());
    let data = root.join("profile");
    assert_eq!(
        std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV),
        Some(data.clone().into_os_string())
    );
    let previous: Value = read_json(&root.join("fixture.json"))?;
    let current: Value = serde_json::from_str(include_str!("../tauri.conf.json"))?;
    let old = mock_launcher(&previous);
    let marker = root.join("bad");
    let client = old.updater_builder().no_proxy().build()?;
    let update = client.check().await?.expect("2.0.11 应检测到新包");
    assert_eq!(update.current_version, "2.0.11");
    assert_eq!(update.version, "2.0.12");
    assert_eq!(update.download_url.host_str(), Some("127.0.0.1"));
    fs::write(&marker, b"1")?;
    let error = update.download(|_, _| {}, || {}).await.unwrap_err();
    println!("拒绝损坏签名包: {error}");
    fs::remove_file(&marker)?;
    let payload = update.download(|_, _| {}, || {}).await?;
    fs::write(root.join("verified.zip"), payload)?;
    let app = mock_launcher(&current);
    assert!(app
        .updater_builder()
        .no_proxy()
        .build()?
        .check()
        .await?
        .is_none());
    println!("2.0.11 升级包签名通过，2.0.12 不重复更新");
    let app = app.handle();
    let specs: Value = serde_json::from_str(include_str!("../plugin-manifest.json"))?;
    for id in ["recording", "sandbox", "models"] {
        let spec = &specs[id];
        let dir = data
            .join("plugins")
            .join(id)
            .join(spec["version"].as_str().unwrap());
        let legacy = dir.parent().unwrap().join("old-fixture");

        let actual = optional_plugins::ensure(app, id).await?;
        assert_eq!(actual, dir);
        let entry = dir.join(spec["files"][0]["path"].as_str().unwrap());
        let stamp = fs::metadata(&entry)?.modified()?;
        optional_plugins::ensure(app, id).await?;
        assert_eq!(stamp, fs::metadata(&entry)?.modified()?);
        // 没有发布任何虚构版本。把刚校验的安装树转为旧版本夹具，再走原生按版本安装逻辑。
        fs::rename(&dir, &legacy)?;
        fs::write(
            legacy.join("installed.json"),
            br#"{"version":"old-fixture"}"#,
        )?;
        fs::write(legacy.join("keep"), b"keep")?;
        assert!(!optional_plugins::installed(app, id));
        assert_eq!(optional_plugins::ensure(app, id).await?, dir);
        assert!(optional_plugins::installed(app, id));
        fs::write(&entry, b"old")?;
        fs::write(&marker, b"1")?;
        assert!(optional_plugins::ensure(app, id).await.is_err());
        assert_eq!(fs::read(&entry)?, b"old");
        fs::remove_file(&marker)?;
        optional_plugins::ensure(app, id).await?;
        assert_eq!(sha256_file(&entry)?, spec["files"][0]["sha256"]);
        assert_eq!(fs::read(legacy.join("keep"))?, b"keep");
        println!("{id} 安装、复用、跨版本更新、拒绝坏包和修复通过");
    }
    let tools = data.join("game-background-tools");
    game_media::mirror_prepare(app).await?;
    let ff = tools.join("ffmpeg.exe");
    let probe = tools.join("ffprobe.exe");
    let rad = tools.join("radvideo64.exe");
    let stamp = fs::metadata(&ff)?.modified()?;
    game_media::mirror_prepare(app).await?;
    assert_eq!(stamp, fs::metadata(&ff)?.modified()?);
    fs::write(&ff, b"stale")?;
    fs::write(&marker, b"1")?;
    assert!(game_media::mirror_prepare(app).await.is_err());
    assert_eq!(fs::read(&ff)?, b"stale");
    fs::remove_file(&marker)?;
    game_media::ensure_audio_tools(app).await?;
    assert!(fs::metadata(&ff)?.len() > 5);
    fs::write(&probe, b"stale")?;
    fs::write(&rad, b"stale")?;
    game_media::mirror_prepare(app).await?;
    fs::write(tools.join("rad-source.json"), b"{}")?;
    fs::write(tools.join("ffmpeg-source.json"), b"{}")?;
    game_media::mirror_prepare(app).await?;
    for exe in [&ff, &probe] {
        use std::os::windows::process::CommandExt;
        assert!(std::process::Command::new(exe)
            .arg("-version")
            .creation_flags(0x08000000)
            .output()?
            .status
            .success());
    }
    println!("FFmpeg、FFprobe 和 RAD 安装、复用及更新通过");
    Ok(())
}
