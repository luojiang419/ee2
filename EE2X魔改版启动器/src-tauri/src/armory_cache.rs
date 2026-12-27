//! 武备库热读取：保留来源/脚本/内容校验，不启动Python或展示服务。
use super::*;

fn ascii_json(value:&Value)->String {
    let raw=value.to_string();let mut out=String::with_capacity(raw.len());
    for c in raw.chars(){if c.is_ascii(){out.push(c);}else{for unit in c.encode_utf16(&mut [0;2]){out.push_str(&format!("\\u{unit:04x}"));}}}out
}
fn scripts_digest(prefix:&[u8],scripts:&[&[u8]])->String {
    let mut hash=Sha256::new();hash.update(prefix);for source in scripts{hash.update(source);}format!("{:x}",hash.finalize())
}
pub(super) fn catalog_revision()->String {scripts_digest(b"",&[
    include_bytes!("../../model-tools/armory_catalog.py"),include_bytes!("../../model-tools/armory_relations.py"),
    include_bytes!("../../model-tools/armory_countries.py"),include_bytes!("../../model-tools/game_unit_names.py"),include_bytes!("../../model-tools/game_resources.py")])}
pub(super) fn asset_revision()->String {scripts_digest(b"armory-direct-cache-v1",&[
    include_bytes!("../../model-tools/armory_model.py"),include_bytes!("../../model-tools/ee2_nif.py"),include_bytes!("../../model-tools/game_resources.py")])}
