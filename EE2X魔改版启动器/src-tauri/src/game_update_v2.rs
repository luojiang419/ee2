//! 工坊签名协议的原生宿主；只调用随程序打包的接收引擎。
use super::*;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

pub(super) static GAME_OPERATION: AsyncMutex<()> = AsyncMutex::const_new(());

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Config {
    pub repo_id: String,
    pub trusted_public_key: String,
    pub base_version: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Release {
    version: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    published_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Plan {
    current_version: String,
    latest_version: String,
    releases: Vec<Release>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Applied {
    version: String,
    applied_versions: Vec<String>,
}

pub(super) fn import_source(path: &Path) -> Result<Config, String> {
    use base64::Engine;
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > 65536 {
        return Err("更新源文件超过64KiB。".into());
    }
    let value: Value = read_json(path).map_err(|e| e.to_string())?;
    if value["protocol"] != "ee2x-game-v2" || value["schemaVersion"] != 2 || value["algorithm"] != "Ed25519" {
        return Err("请选择更新工坊导出的游戏更新源JSON文件。".into());
    }
    let config = Config {
        repo_id: value["repoId"].as_str().unwrap_or("").into(),
        trusted_public_key: value["publicKey"].as_str().unwrap_or("").into(),
        base_version: value["baseVersion"].as_str().unwrap_or("").into(),
    };
    if !regex::Regex::new(r"^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$").unwrap().is_match(&config.repo_id)
        || !regex::Regex::new(r"^\d+\.\d+\.\d+$").unwrap().is_match(&config.base_version)
        || base64::engine::general_purpose::STANDARD.decode(&config.trusted_public_key).map(|key| key.len()).unwrap_or(0) != 32
    { return Err("更新源仓库、公钥或基准版本无效。".into()); }
    Ok(config)
}

async fn engine<R: Runtime>(app: &AppHandle<R>, config: &AppConfig, command: &str) -> Result<Value, String> {
    let source = config.game_update_v2.as_ref().ok_or("未配置游戏更新V2源")?;
    if source.repo_id.is_empty() || source.trusted_public_key.is_empty() {
        return Err("游戏更新V2必须同时配置仓库和可信公钥。".into());
    }
    let status = validate_game_dir(&config.game_dir);
    if !status.valid { return Err("请先选择有效的游戏目录。".into()); }
    let program = resource_candidates(app, "game-update/game-update-engine.exe")
        .into_iter().find(|path| path.is_file()).ok_or("缺少内置游戏更新引擎，请修复启动器安装。")?;
    let record: Value = serde_json::from_str(include_str!("../resources/game-update/build-record.json"))
        .map_err(|e| e.to_string())?;
    if sha256_file(&program).map_err(|e| e.to_string())? != record["engineSha256"].as_str().unwrap_or("") {
        return Err("内置游戏更新引擎校验失败，请修复启动器安装。".into());
    }
    let request = json!({
        "command": command,
        "parentPid": std::process::id(),
        "appDataPath": app_data_dir(app).map_err(|e| e.to_string())?.join("update/game-v2"),
        "args": {"repoId": source.repo_id, "trustedPublicKey": source.trusted_public_key,
                 "targetPath": status.game_dir, "baseVersion": source.base_version}
    });
    let mut process = tokio::process::Command::new(program);
    process.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    process.creation_flags(CREATE_NO_WINDOW);
    // 不kill_on_drop：宿主退出后引擎自行检测并完成回退，跨进程锁覆盖此收尾。
    let mut child = process.spawn().map_err(|e| format!("启动更新接收引擎失败：{e}"))?;
    let mut input = child.stdin.take().ok_or("更新引擎输入不可用")?;
    input.write_all((request.to_string() + "\n").as_bytes()).await.map_err(|e| e.to_string())?;
    drop(input);
    let mut stderr = child.stderr.take().ok_or("更新引擎错误输出不可用")?;
    let diagnostics = tokio::spawn(async move {
        let mut output = Vec::new();
        let _ = (&mut stderr).take(65536).read_to_end(&mut output).await;
        output
    });
    let mut lines = BufReader::new(child.stdout.take().ok_or("更新引擎输出不可用")?).lines();
    let mut result = None;
    let mut failure = None;
    while let Some(line) = lines.next_line().await.map_err(|e| e.to_string())? {
        let message: Value = serde_json::from_str(&line).map_err(|e| format!("更新引擎响应无效：{e}"))?;
        match message["type"].as_str() {
            Some("result") => result = Some(message["value"].clone()),
            Some("error") => failure = Some(message["message"].as_str().unwrap_or("更新引擎失败").to_string()),
            Some("progress") => {
                let stage = message["stage"].as_str().unwrap_or("更新");
                let path = message["path"].as_str().unwrap_or("");
                emit_update(app, stage, format!("{stage} {path}"), message["percent"].as_f64().unwrap_or(0.0) as f32, None);
            }
            Some("log") => append_update_log(app, "更新", message["message"].as_str().unwrap_or(""), None),
            _ => return Err("更新引擎返回未知消息。".into()),
        }
    }
    let exit = child.wait().await.map_err(|e| e.to_string())?;
    let errors = diagnostics.await.map_err(|e| e.to_string())?;
    if let Some(error) = failure { return Err(error); }
    if !exit.success() {
        return Err(format!("更新引擎异常退出（{exit}）：{}", String::from_utf8_lossy(&errors)));
    }
    result.ok_or_else(|| "更新引擎没有返回完成结果；请重试以恢复中断事务。".into())
}

pub(super) async fn ensure_recovered<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<(), String> {
    if config.game_update_v2.is_some() { engine(app, config, "recover").await?; }
    Ok(())
}

pub(super) async fn check<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<UpdateCheckResult, String> {
    let _guard = GAME_OPERATION.try_lock().map_err(|_| "游戏正在启动或更新，请稍后重试。")?;
    let plan: Plan = serde_json::from_value(engine(app, config, "check").await?).map_err(|e| e.to_string())?;
    let pending = !plan.releases.is_empty();
    Ok(UpdateCheckResult {
        current_launcher_version: env!("CARGO_PKG_VERSION").into(),
        current_game_version: plan.current_version, latest_version: plan.latest_version,
        chain_versions: plan.releases.into_iter().map(|r| r.version).collect(),
        has_launcher_update: false, has_game_update: pending, can_update: pending, notes: Vec::new(),
    })
}

pub(super) async fn run<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<UpdateRunResult, String> {
    let _guard = GAME_OPERATION.try_lock().map_err(|_| "游戏正在启动或更新，请稍后重试。")?;
    if resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e| e.to_string())? {
        return Err("游戏仍在运行，请退出游戏后再更新。".into());
    }
    let plan: Plan = serde_json::from_value(engine(app, config, "check").await?).map_err(|e| e.to_string())?;
    let applied: Applied = serde_json::from_value(engine(app, config, "receive").await?).map_err(|e| e.to_string())?;
    let mut state = load_release_state(app).map_err(|e| e.to_string())?;
    // game-v2的游戏根目录状态是真实依据；旧UI状态仅作展示镜像。
    state.game.version = applied.version.clone();
    save_release_state(app, &state).map_err(|e| e.to_string())?;
    let release_notes = plan.releases.into_iter().filter(|r| applied.applied_versions.contains(&r.version))
        .map(|r| UpdateReleaseNote { version: r.version, notes: r.notes, published_at: r.published_at }).collect();
    emit_update(app, "完成", format!("游戏已更新至 {}", applied.version), 100.0, Some(applied.version.clone()));
    Ok(UpdateRunResult {
        ok: true, target_version: applied.version, applied_versions: applied.applied_versions,
        restart_required: false, launcher_stage_ready: false, message: "游戏文件已校验并更新完成。".into(),
        notes: Vec::new(), release_notes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::test::{mock_builder, mock_context, noop_assets};

    #[test]
    fn imports_only_explicit_trust_and_version() {
        let folder = std::env::temp_dir().join(format!("ee2x-v2-source-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("source.json");
        let mut value = json!({"protocol":"ee2x-game-v2", "schemaVersion":2, "algorithm":"Ed25519",
            "repoId":"owner/dataset", "baseVersion":"8.61.0", "publicKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="});
        fs::write(&path, value.to_string()).unwrap();
        assert_eq!(import_source(&path).unwrap().base_version, "8.61.0");
        for invalid in ["", "../escape", "https://example.com/a/b"] {
            value["repoId"] = invalid.into();
            fs::write(&path, value.to_string()).unwrap();
            assert!(import_source(&path).is_err());
        }
        value["repoId"] = "owner/dataset".into();
        value["publicKey"] = "untrusted".into();
        fs::write(&path, value.to_string()).unwrap();
        assert!(import_source(&path).is_err());
        fs::remove_file(&path).unwrap();
        fs::remove_dir(&folder).unwrap();
    }

    #[tokio::test]
    async fn refuses_operations_while_launch_or_update_is_active() {
        let app = mock_builder().build(mock_context(noop_assets())).unwrap();
        let _guard = GAME_OPERATION.lock().await;
        assert!(run(app.handle(), &AppConfig::default()).await.unwrap_err().contains("正在启动或更新"));
        assert!(check(app.handle(), &AppConfig::default()).await.unwrap_err().contains("正在启动或更新"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "真实魔塔集成：由verify-game-update-chain.py提供隔离输入"]
    async fn native_live_chain() {
        let request = PathBuf::from(std::env::var_os("EE2X_GAME_V2_TEST_REQUEST").expect("缺少隔离请求"));
        let args: Value = read_json(&request).unwrap();
        std::env::set_var(APP_DATA_DIR_OVERRIDE_ENV, args["appDataPath"].as_str().unwrap());
        let app = mock_builder().manage(PendingRestartState::default()).build(mock_context(noop_assets())).unwrap();
        let mut config = AppConfig::default();
        config.game_dir = args["targetPath"].as_str().unwrap().into();
        config.game_update_v2 = Some(import_source(Path::new(args["sourcePath"].as_str().unwrap())).unwrap());
        save_config_file(app.handle(), &config).unwrap();
        let before = check_updates_inner(app.handle().clone(), true).await.unwrap();
        assert_eq!(before.latest_version, args["latestVersion"].as_str().unwrap());
        assert_eq!(serde_json::to_value(&before.chain_versions).unwrap(), args["expectedChain"]);
        if args["runningFixture"].as_bool().unwrap_or(false) {
            let mut process = Command::new(Path::new(&config.game_dir).join("EE2X.exe"));
            process.args(["127.0.0.1", "-t"]).stdout(Stdio::null()).stderr(Stdio::null());
            #[cfg(windows)]
            process.creation_flags(CREATE_NO_WINDOW);
            let mut child = process.spawn().unwrap();
            tokio::time::sleep(Duration::from_millis(150)).await;
            let blocked = run_update_inner(app.handle().clone(), true, &PendingRestartState::default()).await;
            child.kill().unwrap();
            child.wait().unwrap();
            assert!(blocked.unwrap_err().contains("游戏仍在运行"));
        }
        let result = run_update_inner(app.handle().clone(), true, &PendingRestartState::default()).await.unwrap();
        assert!(result.ok);
        assert_eq!(serde_json::to_value(&result.applied_versions).unwrap(), args["expectedChain"]);
        let after = check_updates_inner(app.handle().clone(), false).await.unwrap();
        assert!(!after.has_game_update && after.chain_versions.is_empty());
        let repeated = run_update_inner(app.handle().clone(), true, &PendingRestartState::default()).await.unwrap();
        assert!(repeated.ok && repeated.applied_versions.is_empty());
        ensure_recovered(app.handle(), &config).await.unwrap();
        let report = json!({"before":before, "result":result, "after":after, "repeated":repeated, "recoveryBeforeLaunch":true});
        fs::write(request.with_extension("report.json"), serde_json::to_string_pretty(&report).unwrap()).unwrap();
    }
}
