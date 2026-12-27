//! 真实游戏声音与用户音乐：保留配置未知字节，受管副本导入，删除可恢复。
use super::*;
use std::io::Read;
use std::collections::{BTreeMap, HashSet};
#[path = "game_audio_config.rs"]
mod config;
#[path = "game_music_catalog.rs"]
mod catalog;
use config::Values;
type AudioResult<T> = std::result::Result<T, String>;
static AUDIO_LOCK: AsyncMutex<()> = AsyncMutex::const_new(());
fn error(value: impl std::fmt::Display) -> String { value.to_string() }
fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
fn file_hash(path: &Path) -> AudioResult<String> {
    let mut source=fs::File::open(path).map_err(error)?;let mut hash=Sha256::new();let mut buffer=[0u8;65536];
    loop { let count=source.read(&mut buffer).map_err(error)?;if count==0 {break;}hash.update(&buffer[..count]); }
    Ok(format!("{:x}",hash.finalize()))
}
fn read_optional(path: &Path) -> AudioResult<Vec<u8>> {
    if path.exists() { fs::read(path).map_err(error) } else { Ok(vec![]) }
}
fn normalized(path: &Path) -> String {
    fs::canonicalize(path).unwrap_or_else(|_|path.to_path_buf()).to_string_lossy().trim_start_matches("\\\\?\\").replace('\\',"/").trim_end_matches('/').to_lowercase()
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Track {
    id:String,title:String,file_name:String,duration:f64,bytes:u64,sample_rate:u32,bit_rate:u64,
    converted:bool,imported_at:String,encoded_sha256:String,
    #[serde(default="available_default")] available:bool,
    #[serde(default="imported_origin")] origin:String,
    #[serde(default="available_default")] enabled:bool,
    #[serde(default)] removed:bool,
    #[serde(default)] source_path:String,
    #[serde(default)] source_stamp:String,
    #[serde(default)] encoded_source_stamp:String,
}
fn available_default()->bool{true}
fn imported_origin()->String{"imported".into()}
#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default,rename_all="camelCase")]
struct Manifest { version:u32, game_dir:String, tracks:Vec<Track>, previous_directory:Option<Vec<u8>>,
    playlist_dirty:bool,applied_playlist:String,active_stamps:BTreeMap<String,String> }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Snapshot {
    values:Values,tracks:Vec<Track>,revision:String,settings_path:String,library_path:String,
    using_managed_directory:bool,game_running:bool,tools_ready:bool,
    playlist_pending:bool,enabled_count:usize,removed_count:usize,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct SaveRequest { values:Values, revision:String }
#[derive(Deserialize)]
pub(crate) struct ImportRequest { paths:Vec<String>,revision:String }
#[derive(Deserialize)]
pub(crate) struct DeleteRequest { id:String,revision:String }
#[derive(Deserialize)]
pub(crate) struct SetEnabledRequest { #[serde(default)] id:Option<String>,#[serde(default)] ids:Vec<String>,enabled:bool,revision:String }
#[derive(Serialize)]
pub(crate) struct ImportError { name:String,message:String }
#[derive(Serialize)]
pub(crate) struct ImportResult { snapshot:Snapshot,imported:Vec<String>,errors:Vec<ImportError> }
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
struct Progress { stage:String,percent:u8,message:String,file_name:Option<String> }

struct Store { root:PathBuf,game:PathBuf,settings:PathBuf }
impl Store {
    fn manifest_path(&self)->PathBuf {self.root.join("music-library.json")}
    fn library(&self)->PathBuf {
        let owner=self.root.to_string_lossy().replace('\\',"/").to_lowercase();
        self.game.join("UserMusic").join(format!("EE2XLauncher_{}",&digest(owner.as_bytes())[..12]))
    }
    fn defaults(&self)->AudioResult<Vec<u8>> {read_optional(&self.game.join("settings/settings.cfg"))}
    fn roots(&self,manifest:&Manifest)->AudioResult<Vec<PathBuf>>{
        let mut roots=vec![self.game.join("music"),self.game.join("UserMusic")];
        let bytes=read_optional(&self.settings)?;
        for raw in [config::directory(&bytes,&self.defaults()?)?,manifest.previous_directory.clone()].into_iter().flatten(){
            if let Some(path)=catalog::directory_path(&raw,&self.game){if !roots.iter().any(|root|normalized(root)==normalized(&path)){roots.push(path);}}
        }
        Ok(roots)
    }
    fn manifest(&self)->AudioResult<Manifest>{
        if self.root.join("playlist-transaction").exists(){return Err("音乐播放列表有未完成恢复记录，请保留playlist-transaction目录".into());}
        let path=self.manifest_path();
        let mut manifest:Manifest=if path.exists(){serde_json::from_slice(&fs::read(path).map_err(error)?).map_err(|e|format!("音乐库记录损坏，未覆盖：{e}"))?}
            else{Manifest{version:2,game_dir:normalized(&self.game),..Default::default()}};
        if ![1,2].contains(&manifest.version)||manifest.game_dir!=normalized(&self.game){return Err("音乐库不属于当前游戏，未覆盖".into());}
        manifest.version=2;
        let mut seen=HashSet::new();
        for track in &mut manifest.tracks{
            self.track_path(track)?;
            if !seen.insert(track.id.clone()){return Err("音乐库记录重复，未覆盖".into());}
            if !["game","existing","imported"].contains(&track.origin.as_str()){return Err("音乐来源标记无效".into());}
            track.available=if track.origin=="imported"{self.owned_source(track).is_ok()}else{false};
        }
        let roots=self.roots(&manifest)?;
        for candidate in catalog::scan(&self.game,&roots[2..]){
            if let Some(track)=manifest.tracks.iter_mut().find(|track|track.id==candidate.id){
                if track.origin=="imported"{return Err("音乐来源标识冲突，未覆盖".into());}
                if track.source_stamp!=candidate.stamp{track.duration=0.0;track.bit_rate=0;track.sample_rate=0;}
                track.source_path=candidate.path.to_string_lossy().to_string();track.source_stamp=candidate.stamp;
                track.title=candidate.title;track.file_name=candidate.file_name;track.origin=candidate.origin;track.available=true;
                if track.encoded_sha256.is_empty(){track.bytes=candidate.bytes;}
            }else{
                manifest.tracks.push(Track{id:candidate.id,title:candidate.title,file_name:candidate.file_name,duration:0.0,bytes:candidate.bytes,
                    sample_rate:0,bit_rate:0,converted:false,imported_at:String::new(),encoded_sha256:String::new(),available:true,
                    origin:candidate.origin,enabled:false,removed:false,source_path:candidate.path.to_string_lossy().to_string(),source_stamp:candidate.stamp,encoded_source_stamp:String::new()});
            }
        }
        Ok(manifest)
    }
    fn track_path(&self,track:&Track)->AudioResult<PathBuf>{
        if !valid_id(&track.id)||track.origin=="imported"&&track.file_name!=format!("ee2x_{}.mp3",track.id){return Err("音乐文件标识无效".into());}
        checked_file(self.library().join(format!("ee2x_{}.mp3",track.id)))
    }
    fn cache_path(&self,track:&Track)->Option<PathBuf>{
        if valid_id(&track.encoded_sha256){Some(self.root.join("music-files").join(format!("{}.mp3",track.encoded_sha256)))}else{None}
    }
    fn owned_source(&self,track:&Track)->AudioResult<PathBuf>{
        if let Some(path)=self.cache_path(track){let path=checked_file(path)?;if path.is_file(){return Ok(path);}}
        let active=self.track_path(track)?;if active.is_file(){return Ok(active);}
        let trash=checked_file(self.root.join("trash").join(format!("ee2x_{}.mp3",track.id)))?;
        if trash.is_file(){return Ok(trash);}Err("音乐副本不存在，请重新添加原文件".into())
    }
    fn source_path(&self,track:&Track,manifest:&Manifest)->AudioResult<PathBuf>{
        if track.origin=="imported"{return self.owned_source(track);}
        let path=PathBuf::from(&track.source_path);
        if catalog::identity(&path)!=track.id||!catalog::allowed(&path,&self.roots(manifest)?){return Err("原音乐已移动、不可访问或不属于当前音乐目录".into());}
        Ok(path)
    }
    fn active_files(&self)->AudioResult<Vec<PathBuf>>{
        let library=self.library();if !library.exists(){return Ok(vec![]);}checked_directory(&library)?;
        let mut files=vec![];
        for entry in walkdir::WalkDir::new(&library).follow_links(false){
            let entry=entry.map_err(error)?;
            if path_is_link(entry.path())?{return Err("受管播放目录中包含链接，请保留原文件并检查音乐目录".into());}
            if entry.file_type().is_file()&&entry.path().extension().is_some_and(|extension|extension.eq_ignore_ascii_case("mp3")){files.push(entry.path().to_path_buf());}
        }
        files.sort();Ok(files)
    }
    fn core_revision(&self)->AudioResult<String>{
        let mut hash=Sha256::new();for path in [&self.settings,&self.manifest_path(),&self.game.join("settings/settings.cfg")]{hash.update(read_optional(path)?);hash.update([0]);}
        Ok(format!("{:x}",hash.finalize()))
    }
    fn revision(&self,manifest:&Manifest)->AudioResult<String>{
        let mut hash=Sha256::new();hash.update(self.core_revision()?);
        for track in &manifest.tracks{hash.update(&track.id);if track.origin!="imported"{hash.update(&track.source_stamp);}hash.update([0]);}
        for path in self.active_files()?{hash.update(path.to_string_lossy().as_bytes());hash.update(catalog::stamp(&path).unwrap_or_default());hash.update([0]);}
        Ok(format!("{:x}",hash.finalize()))
    }
    fn signature(manifest:&Manifest)->String{
        let mut selected:Vec<_>=manifest.tracks.iter().filter(|track|track.enabled&&!track.removed).collect();selected.sort_by(|left,right|left.id.cmp(&right.id));
        let mut hash=Sha256::new();for track in selected{hash.update(&track.id);hash.update(if track.origin=="imported"{&track.encoded_sha256}else{&track.source_stamp});hash.update([0]);}
        format!("{:x}",hash.finalize())
    }
    fn uses_library(&self,bytes:&[u8],defaults:&[u8])->AudioResult<bool>{
        let Some(raw)=config::directory(bytes,defaults)?else{return Ok(false)};
        Ok(catalog::directory_path(&raw,&self.game).is_some_and(|path|normalized(&path)==normalized(&self.library())))
    }
    fn load(&self)->AudioResult<Snapshot>{
        let manifest=self.manifest()?;let bytes=read_optional(&self.settings)?;let defaults=self.defaults()?;
        let mut values=config::read_values(&bytes,&defaults)?;let using_managed_directory=self.uses_library(&bytes,&defaults)?;
        let enabled_count=manifest.tracks.iter().filter(|track|track.enabled&&!track.removed).count();
        let removed_count=manifest.tracks.iter().filter(|track|track.removed).count();let active=self.active_files()?;
        let expected:HashSet<_>=manifest.tracks.iter().filter(|track|track.enabled&&!track.removed).map(|track|format!("ee2x_{}.mp3",track.id)).collect();
        let active_matches=active.len()==expected.len()&&active.iter().all(|path|path.parent()==Some(self.library().as_path())&&expected.contains(path.file_name().unwrap_or_default().to_string_lossy().as_ref())
            &&path.file_stem().and_then(|name|name.to_str()).and_then(|name|name.strip_prefix("ee2x_")).is_some_and(|id|manifest.active_stamps.get(id)==catalog::stamp(path).as_ref()));
        let managed=!manifest.applied_playlist.is_empty()||using_managed_directory;
        let playlist_pending=manifest.playlist_dirty||(enabled_count>0||managed)&&(!active_matches||manifest.applied_playlist!=Self::signature(&manifest)
            ||values.user_music_enabled&&!using_managed_directory);
        // 此处展示待保存的空歌单状态；save另读真实配置before，确保实际关闭不会被差异比较漏掉。
        if enabled_count==0&&(manifest.playlist_dirty||using_managed_directory||!manifest.applied_playlist.is_empty()){values.user_music_enabled=false;values.user_music_on_startup=false;}
        Ok(Snapshot{values,tracks:manifest.tracks.clone(),revision:self.revision(&manifest)?,settings_path:self.settings.display().to_string(),library_path:self.library().display().to_string(),
            using_managed_directory,game_running:false,tools_ready:false,playlist_pending,enabled_count,removed_count})
    }
    fn check(&self,revision:&str)->AudioResult<Snapshot>{let snapshot=self.load()?;if snapshot.revision!=revision{return Err("声音配置或音乐目录已被其他窗口修改，请重新读取".into());}Ok(snapshot)}
    fn engine_directory(&self)->AudioResult<Vec<u8>>{
        let library=self.library();fs::create_dir_all(&library).map_err(error)?;checked_directory(&library)?;
        let mut value=library.to_string_lossy().to_string();
        #[cfg(windows)]
        if !value.is_ascii(){
            let wide:Vec<u16>=library.as_os_str().encode_wide().chain(Some(0)).collect();let mut short=vec![0u16;32768];
            let count=unsafe{windows_sys::Win32::Storage::FileSystem::GetShortPathNameW(wide.as_ptr(),short.as_mut_ptr(),short.len()as u32)};
            if count>0&&(count as usize)<short.len(){value=String::from_utf16_lossy(&short[..count as usize]);}
            if !value.is_ascii(){return Err("游戏音乐播放器无法识别当前目录字符，请将游戏放在可使用短路径的目录后重试".into());}
        }
        Ok(format!("\"{}/\"",value.replace('\\',"/").trim_end_matches('/')).into_bytes())
    }
    fn store_cache(&self,stage:&Path,hash:&str)->AudioResult<PathBuf>{
        if !valid_id(hash){return Err("音乐缓存标识无效".into());}
        let target=self.root.join("music-files").join(format!("{hash}.mp3"));fs::create_dir_all(target.parent().unwrap()).map_err(error)?;
        if target.exists(){checked_file(target.clone())?;if file_hash(&target)?!=hash{return Err("音乐缓存已被外部修改，未覆盖".into());}fs::remove_file(stage).map_err(error)?;}
        else{fs::rename(stage,&target).map_err(error)?;}
        Ok(target)
    }
    fn preserve_imported(&self,track:&Track,removed:bool)->AudioResult<PathBuf>{
        let source=self.owned_source(track)?;if file_hash(&source)?!=track.encoded_sha256{return Err("音乐副本已被外部改动，未移除或覆盖".into());}
        let cache=self.cache_path(track).ok_or("音乐缓存标识无效")?;
        if source!=cache{fs::create_dir_all(cache.parent().unwrap()).map_err(error)?;copy_new(&source,&cache,false)?;
            if file_hash(&cache)?!=track.encoded_sha256{let _=fs::remove_file(&cache);return Err("音乐副本在迁移期间变化，未移除".into());}}
        if removed{
            let trash=self.root.join("trash").join(format!("ee2x_{}.mp3",track.id));fs::create_dir_all(trash.parent().unwrap()).map_err(error)?;
            if !trash.exists(){copy_new(&cache,&trash,true)?;}else if file_hash(&trash)?!=track.encoded_sha256{return Err("回收副本已变化，未覆盖".into());}
        }
        Ok(cache)
    }
    fn encode_track(&self,track:&mut Track,manifest:&Manifest,ffmpeg:Option<&Path>,ffprobe:Option<&Path>,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<PathBuf>{
        if track.origin=="imported"{return self.preserve_imported(track,false);}
        let source=self.source_path(track,manifest)?;
        if track.encoded_source_stamp==track.source_stamp&&!track.encoded_sha256.is_empty(){
            if track.converted{if let Some(path)=self.cache_path(track).filter(|path|path.is_file()){if file_hash(&path)?==track.encoded_sha256{return Ok(path);}return Err("转码缓存已被外部改动，未覆盖".into());}}
            else if source.extension().is_some_and(|extension|extension.eq_ignore_ascii_case("mp3")){return Ok(source);}
        }
        let(ffmpeg,ffprobe)=(ffmpeg.ok_or("请先准备音频处理工具再保存新增候选音乐")?,ffprobe.ok_or("请先准备音频处理工具再保存新增候选音乐")?);
        fs::create_dir_all(self.root.join("music-files")).map_err(error)?;
        let stage=self.root.join("music-files").join(format!(".encode-{}-{}.part",std::process::id(),Utc::now().timestamp_nanos_opt().unwrap_or_default()));
        let result=(||->AudioResult<PathBuf>{
            let(info,converted)=encode_audio(&source,&stage,ffmpeg,ffprobe,false,guard)?;
            let encoded_source=if converted{let hash=file_hash(&stage)?;let cache=self.store_cache(&stage,&hash)?;track.encoded_sha256=hash;cache}
                else{track.encoded_sha256=file_hash(&source)?;source};
            track.duration=info.duration;track.sample_rate=info.sample_rate;track.bit_rate=info.bit_rate;track.bytes=fs::metadata(&encoded_source).map_err(error)?.len();
            track.converted=converted;track.encoded_source_stamp=track.source_stamp.clone();Ok(encoded_source)
        })();if stage.exists(){let _=fs::remove_file(stage);}result
    }
    fn needs_tools(&self)->AudioResult<bool>{
        Ok(self.manifest()?.tracks.iter().any(|track|track.enabled&&!track.removed&&track.origin!="imported"&&(track.encoded_sha256.is_empty()||track.encoded_source_stamp!=track.source_stamp||track.converted&&!self.cache_path(track).is_some_and(|path|path.is_file()))))
    }
    fn save(&self,request:SaveRequest,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<Snapshot>{self.save_with_tools(request,None,None,&mut|_,_,_|{},guard)}
    fn save_with_tools(&self,request:SaveRequest,ffmpeg:Option<&Path>,ffprobe:Option<&Path>,progress:&mut dyn FnMut(usize,usize,&str),guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<Snapshot>{
        guard()?;let before=self.check(&request.revision)?;let core=self.core_revision()?;
        let bytes=read_optional(&self.settings)?;let actual=config::read_values(&bytes,&self.defaults()?)?;let mut values=request.values;
        values.music_volume=actual.music_volume;values.sound_volume=actual.sound_volume;config::validate(&values)?;
        let mut manifest=self.manifest()?;let selected=manifest.tracks.iter().filter(|track|track.enabled&&!track.removed).count();
        let manage=manifest.playlist_dirty||!manifest.applied_playlist.is_empty()||before.using_managed_directory||selected>0||values.user_music_enabled!=actual.user_music_enabled;
        let mut stages=vec![];let mut keep=HashSet::new();
        let result=(||->AudioResult<Snapshot>{
            if manage{
                fs::create_dir_all(self.library()).map_err(error)?;checked_directory(&self.library())?;
                let old=manifest.clone();let mut active_stamps=BTreeMap::new();let mut index=0;
                for track in manifest.tracks.iter_mut().filter(|track|track.enabled&&!track.removed){
                    index+=1;progress(index,selected,&track.title);guard()?;
                    let encoded=self.encode_track(track,&old,ffmpeg,ffprobe,guard)?;let target=self.track_path(track)?;
                    let unchanged=target.is_file()&&old.tracks.iter().find(|item|item.id==track.id).is_some_and(|item|item.encoded_sha256==track.encoded_sha256)
                        &&old.active_stamps.get(&track.id)==catalog::stamp(&target).as_ref();
                    if unchanged||target.is_file()&&file_hash(&target)?==track.encoded_sha256{
                        keep.insert(target.clone());active_stamps.insert(track.id.clone(),catalog::stamp(&target).ok_or("播放副本状态不可读")?);
                    }else{
                        let stage=self.library().join(format!(".ee2x-apply-{}-{}-{}.part",std::process::id(),Utc::now().timestamp_micros(),track.id));
                        // 外部原曲不与活动区共享inode，避免第三方标签编辑污染原曲；仅内部缓存可硬链接。
                        copy_new(&encoded,&stage,track.origin=="imported"||track.converted)?;active_stamps.insert(track.id.clone(),catalog::stamp(&stage).ok_or("播放暂存状态不可读")?);stages.push((target,stage));
                    }
                }
                if selected==0{values.user_music_enabled=false;values.user_music_on_startup=false;}
                let directory=if selected>0&&values.user_music_enabled{
                    if !before.using_managed_directory{manifest.previous_directory=Some(config::directory(&bytes,&self.defaults()?)?.unwrap_or_else(||b"\"UserMusic/\"".to_vec()));}
                    Some(self.engine_directory()?)
                }else if selected==0&&before.using_managed_directory{Some(manifest.previous_directory.clone().unwrap_or_else(||b"\"UserMusic/\"".to_vec()))}else{None};
                manifest.applied_playlist=Self::signature(&manifest);manifest.active_stamps=active_stamps;manifest.playlist_dirty=false;
                let settings=config::patch(&bytes,&actual,&values,directory.as_deref())?;
                self.commit_playlist(&before,&core,&manifest,Some(settings),&keep,&mut stages,true,guard)?;
            }else{
                let settings=config::patch(&bytes,&actual,&values,None)?;
                crate::hotkey_transaction::save(&self.root,&before.revision,vec![(self.settings.clone(),settings),(self.manifest_path(),serde_json::to_vec_pretty(&manifest).map_err(error)?)],||{guard()?;self.check(&before.revision).map(|_|())})?;
            }
            self.load()
        })();for(_,stage)in stages{if stage.exists(){let _=fs::remove_file(stage);}}result
    }
    fn commit_playlist(&self,before:&Snapshot,core:&str,manifest:&Manifest,settings:Option<Vec<u8>>,keep:&HashSet<PathBuf>,stages:&mut Vec<(PathBuf,PathBuf)>,clean_all:bool,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<()> {
        guard()?;self.check(&before.revision)?;
        let mut moving=vec![];let mut installed=vec![];let mut active_before=BTreeMap::new();let mut installed_stamps=BTreeMap::new();let mut remaining=keep.clone();
        let journal=self.root.join("playlist-transaction");fs::create_dir_all(&self.root).map_err(error)?;
        fs::create_dir(&journal).map_err(|_|"存在未完成的播放列表保存，请保留恢复日志".to_string())?;
        let result=(||->AudioResult<()>{
            let active=self.active_files()?;
            for path in &active{active_before.insert(path.clone(),catalog::stamp(path).ok_or("播放文件状态已变化，请重新读取")?);}
            for path in active{
                if keep.contains(&path){continue;}
                let track=manifest.tracks.iter().find(|track|self.track_path(track).ok().as_ref()==Some(&path));
                if !clean_all&&track.is_none_or(|track|track.enabled&&!track.removed){remaining.insert(path);continue;}
                if let Some(track)=track{
                    let changed=if let Some(expected)=manifest.active_stamps.get(&track.id){Some(expected)!=catalog::stamp(&path).as_ref()}
                        else{track.encoded_sha256.is_empty()||file_hash(&path)?!=track.encoded_sha256};
                    if changed{self.archive_foreign(&path)?;}
                    if track.origin=="imported"{self.preserve_imported(track,track.removed)?;}
                    else if !track.converted&&self.source_path(track,manifest).is_ok(){/* 原曲仍在原位置，活动硬链接只改名/移除。 */}
                    else if !self.cache_path(track).is_some_and(|cache|cache.is_file()) {self.archive_foreign(&path)?;}
                }else{self.archive_foreign(&path)?;}
                let held=path.with_extension(format!("ee2x-disabled-{}-{}",std::process::id(),Utc::now().timestamp_micros()));
                moving.push((path,held));
            }
            fs::write(journal.join("journal.json"),serde_json::to_vec_pretty(&serde_json::json!({"moving":moving,"staged":stages})).map_err(error)?).map_err(error)?;
            let sources:Vec<_>=manifest.tracks.iter().filter(|track|track.origin!="imported"&&track.available).map(|track|(PathBuf::from(&track.source_path),track.source_stamp.clone())).collect();
            guard()?;if self.core_revision()!=Ok(core.to_string())||self.revision(manifest)?!=before.revision{return Err("声音配置或播放文件在保存期间变化，未覆盖".into());}
            for(path,stamp)in &sources{if catalog::stamp(path).as_ref()!=Some(stamp){return Err("音乐原文件在保存期间发生变化，请重新读取".into());}}
            for(path,held)in &moving{fs::rename(path,held).map_err(error)?;}
            for(target,stage)in stages.iter(){
                let id=target.file_stem().and_then(|name|name.to_str()).and_then(|name|name.strip_prefix("ee2x_")).ok_or("播放文件标识错误")?;
                let expected=manifest.active_stamps.get(id).cloned().ok_or("播放暂存状态缺失")?;
                if catalog::stamp(stage).as_ref()!=Some(&expected){return Err("播放暂存在保存期间变化，未覆盖".into());}
                fs::rename(stage,target).map_err(error)?;installed.push(target.clone());installed_stamps.insert(target.clone(),expected);
            }
            let mut files=vec![(self.manifest_path(),serde_json::to_vec_pretty(manifest).map_err(error)?)];if let Some(bytes)=settings{files.push((self.settings.clone(),bytes));}
            crate::hotkey_transaction::save(&self.root,&before.revision,files,||{
                guard()?;if self.core_revision()!=Ok(core.to_string()){return Err("声音配置在提交期间发生变化，未覆盖".into());}
                for(path,stamp)in &sources{if catalog::stamp(path).as_ref()!=Some(stamp){return Err("音乐原文件在提交期间变化，未覆盖".into());}}Ok(())
                .and_then(|_|{
                    for(path,held)in &moving{if catalog::stamp(held).as_ref()!=active_before.get(path){return Err("待移除的播放副本在提交期间变化，已中止并保留新内容".into());}}
                    for path in &remaining{if catalog::stamp(path).as_ref()!=active_before.get(path){return Err("播放副本在提交期间变化，已中止".into());}}
                    for(path,stamp)in &installed_stamps{if catalog::stamp(path).as_ref()!=Some(stamp){return Err("新播放副本在提交期间变化，已中止".into());}}
                    let expected:HashSet<_>=remaining.iter().cloned().chain(installed.iter().cloned()).collect();
                    if self.active_files()?.into_iter().collect::<HashSet<_>>()!=expected{return Err("播放目录在提交期间新增了文件，已中止".into());}Ok(())
                })
            })?;Ok(())
        })();
        if let Err(message)=result{
            for path in installed.iter().rev(){if path.exists(){if catalog::stamp(path).as_ref()!=installed_stamps.get(path){self.archive_foreign(path)?;}fs::remove_file(path).map_err(|error|format!("{message}；回滚播放副本失败：{error}"))?;}}
            for(path,held)in moving.iter().rev(){if held.exists(){fs::rename(held,path).map_err(|error|format!("{message}；恢复播放副本失败：{error}，恢复日志{}",journal.display()))?;}}
            fs::remove_dir_all(&journal).map_err(error)?;return Err(message);
        }
        for(original,held)in moving{if held.exists(){if catalog::stamp(&held).as_ref()!=active_before.get(&original){self.archive_foreign(&held)?;}fs::remove_file(held).map_err(error)?;}}
        fs::remove_dir_all(&journal).map_err(error)?;Ok(())
    }
    fn archive_foreign(&self,path:&Path)->AudioResult<()>{
        if path_is_link(path)?{return Err("播放副本被替换为链接，未移除".into());}
        let hash=file_hash(path)?;let target=self.root.join("trash").join(format!("unregistered-{hash}.mp3"));fs::create_dir_all(target.parent().unwrap()).map_err(error)?;
        if !target.exists(){copy_new(path,&target,true)?;}
        if file_hash(&target)?!=hash{return Err("回收文件或待移除副本在归档期间变化，保留原文件".into());}Ok(())
    }
    fn select(&self,request:SetEnabledRequest,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<Snapshot>{
        guard()?;let before=self.check(&request.revision)?;let core=self.core_revision()?;let mut manifest=self.manifest()?;
        let mut ids=request.ids;if let Some(id)=request.id{ids.push(id);}ids.sort();ids.dedup();if ids.is_empty()||ids.len()>20000{return Err("请选择需要加入或排除的音乐".into());}
        for id in &ids{
            let track=manifest.tracks.iter().find(|track|track.id==*id).ok_or("歌曲已变化，请重新读取")?;
            if request.enabled&&!track.available{return Err(format!("原文件不存在，无法加入：{}",track.title));}
        }
        for track in &mut manifest.tracks{if ids.contains(&track.id){track.enabled=request.enabled;if request.enabled{track.removed=false;}}}
        manifest.playlist_dirty=true;let keep=HashSet::new();let mut stages=vec![];
        self.commit_playlist(&before,&core,&manifest,None,&keep,&mut stages,false,guard)?;self.load()
    }
    fn import_one(&self,source:&Path,revision:&str,ffmpeg:&Path,ffprobe:&Path,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<(Snapshot,String)>{
        guard()?;self.check(revision)?;if !source.is_absolute()||!source.is_file(){return Err("请添加本机有效的音乐文件".into());}
        let id=file_hash(source)?;let mut manifest=self.manifest()?;
        if let Some(track)=manifest.tracks.iter().find(|track|track.id==id&&track.origin=="imported"){
            if file_hash(&self.owned_source(track)?)?!=track.encoded_sha256{return Err("音乐副本已被外部修改，请保留文件并重新添加".into());}
            let next=self.select(SetEnabledRequest{id:Some(id.clone()),ids:vec![],enabled:true,revision:revision.into()},guard)?;return Ok((next,id));
        }
        fs::create_dir_all(self.root.join("music-files")).map_err(error)?;
        let stage=self.root.join("music-files").join(format!(".import-{}-{}.part",std::process::id(),Utc::now().timestamp_nanos_opt().unwrap_or_default()));
        let result=(||->AudioResult<(Snapshot,String)>{
            let(info,converted)=encode_audio(source,&stage,ffmpeg,ffprobe,true,guard)?;guard()?;self.check(revision)?;
            if file_hash(source)?!=id{return Err("原音乐在导入期间变化，未添加".into());}
            let hash=file_hash(&stage)?;let cache=self.store_cache(&stage,&hash)?;
            let track=Track{id:id.clone(),title:source.file_stem().unwrap_or_default().to_string_lossy().to_string(),file_name:format!("ee2x_{id}.mp3"),duration:info.duration,
                bytes:fs::metadata(cache).map_err(error)?.len(),sample_rate:info.sample_rate,bit_rate:info.bit_rate,converted,imported_at:Utc::now().to_rfc3339(),encoded_sha256:hash,
                available:true,origin:"imported".into(),enabled:true,removed:false,source_path:String::new(),source_stamp:String::new(),encoded_source_stamp:String::new()};
            manifest.tracks.push(track);manifest.playlist_dirty=true;
            crate::hotkey_transaction::save(&self.root,revision,vec![(self.manifest_path(),serde_json::to_vec_pretty(&manifest).map_err(error)?)],||{guard()?;self.check(revision).map(|_|())})?;
            Ok((self.load()?,id.clone()))
        })();if stage.exists(){let _=fs::remove_file(stage);}result
    }
    fn delete(&self,request:DeleteRequest,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<Snapshot>{
        guard()?;let before=self.check(&request.revision)?;let core=self.core_revision()?;let mut manifest=self.manifest()?;
        let track=manifest.tracks.iter_mut().find(|track|track.id==request.id).ok_or("未找到这首音乐，请重新读取")?;
        if track.origin=="imported"&&track.available{self.preserve_imported(track,true)?;}
        track.removed=true;track.enabled=false;manifest.playlist_dirty=true;
        self.commit_playlist(&before,&core,&manifest,None,&HashSet::new(),&mut vec![],false,guard)?;self.load()
    }
    fn preview(&self,id:&str)->AudioResult<Vec<u8>>{
        let manifest=self.manifest()?;let track=manifest.tracks.iter().find(|track|track.id==id).ok_or("音乐不存在")?;
        let path=if track.origin=="imported"{self.owned_source(track)?}
            else if let Some(cache)=self.cache_path(track).filter(|path|path.is_file()&&track.encoded_source_stamp==track.source_stamp){cache}
            else{let source=self.source_path(track,&manifest)?;if !source.extension().is_some_and(|extension|extension.eq_ignore_ascii_case("mp3")){return Err("此格式请先加入并保存，转换后即可试听".into());}source};
        if fs::metadata(&path).map_err(error)?.len()>256*1024*1024{return Err("音乐较长，请在游戏播放器中试听".into());}
        if track.origin=="imported"&&file_hash(&path)?!=track.encoded_sha256{return Err("音乐文件已在外部修改，请重新读取".into());}fs::read(path).map_err(error)
    }
}

fn valid_id(id:&str)->bool{id.len()==64&&id.bytes().all(|byte|byte.is_ascii_hexdigit()&&!byte.is_ascii_uppercase())}
fn path_is_link(path:&Path)->AudioResult<bool>{
    let metadata=fs::symlink_metadata(path).map_err(error)?;if metadata.file_type().is_symlink(){return Ok(true);}
    #[cfg(windows)] {use std::os::windows::fs::MetadataExt;if metadata.file_attributes()&0x400!=0{return Ok(true);}}Ok(false)
}
fn checked_file(path:PathBuf)->AudioResult<PathBuf>{if path.exists()&&(path_is_link(&path)?||!path.is_file()){return Err("音乐文件被替换为链接或目录，未操作".into());}Ok(path)}
fn checked_directory(path:&Path)->AudioResult<()>{if !path.is_dir()||path_is_link(path)?{return Err("受管播放目录被替换为链接或文件，未操作".into());}Ok(())}
fn copy_new(source:&Path,target:&Path,link:bool)->AudioResult<()>{
    if target.exists(){return Err("目标音乐文件已存在，未覆盖".into());}
    if link&&fs::hard_link(source,target).is_ok(){return Ok(());}
    let mut created=false;
    let result=(||->std::io::Result<()>{let mut input=fs::File::open(source)?;let mut output=fs::OpenOptions::new().write(true).create_new(true).open(target)?;created=true;std::io::copy(&mut input,&mut output)?;output.sync_all()})();
    if let Err(error)=result{if created&&target.exists(){let _=fs::remove_file(target);}return Err(error.to_string());}Ok(())
}

struct AudioInfo {codec:String,sample_rate:u32,channels:u32,bit_rate:u64,duration:f64}
fn encode_audio(source:&Path,stage:&Path,ffmpeg:&Path,ffprobe:&Path,copy_compatible:bool,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<(AudioInfo,bool)>{
    let input=probe(ffprobe,source)?;let info=audio_info(&input)?;
    let compatible=info.codec=="mp3"&&input["format"]["format_name"].as_str()==Some("mp3")&&[1,2].contains(&info.channels)
        &&info.sample_rate<=48000&&info.sample_rate>=8000&&info.bit_rate<=320000;
    let mut command=hidden(ffmpeg);command.args(["-v","error","-nostdin","-xerror","-protocol_whitelist","file,pipe","-i"]).arg(source).args(["-map","0:a:0","-vn","-sn","-dn"]);
    if compatible{
        command.args(["-f","null","-"]);run_conversion(command,guard)?;
        if copy_compatible{copy_new(source,stage,false)?;}
        return Ok((info,false));
    }
    let rate=if info.sample_rate>=48000{48000}else if info.sample_rate==32000{32000}else{44100};
    command.args(["-threads","2","-filter_threads","1","-c:a","libmp3lame","-b:a","320k","-compression_level","0","-ar"]).arg(rate.to_string())
        .args(["-ac","2","-af","aresample=filter_size=64:phase_shift=10:dither_method=triangular_hp","-map_metadata","-1","-write_xing","1","-id3v2_version","3","-write_id3v1","0","-f","mp3","-y"]).arg(stage);
    run_conversion(command,guard)?;let encoded=audio_info(&probe(ffprobe,stage)?)?;
    if encoded.codec!="mp3"||encoded.channels>2||encoded.sample_rate>48000{return Err("转换结果不符合游戏音乐格式，未添加".into());}
    Ok((encoded,true))
}
fn number(value:&Value)->f64{value.as_f64().or_else(||value.as_str().and_then(|s|s.parse().ok())).unwrap_or(0.0)}
fn audio_info(data:&Value)->AudioResult<AudioInfo>{
    let stream=data["streams"].as_array().and_then(|streams|streams.iter().find(|stream|stream["codec_type"]=="audio")).ok_or("文件中没有可解码的音轨")?;
    let duration=number(&data["format"]["duration"]).max(number(&stream["duration"]));let sample_rate=number(&stream["sample_rate"])as u32;
    if !duration.is_finite()||duration<=0.0||sample_rate==0{return Err("音频时长或采样信息无效，未添加".into());}
    let bitrate=number(&stream["bit_rate"]);
    Ok(AudioInfo{codec:stream["codec_name"].as_str().unwrap_or("").into(),sample_rate,channels:number(&stream["channels"])as u32,bit_rate:if bitrate>0.0{bitrate as u64}else{number(&data["format"]["bit_rate"])as u64},duration})
}
fn hidden(binary:&Path)->Command{let mut command=Command::new(binary);command.stdin(Stdio::null());#[cfg(windows)]command.creation_flags(CREATE_NO_WINDOW);command}
fn probe(binary:&Path,path:&Path)->AudioResult<Value>{
    let output=hidden(binary).args(["-v","error","-protocol_whitelist","file,pipe","-show_streams","-show_format","-of","json"]).arg(path).output().map_err(error)?;
    if !output.status.success(){return Err("无法解码这个文件，请检查文件是否损坏、加密或使用了不支持的编码".into());}
    serde_json::from_slice(&output.stdout).map_err(error)
}
fn run_conversion(mut command:Command,guard:&mut dyn FnMut()->AudioResult<()>)->AudioResult<()> {
    let mut child=command.stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(error)?;
    let stderr=child.stderr.take().ok_or("无法读取转换结果")?;
    let reader=std::thread::spawn(move||{let mut bytes=vec![];let _=stderr.take(65536).read_to_end(&mut bytes);bytes});
    loop{
        if let Some(status)=child.try_wait().map_err(error)?{let bytes=reader.join().unwrap_or_default();if !status.success(){return Err(format!("音频处理失败：{}",String::from_utf8_lossy(&bytes).chars().take(500).collect::<String>()));}return Ok(());}
        if let Err(error)=guard(){let _=child.kill();let _=child.wait();let _=reader.join();return Err(error);}
        std::thread::sleep(Duration::from_millis(200));
    }
}
fn store<R:Runtime>(app:&AppHandle<R>)->AudioResult<Store>{
    let config=load_config(app).map_err(error)?;let game=PathBuf::from(&config.game_dir);
    if !game.is_absolute()||!validate_game_dir(&config.game_dir).valid{return Err("请先选择有效的游戏目录，再设置声音".into());}
    let expansion=!Path::new(&config.game_exe).file_name().is_some_and(|name|name.to_string_lossy().eq_ignore_ascii_case("EE2.exe"));
    let settings=PathBuf::from(std::env::var_os("APPDATA").ok_or("未找到游戏个人资料目录")?).join("Sierra").join(if expansion{"Empire Earth II The Art of Supremacy"}else{"Empire Earth II"}).join("settings/settings.cfg");
    let root=app_data_dir(app).map_err(error)?.join("game-audio").join(&digest(normalized(&game).as_bytes())[..24]);
    Ok(Store{root,game,settings})
}
fn guard(store:&Store)->AudioResult<()>{if resource_budget::game_running_in(&store.game).map_err(error)?{return Err("请先退出游戏，再修改声音或音乐列表".into());}Ok(())}
fn decorate<R:Runtime>(app:&AppHandle<R>,store:&Store,mut snapshot:Snapshot)->AudioResult<Snapshot>{snapshot.game_running=resource_budget::game_running_in(&store.game).map_err(error)?;snapshot.tools_ready=game_media::find_tool(app,"ffmpeg.exe").is_some()&&game_media::find_tool(app,"ffprobe.exe").is_some();Ok(snapshot)}
#[tauri::command]
pub(crate) async fn load_game_audio_settings(app:AppHandle)->AudioResult<Snapshot>{let _lock=AUDIO_LOCK.lock().await;tauri::async_runtime::spawn_blocking(move||{let store=store(&app)?;decorate(&app,&store,store.load()?)}).await.map_err(error)?}
#[tauri::command]
pub(crate) async fn save_game_audio_settings(app:AppHandle,request:SaveRequest)->AudioResult<Snapshot>{
    let _lock=AUDIO_LOCK.lock().await;let store=store(&app)?;guard(&store)?;store.check(&request.revision)?;
    let tools=if store.needs_tools()?{
        let _=app.emit("game-audio-progress",Progress{stage:"prepare".into(),percent:0,message:"正在准备歌单音频验证工具…".into(),file_name:None});
        Some(game_media::ensure_audio_tools(&app).await.map_err(error)?)
    }else{None};
    tauri::async_runtime::spawn_blocking(move||{
        let mut progress=|index:usize,total:usize,title:&str|{let _=app.emit("game-audio-progress",Progress{stage:"playlist".into(),percent:(index.saturating_sub(1)*100/total.max(1))as u8,message:format!("正在应用歌单 {index}/{total}：{title}"),file_name:Some(title.into())});};
        let snapshot=store.save_with_tools(request,tools.as_ref().map(|tools|tools.0.as_path()),tools.as_ref().map(|tools|tools.1.as_path()),&mut progress,&mut||guard(&store))?;
        let _=app.emit("game-audio-progress",Progress{stage:"done".into(),percent:100,message:"声音与自选歌单已保存，重启游戏后生效".into(),file_name:None});
        decorate(&app,&store,snapshot)
    }).await.map_err(error)?
}
#[tauri::command]
pub(crate) async fn import_game_music(app:AppHandle,request:ImportRequest)->AudioResult<ImportResult>{
    let _lock=AUDIO_LOCK.lock().await;
    let store=store(&app)?;guard(&store)?;store.check(&request.revision)?;
    if request.paths.is_empty()||request.paths.len()>200{return Err("请一次添加1至200个音乐文件".into());}
    let _=app.emit("game-audio-progress",Progress{stage:"prepare".into(),percent:0,message:"正在准备音频处理工具…".into(),file_name:None});
    let (ffmpeg,ffprobe)=game_media::ensure_audio_tools(&app).await.map_err(error)?;
    tauri::async_runtime::spawn_blocking(move||{
        let mut snapshot=store.load()?;let mut imported=vec![];let mut errors=vec![];let total=request.paths.len();
        if snapshot.revision!=request.revision{return Err("配置在准备工具期间已变化，请重新读取".into());}
        for(index,path)in request.paths.iter().enumerate(){
            let source=PathBuf::from(path);let name=source.file_name().unwrap_or_default().to_string_lossy().to_string();
            let _=app.emit("game-audio-progress",Progress{stage:"convert".into(),percent:(index*100/total)as u8,message:format!("正在处理 {}/{}：{}",index+1,total,name),file_name:Some(name.clone())});
            match store.import_one(&source,&snapshot.revision,&ffmpeg,&ffprobe,&mut||guard(&store)){
                Ok((next,id))=>{snapshot=next;imported.push(id);},Err(message)=>errors.push(ImportError{name,message})
            }
        }
        let _=app.emit("game-audio-progress",Progress{stage:"done".into(),percent:100,message:format!("已添加{}首音乐",imported.len()),file_name:None});
        Ok(ImportResult{snapshot:decorate(&app,&store,store.load()?)?,imported,errors})
    }).await.map_err(error)?
}
#[tauri::command]
pub(crate) async fn delete_game_music(app:AppHandle,request:DeleteRequest)->AudioResult<Snapshot>{let _lock=AUDIO_LOCK.lock().await;tauri::async_runtime::spawn_blocking(move||{let store=store(&app)?;let snapshot=store.delete(request,&mut||guard(&store))?;decorate(&app,&store,snapshot)}).await.map_err(error)?}
#[tauri::command]
pub(crate) async fn set_game_music_enabled(app:AppHandle,request:SetEnabledRequest)->AudioResult<Snapshot>{let _lock=AUDIO_LOCK.lock().await;tauri::async_runtime::spawn_blocking(move||{let store=store(&app)?;let snapshot=store.select(request,&mut||guard(&store))?;decorate(&app,&store,snapshot)}).await.map_err(error)?}
#[tauri::command]
pub(crate) async fn read_game_music(app:AppHandle,id:String)->AudioResult<tauri::ipc::Response>{let _lock=AUDIO_LOCK.lock().await;tauri::async_runtime::spawn_blocking(move||{let store=store(&app)?;Ok(tauri::ipc::Response::new(store.preview(&id)?))}).await.map_err(error)?}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(name:&str)->Store{
        let base=std::env::temp_dir().join(format!("ee2x-audio-test-{}-{name}",std::process::id()));assert!(!base.exists());
        let game=base.join("game");fs::create_dir_all(game.join("settings")).unwrap();
        fs::write(game.join("settings/settings.cfg"),b"AudioSettings default_AudioSettings { musicVolume = 0.8 soundVolume = 0.5 musicOn = 1 ambientOn = 1 }\n").unwrap();
        let settings=base.join("profile/settings.cfg");fs::create_dir_all(settings.parent().unwrap()).unwrap();
        fs::write(&settings,b"// untouched\r\nAudioSettings default_AudioSettings {\r\n musicVolume = 0.7\r\n soundVolume = 0.4\r\n UserMusicDirectory = \"UserMusic/\"\r\n}\r\nVideoSettings other { mode = 42 }\r\n").unwrap();
        Store{root:base.join("app"),game,settings}
    }
    fn add_owned(store:&Store)->Track{
        let bytes=b"fixture-owned-copy";let id=digest(bytes);let path=store.library().join(format!("ee2x_{id}.mp3"));fs::create_dir_all(path.parent().unwrap()).unwrap();fs::write(&path,bytes).unwrap();
        let track=Track{id:id.clone(),title:"fixture".into(),file_name:format!("ee2x_{id}.mp3"),duration:1.0,bytes:bytes.len()as u64,sample_rate:44100,bit_rate:320000,converted:true,imported_at:"test".into(),encoded_sha256:digest(bytes),available:true,origin:"imported".into(),enabled:true,removed:false,source_path:String::new(),source_stamp:String::new(),encoded_source_stamp:String::new()};
        let mut manifest=store.manifest().unwrap();manifest.tracks.push(track.clone());fs::create_dir_all(&store.root).unwrap();fs::write(store.manifest_path(),serde_json::to_vec(&manifest).unwrap()).unwrap();track
    }
    fn cleanup(store:&Store){fs::remove_dir_all(store.root.parent().unwrap()).unwrap();}
    fn music_file(store:&Store,relative:&str,bytes:&[u8])->PathBuf{let path=store.game.join(relative);fs::create_dir_all(path.parent().unwrap()).unwrap();fs::write(&path,bytes).unwrap();path}
    fn choose(store:&Store,ids:Vec<String>,enabled:bool)->Snapshot{
        store.select(SetEnabledRequest{id:None,ids,enabled,revision:store.load().unwrap().revision},&mut||Ok(())).unwrap()
    }
    // 文件同步契约使用已验证缓存标记；真实解码/转码另由FFmpeg夹具集成测试覆盖。
    fn prime_candidates(store:&Store){
        let mut manifest=store.manifest().unwrap();
        for track in &mut manifest.tracks{if track.origin!="imported"{track.encoded_sha256=file_hash(Path::new(&track.source_path)).unwrap();track.encoded_source_stamp=track.source_stamp.clone();track.duration=1.0;track.sample_rate=44100;track.bit_rate=320000;}}
        fs::create_dir_all(&store.root).unwrap();fs::write(store.manifest_path(),serde_json::to_vec(&manifest).unwrap()).unwrap();
    }
    fn apply_playlist(store:&Store)->Snapshot{
        let before=store.load().unwrap();let mut values=before.values;
        if before.enabled_count>0{values.user_music_enabled=true;values.user_music_on_startup=true;}
        store.save(SaveRequest{values,revision:before.revision},&mut||Ok(())).unwrap()
    }
    #[test]fn scans_original_user_and_configured_music_without_probing_or_duplicates(){
        let store=fixture("catalog");music_file(&store,"music/Ambient/original.mp3",b"game-original");music_file(&store,"UserMusic/user song.wav",b"existing-user");
        music_file(&store,"UserMusic/EE2XLauncher_other/not-a-second-entry.mp3",b"managed");music_file(&store,"UserMusic/.trash/recycled.mp3",b"recycled");
        let extra=store.root.parent().unwrap().join("external");fs::create_dir_all(&extra).unwrap();fs::write(extra.join("external.flac"),b"existing-external").unwrap();
        let bytes=fs::read(&store.settings).unwrap();let values=config::read_values(&bytes,&store.defaults().unwrap()).unwrap();
        let token=format!("\"{}/\"",extra.to_string_lossy().replace('\\',"/"));fs::write(&store.settings,config::patch(&bytes,&values,&values,Some(token.as_bytes())).unwrap()).unwrap();
        let loaded=store.load().unwrap();assert_eq!(loaded.tracks.len(),3);assert_eq!(loaded.tracks.iter().filter(|track|track.origin=="game").count(),1);
        assert_eq!(loaded.tracks.iter().filter(|track|track.origin=="existing").count(),2);assert_eq!(loaded.enabled_count,0);assert!(!loaded.playlist_pending);
        assert!(loaded.tracks.iter().all(|track|!track.enabled&&!track.removed&&track.duration==0.0&&track.bit_rate==0&&track.sample_rate==0));cleanup(&store);
    }
    #[test]fn selections_removal_restore_and_reload_control_only_active_playlist(){
        let store=fixture("selection");let a=music_file(&store,"music/a.mp3",b"preserved original a");let b=music_file(&store,"music/b.mp3",b"preserved original b");
        let hashes=[file_hash(&a).unwrap(),file_hash(&b).unwrap()];let loaded=store.load().unwrap();let ids:Vec<_>=loaded.tracks.iter().map(|track|track.id.clone()).collect();
        let chosen=choose(&store,ids.clone(),true);assert_eq!(chosen.enabled_count,2);assert!(chosen.playlist_pending);assert_eq!(store.active_files().unwrap().len(),0);
        prime_candidates(&store);let saved=apply_playlist(&store);assert!(saved.using_managed_directory);assert!(!saved.playlist_pending);assert_eq!(store.active_files().unwrap().len(),2);
        fs::write(store.track_path(&saved.tracks[0]).unwrap(),b"third-party changed the active copy").unwrap();
        assert_eq!(file_hash(&a).unwrap(),hashes[0]);assert_eq!(file_hash(&b).unwrap(),hashes[1]);
        let excluded=choose(&store,vec![ids[0].clone()],false);assert_eq!(excluded.enabled_count,1);assert!(excluded.playlist_pending);assert_eq!(store.active_files().unwrap().len(),1);
        let saved=apply_playlist(&store);assert!(!saved.playlist_pending);assert_eq!(store.active_files().unwrap().len(),1);
        let removed=store.delete(DeleteRequest{id:ids[1].clone(),revision:saved.revision},&mut||Ok(())).unwrap();assert_eq!(removed.removed_count,1);assert_eq!(removed.enabled_count,0);
        assert!(!removed.values.user_music_enabled);assert_eq!(store.active_files().unwrap().len(),0);let empty=apply_playlist(&store);assert!(!empty.values.user_music_enabled);assert!(!empty.playlist_pending);
        let restored=choose(&store,vec![ids[1].clone()],true);assert_eq!(restored.removed_count,0);assert_eq!(restored.enabled_count,1);assert!(restored.playlist_pending);
        let final_state=apply_playlist(&store);assert_eq!(store.active_files().unwrap().len(),1);let reloaded=store.load().unwrap();assert_eq!(reloaded.revision,final_state.revision);
        assert_eq!(reloaded.enabled_count,1);assert!(!reloaded.playlist_pending);assert_eq!(file_hash(&a).unwrap(),hashes[0]);assert_eq!(file_hash(&b).unwrap(),hashes[1]);
        let bytes=fs::read(&store.settings).unwrap();assert!(bytes.windows(b"musicVolume = 0.7".len()).any(|part|part==b"musicVolume = 0.7"));assert!(bytes.windows(b"soundVolume = 0.4".len()).any(|part|part==b"soundVolume = 0.4"));cleanup(&store);
    }
    #[test]fn migrates_v1_imports_as_enabled_without_losing_their_audio(){
        let store=fixture("v1");let track=add_owned(&store);let mut raw:Value=serde_json::from_slice(&fs::read(store.manifest_path()).unwrap()).unwrap();raw["version"]=Value::from(1);
        for item in raw["tracks"].as_array_mut().unwrap(){for key in ["origin","enabled","removed","sourcePath","sourceStamp","encodedSourceStamp"]{item.as_object_mut().unwrap().remove(key);}}
        fs::write(store.manifest_path(),serde_json::to_vec(&raw).unwrap()).unwrap();let loaded=store.load().unwrap();assert_eq!(loaded.enabled_count,1);assert_eq!(loaded.tracks[0].origin,"imported");assert!(!loaded.tracks[0].removed);
        let applied=apply_playlist(&store);assert!(applied.using_managed_directory);assert!(!applied.playlist_pending);assert_eq!(file_hash(&store.track_path(&track).unwrap()).unwrap(),track.encoded_sha256);
        assert_eq!(store.manifest().unwrap().version,2);assert!(store.cache_path(&track).unwrap().is_file());cleanup(&store);
    }
    #[test]fn unrelated_voice_save_keeps_unmanaged_external_music_until_explicit_exclusion(){
        let store=fixture("unmanaged");let original=music_file(&store,"UserMusic/old-personal.mp3",b"keep personal original");let source_hash=file_hash(&original).unwrap();
        let bytes=fs::read(&store.settings).unwrap();let before=config::read_values(&bytes,&store.defaults().unwrap()).unwrap();let mut next=before.clone();next.user_music_enabled=true;next.user_music_on_startup=true;
        fs::write(&store.settings,config::patch(&bytes,&before,&next,None).unwrap()).unwrap();let loaded=store.load().unwrap();assert_eq!(loaded.enabled_count,0);assert!(loaded.values.user_music_enabled);assert!(!loaded.playlist_pending);
        let directory_before=config::directory(&fs::read(&store.settings).unwrap(),&[]).unwrap();let mut values=loaded.values;values.voice_chat_gain=0.1;
        let saved=store.save(SaveRequest{values,revision:loaded.revision},&mut||Ok(())).unwrap();assert!(saved.values.user_music_enabled);assert!(saved.values.user_music_on_startup);assert!(!saved.playlist_pending);
        assert_eq!(config::directory(&fs::read(&store.settings).unwrap(),&[]).unwrap(),directory_before);let ids=saved.tracks.iter().map(|track|track.id.clone()).collect();
        let excluded=choose(&store,ids,false);assert!(excluded.playlist_pending);assert!(!excluded.values.user_music_enabled);let applied=apply_playlist(&store);assert!(!applied.values.user_music_enabled);assert!(!applied.playlist_pending);
        assert_eq!(file_hash(original.as_path()).unwrap(),source_hash);cleanup(&store);
    }
    #[test]fn unexpected_active_file_is_recoverably_removed_on_playlist_save(){
        let store=fixture("foreign");music_file(&store,"music/a.mp3",b"original");let id=store.load().unwrap().tracks[0].id.clone();choose(&store,vec![id],true);prime_candidates(&store);apply_playlist(&store);
        let foreign=store.library().join("outside-entry.mp3");fs::write(&foreign,b"manual copied data").unwrap();assert!(store.load().unwrap().playlist_pending);
        let saved=apply_playlist(&store);assert!(!saved.playlist_pending);assert_eq!(store.active_files().unwrap().len(),1);assert!(!foreign.exists());
        let archived:Vec<_>=fs::read_dir(store.root.join("trash")).unwrap().map(|entry|entry.unwrap().path()).collect();assert_eq!(archived.len(),1);assert_eq!(fs::read(&archived[0]).unwrap(),b"manual copied data");cleanup(&store);
    }
    #[test]fn store_settings_roundtrip_revision_and_unknown_content(){
        let store=fixture("save");let before=store.load().unwrap();let mut values=before.values.clone();values.voice_chat_volume=0.12;
        values.music_volume=0.01;values.sound_volume=0.02;
        let saved=store.save(SaveRequest{values,revision:before.revision.clone()},&mut||Ok(())).unwrap();assert_eq!(saved.values.voice_chat_volume,0.12);
        assert_eq!(saved.values.music_volume,before.values.music_volume);assert_eq!(saved.values.sound_volume,before.values.sound_volume);
        assert!(fs::read(&store.settings).unwrap().ends_with(b"VideoSettings other { mode = 42 }\r\n"));
        assert!(store.save(SaveRequest{values:saved.values,revision:before.revision},&mut||Ok(())).is_err());cleanup(&store);
    }
    #[test]fn last_track_delete_archives_copy_and_restores_prior_directory(){
        let store=fixture("delete");let track=add_owned(&store);let original=store.game.join("original-song.wav");fs::write(&original,b"user original").unwrap();
        let before=store.load().unwrap();let mut values=before.values;values.user_music_enabled=true;values.user_music_on_startup=true;
        let saved=store.save(SaveRequest{values,revision:before.revision},&mut||Ok(())).unwrap();assert!(saved.using_managed_directory);
        let deleted=store.delete(DeleteRequest{id:track.id.clone(),revision:saved.revision},&mut||Ok(())).unwrap();
        assert!(deleted.tracks.iter().all(|track|track.removed&&!track.enabled));assert!(!deleted.values.user_music_enabled);assert!(deleted.playlist_pending);
        let applied=store.save(SaveRequest{values:deleted.values,revision:deleted.revision},&mut||Ok(())).unwrap();assert!(!applied.using_managed_directory);assert!(!applied.playlist_pending);
        assert!(!store.track_path(&track).unwrap().exists());assert_eq!(fs::read(original).unwrap(),b"user original");
        let trash:Vec<_>=fs::read_dir(store.root.join("trash")).unwrap().collect();assert_eq!(trash.len(),1);
        assert_eq!(file_hash(&trash[0].as_ref().unwrap().path()).unwrap(),track.encoded_sha256);cleanup(&store);
    }
    #[test]fn failed_delete_restores_file_and_manifest(){
        let store=fixture("delete-rollback");let track=add_owned(&store);let before=store.load().unwrap();let manifest=fs::read(store.manifest_path()).unwrap();let mut checks=0;
        let result=store.delete(DeleteRequest{id:track.id.clone(),revision:before.revision},&mut||{checks+=1;if checks>=4{Err("fixture game started".into())}else{Ok(())}});
        assert!(result.is_err());assert_eq!(file_hash(&store.track_path(&track).unwrap()).unwrap(),track.encoded_sha256);assert_eq!(fs::read(store.manifest_path()).unwrap(),manifest);cleanup(&store);
    }
    #[test]fn concurrent_active_writes_before_move_or_during_commit_are_preserved(){
        for moment in [3,4]{
            let store=fixture(&format!("active-race-{moment}"));let track=add_owned(&store);let before=store.load().unwrap();let manifest=fs::read(store.manifest_path()).unwrap();let path=store.track_path(&track).unwrap();let mut calls=0;
            let external=b"external writer produced a newer and longer active copy";
            let result=store.delete(DeleteRequest{id:track.id.clone(),revision:before.revision},&mut||{
                calls+=1;if calls==moment{
                    let target=if moment==3{path.clone()}else{fs::read_dir(store.library()).unwrap().map(|entry|entry.unwrap().path()).find(|path|path.extension().is_some_and(|extension|extension.to_string_lossy().starts_with("ee2x-disabled-"))).unwrap()};
                    fs::write(target,external).unwrap();
                }Ok(())
            });
            assert!(result.is_err());assert_eq!(fs::read(&path).unwrap(),external);assert_eq!(fs::read(store.manifest_path()).unwrap(),manifest);assert!(!store.root.join("playlist-transaction").exists());cleanup(&store);
        }
    }
    #[test]fn external_music_change_and_path_escape_are_rejected(){
        let store=fixture("external");let track=add_owned(&store);let before=store.load().unwrap();let path=store.track_path(&track).unwrap();fs::write(&path,b"changed externally").unwrap();
        assert!(store.delete(DeleteRequest{id:track.id,revision:before.revision},&mut||Ok(())).is_err());
        let current=store.load().unwrap();assert!(store.delete(DeleteRequest{id:"../../source.mp3".into(),revision:current.revision},&mut||Ok(())).is_err());assert_eq!(fs::read(path).unwrap(),b"changed externally");cleanup(&store);
    }
    #[test]fn save_guard_blocks_changes_if_game_starts_during_staging(){
        let store=fixture("guard");let bytes=fs::read(&store.settings).unwrap();let before=store.load().unwrap();let mut values=before.values;values.music_on=false;let mut checks=0;
        assert!(store.save(SaveRequest{values,revision:before.revision},&mut||{checks+=1;if checks>=2{Err("fixture game running".into())}else{Ok(())}}).is_err());
        assert_eq!(fs::read(&store.settings).unwrap(),bytes);cleanup(&store);
    }
    #[test]
    #[ignore="仅在显式EE2X_AUDIO_REAL_SCAN=1时只读索引实际游戏音乐并写验收报告，不写用户manifest或游戏配置"]
    fn read_only_actual_music_inventory(){
        assert_eq!(std::env::var("EE2X_AUDIO_REAL_SCAN").unwrap(),"1");
        let game=PathBuf::from(std::env::var_os("EE2X_AUDIO_QA_GAME_DIR").unwrap());assert!(game.is_absolute()&&game.join("music").is_dir());
        let report=PathBuf::from(std::env::var_os("EE2X_AUDIO_SCAN_REPORT").unwrap());assert!(report.parent().unwrap().is_dir());
        let profile=PathBuf::from(std::env::var_os("APPDATA").unwrap()).join("Sierra/Empire Earth II The Art of Supremacy/settings/settings.cfg");
        let settings_before=read_optional(&profile).unwrap();let defaults=read_optional(&game.join("settings/settings.cfg")).unwrap();
        let extra=config::directory(&settings_before,&defaults).unwrap().and_then(|raw|catalog::directory_path(&raw,&game)).into_iter().collect::<Vec<_>>();
        let initial=catalog::scan(&game,&extra);let hashes:Vec<_>=initial.iter().map(|candidate|(candidate.path.clone(),file_hash(&candidate.path).unwrap())).collect();
        let started=std::time::Instant::now();let actual=catalog::scan(&game,&extra);let elapsed=started.elapsed().as_secs_f64()*1000.0;
        for(path,hash)in &hashes{assert_eq!(&file_hash(path).unwrap(),hash);}assert_eq!(read_optional(&profile).unwrap(),settings_before);
        let mut counts=BTreeMap::new();for candidate in &actual{*counts.entry(candidate.origin.clone()).or_insert(0usize)+=1;}
        fs::write(&report,serde_json::to_vec_pretty(&serde_json::json!({"game":game,"total":actual.len(),"counts":counts,"sampleTitles":actual.iter().take(12).map(|candidate|&candidate.title).collect::<Vec<_>>(),
            "scannerMillisecondsAfterHashPreRead":elapsed,"scannerUsesMetadataOnly":true,"sourceFilesSha256Verified":hashes.len(),"settingsSha256":digest(&settings_before),"settingsUnchanged":true,
            "manifestWritten":false,"scope":"当前纯Rust候选扫描器实扫；计时前已为保护验证读取原曲SHA，不能作为冷盘启动时间"})).unwrap()).unwrap();
        println!("实际音乐只读扫描：{}首，来源{:?}，元数据索引{elapsed:.2}ms，{}份源音频SHA256前后一致，settings原字节不变",actual.len(),counts,hashes.len());
    }
    #[test]
    #[cfg(windows)]
    #[ignore="需显式EE2X_AUDIO_CROSS_GAME_ROOT与EE2X_AUDIO_FIXTURES，在C资料/G独立临时游戏树验证真实跨盘同步"]
    fn real_cross_volume_playlist_selection_import_remove_and_restore(){
        let fixtures=PathBuf::from(std::env::var_os("EE2X_AUDIO_FIXTURES").unwrap());
        let game_parent=PathBuf::from(std::env::var_os("EE2X_AUDIO_CROSS_GAME_ROOT").unwrap());assert!(game_parent.is_absolute()&&game_parent.is_dir());
        let game_name=format!(".ee2x-owned-audio-test-{}",std::process::id());let game=game_parent.join(&game_name);assert!(!game.exists());
        let mut store=fixture("cross-volume");let defaults=fs::read(store.game.join("settings/settings.cfg")).unwrap();store.game=game.clone();
        assert_ne!(store.root.to_string_lossy().chars().next().unwrap().to_ascii_lowercase(),game.to_string_lossy().chars().next().unwrap().to_ascii_lowercase(),"必须使用不同盘符");
        fs::create_dir_all(game.join("settings")).unwrap();fs::write(game.join("settings/settings.cfg"),defaults).unwrap();
        let original=game.join("music/original.mp3");fs::create_dir_all(original.parent().unwrap()).unwrap();fs::copy(fixtures.join("compatible-320k-48k.mp3"),&original).unwrap();
        let original_hash=file_hash(&original).unwrap();let before=store.load().unwrap();let original_values=before.values.clone();let source_id=before.tracks[0].id.clone();choose(&store,vec![source_id.clone()],true);
        let ffmpeg=Path::new("C:/ProgramData/chocolatey/bin/ffmpeg.exe");let ffprobe=Path::new("C:/ProgramData/chocolatey/bin/ffprobe.exe");
        let current=store.load().unwrap();let mut values=current.values;values.user_music_enabled=true;values.user_music_on_startup=true;
        let saved=store.save_with_tools(SaveRequest{values,revision:current.revision},Some(ffmpeg),Some(ffprobe),&mut|_,_,_|{},&mut||Ok(())).unwrap();
        assert_eq!(store.active_files().unwrap().len(),1);assert!(!saved.playlist_pending);
        let import_source=fixtures.join("AAC 有损样本.m4a");let source_hash=file_hash(&import_source).unwrap();
        let(imported,id)=store.import_one(&import_source,&saved.revision,ffmpeg,ffprobe,&mut||Ok(())).unwrap();
        assert_eq!(imported.enabled_count,2);let saved=apply_playlist(&store);assert_eq!(store.active_files().unwrap().len(),2);assert!(!saved.playlist_pending);
        let excluded=choose(&store,vec![source_id,id.clone()],false);assert_eq!(excluded.enabled_count,0);assert_eq!(store.active_files().unwrap().len(),0);
        let empty=apply_playlist(&store);assert!(!empty.values.user_music_enabled);
        let restored=choose(&store,vec![id.clone()],true);assert_eq!(restored.enabled_count,1);let saved=apply_playlist(&store);assert_eq!(store.active_files().unwrap().len(),1);
        let removed=store.delete(DeleteRequest{id,revision:saved.revision},&mut||Ok(())).unwrap();assert_eq!(removed.removed_count,1);assert_eq!(store.active_files().unwrap().len(),0);
        let final_state=apply_playlist(&store);assert!(!final_state.playlist_pending);assert_eq!(final_state.values.music_volume,original_values.music_volume);assert_eq!(final_state.values.sound_volume,original_values.sound_volume);
        assert_eq!(file_hash(&original).unwrap(),original_hash);assert_eq!(file_hash(&import_source).unwrap(),source_hash);
        println!("C资料/G游戏真实跨盘通过：活动文件1→2→0→1→0；原配与导入源SHA256保持；游戏两音量未变");
        assert_eq!(game.parent(),Some(game_parent.as_path()));assert_eq!(game.file_name().unwrap(),std::ffi::OsStr::new(&game_name));cleanup(&store);fs::remove_dir_all(game).unwrap();
    }
    #[test]
    #[ignore="需显式EE2X_AUDIO_FIXTURES，真实运行FFmpeg/ffprobe，数据仅写临时游戏目录"]
    fn real_audio_fixtures_import_delete_and_quality(){
        let fixtures=PathBuf::from(std::env::var_os("EE2X_AUDIO_FIXTURES").unwrap());let store=fixture("transcode");
        let ffmpeg=PathBuf::from("C:/ProgramData/chocolatey/bin/ffmpeg.exe");let ffprobe=PathBuf::from("C:/ProgramData/chocolatey/bin/ffprobe.exe");
        assert!(ffmpeg.is_file()&&ffprobe.is_file());let mut count=0;let mut preserved=0;
        for entry in fs::read_dir(&fixtures).unwrap(){
            let source=entry.unwrap().path();if !["wav","flac","ogg","m4a","mp3","mp4"].contains(&source.extension().unwrap_or_default().to_str().unwrap_or("")){continue;}
            let original_hash=file_hash(&source).unwrap();let before=store.load().unwrap();let result=store.import_one(&source,&before.revision,&ffmpeg,&ffprobe,&mut||Ok(()));
            if source.file_name().unwrap().to_string_lossy().starts_with("损坏") {assert!(result.is_err());assert_eq!(store.load().unwrap().tracks.len(),count);continue;}
            let(saved,id)=result.unwrap();let track=saved.tracks.iter().find(|track|track.id==id).unwrap();let actual=audio_info(&probe(&ffprobe,&store.owned_source(track).unwrap()).unwrap()).unwrap();
            assert_eq!(actual.codec,"mp3");assert!(actual.sample_rate<=48000);assert!(actual.channels<=2);
            if source.extension().unwrap()=="mp3"{assert!(!track.converted);assert_eq!(file_hash(&store.owned_source(track).unwrap()).unwrap(),original_hash);preserved+=1;}
            else{assert!(track.converted);assert_eq!(actual.bit_rate,320000);assert_eq!(actual.channels,2);}
            assert_eq!(file_hash(&source).unwrap(),original_hash);count+=1;
            let again=store.import_one(&source,&saved.revision,&ffmpeg,&ffprobe,&mut||Ok(())).unwrap();assert_eq!(again.0.tracks.len(),count);
        }
        assert_eq!(count,8);assert_eq!(preserved,2);
        assert!(!fs::read_dir(store.root.join("music-files")).unwrap().any(|entry|entry.unwrap().path().extension().is_some_and(|ext|ext=="part")));
        let before=store.load().unwrap();let mut values=before.values.clone();values.user_music_enabled=true;values.user_music_on_startup=true;
        let mut saved=store.save(SaveRequest{values,revision:before.revision},&mut||Ok(())).unwrap();assert!(saved.using_managed_directory);
        for track in saved.tracks.clone(){saved=store.delete(DeleteRequest{id:track.id,revision:saved.revision},&mut||Ok(())).unwrap();}
        assert!(!saved.values.user_music_enabled);assert_eq!(saved.removed_count,8);assert!(saved.tracks.iter().all(|track|track.removed));assert_eq!(store.active_files().unwrap().len(),0);assert_eq!(fs::read_dir(store.root.join("trash")).unwrap().count(),8);cleanup(&store);
    }
    #[cfg(windows)]
    #[test]
    #[ignore="仅在原游戏settings.cfg已独立备份且EE2X_AUDIO_REAL_QA=apply时，写入可恢复的临时单机听音配置"]
    fn configure_real_game_audio_qa(){
        assert_eq!(std::env::var("EE2X_AUDIO_REAL_QA").unwrap(),"apply");
        let game=PathBuf::from(std::env::var_os("EE2X_AUDIO_QA_GAME_DIR").unwrap());assert!(game.join("zips_ee2x/EE2X_db.zip").is_file());
        let report=PathBuf::from(std::env::var_os("EE2X_AUDIO_QA_REPORT").unwrap());assert!(!report.exists());assert!(report.parent().unwrap().is_dir());
        let appdata=PathBuf::from(std::env::var_os("APPDATA").unwrap());
        let root=appdata.join("com.ee2x.yuanhanglauncher/game-audio-qa");assert!(!root.join("music-library.json").exists());
        let store=Store{root,game,settings:appdata.join("Sierra/Empire Earth II The Art of Supremacy/settings/settings.cfg")};
        let source=PathBuf::from(std::env::var_os("EE2X_AUDIO_QA_SOURCE").unwrap());
        let before=store.load().unwrap();
        let(next,id)=store.import_one(&source,&before.revision,Path::new("C:/ProgramData/chocolatey/bin/ffmpeg.exe"),Path::new("C:/ProgramData/chocolatey/bin/ffprobe.exe"),&mut||guard(&store)).unwrap();
        let mut values=next.values;values.music_on=true;values.user_music_enabled=true;values.user_music_on_startup=true;
        let saved=store.save(SaveRequest{values,revision:next.revision},&mut||guard(&store)).unwrap();assert!(saved.using_managed_directory);
        let track=saved.tracks.iter().find(|track|track.id==id).unwrap();
        fs::write(&report,serde_json::to_vec_pretty(&serde_json::json!({"root":store.root,"settingsPath":store.settings,"libraryPath":store.library(),"trackPath":store.track_path(track).unwrap(),"trackId":id,"settingsAppliedSha256":file_hash(&store.settings).unwrap(),"manifestAppliedSha256":file_hash(&store.manifest_path()).unwrap(),"encodedSha256":track.encoded_sha256,"duration":track.duration,"bitRate":track.bit_rate,"sampleRate":track.sample_rate,"sourcePath":source,"sourceSha256":file_hash(&source).unwrap()})).unwrap()).unwrap();
        println!("实际单机测试音乐配置已保存：{}",report.display());
    }
}