fn file_stamp(path:&Path)->Result<Value,String>{
    let stat=fs::metadata(path).map_err(|e|e.to_string())?;
    Ok(json!([stat.len(),stat.modified().map_err(|e|e.to_string())?.duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos() as u64]))
}
fn valid_sources(game:&Path,rows:&Value)->Result<(),String>{
    let rows=rows.as_array().filter(|rows|!rows.is_empty()).ok_or("来源信息缺失")?;
    for row in rows {
        let relative=Path::new(row[0].as_str().ok_or("来源路径无效")?);
        if !relative.components().all(|part|matches!(part,std::path::Component::Normal(_))){return Err("来源路径越界".into());}
        let path=game.join(relative);
        if !path.exists()&&row[1].is_null()&&row[2].is_null(){continue;}
        let stamp=file_stamp(&path)?;if stamp[0]!=row[1]||stamp[1]!=row[2]{return Err("游戏资源已变化，需要刷新档案".into());}
    }Ok(())
}
// 与display_bootstrap完全相同的全树指纹，复用Windows目录枚举元信息。
pub(super) fn fingerprint(game:&Path)->Result<String,String>{
    let mut pending=vec![(game.to_path_buf(),String::new())];let mut rows=Vec::new();
    while let Some((directory,prefix))=pending.pop(){for entry in fs::read_dir(directory).map_err(|e|e.to_string())?{
        let entry=entry.map_err(|e|e.to_string())?;let name=entry.file_name().to_string_lossy().into_owned();
        let relative=format!("{prefix}{name}");let kind=entry.file_type().map_err(|e|e.to_string())?;
        if kind.is_dir(){if ![".ee2x-cache",".segra-cache"].contains(&name.to_lowercase().as_str()){pending.push((entry.path(),format!("{relative}/")));}}
        else if ["zip","nif","nifcache","kf","texcache","dds","tga","png","bmp","jpg","jpeg"].contains(&entry.path().extension().unwrap_or_default().to_string_lossy().to_lowercase().as_str()){
            let stat=entry.metadata().map_err(|e|e.to_string())?;
            rows.push((relative,stat.len(),stat.modified().map_err(|e|e.to_string())?.duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos() as u64));
        }
    }}rows.sort();Ok(format!("{:x}",Sha256::digest(ascii_json(&json!(rows)).as_bytes())))
}
fn context<R:Runtime>(app:&AppHandle<R>)->Result<(AppConfig,PathBuf,u64),String>{
    let generation=resource_budget::generation();let config=load_config(app).map_err(|e|e.to_string())?;
    if resource_budget::suspended()||resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())?{return Err("游戏运行中，暂不读取武备资源".into());}
    let bank=optional_plugins::model_bank_path(app,&config)?.canonicalize().map_err(|e|e.to_string())?;Ok((config,bank,generation))
}
fn complete(generation:u64)->Result<(),String>{if resource_budget::suspended()||generation!=resource_budget::generation(){Err("武备资源读取已取消".into())}else{Ok(())}}
fn confined(bank:&Path,relative:&Path,limit:u64)->Result<PathBuf,String>{
    let path=bank.join(relative).canonicalize().map_err(|e|e.to_string())?;
    if !path.starts_with(bank)||fs::metadata(&path).map_err(|e|e.to_string())?.len()>limit{return Err("缓存路径或大小超过预算".into());}Ok(path)
}
pub(super) fn cached_catalog<R:Runtime>(app:&AppHandle<R>)->Result<(Value,PathBuf),String>{
    let (config,bank,generation)=context(app)?;
    let marker:Value=read_json(&confined(&bank,Path::new("public/armory/source-state.json"),65536)?).map_err(|e|e.to_string())?;
    if marker["schema"]!=3||marker["revision"]!="tech-relations-1"||marker["scripts"]!=catalog_revision(){return Err("武备档案版本已变化".into());}
    valid_sources(Path::new(&config.game_dir),&marker["database"])?;
    let snapshot:Value=read_json(&bank.join("source-snapshot.json")).map_err(|e|e.to_string())?;
    if snapshot["fingerprint"]!=fingerprint(Path::new(&config.game_dir))?{return Err("武备资源来源已变化".into());}
    let catalog:Value=read_json(&confined(&bank,Path::new("public/armory/catalog.json"),32*1024*1024)?).map_err(|e|e.to_string())?;
    if catalog["schema"]!=3||catalog["entries"].as_array().is_none_or(|rows|rows.len() as u64!=catalog["entryCount"].as_u64().unwrap_or(u64::MAX)){return Err("武备档案不完整".into());}
    let icons=confined(&bank,Path::new("public/armory/icons"),u64::MAX)?;complete(generation)?;Ok((catalog,icons))
}
#[tauri::command]
pub(super) async fn read_cached_armory_catalog(app:AppHandle)->Result<Value,String>{
    tauri::async_runtime::spawn_blocking(move||{
        let (catalog,icons)=cached_catalog(&app)?;
        app.asset_protocol_scope().allow_directory(&icons,false).map_err(|e|e.to_string())?;
        Ok(json!({"catalog":catalog,"iconRoot":icons.to_string_lossy().trim_start_matches(r"\\?\")}))
    }).await.map_err(|e|e.to_string())?
}
fn asset_marker<R:Runtime>(app:&AppHandle<R>,id:&str,variant:&str)->Result<(PathBuf,Value,u64),String>{
    if id.len()!=20||!id.bytes().all(|c|c.is_ascii_hexdigit()&&!c.is_ascii_uppercase())||variant.len()>256{return Err("单位或样式无效".into());}
    let (config,bank,generation)=context(app)?;
    let request=format!("{:x}",Sha256::digest(ascii_json(&json!([id,variant])).as_bytes()));
    let marker:Value=read_json(&confined(&bank,&PathBuf::from(format!("public/armory/cache/requests/{request}.json")),256*1024)?).map_err(|e|e.to_string())?;
    if marker["revision"]!=asset_revision()||marker["catalog"]!=file_stamp(&bank.join("public/armory/catalog.json"))?{return Err("单位缓存版本已变化".into());}
    valid_sources(Path::new(&config.game_dir),&marker["sources"])?;
    Ok((bank,marker,generation))
}

pub(super) fn cached_asset<R:Runtime>(app:&AppHandle<R>,id:&str,variant:&str)->Result<Vec<u8>,String>{
    let (bank,marker,generation)=asset_marker(app,id,variant)?;
    let key=marker["key"].as_str().filter(|id|id.len()==20&&id.bytes().all(|c|c.is_ascii_hexdigit()&&!c.is_ascii_uppercase())).ok_or("单位缓存编号无效")?;
    let raw=fs::read(confined(&bank,&PathBuf::from(format!("public/armory/cache/{key}.json.gz")),64*1024*1024)?).map_err(|e|e.to_string())?;
    if raw.len()<18||raw[..2]!=[0x1f,0x8b]||marker["sha256"]!=format!("{:x}",Sha256::digest(&raw)){return Err("单位缓存内容校验失败".into());}
    complete(generation)?;Ok(raw)
}
#[tauri::command]
pub(super) async fn read_cached_armory_asset_tag(app:AppHandle,id:String,variant:String)->Result<String,String>{
    tauri::async_runtime::spawn_blocking(move||{
        let (_,marker,generation)=asset_marker(&app,&id,&variant)?;complete(generation)?;
        marker["sha256"].as_str().map(str::to_owned).ok_or("单位缓存版本缺失".into())
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
pub(super) async fn read_cached_armory_asset(app:AppHandle,id:String,variant:String)->Result<tauri::ipc::Response,String>{
    tauri::async_runtime::spawn_blocking(move||cached_asset(&app,&id,&variant).map(tauri::ipc::Response::new)).await.map_err(|e|e.to_string())?
}

#[tauri::command]
pub(super) fn model_source_store_status(app:AppHandle)->Result<Value,String>{
    let config=load_config(&app).map_err(|e|e.to_string())?;
    read_json(&Path::new(&config.game_dir).join(".ee2x-cache/模型资源库/status.json")).map_err(|e|e.to_string())
}

#[tauri::command]
pub(super) fn report_armory_runtime(app:AppHandle,id:String,phase:String,milliseconds:f64){
    if id.len()!=20||!id.bytes().all(|c|c.is_ascii_hexdigit())||!["requested","cache","read","prepare","decode","stage","shaders","ready","cancelled","failed"].contains(&phase.as_str())||!milliseconds.is_finite(){return;}
    let Ok(root)=app_data_dir(&app)else{return;};let path=root.join("runtime/armory-lifecycle.json");
    let mut rows:Vec<Value>=read_json(&path).unwrap_or_default();
    rows.push(json!({"at":Utc::now(),"id":id,"phase":phase,"milliseconds":milliseconds.clamp(0.0,600000.0)}));
    if rows.len()>120{rows.drain(..rows.len()-120);}let _=write_json_atomic(&path,&rows);
}
