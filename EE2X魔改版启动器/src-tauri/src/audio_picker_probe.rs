// 仅用于显式原生文件选择验收，不打入产品命令表，不修改真实曲库。
use crate::*;
static IMPORTED: std::sync::atomic::AtomicUsize=std::sync::atomic::AtomicUsize::new(0);
fn snapshot(imported:bool)->Value{json!({"revision":if imported{"imported"}else{"picker-qa"},"gameRunning":false,"toolsReady":true,
    "enabledCount":if imported{1}else{0},"removedCount":0,"playlistPending":false,"usingManagedDirectory":false,"settingsPath":"isolated/settings.cfg","libraryPath":"isolated/library",
    "values":{"musicOn":true,"ambientOn":true,"voiceChatEnabled":false,"voiceChatAutoMute":true,"voiceChatVolume":0.8,"voiceChatGain":0.8,"musicVolume":0.8,"soundVolume":0.8,"userMusicEnabled":false,"userMusicOnStartup":false},
    "tracks":if imported{json!([{"id":"probe","title":"原生选择测试","fileName":"picker-test.mp3","duration":1,"bytes":1000,"sampleRate":48000,"bitRate":320000,"converted":false,"importedAt":"2026-11-07","origin":"imported","enabled":true,"removed":false}])}else{json!([])}})}
#[tauri::command]
fn load_game_audio_settings()->Value{snapshot(false)}
#[tauri::command]
fn import_game_music(request:Value)->Value{IMPORTED.store(request["paths"].as_array().map_or(0,Vec::len),Ordering::SeqCst);json!({"snapshot":snapshot(true),"imported":["probe"],"errors":[]})}
#[tauri::command]
fn audio_picker_probe_state()->Value{json!({"importRequested":IMPORTED.load(Ordering::SeqCst)>0,"selectedCount":IMPORTED.load(Ordering::SeqCst)})}
#[tauri::command]
fn audio_picker_report(app: AppHandle, report: Value) -> Result<(), String> {
    let file=std::env::var_os("EE2X_AUDIO_PICKER_REPORT").ok_or("需独立报告路径")?;
    fs::write(file,serde_json::to_vec_pretty(&report).unwrap()).map_err(|e|e.to_string())?;
    if report["done"]==true { app.exit(0); } Ok(())
}
#[test]
#[ignore="真实Windows选择器；UI状态/导入写入为隔离夹具，需显式输出路径"]
fn native_music_picker() {
    let file=PathBuf::from(std::env::var_os("EE2X_AUDIO_PICKER_REPORT").expect("独立报告路径"));assert!(!file.exists());
    let mut context=tauri::generate_context!();context.config_mut().identifier="com.ee2x.audio-picker-probe".into();
    context.config_mut().build.dev_url=Some("http://127.0.0.1:1422".parse().unwrap());context.config_mut().app.windows.clear();
    let app=tauri::Builder::default().any_thread().plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![audio_picker_report,load_game_audio_settings,import_game_music,audio_picker_probe_state])
        .setup(|app|{
            tauri::WebviewWindowBuilder::new(app,"main",tauri::WebviewUrl::App("scripts/audio-picker-native-qa.html".into()))
                .title("添加音乐原生链路验证").inner_size(1100.0,750.0).build()?;
            let handle=app.handle().clone();std::thread::spawn(move||{std::thread::sleep(Duration::from_secs(180));handle.exit(1);});Ok(())
        }).build(context).unwrap();app.run_return(|_,_|{});
    let report:Value=read_json(&file).expect("原生窗口未返回报告");println!("{}",report);
    assert_eq!(report["dialogRequested"],true);assert_eq!(report["importRequested"],true);assert_eq!(report["renderedImportedTrack"],true);
}
