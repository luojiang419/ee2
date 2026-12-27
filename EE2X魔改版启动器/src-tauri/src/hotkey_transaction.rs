//! 多目录热键保存：同卷暂存/替换、原文件备份和失败回滚。
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static SEQUENCE: AtomicU64 = AtomicU64::new(0);
struct Entry { target: PathBuf, stage: PathBuf, old: PathBuf, moved_old: bool, installed: bool }
fn err(error: impl std::fmt::Display) -> String { error.to_string() }

pub fn save(root: &Path, revision: &str, files: Vec<(PathBuf, Vec<u8>)>, mut recheck: impl FnMut() -> Result<(), String>) -> Result<(), String> {
    fs::create_dir_all(root).map_err(err)?;
    let transaction = root.join("transaction");
    fs::create_dir(&transaction).map_err(|error|format!("无法取得保存锁，请保留transaction恢复材料或等待其他保存完成：{error}"))?;
    let id = format!("{}-{}", std::process::id(), SEQUENCE.fetch_add(1, Ordering::Relaxed));
    let mut entries: Vec<Entry> = Vec::new();
    let result = (|| -> Result<(), String> {
        let backup = root.join("backups").join(revision);
        fs::create_dir_all(&backup).map_err(err)?;
        for (index, (path, bytes)) in files.iter().enumerate() {
            if path.exists() && !path.is_file() { return Err(format!("目标不是文件：{}", path.display())); }
            let parent = path.parent().ok_or("目标没有父目录")?;
            fs::create_dir_all(parent).map_err(err)?;
            let stage = parent.join(format!(".ee2x-hotkeys-{id}-{index}.new"));
            let old = parent.join(format!(".ee2x-hotkeys-{id}-{index}.old"));
            entries.push(Entry { target: path.clone(), stage: stage.clone(), old, moved_old: false, installed: false });
            let mut file = OpenOptions::new().write(true).create_new(true).open(&stage).map_err(err)?;
            file.write_all(bytes).map_err(err)?;
            file.sync_all().map_err(err)?;
            if path.exists() { fs::copy(path, backup.join(format!("{index}-{}", path.file_name().ok_or("无文件名")?.to_string_lossy()))).map_err(err)?; }
        }
        fs::write(transaction.join("journal.json"), serde_json::to_vec_pretty(&serde_json::json!({
            "revision": revision, "entries": entries.iter().map(|entry|serde_json::json!({
                "target": entry.target, "stage": entry.stage, "old": entry.old,
            })).collect::<Vec<_>>()
        })).map_err(err)?).map_err(err)?;
        recheck()?;
        for entry in &mut entries {
            if entry.target.exists() { fs::rename(&entry.target, &entry.old).map_err(err)?; entry.moved_old = true; }
            fs::rename(&entry.stage, &entry.target).map_err(err)?;
            entry.installed = true;
        }
        Ok(())
    })();
    if let Err(error) = result {
        for entry in entries.iter_mut().rev() {
            let rollback = (|| -> Result<(), std::io::Error> {
                if entry.installed { fs::remove_file(&entry.target)?; }
                if entry.moved_old { fs::rename(&entry.old, &entry.target)?; }
                Ok(())
            })();
            if let Err(rollback_error) = rollback {
                return Err(format!("保存失败：{error}；回滚未完成：{rollback_error}。保留恢复日志：{}", transaction.display()));
            }
        }
        for entry in &entries { if entry.stage.exists() { fs::remove_file(&entry.stage).map_err(err)?; } }
        fs::remove_dir_all(&transaction).map_err(err)?;
        return Err(format!("保存失败，原配置已保留或回滚：{error}"));
    }
    for entry in &entries { if entry.moved_old { fs::remove_file(&entry.old).map_err(err)?; } }
    fs::remove_dir_all(&transaction).map_err(err)?;
    Ok(())
}
