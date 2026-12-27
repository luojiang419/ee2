//! 九列扩展定义的保留、校验和受管区生成；不覆写用户原有行。
use super::hotkeys::{Catalog, KeyDef, parse_csv, validate_key};
use std::collections::BTreeMap;

const BEGIN: &str = "// EE2X LAUNCHER OBJECT HOTKEYS BEGIN";
const END: &str = "// EE2X LAUNCHER OBJECT HOTKEYS END";

fn hidden_object(unit: &str) -> bool {
    static HIDDEN: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    HIDDEN.get_or_init(|| serde_json::from_str(include_str!("../../src/hotkeys/hidden-objects.json")).expect("隐藏生产对象清单"))
        .iter().any(|id| id.eq_ignore_ascii_case(unit))
}

pub fn hidden_production(event: &str, arg: &str) -> bool {
    if !event.eq_ignore_ascii_case("UI_StartProduction") && !event.eq_ignore_ascii_case("UI_CancelProduction") { return false; }
    static TARGET: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    TARGET.get_or_init(|| regex::Regex::new(r"(?i)\bunit\d+\s*=\s*([\w.-]+)").unwrap())
        .captures_iter(arg).any(|capture| hidden_object(&capture[1]))
}

pub fn hidden_key(key: &KeyDef) -> bool {
    hidden_object(&key.object_id) || hidden_production(&key.event, &key.arg)
}

pub fn separate(text: &str) -> Result<(String, String), String> {
    let mut outside = String::new();
    let mut inside = String::new();
    let mut opened = false;
    let mut seen = false;
    for line in text.split_inclusive('\n') {
        match line.trim() {
            BEGIN if !opened && !seen => { opened = true; seen = true; }
            END if opened => opened = false,
            BEGIN | END => return Err("新增快捷键受管区标记重复或损坏，未覆盖".into()),
            _ if opened => inside.push_str(line),
            _ => outside.push_str(line),
        }
    }
    if opened { return Err("新增快捷键受管区没有结束标记，未覆盖".into()); }
    Ok((outside, inside))
}

pub fn overlay(text: &str, catalog: &mut Catalog, simple: bool) -> Result<BTreeMap<String, String>, String> {
    let (outside, inside) = separate(text)?;
    let mut bindings = BTreeMap::new();
    let mut seen = std::collections::HashSet::new();
    for (managed, content) in [(false, outside), (true, inside)] {
        for raw in content.trim_start_matches('\u{feff}').lines() {
            if raw.trim().is_empty() || raw.trim_start().starts_with("//") { continue; }
            let row = parse_csv(raw)?;
            if row.len() != 9 { return Err("myhotkeys.csv含非九列记录，未覆盖".into()); }
            if !seen.insert(row[0].clone()) { return Err(format!("扩展热键ID重复：{}，未覆盖", row[0])); }
            let unquote = |value: &str| value.strip_prefix('"').and_then(|v|v.strip_suffix('"')).unwrap_or(value).to_string();
            let advanced = unquote(&row[5]);
            let simple_key = unquote(&row[6]);
            // 旧受管区和不同ID的外部定义均不能把AI对象重新带入用户面板。
            // 区外原文仍由render逐字保留；加载时不修改游戏文件。
            if hidden_production(&row[3], &unquote(&row[4])) { continue; }
            let key = catalog.keys.iter_mut().find(|key|key.id == row[0]);
            if let Some(key) = key {
                if key.extension {
                    if !managed || key.map != row[2] || key.event != row[3] || key.arg != unquote(&row[4]) {
                        return Err(format!("受管扩展定义被外部修改或ID冲突：{}，未覆盖", key.id));
                    }
                    let value = if simple { simple_key } else { advanced };
                    validate_key(&value)?;
                    if !value.is_empty() { bindings.insert(key.id.clone(), value); }
                } else {
                    if managed { return Err("受管区含非启动器新增定义，未覆盖".into()); }
                    key.advanced = advanced;
                    key.simple = simple_key;
                    key.map = row[2].clone();
                    key.event = row[3].clone();
                    key.arg = unquote(&row[4]);
                    key.editable = row[8] == "1";
                }
            } else {
                if managed { return Err(format!("受管区含不属于当前游戏的热键{}，未覆盖", row[0])); }
                catalog.keys.push(KeyDef {
                    id: row[0].clone(), label: if row[1].is_empty() { row[0].clone() } else { row[1].clone() },
                    map: row[2].clone(), event: row[3].clone(), arg: unquote(&row[4]), advanced,
                    simple: simple_key, editable: row[8] == "1", extension: false,
                    display_id: row[1].clone(),
                    object_id: String::new(), hosts: vec![], host_label: String::new(), aliases: vec![], kind: String::new(),
                });
            }
        }
    }
    Ok(bindings)
}

pub fn render(original: &str, catalog: &Catalog, bindings: &BTreeMap<String, String>) -> Result<String, String> {
    let (mut result, _) = separate(original)?;
    let mut rows = Vec::new();
    for key in &catalog.keys {
        if !key.extension || hidden_key(key) { continue; }
        let Some(value) = bindings.get(&key.id).filter(|value|!value.is_empty()) else { continue; };
        validate_key(value)?;
        // 标识与命令参数只来自内置已核对目录，不能接受前端传来的事件/目标。
        rows.push(format!("{},{},{},{},\"\"\"{}\"\"\",\"\"\"{}\"\"\",\"\"\"{}\"\"\",0,1\r\n",
                          key.id, key.display_id, key.map, key.event, key.arg, value, value));
    }
    if !rows.is_empty() {
        if !result.is_empty() && !result.ends_with('\n') { result.push_str("\r\n"); }
        result.push_str(BEGIN); result.push_str("\r\n");
        result.push_str("// NAME,DISPLAY NAME,KEYMAP,EVENT NAME,EVENT ARG,KEY (Advanced),KEY (Simple),REPEAT,ALLOW REMAP?\r\n");
        for row in rows { result.push_str(&row); }
        result.push_str(END); result.push_str("\r\n");
    }
    Ok(result)
}
