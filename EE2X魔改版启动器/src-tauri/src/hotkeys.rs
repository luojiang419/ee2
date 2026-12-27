use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyDef {
    pub id: String,
    pub label: String,
    pub map: String,
    pub advanced: String,
    pub simple: String,
    pub event: String,
    pub arg: String,
    pub editable: bool,
    #[serde(default)] pub extension: bool,
    #[serde(default)] pub display_id: String,
    #[serde(default)] pub object_id: String,
    #[serde(default)] pub hosts: Vec<String>,
    #[serde(default)] pub host_label: String,
    #[serde(default)] pub aliases: Vec<String>,
    #[serde(default)] pub kind: String,
}
#[derive(Clone, Deserialize, Serialize)]
pub struct Keymap { pub id: String, pub label: String, pub parents: Vec<String> }
#[derive(Clone, Deserialize, Serialize)]
pub struct Catalog { pub keys: Vec<KeyDef>, pub maps: Vec<Keymap> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub catalog: Catalog,
    pub bindings: BTreeMap<String, String>,
    pub revision: String,
    pub config_path: String,
    pub document_path: String,
    pub mode_label: String,
    pub extension_path: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRequest { pub bindings: BTreeMap<String, String>, pub revision: String }

pub struct Store { root: PathBuf, settings: PathBuf, game: PathBuf, catalog: Catalog }
fn err(error: impl std::fmt::Display) -> String { error.to_string() }

impl Store {
    pub fn new(root: PathBuf) -> Self {
        let settings = root.join("game-settings");
        Self::for_game(root, settings)
    }
    pub fn for_game(root: PathBuf, settings: PathBuf) -> Self {
        let game = root.join("game");
        Self::with_game(root, settings, game)
    }
    pub fn with_game(root: PathBuf, settings: PathBuf, game: PathBuf) -> Self {
        Self { root, settings, game, catalog: serde_json::from_str(include_str!("../../src/hotkeys/catalog.json")).expect("热键目录数据") }
    }
    fn extension_path(&self) -> PathBuf { self.game.join("myhotkeys.csv") }
    fn extension_text(&self) -> Result<String, String> {
        let path = self.extension_path();
        if path.exists() { fs::read_to_string(path).map_err(err) } else { Ok(String::new()) }
    }
    fn simple_mode(&self) -> Result<bool, String> {
        let path = self.settings.join("settings.cfg");
        if !path.exists() { return Ok(false); }
        let bytes = fs::read(path).map_err(err)?;
        Ok(String::from_utf8_lossy(&bytes).lines().any(|line| {
            line.split_once('=').is_some_and(|(key, value)| key.trim() == "bAdvancedUser"
                && value.split_whitespace().next() == Some("0"))
        }))
    }
    fn paths(&self) -> (PathBuf, PathBuf) {
        (self.settings.join("hotkeys_remap.csv"), self.root.join("快捷键文档/我的游戏快捷键.md"))
    }
    fn revision(&self) -> Result<String, String> {
        let mut digest = Sha256::new();
        for path in [self.paths().0, self.paths().1, self.extension_path()] {
            if path.exists() { digest.update(fs::read(path).map_err(err)?); }
            digest.update([0]);
        }
        digest.update([self.simple_mode()? as u8]);
        Ok(format!("{:x}", digest.finalize()))
    }
    pub fn load(&self) -> Result<Snapshot, String> {
        let (config, document) = self.paths();
        let simple = self.simple_mode()?;
        let mut catalog = self.catalog.clone();
        let mut bindings = crate::hotkey_extensions::overlay(&self.extension_text()?, &mut catalog, simple)?;
        catalog.keys.retain(|key| !crate::hotkey_extensions::hidden_key(key));
        bindings.retain(|id, _| catalog.keys.iter().any(|key| key.id == *id));
        let mut remapped = std::collections::HashSet::new();
        if config.exists() {
            let text = fs::read_to_string(&config).map_err(err)?;
            for (line, raw) in text.trim_start_matches('\u{feff}').lines().enumerate() {
                if raw.trim().is_empty() || raw.trim_start().starts_with("//") { continue; }
                let cells = parse_csv(raw)?;
                if cells.len() != 3 { return Err(format!("游戏配置第{}行不是三列，未覆盖", line + 1)); }
                let id = &cells[1];
                let key = catalog.keys.iter().find(|key| key.id == *id)
                    .ok_or_else(|| format!("游戏配置含未知热键{id}，未覆盖"))?;
                let value = cells[2].strip_prefix('"').and_then(|v| v.strip_suffix('"')).unwrap_or(&cells[2]);
                if !key.editable || !remapped.insert(id.clone()) {
                    return Err(format!("不可修改或重复热键{id}，未覆盖"));
                }
                validate_key(value)?;
                bindings.insert(id.clone(), value.to_string());
            }
        }
        if simple { for key in &mut catalog.keys { key.advanced = key.simple.clone(); } }
        Ok(Snapshot { catalog, bindings, revision: self.revision()?,
                      config_path: config.display().to_string(), document_path: document.display().to_string(),
                      mode_label: if simple { "简单方案" } else { "高级方案" }.into(),
                      extension_path: self.extension_path().display().to_string() })
    }
    pub fn save(&self, request: SaveRequest) -> Result<Snapshot, String> {
        self.save_guarded(request, || Ok(()))
    }
    pub fn save_guarded(&self, request: SaveRequest, mut guard: impl FnMut() -> Result<(), String>) -> Result<Snapshot, String> {
        guard()?;
        let before = self.load()?;
        if before.revision != request.revision { return Err("游戏配置已被其他窗口或工具修改，请重新读取后保存".into()); }
        for (id, value) in &request.bindings {
            let key = before.catalog.keys.iter().find(|key| key.id == *id)
                .ok_or_else(|| format!("未知热键{id}"))?;
            if !key.editable { return Err(format!("此热键不允许重绑：{}", key.label)); }
            validate_key(value)?;
        }
        for (id, value) in &request.bindings {
            if value.is_empty() || before.bindings.get(id) == Some(value) { continue; }
            let key = before.catalog.keys.iter().find(|key| key.id == *id).unwrap();
            for other in &before.catalog.keys {
                if other.id == *id { continue; }
                let current = request.bindings.get(&other.id).unwrap_or(&other.advanced);
                if canonical_key(value) == canonical_key(current) && contexts_overlap(&before.catalog, &key.map, &other.map) {
                    return Err(format!("组合键与{}冲突，请先解除旧绑定", other.label));
                }
            }
        }
        // 文档与游戏配置由同一份变更数据构造，不接受前端传入任意文件内容或路径。
        let mut config = String::from("// NAME,KEY (dbindex),NEW KEY EVENT\r\n");
        for (index, (id, value)) in request.bindings.iter().filter(|(id,_)| !before.catalog.keys.iter().find(|key|key.id == **id).unwrap().extension).enumerate() {
            config.push_str(&format!("key_remap_{index},{id},\"\"\"{value}\"\"\"\r\n"));
        }
        let mut doc = format!("# 我的游戏快捷键\n\n当前方案：{}。配置保存后重启游戏生效。\n\n| 分类 | 操作 | 当前快捷键 | 状态 |\n| --- | --- | --- | --- |\n", before.mode_label);
        for key in &before.catalog.keys {
            let value = request.bindings.get(&key.id).unwrap_or(&key.advanced);
            let category = self.catalog.maps.iter().find(|map| map.id == key.map).map(|m| m.label.as_str()).unwrap_or(&key.map);
            let value = if value.is_empty() { "未绑定" } else { value };
            doc.push_str(&format!("| {} | {} | {} | {} |\n", cell(category), cell(&key.label), cell(value),
                                 if request.bindings.contains_key(&key.id) { "自定义" } else { "默认" }));
        }
        let (config_path, doc_path) = self.paths();
        let original_extension = self.extension_text()?;
        let extension = crate::hotkey_extensions::render(&original_extension, &before.catalog, &request.bindings)?;
        let mut files = vec![(config_path, config.into_bytes()), (doc_path, doc.into_bytes())];
        if extension != original_extension { files.push((self.extension_path(), extension.into_bytes())); }
        crate::hotkey_transaction::save(&self.root, &before.revision, files, || {
            guard()?;
            if self.revision()? != before.revision { return Err("配置或扩展表在保存期间发生变化，未覆盖，请重新读取".into()); }
            Ok(())
        })?;
        self.load()
    }
}

fn cell(value: &str) -> String { value.replace('|',"／").replace(['\r','\n']," ") }
fn canonical_key(value: &str) -> String {
    let parts: Vec<String> = value.split('+').map(|part|part.trim().to_ascii_lowercase()).collect();
    let mut result: Vec<&str> = ["ctrl", "shift", "alt"].into_iter().filter(|modifier|parts.iter().any(|part|part == modifier)).collect();
    result.extend(parts.iter().filter(|part|!["ctrl", "shift", "alt", "repeat"].contains(&part.as_str())).map(String::as_str));
    result.join("+")
}
fn contexts_overlap(catalog: &Catalog, left: &str, right: &str) -> bool {
    fn inherits(catalog: &Catalog, child: &str, parent: &str, seen: &mut Vec<String>) -> bool {
        if child == parent { return true; }
        if seen.iter().any(|item|item == child) { return false; }
        seen.push(child.into());
        catalog.maps.iter().find(|map|map.id == child).is_some_and(|map|map.parents.iter().any(|item|inherits(catalog,item,parent,seen)))
    }
    inherits(catalog,left,right,&mut vec![]) || inherits(catalog,right,left,&mut vec![])
}
pub(super) fn validate_key(value: &str) -> Result<(), String> {
    if value.is_empty() { return Ok(()); }
    if value.len() > 70 || !value.is_ascii() { return Err("不支持的快捷键".into()); }
    let parts: Vec<_> = value.split('+').collect();
    let (last, modifiers) = parts.split_last().ok_or("快捷键为空")?;
    let mut seen = Vec::new();
    for modifier in modifiers {
        if !["ctrl","shift","alt"].contains(modifier) || seen.contains(modifier) { return Err("组合修饰符无效".into()); }
        seen.push(*modifier);
    }
    let fixed = ["SPACE","SLASH","BACKSLASH","COMMA","PERIOD","MINUS","EQUALS","GRAVE","LBRACKET","RBRACKET","SEMICOLON","APOSTROPHE","TAB","ENTER","BACKSPACE","DELETE","INSERT","HOME","END","PGUP","PGDN","UP","DOWN","LEFT","RIGHT","CAPSLOCK","SCROLLLOCK","NUMLOCK","PAUSE","SYSREQ","PADPLUS","PADMINUS","PADDIV","PADMUL","PADENTER","PADDEL"];
    let valid = (last.len()==1 && last.as_bytes()[0].is_ascii_alphabetic()) || fixed.contains(last)
        || last.strip_prefix('_').is_some_and(|n| n.len()==1 && n.as_bytes()[0].is_ascii_digit())
        || last.strip_prefix("PAD").is_some_and(|n| n.len()==1 && n.as_bytes()[0].is_ascii_digit())
        || last.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()).is_some_and(|n| (1..=12).contains(&n));
    if valid { Ok(()) } else { Err(format!("游戏不支持的按键：{last}")) }
}
pub(super) fn parse_csv(line: &str) -> Result<Vec<String>, String> {
    let mut cells = Vec::new(); let mut cell = String::new(); let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '"' if quoted && chars.peek()==Some(&'"') => { cell.push('"'); chars.next(); },
            '"' => quoted = !quoted,
            ',' if !quoted => { cells.push(std::mem::take(&mut cell)); },
            _ => cell.push(ch),
        }
    }
    if quoted { return Err("CSV字符串引号不完整，未覆盖".into()); }
    cells.push(cell); Ok(cells)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn hidden_ai_targets_match_exact_ids_and_all_production_arguments() {
        use crate::hotkey_extensions::hidden_production;
        for event in ["UI_StartProduction", "UI_CancelProduction"] {
            assert!(hidden_production(event,"unit1=T99A unit2=nuclearmissile_CH num=5"));
            assert!(hidden_production(event,"unit1 = dapao num=1"));
            assert!(!hidden_production(event,"unit1=Missile_Silo unit2=AirAcademy unit3=AichiD3A num=1"));
            assert!(!hidden_production(event,"unit1=dapao_extra unit2=AIResource10 num=1"));
        }
        assert!(!hidden_production("UI_Move","unit1=dapao"));
    }
    #[test] fn hidden_ai_legacy_rows_load_safely_and_managed_rows_are_retired_on_save() {
        let store=fixture("hidden-ai-legacy");fs::create_dir_all(&store.game).unwrap();
        let hidden:Vec<String>=serde_json::from_str(include_str!("../../src/hotkeys/hidden-objects.json")).unwrap();
        let outside="\u{feff}// 原有注释\r\nkey_private_ai,私人定义,UnitCommand_Citizen,UI_StartProduction,\"\"\"unit1=Tavern unit2=dapao num=1\"\"\",\"\"\"ctrl+alt+F8\"\"\",,0,1\r\nkey_private_normal,正常定义,Game,ToggleFastForward,,\"\"\"ctrl+alt+F7\"\"\",,0,1\r\n";
        let mut text=outside.to_string();text.push_str("// EE2X LAUNCHER OBJECT HOTKEYS BEGIN\r\n");
        for (index,unit) in hidden.iter().enumerate() {
            text.push_str(&format!("key_old_ai_{index},,UnitCommand_Citizen,UI_StartProduction,\"\"\"unit1={unit} num=1\"\"\",\"\"\"ctrl+alt+F8\"\"\",,0,1\r\n"));
        }
        text.push_str("// EE2X LAUNCHER OBJECT HOTKEYS END\r\n");
        fs::write(store.extension_path(),&text).unwrap();
        let before=store.load().unwrap();
        assert_eq!(store.extension_text().unwrap(),text,"读取不改写游戏文件");
        assert!(!before.catalog.keys.iter().any(|key|key.id.starts_with("key_old_ai_")||key.id=="key_private_ai"||crate::hotkey_extensions::hidden_key(key)));
        assert!(before.catalog.keys.iter().any(|key|key.id=="key_private_normal"));
        for target in ["Tavern","Oilref","Missile_Silo","Tracked_Antiaircraft","AirAcademy","AichiD3A"] {
            assert!(before.catalog.keys.iter().any(|key|key.arg.contains(&format!("unit1={target} "))),"保留正常对象{target}");
        }
        let tavern=object(&store,"Tavern");
        let saved=store.save(SaveRequest{bindings:BTreeMap::from([(tavern.clone(),"ctrl+alt+F9".into())]),revision:before.revision}).unwrap();
        assert_eq!(saved.bindings[&tavern],"ctrl+alt+F9");
        assert!(store.extension_text().unwrap().starts_with(outside),"区外原文逐字保留");
        assert!(!store.extension_text().unwrap().contains("key_old_ai_"));
        assert!(!fs::read_to_string(store.paths().1).unwrap().contains("key_private_ai"));
        fs::remove_dir_all(store.root).unwrap();
    }
    #[test] fn hidden_ai_forged_save_is_rejected_without_writing() {
        let store=fixture("hidden-ai-save");let before=store.load().unwrap();
        let result=store.save(SaveRequest{bindings:BTreeMap::from([("key_ee2x_launcher_UnitCommand_Citizen_dapao_build".into(),"ctrl+alt+F8".into())]),revision:before.revision});
        assert!(result.err().unwrap().contains("未知热键"));
        assert!(!store.paths().0.exists()&&!store.paths().1.exists()&&!store.extension_path().exists());
    }
    fn object(store: &Store, unit: &str) -> String {
        store.catalog.keys.iter().find(|key|key.extension && key.object_id == unit && key.event == "UI_StartProduction").unwrap().id.clone()
    }
    #[cfg(windows)]
    #[test]
    #[ignore = "仅在显式EE2X_HOTKEY_REAL_QA=apply且原配置已独立备份后，给实际单机验收录入临时绑定"]
    fn configure_real_game_qa() {
        assert_eq!(std::env::var("EE2X_HOTKEY_REAL_QA").unwrap(),"apply");
        let game=PathBuf::from(std::env::var_os("EE2X_HOTKEY_QA_GAME_DIR").unwrap());
        assert!(game.join("zips_ee2x/EE2X_db.zip").is_file());
        let output=PathBuf::from(std::env::var_os("EE2X_HOTKEY_QA_REPORT").unwrap());
        assert!(!output.exists(),"不得覆盖已有实机验收记录");
        assert!(output.parent().unwrap().is_dir(),"先建立验收目录及独立恢复副本");
        let appdata=PathBuf::from(std::env::var_os("APPDATA").unwrap());
        let settings=appdata.join("Sierra/Empire Earth II The Art of Supremacy/settings");
        let store=Store::with_game(appdata.join("com.ee2x.yuanhanglauncher/hotkeys"),settings,game.clone());
        let before=store.load().unwrap();
        let mut bindings=before.bindings.clone();let mut selected=BTreeMap::new();
        for (unit, candidate) in [("Tavern","ctrl+alt+F8"),("Bank","ctrl+alt+F9"),("policecar","ctrl+alt+F10"),("T99A","ctrl+alt+F11")] {
            let id=object(&store,unit);
            let value=bindings.get(&id).filter(|value|!value.is_empty()).cloned().unwrap_or(candidate.into());
            bindings.insert(id.clone(),value.clone());selected.insert(unit.to_string(),serde_json::json!({"id":id,"key":value}));
        }
        let saved=store.save_guarded(SaveRequest{bindings,revision:before.revision},||{
            if crate::resource_budget::game_running_in(&game).map_err(err)? {return Err("请先退出游戏".into());}Ok(())
        }).unwrap();
        let report=serde_json::json!({"beforeBindings":before.bindings,"probeBindings":selected,"savedBindings":saved.bindings,
            "configPath":saved.config_path,"documentPath":saved.document_path,"extensionPath":saved.extension_path,"revision":saved.revision});
        fs::write(output,serde_json::to_vec_pretty(&report).unwrap()).unwrap();
        println!("{}",serde_json::to_string(&selected).unwrap());
    }
    #[test] fn extension_objects_roundtrip_and_preserve_existing_rows() {
        let store=fixture("extensions");fs::create_dir_all(&store.game).unwrap();
        let original="\u{feff}// 用户已有注释\r\nkey_user_kept,用户绑定,Game,ToggleFastForward,,\"\"\"ctrl+alt+F7\"\"\",,0,1\r\n";
        fs::write(store.extension_path(),original).unwrap();
        let before=store.load().unwrap();
        let tavern=object(&store,"Tavern");let bank=object(&store,"Bank");let tank=object(&store,"T99A");
        let bindings=BTreeMap::from([(tavern.clone(),"ctrl+alt+F8".into()),(bank.clone(),"ctrl+alt+F9".into()),(tank.clone(),"ctrl+alt+F10".into())]);
        let saved=store.save(SaveRequest{bindings:bindings.clone(),revision:before.revision}).unwrap();
        assert_eq!(saved.bindings,bindings);
        let text=store.extension_text().unwrap();assert!(text.starts_with(original));
        assert!(text.contains("unit1=Tavern num=1"));assert!(text.contains("unit1=Bank num=1"));assert!(text.contains("unit1=T99A num=1"));
        assert!(!fs::read_to_string(store.paths().0).unwrap().contains("key_ee2x_launcher_"));
        fs::write(store.settings.join("settings.cfg"),"bAdvancedUser = 0").unwrap();
        assert_eq!(store.load().unwrap().bindings,bindings);
        let current=store.load().unwrap();
        store.save(SaveRequest{bindings:BTreeMap::new(),revision:current.revision}).unwrap();
        assert_eq!(store.extension_text().unwrap(),original);
        assert!(store.load().unwrap().catalog.keys.iter().any(|key|key.id == "key_user_kept"));
        fs::remove_dir_all(&store.root).unwrap();
    }
    #[test] fn extension_external_changes_and_invalid_sections_are_not_overwritten() {
        let store=fixture("extension-concurrency");fs::create_dir_all(&store.game).unwrap();
        let before=store.load().unwrap();fs::write(store.extension_path(),"// 外部修改\n").unwrap();
        assert!(store.save(SaveRequest{bindings:BTreeMap::new(),revision:before.revision}).is_err());
        assert_eq!(store.extension_text().unwrap(),"// 外部修改\n");
        fs::write(store.extension_path(),"// EE2X LAUNCHER OBJECT HOTKEYS BEGIN\n").unwrap();assert!(store.load().is_err());
        fs::write(store.extension_path(),"bad,not,nine\n").unwrap();assert!(store.load().is_err());
        fs::remove_dir_all(&store.root).unwrap();
    }
    #[test] fn failed_third_file_transaction_rolls_back_all_targets() {
        let store=fixture("extension-rollback");let bank=object(&store,"Bank");
        let before=store.load().unwrap();
        let bindings=BTreeMap::from([(bank.clone(),"ctrl+alt+F8".into())]);
        let saved=store.save(SaveRequest{bindings:bindings.clone(),revision:before.revision}).unwrap();
        let paths=vec![store.paths().0,store.paths().1,store.extension_path()];
        let originals:Vec<_>=paths.iter().map(|path|fs::read(path).unwrap()).collect();
        let mut next=bindings;next.insert(bank,"ctrl+alt+F9".into());let mut calls=0;
        let result=store.save_guarded(SaveRequest{bindings:next,revision:saved.revision},|| {
            calls+=1;
            if calls==2 {
                for path in fs::read_dir(&store.game).unwrap().map(|entry|entry.unwrap().path()) {
                    if path.file_name().unwrap().to_string_lossy().starts_with(".ee2x-hotkeys-") && path.extension().is_some_and(|ext|ext == "new") { fs::remove_file(path).unwrap(); }
                }
            }
            Ok(())
        });
        assert!(result.is_err());
        for (path,original) in paths.iter().zip(originals) { assert_eq!(fs::read(path).unwrap(),original); }
        assert!(!store.root.join("transaction").exists());fs::remove_dir_all(&store.root).unwrap();
    }
    #[test] fn new_object_conflicts_are_rejected_by_native_store() {
        let store=fixture("extension-conflict");let before=store.load().unwrap();
        let result=store.save(SaveRequest{bindings:BTreeMap::from([(object(&store,"Tavern"),"b".into())]),revision:before.revision});
        assert!(result.err().unwrap().contains("冲突"));assert!(!store.extension_path().exists());
        if store.root.exists() { fs::remove_dir_all(&store.root).unwrap(); }
    }
    fn fixture(name:&str)->Store {
        let root=std::env::temp_dir().join(format!("ee2x-hotkey-test-{}-{name}",std::process::id()));
        assert!(!root.exists()); Store::new(root)
    }
    #[test] fn save_reload_and_sync() {
        let store=fixture("roundtrip");let before=store.load().unwrap();
        let bindings=BTreeMap::from([("key_mobile_Stop".into(),"ctrl+alt+F8".into()),("key_mobile_Attack".into(),String::new())]);
        let saved=store.save(SaveRequest{bindings:bindings.clone(),revision:before.revision.clone()}).unwrap();
        assert_eq!(saved.bindings,bindings);assert_ne!(before.revision,saved.revision);
        let doc=fs::read_to_string(store.paths().1).unwrap();assert!(doc.contains("ctrl+alt+F8"));assert!(doc.contains("| 攻击 | 未绑定 | 自定义"));
        assert!(store.save(SaveRequest{bindings:BTreeMap::new(),revision:before.revision}).is_err());
        store.save(SaveRequest{bindings:BTreeMap::new(),revision:saved.revision}).unwrap();
        assert!(store.load().unwrap().bindings.is_empty());
        fs::remove_dir_all(store.root).unwrap();
    }
    #[test] fn bad_target_does_not_partially_write() {
        let store=fixture("blocked");let before=store.load().unwrap();fs::create_dir_all(store.paths().1).unwrap();
        assert!(store.save(SaveRequest{bindings:BTreeMap::new(),revision:before.revision}).is_err());
        assert!(!store.paths().0.exists());fs::remove_dir_all(store.root).unwrap();
    }
    #[test] fn malformed_csv_and_keys_rejected() {
        assert!(parse_csv("a,b,\"broken").is_err());assert!(validate_key("ctrl+ctrl+A").is_err());
        assert!(validate_key("ctrl+\nA").is_err());assert!(validate_key("../settings.cfg").is_err());
        assert_eq!(parse_csv("a,b,\"\"\"ctrl+F8\"\"\"").unwrap()[2],"\"ctrl+F8\"");
    }
    #[test] fn real_settings_target_and_simple_defaults_preserve_unrelated_files() {
        let root=std::env::temp_dir().join(format!("ee2x-hotkey-test-{}-real-target",std::process::id()));
        assert!(!root.exists());
        let settings=root.join("Sierra/settings");fs::create_dir_all(&settings).unwrap();
        fs::write(settings.join("settings.cfg"),"bAdvancedUser = 0 // simple\n").unwrap();
        fs::write(settings.join("unrelated.cfg"),"keep").unwrap();
        let store=Store::for_game(root.join("launcher"),settings.clone());
        let before=store.load().unwrap();assert_eq!(before.mode_label,"简单方案");
        let original=store.catalog.keys.iter().find(|key|key.id=="key_mobile_Stop").unwrap();
        assert_eq!(before.catalog.keys.iter().find(|key|key.id==original.id).unwrap().advanced,original.simple);
        let saved=store.save(SaveRequest{bindings:BTreeMap::from([("key_mobile_Stop".into(),"ctrl+alt+F8".into())]),revision:before.revision}).unwrap();
        assert_eq!(PathBuf::from(&saved.config_path),settings.join("hotkeys_remap.csv"));
        assert!(fs::read_to_string(&saved.document_path).unwrap().contains("简单方案"));
        assert_eq!(fs::read_to_string(settings.join("unrelated.cfg")).unwrap(),"keep");
        let remap=fs::read(settings.join("hotkeys_remap.csv")).unwrap();
        fs::write(settings.join("settings.cfg"),"bAdvancedUser = 1\n").unwrap();
        assert!(store.save(SaveRequest{bindings:BTreeMap::new(),revision:saved.revision}).is_err());
        assert_eq!(fs::read(settings.join("hotkeys_remap.csv")).unwrap(),remap);
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(windows)]
    #[test] fn native_save_is_blocked_until_external_game_exits() {
        use std::os::windows::process::CommandExt;
        let root=std::env::temp_dir().join(format!("ee2x-hotkey-test-{}-game-guard",std::process::id()));
        assert!(!root.exists());fs::create_dir_all(root.join("game")).unwrap();
        let previous=std::env::var_os(crate::APP_DATA_DIR_OVERRIDE_ENV);
        std::env::set_var(crate::APP_DATA_DIR_OVERRIDE_ENV,root.join("appdata"));
        let app=tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let mut config=crate::AppConfig::default();config.game_dir=root.join("game").to_string_lossy().into();
        crate::save_config_file(app.handle(),&config).unwrap();
        let executable=root.join("game/EE2X.exe");fs::copy(std::env::current_exe().unwrap(),&executable).unwrap();
        let before=crate::hotkey_store(app.handle()).unwrap().load().unwrap();
        let mut child=std::process::Command::new(&executable)
            .args(["--exact","resource_budget::tests::fixture_wait","--ignored"])
            .creation_flags(0x08000000).stdout(std::process::Stdio::null()).spawn().unwrap();
        let bindings=BTreeMap::from([("key_mobile_Stop".into(),"ctrl+alt+F8".into())]);
        let blocked=crate::save_game_hotkeys(app.handle(),SaveRequest{bindings:bindings.clone(),revision:before.revision.clone()});
        let _=child.kill();let _=child.wait();
        assert!(blocked.err().unwrap().contains("退出游戏"));assert!(!PathBuf::from(&before.config_path).exists());
        let saved=crate::save_game_hotkeys(app.handle(),SaveRequest{bindings:bindings.clone(),revision:before.revision}).unwrap();
        assert_eq!(saved.bindings,bindings);assert!(PathBuf::from(&saved.document_path).is_file());
        if let Some(value)=previous {std::env::set_var(crate::APP_DATA_DIR_OVERRIDE_ENV,value);} else {std::env::remove_var(crate::APP_DATA_DIR_OVERRIDE_ENV);}
        fs::remove_dir_all(root).unwrap();
    }
}
