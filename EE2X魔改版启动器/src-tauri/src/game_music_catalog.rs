//! 现有音乐候选索引：只读目录和文件元数据，不逐首哈希或启动解码器。
use super::{digest, normalized};
use std::{collections::HashSet, fs, path::{Component, Path, PathBuf}, time::UNIX_EPOCH};

pub(super) struct Candidate {
    pub id:String, pub path:PathBuf, pub title:String, pub file_name:String,
    pub origin:String, pub bytes:u64, pub stamp:String,
}

pub(super) fn identity(path:&Path)->String {
    digest(path.to_string_lossy().trim_start_matches("\\\\?\\").replace('\\',"/").to_lowercase().as_bytes())
}
pub(super) fn stamp(path:&Path)->Option<String> {
    let metadata=fs::metadata(path).ok()?;
    Some(format!("{}:{}",metadata.len(),metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos()))
}
fn reparse(path:&Path)->bool {
    let Ok(metadata)=fs::symlink_metadata(path) else{return true;};
    if metadata.file_type().is_symlink(){return true;}
    #[cfg(windows)] {use std::os::windows::fs::MetadataExt;if metadata.file_attributes()&0x400!=0{return true;}}
    false
}
pub(super) fn candidate_extension(path:&Path)->bool {
    let extension=path.extension().and_then(|value|value.to_str()).unwrap_or("").to_ascii_lowercase();
    ["mp3","wav","wave","flac","ogg","oga","opus","aac","m4a","m4b","wma","aif","aiff","alac","ape","ac3","dsf","dff","mka","mp4","webm"].contains(&extension.as_str())
}
fn skipped_directory(path:&Path)->bool {
    let name=path.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    name.starts_with("ee2xlauncher_")||name.starts_with(".ee2x-")
        ||["trash",".trash","recycle",".recycle","$recycle.bin"].contains(&name.as_str())
}

pub(super) fn directory_path(raw:&[u8],game:&Path)->Option<PathBuf>{
    let raw=raw.strip_prefix(b"\"").and_then(|raw|raw.strip_suffix(b"\"")).unwrap_or(raw);
    let value=match std::str::from_utf8(raw){
        Ok(value)=>value.to_string(),
        Err(_)=>{
            #[cfg(windows)] {
                #[link(name="kernel32")] extern "system" {fn MultiByteToWideChar(code_page:u32,flags:u32,input:*const u8,len:i32,output:*mut u16,size:i32)->i32;}
                let length=unsafe{MultiByteToWideChar(0,0,raw.as_ptr(),raw.len().try_into().ok()?,std::ptr::null_mut(),0)};
                if length<=0{return None;}let mut output=vec![0u16;length as usize];
                if unsafe{MultiByteToWideChar(0,0,raw.as_ptr(),raw.len().try_into().ok()?,output.as_mut_ptr(),length)}!=length{return None;}
                String::from_utf16(&output).ok()?
            }
            #[cfg(not(windows))] {return None;}
        }
    };
    if value.trim().is_empty(){return None;}
    let path=PathBuf::from(value.replace('/',std::path::MAIN_SEPARATOR_STR));
    Some(if path.is_absolute(){path}else{game.join(path)})
}

pub(super) fn allowed(path:&Path,roots:&[PathBuf])->bool {
    if !path.is_absolute()||path.components().any(|component|matches!(component,Component::ParentDir))||reparse(path)||!path.is_file(){return false;}
    let target=normalized(path);
    roots.iter().any(|root|{let root=normalized(root);target.starts_with(&(root+"/"))})
}

pub(super) fn scan(game:&Path,extra:&[PathBuf])->Vec<Candidate> {
    let mut roots=vec![(game.join("music"),"game"),(game.join("UserMusic"),"existing")];
    roots.extend(extra.iter().cloned().map(|path|(path,"existing")));
    let mut seen=HashSet::new();let mut result=vec![];
    for(root,origin)in roots {
        if !root.is_dir()||skipped_directory(&root){continue;}
        for entry in walkdir::WalkDir::new(&root).follow_links(false).max_depth(16).into_iter()
            .filter_entry(|entry|entry.depth()==0||(!reparse(entry.path())&&(!entry.file_type().is_dir()||!skipped_directory(entry.path()))))
            .filter_map(|entry|entry.ok()){
            if result.len()>=20000{return result;}
            let path=entry.path();if !entry.file_type().is_file()||!candidate_extension(path){continue;}
            let identity=identity(path);if !seen.insert(identity.clone()){continue;}
            let Ok(metadata)=entry.metadata()else{continue;};let Some(stamp)=stamp(path)else{continue;};
            result.push(Candidate{id:identity,path:path.to_path_buf(),title:path.file_stem().unwrap_or_default().to_string_lossy().to_string(),
                file_name:path.file_name().unwrap_or_default().to_string_lossy().to_string(),origin:origin.into(),bytes:metadata.len(),stamp});
        }
    }
    result.sort_by(|left,right|left.origin.cmp(&right.origin).then(left.title.to_lowercase().cmp(&right.title.to_lowercase())).then(left.id.cmp(&right.id)));
    result
}
