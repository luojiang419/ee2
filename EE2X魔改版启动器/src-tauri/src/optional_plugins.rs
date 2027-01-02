use super::*;

const MODEL_FEATURES_ENABLED: bool = cfg!(feature = "model-experience");

static INSTALL_LOCK: AsyncMutex<()> = AsyncMutex::const_new(());
static MODEL_SERVER: AsyncMutex<Option<(resource_budget::ModelProcess, String, String)>> = AsyncMutex::const_new(None);
static MODEL_PREPARATION: AsyncMutex<()> = AsyncMutex::const_new(());
static MODEL_RUNTIME: AsyncMutex<Option<PathBuf>> = AsyncMutex::const_new(None);
// 启动时自动准备直播依赖；失败保留开启意愿，稍后重试，普通业务继续运行。
pub(super) async fn prepare_default_sandbox(app: AppHandle) {
    loop {
        if !load_config(&app).is_ok_and(|config| config.live_sandbox_auto_start) { return; }
        match ensure(&app, "sandbox").await {
            Ok(_) => return,
            Err(error) => append_identity_watch_log(&app, format!("sandbox runtime preparation failed: {error}")),
        }
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
}

fn manifest(id: &str) -> Result<Value> {
    let all: Value = serde_json::from_str(include_str!("../plugin-manifest.json"))?;
    all.get(id).cloned().ok_or_else(|| anyhow!("未知插件"))
}

fn root<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<PathBuf> {
    Ok(app_data_dir(app)?.join("plugins").join(id).join(manifest(id)?["version"].as_str().ok_or_else(|| anyhow!("插件版本无效"))?))
}

pub(super) fn resource<R: Runtime>(app: &AppHandle<R>, relative: &str) -> Option<PathBuf> {
    let id = if relative.starts_with("segra/") { "recording" } else if relative.starts_with("live/") { "sandbox" } else { return None };
    root(app, id).ok().map(|path| path.join(relative)).filter(|path| path.is_file())
}

fn verify(directory: &Path, spec: &Value) -> Result<()> {
    for entry in spec["files"].as_array().ok_or_else(|| anyhow!("插件文件清单无效"))? {
        let relative = entry["path"].as_str().ok_or_else(|| anyhow!("插件文件路径无效"))?;
        let path = directory.join(relative);
        let bytes = fs::read(&path).map_err(|_| anyhow!("插件依赖缺失：{relative}"))?;
        if format!("{:x}", Sha256::digest(&bytes)) != entry["sha256"].as_str().unwrap_or("") {
            return Err(anyhow!("插件文件校验失败：{relative}"));
        }
    }
    Ok(())
}

pub(super) fn installed<R: Runtime>(app: &AppHandle<R>, id: &str) -> bool {
    let Ok(spec) = manifest(id) else { return false };
    let Ok(directory) = root(app, id) else { return false };
    directory.join("installed.json").is_file() && spec["files"].as_array().is_some_and(|files| files.iter().all(|f| f["path"].as_str().is_some_and(|p| directory.join(p).is_file())))
}

pub(super) async fn ensure<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<PathBuf> {
    let data=app_data_dir(app)?;
    install_at(&data,id,|payload| {let _=app.emit("plugin-download",payload);}).await
}

async fn install_at<F: Fn(Value) + Send + Sync>(data:&Path,id:&str,emit:F) -> Result<PathBuf> {
    let _guard = INSTALL_LOCK.lock().await;
    let spec = manifest(id)?;
    let directory = data.join("plugins").join(id).join(spec["version"].as_str().ok_or_else(|| anyhow!("插件版本无效"))?);
    let existing = directory.clone();
    let check = spec.clone();
    if directory.join("installed.json").is_file() && tauri::async_runtime::spawn_blocking(move || verify(&existing, &check)).await?.is_ok() {
        return Ok(directory);
    }
    let parent = directory.parent().ok_or_else(|| anyhow!("插件目录无效"))?;
    fs::create_dir_all(parent)?;
    let stage = parent.join(format!("staging-{}", Utc::now().timestamp_micros()));
    fs::create_dir_all(&stage)?;
    let archive_path = stage.join("download.zip");
    let result: Result<()> = async {
        let offline = install_dir()?.join("resources/offline-plugins").join(format!("{id}.zip"));
        if id != "recording" && offline.is_file() {
            let source = offline.clone();
            let sha = tauri::async_runtime::spawn_blocking(move || sha256_file(&source)).await??;
            anyhow::ensure!(sha == spec["sha256"].as_str().unwrap_or_default(), "本地插件损坏，请修复启动器：{id}");
            tokio::fs::copy(offline, &archive_path).await?;
        } else {
        let client = reqwest::Client::builder().user_agent(concat!("EE2X-Yuanhang-Launcher/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(30)).timeout(Duration::from_secs(1800)).build()?;
        let url = spec["url"].as_str().ok_or_else(|| anyhow!("插件下载地址无效"))?;
        #[cfg(test)]
        let url = super::mirror_tests::local_url(url);
        // 魔塔LFS会缓存带时效签名的302；每次下载独立刷新，避免复用过期签名导致403。
        anyhow::ensure!(!url.is_empty(), "离线插件缺失，请修复启动器：{id}");
        let separator = if url.contains('?') { '&' } else { '?' };
        let response = client.get(format!("{url}{separator}download_nonce={}", Utc::now().timestamp_nanos_opt().unwrap_or_default())).metered().await
            .map_err(|_| anyhow!("插件下载连接失败，请检查网络后重试"))?;
        if !response.status().is_success() { return Err(anyhow!("插件下载失败（HTTP {}），请重试", response.status().as_u16())); }
        let total = spec["bytes"].as_u64().ok_or_else(|| anyhow!("插件大小无效"))?;
        let mut output = tokio::fs::File::create(&archive_path).await?;
        let mut stream = response.bytes_stream();
        let mut digest = Sha256::new();
        let mut downloaded = 0u64;
        use tokio::io::AsyncWriteExt;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk?;
            downloaded += chunk.len() as u64;
            if downloaded > total { return Err(anyhow!("插件下载大小超出清单")); }
            digest.update(&chunk);
            output.write_all(&chunk).await?;
            emit(json!({"id": id, "phase":"download", "downloaded":downloaded,"total":total}));
        }
        output.flush().await?;
        drop(output);
        if downloaded != total || format!("{:x}", digest.finalize()) != spec["sha256"].as_str().unwrap_or("") {
            return Err(anyhow!("插件下载校验失败，请重试"));
        }
        }
        let stage_copy = stage.clone();
        let archive_copy = archive_path.clone();
        let spec_copy = spec.clone();
        tauri::async_runtime::spawn_blocking(move || -> Result<()> {
            let mut archive = ZipArchive::new(fs::File::open(&archive_copy)?)?;
            let files = spec_copy["files"].as_array().ok_or_else(|| anyhow!("插件清单无效"))?;
            if archive.len() != files.len() { return Err(anyhow!("插件文件数量不符")); }
            for index in 0..archive.len() {
                let mut entry = archive.by_index(index)?;
                let name = entry.enclosed_name().ok_or_else(|| anyhow!("插件包含不安全路径"))?.to_owned();
                let listed = files.iter().find(|f| f["path"].as_str() == Some(entry.name())).ok_or_else(|| anyhow!("插件包含未登记文件"))?;
                if entry.size() != listed["bytes"].as_u64().unwrap_or(0) { return Err(anyhow!("插件展开大小不符")); }
                let target = stage_copy.join(name);
                if let Some(parent) = target.parent() { fs::create_dir_all(parent)?; }
                let mut output = fs::File::create(target)?;
                std::io::copy(&mut entry, &mut output)?;
            }
            verify(&stage_copy, &spec_copy)
        }).await??;
        fs::remove_file(&archive_path)?;
        fs::write(stage.join("installed.json"), serde_json::to_vec(&json!({"version":spec["version"],"sha256":spec["sha256"]}))?)?;
        // 只更换此插件自有目录；校验失败的下载不会破坏已安装副本。
        let previous = parent.join("previous");
        if previous.exists() { fs::remove_dir_all(&previous)?; }
        if directory.exists() { fs::rename(&directory, &previous)?; }
        if let Err(error) = fs::rename(&stage, &directory) {
            if previous.exists() { let _ = fs::rename(&previous, &directory); }
            return Err(error.into());
        }
        if previous.exists() { let _ = fs::remove_dir_all(previous); }
        Ok(())
    }.await;
    if result.is_err() { let _ = fs::remove_dir_all(&stage); }
    result?;
    emit(json!({"id":id,"phase":"ready"}));
    Ok(directory)
}

#[tauri::command]
pub(super) async fn set_optional_plugin(app: AppHandle, id: String, enabled: bool) -> Result<AppConfig, String> {
    if !matches!(id.as_str(), "recording" | "sandbox") { return Err("插件类型无效".into()); }
    if enabled { ensure(&app, &id).await.map_err(|e| e.to_string())?; }
    let mut config = load_config(&app).map_err(|e| e.to_string())?;
    if id == "recording" {
        config.recording_plugin_enabled = enabled;
        if !enabled { config.recording_auto_record = false; let _ = stop_managed_segra_processes(); }
    } else { config.live_sandbox_auto_start = enabled; }
    save_config_file(&app, &config).map_err(|e| e.to_string())
}

#[cfg(test)]
fn model_cache_directory(game: &Path, fallback: &Path) -> Result<PathBuf> {
    let preferred = game.join(".ee2x-cache/models-v1");
    let try_game = || -> Result<()> {
        let game_root = game.canonicalize()?;
        let mut ancestor = preferred.as_path();
        while !ancestor.exists() { ancestor = ancestor.parent().ok_or_else(|| anyhow!("缓存路径无效"))?; }
        if !ancestor.canonicalize()?.starts_with(&game_root) { return Err(anyhow!("缓存路径不能指向游戏目录之外")); }
        fs::create_dir_all(&preferred)?;
        let probe = preferred.join(format!(".write-check-{}-{}",std::process::id(),Utc::now().timestamp_nanos_opt().unwrap_or_default()));
        let file = fs::OpenOptions::new().write(true).create_new(true).open(&probe)?;
        drop(file);
        fs::remove_file(probe)?;
        Ok(())
    };
    if try_game().is_ok() { return Ok(preferred); }
    fs::create_dir_all(fallback).map_err(|e|anyhow!("游戏和启动器缓存目录均不可写：{e}"))?;
    Ok(fallback.to_path_buf())
}

async fn model_runtime<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf,String> {
    let mut runtime=MODEL_RUNTIME.lock().await;
    if let Some(directory)=runtime.as_ref().filter(|p|p.join("model-tools/python.exe").is_file()) {return Ok(directory.clone());}
    let spec=manifest("models").map_err(|e|e.to_string())?;
    let inherited=std::env::var_os("APPDATA").map(PathBuf::from).map(|p|p.join("com.ee2x.modlauncher/plugins/models").join(spec["version"].as_str().unwrap_or_default()));
    let directory=if let Some(directory)=inherited.filter(|p|p.join("installed.json").is_file()) {
        let path=directory.clone();
        let verified=tauri::async_runtime::spawn_blocking(move||{
            for entry in spec["files"].as_array().into_iter().flatten() {
                if resource_budget::suspended(){return Err(anyhow!("模型运行时校验已取消"));}
                let raw=fs::read(path.join(entry["path"].as_str().ok_or_else(||anyhow!("运行时清单无效"))?))?;
                if format!("{:x}",Sha256::digest(&raw))!=entry["sha256"].as_str().unwrap_or_default(){return Err(anyhow!("运行时校验失败"));}
            }
            Ok(())
        }).await.map_err(|e|e.to_string())?;
        if resource_budget::suspended() {return Err("模型运行时校验已取消".into());}
        if verified.is_ok(){directory}else{ensure(app,"models").await.map_err(|e|e.to_string())?}
    }else{ensure(app,"models").await.map_err(|e|e.to_string())?};
    *runtime=Some(directory.clone());Ok(directory)
}

pub(super) fn model_bank_path<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<PathBuf,String> {
    let mut identity=Sha256::new();identity.update(config.game_dir.to_lowercase().as_bytes());
    // 只在游戏未运行时取定义文件元信息，为展示副本按资源版本隔离。
    for relative in ["zips/db.zip","zips/db_155.zip","zips_ee2x/EE2X_db.zip","zips_ee2x/EE2X_db_155.zip","zips_ee2x/EE2X_db_156.zip"] {
        if let Ok(stat)=fs::metadata(Path::new(&config.game_dir).join(relative)) {
            identity.update(stat.len().to_le_bytes());identity.update(format!("{:?}",stat.modified()).as_bytes());
        }
    }
    let key=format!("{:x}",identity.finalize());
    let cache=app_data_dir(app).map_err(|e|e.to_string())?.join("model-bank/v2").join(key);
    Ok(cache)
}

// 已准备的GLB直接通过原生IPC读取。仅验证当前模型的来源依赖，不启动Python或遍历游戏资源树。
pub(super) fn cached_background_bytes<R:Runtime>(app:&AppHandle<R>,id:&str,expected_binding:Option<&str>)->Result<Vec<u8>,String> {
    if id.is_empty()||id.len()>100||!id.bytes().all(|c|c.is_ascii_lowercase()||c.is_ascii_digit()||c==b'-') {return Err("模型编号无效".into());}
    let generation=resource_budget::generation();
    let config=load_config(app).map_err(|e|e.to_string())?;
    if resource_budget::suspended()||resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())? {
        return Err("游戏运行中，模型读取已暂停".into());
    }
    let bank=model_bank_path(app,&config)?;
    let bank_root=bank.canonicalize().map_err(|e|e.to_string())?;
    for category in ["aircraft","naval","land","air-defense","buildings","other"] {
        let directory=bank.join("backgrounds/models").join(category).join(id);
        let metadata:Value=match read_json(&directory.join("metadata.json")){Ok(value)=>value,Err(_)=>continue};
        if metadata["id"].as_str()!=Some(id){continue;}
        let preset_binding=if matches!(id,"type055"|"ticonderoga"){Some("naval-tech-14-v1")}else{None};
        if let Some(expected)=preset_binding.or(expected_binding) {
            if metadata["bindingRevision"].as_str()!=Some(expected)||expected_binding.is_some_and(|value|value!=expected){return Err("海军模型绑定已更新，需重新准备".into());}
        }
        if metadata["source"]!="local" {
            let stamps=metadata["sourceStamp"].as_array().filter(|rows|!rows.is_empty()).ok_or("背景来源校验信息缺失")?;
            for stamp in stamps {
                let relative=Path::new(stamp[0].as_str().ok_or("背景来源无效")?);
                if !relative.components().all(|part|matches!(part,std::path::Component::Normal(_))) {return Err("背景来源路径无效".into());}
                match fs::metadata(Path::new(&config.game_dir).join(relative)) {
                    Ok(stat)=>{
                        let modified=stat.modified().map_err(|e|e.to_string())?.duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
                        if stamp[1].as_u64()!=Some(stat.len())||stamp[2].as_u64().map(u128::from)!=Some(modified){return Err("背景来源已更新，需重新准备".into());}
                    },
                    Err(error) if error.kind()==std::io::ErrorKind::NotFound&&stamp[1].is_null()&&stamp[2].is_null()=>{},
                    Err(error)=>return Err(error.to_string())
                }
            }
        }
        let path=directory.join("model.glb").canonicalize().map_err(|e|e.to_string())?;
        if !path.starts_with(&bank_root){return Err("背景缓存路径越界".into());}
        if fs::metadata(&path).map_err(|e|e.to_string())?.len()>128*1024*1024 {return Err("背景超过读取预算".into());}
        let bytes=fs::read(path).map_err(|e|e.to_string())?;
        if bytes.len()<20||&bytes[..4]!=b"glTF"||u32::from_le_bytes(bytes[4..8].try_into().unwrap())!=2||u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize!=bytes.len(){return Err("背景GLB无效".into());}
        if metadata["glbSha256"].as_str()!=Some(format!("{:x}",Sha256::digest(&bytes)).as_str()){return Err("背景缓存内容校验失败".into());}
        if resource_budget::suspended()||generation!=resource_budget::generation(){return Err("背景读取已取消".into());}
        return Ok(bytes);
    }
    Err("背景副本尚未准备".into())
}

#[tauri::command]
pub(super) async fn read_cached_model(app:AppHandle,id:String,expected_binding:Option<String>)->Result<tauri::ipc::Response,String> {
    tauri::async_runtime::spawn_blocking(move||cached_background_bytes(&app,&id,expected_binding.as_deref()).map(tauri::ipc::Response::new)).await.map_err(|e|e.to_string())?
}

pub(super) async fn model_bank_context<R: Runtime>(app: &AppHandle<R>) -> Result<(AppConfig, PathBuf, PathBuf, PathBuf), String> {
    if !MODEL_FEATURES_ENABLED || resource_budget::suspended() {return Err("游戏运行中，模型任务已休眠".into());}
    let config=load_config(app).map_err(|e|e.to_string())?;
    if config.game_dir.is_empty() {return Err("请先选择游戏目录".into());}
    let directory=model_runtime(app).await?;
    if resource_budget::suspended() {return Err("模型准备已取消".into());}
    let cache=model_bank_path(app,&config)?;
    fs::create_dir_all(&cache).map_err(|e|e.to_string())?;
    if cache.canonicalize().map_err(|e|e.to_string())?.starts_with(Path::new(&config.game_dir).canonicalize().map_err(|e|e.to_string())?) {return Err("展示库必须位于游戏目录之外".into());}
    let service_tools=cache.join("service-tools");fs::create_dir_all(&service_tools).map_err(|e|e.to_string())?;
    for entry in fs::read_dir(directory.join("model-tools/tools")).map_err(|e|e.to_string())? {
        let entry=entry.map_err(|e|e.to_string())?;
        if entry.path().extension().is_some_and(|ext|ext=="py") {let target=service_tools.join(entry.file_name());if fs::read(&target).ok()!=fs::read(entry.path()).ok(){fs::copy(entry.path(),target).map_err(|e|e.to_string())?;}}
    }
    for (name, source) in [
        ("resource_server.py", include_str!("../../model-tools/resource_server.py")),
        ("game-library.py", include_str!("../../model-tools/game-library.py")),
        ("background_cache.py", include_str!("../../model-tools/background_cache.py")),
        ("convert-game-models.py", include_str!("../../model-tools/convert-game-models.py")),
        ("naval_preset_bindings.py", include_str!("../../model-tools/naval_preset_bindings.py")),
        ("model_cache_policy.py", include_str!("../../model-tools/model_cache_policy.py")),
        ("model_cache_support.py", include_str!("../../model-tools/model_cache_support.py")),
        ("armory_catalog.py", include_str!("../../model-tools/armory_catalog.py")),
        ("armory_relations.py", include_str!("../../model-tools/armory_relations.py")),
        ("armory_countries.py", include_str!("../../model-tools/armory_countries.py")),
        ("armory_model.py", include_str!("../../model-tools/armory_model.py")),
        ("armory_worker.py", include_str!("../../model-tools/armory_worker.py")),
        ("armory_cache.py", include_str!("../../model-tools/armory_cache.py")),
        ("game_resources.py", include_str!("../../model-tools/game_resources.py")),
        ("source_store.py", include_str!("../../model-tools/source_store.py")),
        ("game_unit_names.py", include_str!("../../model-tools/game_unit_names.py")),
        ("export_carrier_cinema.py", include_str!("../../model-tools/export_carrier_cinema.py")),
        ("display_server.py", include_str!("../../model-tools/display_server.py")),
        ("display_bootstrap.py", include_str!("../../model-tools/display_bootstrap.py")),
        ("display_bank_policy.py", include_str!("../../model-tools/display_bank_policy.py")),
    ] {
        let target=service_tools.join(name);if fs::read(&target).ok().as_deref()!=Some(source.as_bytes()){fs::write(target,source).map_err(|e|e.to_string())?;}
    }
    Ok((config,directory,cache,service_tools))
}

#[tauri::command]
pub(super) async fn start_model_resource_service(app: AppHandle) -> Result<String, String> {
    start_model_service_inner(app).await
}

pub(super) async fn start_model_service_inner<R: Runtime>(app: AppHandle<R>) -> Result<String,String> {
    if resource_budget::suspended() {return Err("模型任务已休眠".into());}
    let generation=resource_budget::generation();
    let mut server=MODEL_SERVER.lock().await;
    if generation!=resource_budget::generation(){return Err("模型请求已过期".into());}
    let config=load_config(&app).map_err(|e|e.to_string())?;
    if let Some((child,url,game))=server.as_mut() {
        if *game==config.game_dir && child.try_wait().map_err(|e|e.to_string())?.is_none() {return Ok(url.clone());}
    }
    *server=None;
    let (config,directory,cache,tools)=model_bank_context(&app).await?;
    if generation!=resource_budget::generation(){return Err("模型请求已过期".into());}
    let handshake=cache.join("display-service.json");let _=fs::remove_file(&handshake);
    let token=format!("{:x}",Sha256::digest(format!("{}:{}",Utc::now(),std::process::id()).as_bytes()));
    let old_key=format!("{:x}",Sha256::digest(config.game_dir.to_lowercase().as_bytes()));
    let mut command=Command::new(directory.join("model-tools/python.exe"));
    command.arg("-B").arg(tools.join("display_bootstrap.py")).arg("--game").arg(&config.game_dir).arg("--bank").arg(&cache)
        .arg("--handshake").arg(&handshake).arg("--token").arg(&token).arg("--parent").arg(std::process::id().to_string())
        .arg("--seed").arg(Path::new(&config.game_dir).join(".ee2x-cache/models-v1"))
        .arg("--seed").arg(install_dir().map_err(|e|e.to_string())?.join("model-cache").join(old_key));
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::from(fs::File::create(cache.join("display-error.log")).map_err(|e|e.to_string())?));
    let mut child=resource_budget::ModelProcess::spawn(&mut command).map_err(|e|e.to_string())?;
    for _ in 0..300 {
        if resource_budget::suspended() || generation!=resource_budget::generation() {return Err("模型服务已休眠".into());}
        if let Ok(bytes)=fs::read(&handshake) {
            if let Ok(data)=serde_json::from_slice::<Value>(&bytes) {
                if let Some(url)=data["url"].as_str() {*server=Some((child,url.to_owned(),config.game_dir));return Ok(url.to_owned());}
            }
        }
        if child.try_wait().map_err(|e|e.to_string())?.is_some() {return Err("独立展示服务未能启动".into());}
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err("独立展示库准备超时".into())
}

#[tauri::command]
pub(super) async fn prepare_model_resource(app: AppHandle, path: String, method: String, body: Option<String>) -> Result<Value,String> {
    prepare_model_resource_inner(app,path,method,body).await
}

pub(super) async fn prepare_model_resource_inner<R:Runtime>(app: AppHandle<R>, path: String, method: String, body: Option<String>) -> Result<Value,String> {
    if resource_budget::suspended() {return Err("游戏期间暂停模型准备".into());}
    if !["GET","POST"].contains(&method.as_str()) || path.len()>300 || path.contains("..") || !["/background-models/","/game-assets/","/carrier-cinema/","/__game-assets/source-store","/__game-assets/metadata/","/__game-assets/assets/","/__game-assets/import","/armory/","/__armory/load","/game-library/","/game-icons/"].iter().any(|prefix|path.starts_with(prefix)) || body.as_ref().is_some_and(|v|v.len()>2048) {return Err("模型准备请求无效".into());}
    let generation=resource_budget::generation();
    let _guard=MODEL_PREPARATION.lock().await;
    if generation!=resource_budget::generation(){return Err("模型请求已过期".into());}
    if path=="/__armory/load"{return super::model_worker::prepare(app,path,body,generation).await;}
    let (config,directory,cache,tools)=model_bank_context(&app).await?;
    if generation!=resource_budget::generation(){return Err("模型请求已过期".into());}
    let request=cache.join("prepare-request.json");let result=cache.join("prepare-result.json");let _=fs::remove_file(&result);
    write_json(&request,&json!({"path":path,"method":method,"body":body.unwrap_or_default()})).map_err(|e|e.to_string())?;
    let mut command=Command::new(directory.join("model-tools/python.exe"));
    command.arg("-B").arg(tools.join("resource_server.py")).arg("--game").arg(&config.game_dir).arg("--cache").arg(&cache)
        .arg("--backgrounds").arg(cache.join("backgrounds/models")).arg("--prepare-only").arg(&request).arg("--result").arg(&result);
    command.env("PYTHONUTF8","1").env("PYTHONIOENCODING","utf-8").stdin(Stdio::null()).stdout(Stdio::null())
        .stderr(Stdio::from(fs::File::create(cache.join("prepare-error.log")).map_err(|e|e.to_string())?));
    let mut child=resource_budget::ModelProcess::spawn(&mut command).map_err(|e|e.to_string())?;
    let rounds=if path=="/__game-assets/source-store"{6000}else{1800};
    for tick in 0..rounds {
        if tick%10==0&&resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())?{let _=child.kill();return Err("游戏运行中，模型资源准备已暂停，退出游戏后可继续".into());}
        if resource_budget::suspended() || generation!=resource_budget::generation() {return Err("游戏期间模型准备已取消".into());}
        if let Some(status)=child.try_wait().map_err(|e|e.to_string())? {
            if !status.success() {
                let log=fs::read_to_string(cache.join("prepare-error.log")).unwrap_or_default();
                let detail=log.lines().rev().find(|line|line.contains("Error:")||line.contains("Exception:")||line.trim()=="MemoryError").unwrap_or("").chars().take(400).collect::<String>();
                return Err(if detail.is_empty(){format!("模型资源准备失败（进程退出码 {:?}），请重试",status.code())}else{format!("模型资源准备失败：{detail}")});
            }
            return read_json(&result).map_err(|e|e.to_string());
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err("模型准备超时，已停止进程树".into())
}

pub(super) async fn stop_model_service() {
    resource_budget::terminate_jobs();
    if let Some((mut child, _, _)) = MODEL_SERVER.lock().await.take() { let _ = child.kill(); let _ = child.wait(); }
}

pub(super) fn housekeeping<R: Runtime>(app: &AppHandle<R>) {
    // 仅清理安装目录中与旧版发布清单逐字节一致的厂商文件，未知/修改过的文件保留。
    if let Ok(resource_dir) = app.path().resource_dir() {
        for id in ["recording", "sandbox"] {
            if let Ok(spec) = manifest(id) {
                for entry in spec["files"].as_array().into_iter().flatten() {
                    let Some(relative) = entry["path"].as_str() else { continue };
                    if !(relative.starts_with("segra/") || relative.starts_with("live/pwsh/") || relative == "live/live_sidecar.exe") { continue; }
                    for base in [&resource_dir, &resource_dir.join("resources")] {
                        let path = base.join(relative);
                        // 不清理开发者源码中的resources，也不删除任何未知用户文件。
                        if let (Ok(actual), Ok(source)) = (path.canonicalize(), PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join(relative).canonicalize()) {
                            if actual == source { continue; }
                        }
                        if fs::read(&path).is_ok_and(|bytes| format!("{:x}", Sha256::digest(bytes)) == entry["sha256"].as_str().unwrap_or("")) {
                            let _ = fs::remove_file(path);
                        }
                    }
                }
            }
        }
    }
    // 六小时清理一次失败/中断下载留下的过期暂存目录，不动完整插件及游戏模型。
    if let Ok(data) = app_data_dir(app) {
        for id in ["recording", "sandbox", "models"] {
            let parent = data.join("plugins").join(id);
            if let Ok(entries) = fs::read_dir(parent) {
                for entry in entries.flatten() {
                    if entry.file_name().to_string_lossy().starts_with("staging-") && entry.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age > Duration::from_secs(21600)) {
                        let _ = fs::remove_dir_all(entry.path());
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_recording_stays_disabled_while_sandbox_is_restored() {
        for old_live in [true, false] {
            for old_record in [true, false] {
                let mut config: AppConfig = serde_json::from_value(json!({
                    "liveSandboxAutoStart":old_live,"recordingAutoRecord":old_record,
                    "liveFormalLaunchMigrated":true
                })).unwrap();
                normalize_config(&mut config);
                assert!(config.live_sandbox_auto_start && !config.recording_plugin_enabled && !config.recording_auto_record);
                config.live_sandbox_auto_start = true;
                config.recording_plugin_enabled = true;
                config.recording_auto_record = true;
                normalize_config(&mut config);
                assert!(config.live_sandbox_auto_start && config.recording_plugin_enabled && config.recording_auto_record);
            }
        }
    }
    #[test]
    fn complete_dependencies_and_tampering_are_checked() {
        let dir=std::env::temp_dir().join(format!("ee2x-plugin-test-{}",Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(&dir).unwrap();
        let spec=json!({"files":[{"path":"runtime.dat","sha256":format!("{:x}",Sha256::digest(b"complete"))}]});
        assert!(verify(&dir,&spec).is_err());
        fs::write(dir.join("runtime.dat"),b"complete").unwrap();
        assert!(verify(&dir,&spec).is_ok());
        fs::write(dir.join("runtime.dat"),b"corrupt").unwrap();
        assert!(verify(&dir,&spec).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn model_cache_is_isolated_in_game_and_falls_back_when_unwritable() {
        let dir=std::env::temp_dir().join(format!("ee2x-model-location-{}",Utc::now().timestamp_nanos_opt().unwrap()));
        let game=dir.join("game");let fallback=dir.join("launcher/model-cache");
        fs::create_dir_all(&game).unwrap();fs::write(game.join("original.bin"),b"original").unwrap();
        assert_eq!(model_cache_directory(&game,&fallback).unwrap(),game.join(".ee2x-cache/models-v1"));
        assert_eq!(fs::read(game.join("original.bin")).unwrap(),b"original");
        let blocked=dir.join("blocked-game");fs::create_dir_all(&blocked).unwrap();
        fs::write(blocked.join(".ee2x-cache"),b"user-owned-file").unwrap();
        assert_eq!(model_cache_directory(&blocked,&fallback).unwrap(),fallback);
        assert_eq!(fs::read(blocked.join(".ee2x-cache")).unwrap(),b"user-owned-file");
        fs::remove_dir_all(dir).unwrap();
    }
    #[tokio::test]
    #[ignore = "手动执行真实魔塔全量下载验收"]
    async fn public_runtime_downloads_are_complete_and_reusable() {
        let data=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../../临时验收/20261025-插件与武备库/native-download-test");
        fs::create_dir_all(&data).unwrap();
        let mut results=Vec::new();
        for id in ["models","recording","sandbox"] {
            let path=install_at(&data,id,|_|{}).await.unwrap();
            verify(&path,&manifest(id).unwrap()).unwrap();
            assert_eq!(install_at(&data,id,|_|{}).await.unwrap(),path);
            if id=="models" {
                let output=Command::new(path.join("model-tools/python.exe")).args(["-B","-c","import numpy;from PIL import Image;print('standalone-ok')"]).output().unwrap();
                assert!(output.status.success(),"{}",String::from_utf8_lossy(&output.stderr));
            }
            if id=="sandbox" {
                let output=Command::new(path.join("live/pwsh/pwsh.exe")).args(["-NoProfile","-NonInteractive","-Command","$PSVersionTable.PSVersion.ToString()"]).output().unwrap();
                assert!(output.status.success(),"{}",String::from_utf8_lossy(&output.stderr));
            }
            results.push(json!({"id":id,"path":path,"complete":true,"reused":true}));
            println!("public runtime verified: {id}");
        }
        write_json(&data.join("verification.json"),&results).unwrap();
    }
}
