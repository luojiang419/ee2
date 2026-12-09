use serde_json::{json, Value};
use std::{fs, io::{BufRead, BufReader, Write}, path::PathBuf, process::{Command, Stdio}, sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex}};
use tauri::{AppHandle, Emitter, Manager};
mod data_directory;

#[derive(Default)]
struct Jobs { busy: AtomicBool, cancel: Mutex<Option<PathBuf>> }
struct JobGuard(Arc<Jobs>);
impl Drop for JobGuard {
    fn drop(&mut self) {
        if let Ok(mut path) = self.0.cancel.lock() { *path = None; }
        self.0.busy.store(false, Ordering::SeqCst);
    }
}
fn quiet(command: &mut Command) -> &mut Command {
    #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    command
}

#[tauri::command]
async fn studio_run(app: AppHandle, command: String, mut args: Value) -> Result<Value, String> {
    let jobs = app.state::<Arc<Jobs>>().inner().clone();
    if jobs.busy.swap(true, Ordering::SeqCst) { return Err("已有操作进行中，请等待完成或先取消。".into()); }
    let guard = JobGuard(jobs.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let executable = std::env::current_exe().map_err(|e| e.to_string())?;
        let data_dir = data_directory::resolve(&executable,
            std::env::var_os("EE2X_STUDIO_DATA_DIR").map(PathBuf::from),
            app.path().app_data_dir().map_err(|e| e.to_string())?);
        fs::create_dir_all(&data_dir).map_err(|e| format!("无法创建工作目录：{e}"))?;
        let temp = tempfile::Builder::new().prefix("job-").tempdir_in(&data_dir).map_err(|e| e.to_string())?;
        let cancel = temp.path().join("cancel");
        *jobs.cancel.lock().map_err(|_| "操作状态不可用")? = Some(cancel.clone());
        let worker = app.path().resource_dir().map_err(|e| e.to_string())?.join("resources").join("studio-engine.exe");
        let worker = if worker.is_file() { worker } else {
            let local = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/studio-engine.exe");
            if cfg!(debug_assertions) && local.is_file() { local }
            else { return Err("未找到内置处理引擎，请使用完整便携目录或重新安装程序。".into()); }
        };
        let mut process = quiet(Command::new(&worker).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())).spawn().map_err(|e| format!("处理引擎启动失败：{e}"))?;
        if command == "bootstrap" {
            if let (Some(values), Ok(documents)) = (args.as_object_mut(), app.path().document_dir()) {
                values.insert("defaultOutputDir".into(), json!(documents.join("远航更新包")));
            }
        }
        let request = json!({"command":command,"args":args,"appDataPath":data_dir,"cancelPath":cancel,"parentPid":std::process::id()});
        if let Some(mut stdin) = process.stdin.take() {
            if let Err(error) = writeln!(stdin, "{request}") { let _ = process.kill(); return Err(format!("无法发送操作请求：{error}")); }
        }
        let stdout = process.stdout.take().ok_or("无法读取处理引擎进度")?;
        let mut result = None;
        let mut failure = None;
        for line in BufReader::new(stdout).lines() {
            let line = line.map_err(|e| e.to_string())?;
            if let Ok(message) = serde_json::from_str::<Value>(&line) {
                match message.get("type").and_then(Value::as_str) {
                    Some("result") => result = message.get("value").cloned(),
                    Some("error") => failure = message.get("message").and_then(Value::as_str).map(String::from),
                    Some("progress") | Some("log") | Some("artifact") => { let _ = app.emit("studio-event", &message); },
                    _ => {},
                }
            }
        }
        let status = process.wait().map_err(|e| e.to_string())?;
        if let Some(error) = failure { return Err(error); }
        if !status.success() { return Err(format!("处理引擎异常结束（{}）。如正在接收更新，请先执行中断恢复。",status.code().unwrap_or(-1))); }
        result.ok_or("处理引擎没有返回结果，请检查程序文件是否完整。".into())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn studio_cancel(app: AppHandle) -> Result<(), String> {
    let jobs = app.state::<Arc<Jobs>>();
    if let Some(path) = jobs.cancel.lock().map_err(|_| "操作状态不可用")?.as_ref() { fs::write(path, b"cancel").map_err(|e| e.to_string())?; }
    Ok(())
}
#[tauri::command]
fn studio_open_dir(path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.is_dir() { return Err("目录不存在。".into()); }
    quiet(Command::new("explorer.exe").arg(path)).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn studio_open_help(url: String) -> Result<(), String> {
    const URLS: &[&str] = &["https://www.modelscope.cn/my/myaccesstoken", "https://www.modelscope.cn/datasets", "https://git-scm.com/download/win", "https://git-lfs.com/"];
    if !URLS.contains(&url.as_str()) { return Err("不支持的帮助地址。".into()); }
    quiet(Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", &url])).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn studio_open_api_docs(app: AppHandle) -> Result<(), String> {
    let path = app.path().resource_dir().map_err(|e| e.to_string())?.join("resources/智能体API文档.md");
    if !path.is_file() { return Err("API 文档不存在，请检查便携目录是否完整。".into()); }
    quiet(Command::new("explorer.exe").arg(path)).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
async fn studio_install_update(app: AppHandle) -> Result<Value, String> {
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let result = studio_run(app.clone(), "self_update_install".into(), update_install_target(&executable)?).await?;
    app.exit(0);
    Ok(result)
}

fn update_install_target(executable: &std::path::Path) -> Result<Value, String> {
    Ok(json!({
        "installDir": executable.parent().ok_or("程序目录不存在")?,
        "executableName": executable.file_name().ok_or("程序文件名不存在")?.to_string_lossy()
    }))
}

#[cfg(test)]
mod update_tests {
    #[test]
    fn updater_handoff_uses_a_string_filename_for_python_restart() {
        let root = std::env::temp_dir().join("工坊 with spaces");
        let value = super::update_install_target(&root.join("ee2x-update-studio.exe")).unwrap();
        assert_eq!(value["installDir"].as_str(), root.to_str());
        assert_eq!(value["executableName"].as_str(), Some("ee2x-update-studio.exe"));
    }
}

pub fn run() {
    tauri::Builder::default().manage(Arc::new(Jobs::default())).plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![studio_run, studio_cancel, studio_open_dir, studio_open_help, studio_open_api_docs, studio_install_update])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Arc<Jobs>>().busy.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.emit("studio-close-blocked", "请先取消当前操作，等待安全收尾后退出。");
                }
            }
        })
        .run(tauri::generate_context!()).expect("启动远航更新工坊失败");
}
