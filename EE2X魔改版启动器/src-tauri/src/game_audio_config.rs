//! 字节级编辑游戏AudioSettings，避免把未知ANSI/GBK内容有损重编码。
use serde::{Deserialize, Serialize};
use std::ops::Range;

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Values {
    pub(crate) music_on: bool,
    pub(crate) ambient_on: bool,
    pub(crate) music_volume: f64,
    pub(crate) sound_volume: f64,
    pub(crate) voice_chat_enabled: bool,
    pub(crate) voice_chat_auto_mute: bool,
    pub(crate) voice_chat_volume: f64,
    pub(crate) voice_chat_gain: f64,
    pub(crate) user_music_enabled: bool,
    pub(crate) user_music_on_startup: bool,
}

impl Default for Values {
    fn default() -> Self {
        Self {
            music_on: true, ambient_on: true, music_volume: 1.0, sound_volume: 1.0,
            voice_chat_enabled: true, voice_chat_auto_mute: true,
            voice_chat_volume: 0.5, voice_chat_gain: 0.5,
            user_music_enabled: false, user_music_on_startup: false,
        }
    }
}

pub fn validate(values: &Values) -> Result<(), String> {
    for (name, value) in [("音乐音量", values.music_volume), ("音效音量", values.sound_volume),
        ("语音聊天音量", values.voice_chat_volume), ("麦克风增益", values.voice_chat_gain)] {
        if !value.is_finite() || !(0.0..=1.0).contains(&value) {
            return Err(format!("{name}必须是0到1之间的有限数值"));
        }
    }
    Ok(())
}

const KEYS: [&[u8]; 11] = [b"musicOn", b"ambientOn", b"musicVolume", b"soundVolume",
    b"bVoiceChatEnabled", b"bVChatAutoMuteEnabled", b"voiceChatVolume", b"voiceChatGain",
    b"EnableUserMusic", b"UserMusicPlayOnStartup", b"UserMusicDirectory"];
const DIRECTORY: usize = 10;
const STARTUP: usize = 9;

#[derive(Clone, Copy, PartialEq)]
enum Kind { Word, Quoted, Symbol(u8) }
#[derive(Clone)]
struct Token { kind: Kind, range: Range<usize> }
struct Block { close: usize, values: Vec<Option<Range<usize>>> }

fn is_separator(byte: u8) -> bool {
    byte.is_ascii_whitespace() || b"{}[]=;,()\"".contains(&byte)
}

fn dbcs_width(bytes: &[u8], index: usize, utf8: bool) -> usize {
    if !utf8 && (0x81..=0xfe).contains(&bytes[index]) && index + 1 < bytes.len()
        && (0x40..=0xfe).contains(&bytes[index + 1]) && bytes[index + 1] != 0x7f { 2 } else { 1 }
}

fn tokens(bytes: &[u8]) -> Result<Vec<Token>, String> {
    if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        return Err("声音配置采用UTF-16，未覆盖；请保留原文件并检查游戏配置格式".into());
    }
    let utf8 = std::str::from_utf8(bytes).is_ok();
    let mut index = if bytes.starts_with(&[0xef, 0xbb, 0xbf]) { 3 } else { 0 };
    let mut result = Vec::new();
    while index < bytes.len() {
        if bytes[index].is_ascii_whitespace() { index += 1; continue; }
        if bytes[index..].starts_with(b"//") {
            while index < bytes.len() && bytes[index] != b'\n' { index += 1; }
            continue;
        }
        if bytes[index..].starts_with(b"/*") {
            index += 2;
            while index + 1 < bytes.len() && &bytes[index..index + 2] != b"*/" { index += 1; }
            if index + 1 >= bytes.len() { return Err("声音配置的块注释未结束，未覆盖".into()); }
            index += 2; continue;
        }
        let start = index;
        let kind = if bytes[index] == b'"' {
            index += 1;
            let mut closed = false;
            while index < bytes.len() {
                if dbcs_width(bytes, index, utf8) == 2 { index += 2; continue; }
                match bytes[index] {
                    b'\\' if index + 1 < bytes.len() => index += 2,
                    b'"' => { index += 1; closed = true; break; }
                    _ => index += 1,
                }
            }
            if !closed { return Err("声音配置的字符串引号未结束，未覆盖".into()); }
            Kind::Quoted
        } else if b"{}[]=;,()".contains(&bytes[index]) {
            index += 1; Kind::Symbol(bytes[start])
        } else {
            while index < bytes.len() && !is_separator(bytes[index]) {
                if bytes[index..].starts_with(b"//") || bytes[index..].starts_with(b"/*") { break; }
                index += dbcs_width(bytes, index, utf8);
            }
            if index == start { return Err("声音配置包含无法识别的标记，未覆盖".into()); }
            Kind::Word
        };
        result.push(Token { kind, range: start..index });
    }
    Ok(result)
}

fn audio_block(bytes: &[u8]) -> Result<Option<Block>, String> {
    let list = tokens(bytes)?;
    let mut index = 0;
    let mut depth = 0usize;
    let mut found = None;
    while index < list.len() {
        let token = &list[index];
        if depth == 0 && token.kind == Kind::Word && bytes[token.range.clone()].eq_ignore_ascii_case(b"AudioSettings") {
            if found.is_some() { return Err("发现多个AudioSettings块，未覆盖".into()); }
            let mut opening = index + 1;
            if list.get(opening).is_some_and(|item|item.kind == Kind::Word) { opening += 1; }
            if !list.get(opening).is_some_and(|item|item.kind == Kind::Symbol(b'{')) {
                return Err("AudioSettings块头格式不完整，未覆盖".into());
            }
            let mut brace_depth = 1usize;
            let mut brackets = 0usize;
            let mut cursor = opening + 1;
            let mut values = vec![None; KEYS.len()];
            while cursor < list.len() && brace_depth > 0 {
                let item = &list[cursor];
                match item.kind {
                    Kind::Symbol(b'{') => brace_depth += 1,
                    Kind::Symbol(b'}') => brace_depth -= 1,
                    Kind::Symbol(b'[') => brackets += 1,
                    Kind::Symbol(b']') => brackets = brackets.checked_sub(1).ok_or("声音配置方括号不匹配，未覆盖")?,
                    Kind::Word if brace_depth == 1 && brackets == 0
                        && list.get(cursor + 1).is_some_and(|next|next.kind == Kind::Symbol(b'=')) => {
                        if let Some(key) = KEYS.iter().position(|name|bytes[item.range.clone()].eq_ignore_ascii_case(name)) {
                            if values[key].is_some() {
                                return Err(format!("声音配置键{}重复，未覆盖", String::from_utf8_lossy(KEYS[key])));
                            }
                            let value = list.get(cursor + 2).filter(|value|matches!(value.kind, Kind::Word | Kind::Quoted))
                                .ok_or_else(||format!("声音配置键{}缺少有效值，未覆盖", String::from_utf8_lossy(KEYS[key])))?;
                            values[key] = Some(value.range.clone());
                            cursor += 2;
                        }
                    }
                    _ => (),
                }
                if brace_depth == 0 {
                    if brackets != 0 { return Err("声音配置方括号未结束，未覆盖".into()); }
                    found = Some(Block { close: item.range.start, values });
                    index = cursor + 1;
                    break;
                }
                cursor += 1;
            }
            if brace_depth != 0 { return Err("AudioSettings块未结束，未覆盖".into()); }
            continue;
        }
        match token.kind {
            Kind::Symbol(b'{') => depth += 1,
            Kind::Symbol(b'}') => depth = depth.checked_sub(1).ok_or("游戏配置花括号不匹配，未覆盖")?,
            _ => (),
        }
        index += 1;
    }
    if depth != 0 { return Err("游戏配置花括号未结束，未覆盖".into()); }
    Ok(found)
}

fn raw_value<'a>(bytes: &'a [u8], block: &Option<Block>, key: usize) -> Option<&'a [u8]> {
    block.as_ref()?.values[key].as_ref().map(|range|&bytes[range.clone()])
}

fn literal<'a>(original: &'a [u8], own: &Option<Block>, defaults: &'a [u8], fallback: &Option<Block>, key: usize) -> Option<&'a [u8]> {
    raw_value(original, own, key).or_else(||raw_value(defaults, fallback, key))
}

fn boolean(value: Option<&[u8]>, fallback: bool, name: &str) -> Result<bool, String> {
    match value {
        None => Ok(fallback),
        Some(value) if value == b"1" || value.eq_ignore_ascii_case(b"true") => Ok(true),
        Some(value) if value == b"0" || value.eq_ignore_ascii_case(b"false") => Ok(false),
        _ => Err(format!("声音配置{name}不是有效开关，未覆盖")),
    }
}

fn number(value: Option<&[u8]>, fallback: f64, name: &str) -> Result<f64, String> {
    match value {
        None => Ok(fallback),
        Some(value) => std::str::from_utf8(value).ok().and_then(|value|value.parse::<f64>().ok())
            .ok_or_else(||format!("声音配置{name}不是有效数值，未覆盖")),
    }
}

pub fn read_values(original: &[u8], defaults: &[u8]) -> Result<Values, String> {
    let own = audio_block(original)?;
    let fallback = audio_block(defaults)?;
    let get = |key| literal(original, &own, defaults, &fallback, key);
    let values = Values {
        music_on: boolean(get(0), true, "musicOn")?,
        ambient_on: boolean(get(1), true, "ambientOn")?,
        music_volume: number(get(2), 1.0, "musicVolume")?,
        sound_volume: number(get(3), 1.0, "soundVolume")?,
        voice_chat_enabled: boolean(get(4), true, "bVoiceChatEnabled")?,
        voice_chat_auto_mute: boolean(get(5), true, "bVChatAutoMuteEnabled")?,
        voice_chat_volume: number(get(6), 0.5, "voiceChatVolume")?,
        voice_chat_gain: number(get(7), 0.5, "voiceChatGain")?,
        user_music_enabled: boolean(get(8), false, "EnableUserMusic")?,
        user_music_on_startup: boolean(get(9), false, "UserMusicPlayOnStartup")?,
    };
    validate(&values)?;
    Ok(values)
}

pub fn directory(original: &[u8], defaults: &[u8]) -> Result<Option<Vec<u8>>, String> {
    let own = audio_block(original)?;
    let fallback = audio_block(defaults)?;
    Ok(literal(original, &own, defaults, &fallback, DIRECTORY).map(<[u8]>::to_vec))
}

fn encoded(values: &Values) -> [Vec<u8>; 10] {
    let boolean = |value: bool| if value { b"1".to_vec() } else { b"0".to_vec() };
    [boolean(values.music_on), boolean(values.ambient_on), values.music_volume.to_string().into_bytes(),
        values.sound_volume.to_string().into_bytes(), boolean(values.voice_chat_enabled),
        boolean(values.voice_chat_auto_mute), values.voice_chat_volume.to_string().into_bytes(),
        values.voice_chat_gain.to_string().into_bytes(), boolean(values.user_music_enabled),
        boolean(values.user_music_on_startup)]
}

fn check_directory(value: &[u8]) -> Result<(), String> {
    if value.is_empty() || value.iter().any(|byte|matches!(byte, b'\r' | b'\n' | 0)) {
        return Err("音乐目录值无效，未覆盖".into());
    }
    let list = tokens(value)?;
    if list.len() != 1 || !matches!(list[0].kind, Kind::Word | Kind::Quoted)
        || list[0].range != (0..value.len()) { return Err("音乐目录必须是单个完整值，未覆盖".into()); }
    Ok(())
}

pub fn patch(original: &[u8], before: &Values, next: &Values, directory: Option<&[u8]>) -> Result<Vec<u8>, String> {
    validate(before)?;
    // 游戏音乐/音效音量只读：旧客户端或直接调用也不能借保存其他设置改写它们。
    let mut effective = next.clone();
    effective.music_volume = before.music_volume;
    effective.sound_volume = before.sound_volume;
    validate(&effective)?;
    let next = &effective;
    if let Some(value) = directory { check_directory(value)?; }
    let block = audio_block(original)?;
    let new = encoded(next);
    let changed = [before.music_on != next.music_on, before.ambient_on != next.ambient_on,
        before.music_volume != next.music_volume, before.sound_volume != next.sound_volume,
        before.voice_chat_enabled != next.voice_chat_enabled, before.voice_chat_auto_mute != next.voice_chat_auto_mute,
        before.voice_chat_volume != next.voice_chat_volume, before.voice_chat_gain != next.voice_chat_gain,
        before.user_music_enabled != next.user_music_enabled, before.user_music_on_startup != next.user_music_on_startup];
    let newline = if original.windows(2).any(|pair|pair == b"\r\n") { b"\r\n".as_slice() } else { b"\n".as_slice() };
    let mut additions = Vec::new();
    let mut replacements: Vec<(Range<usize>, Vec<u8>)> = Vec::new();
    let new_document = original.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(original).iter().all(u8::is_ascii_whitespace);
    for key in 0..new.len() {
        if key == 2 || key == 3 { continue; }
        // 未知的自动播放默认值不通过保存其他设置被主动写入。
        if !changed[key] && !(new_document && key != STARTUP) { continue; }
        if let Some(range) = block.as_ref().and_then(|block|block.values[key].clone()) {
            replacements.push((range, new[key].clone()));
        } else {
            additions.extend_from_slice(b"   "); additions.extend_from_slice(KEYS[key]);
            additions.extend_from_slice(b" = "); additions.extend_from_slice(&new[key]); additions.extend_from_slice(newline);
        }
    }
    if let Some(value) = directory {
        if let Some(range) = block.as_ref().and_then(|block|block.values[DIRECTORY].clone()) {
            if &original[range.clone()] != value { replacements.push((range, value.to_vec())); }
        } else {
            additions.extend_from_slice(b"   UserMusicDirectory = "); additions.extend_from_slice(value); additions.extend_from_slice(newline);
        }
    }
    if !additions.is_empty() {
        if let Some(block) = &block {
            let line_start = original[..block.close].iter().rposition(|byte|*byte == b'\n').map_or(0, |index|index + 1);
            let insertion = if original[line_start..block.close].iter().all(u8::is_ascii_whitespace) { line_start } else { block.close };
            if insertion > 0 && original[insertion - 1] != b'\n' {
                let mut prefix = newline.to_vec(); prefix.extend(additions); additions = prefix;
            }
            replacements.push((insertion..insertion, additions));
        } else {
            let mut section = Vec::new();
            if !original.is_empty() && !original.ends_with(b"\n") { section.extend_from_slice(newline); }
            section.extend_from_slice(b"AudioSettings default_AudioSettings {"); section.extend_from_slice(newline);
            section.extend(additions); section.extend_from_slice(b"}"); section.extend_from_slice(newline);
            replacements.push((original.len()..original.len(), section));
        }
    }
    replacements.sort_by(|left, right|right.0.start.cmp(&left.0.start));
    let mut result = original.to_vec();
    for (range, value) in replacements { result.splice(range, value); }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_comments_other_blocks_and_gbk_bytes() {
        let mut original = b"\xef\xbb\xbf// AudioSettings ignored { }\r\nAudioSettings default_AudioSettings {\r\n   musicVolume = 0.8 // music keep\r\n   soundVolume = 0.7000 // sound keep\r\n   voiceChatVolume = 0.6 // keep\r\n   foreign = \"".to_vec();
        original.extend_from_slice(&[0x95, 0x5c, 0xb2, 0xe2]);
        original.extend_from_slice(b"\"\r\n}\r\nGeneralSettings other { name = \"AudioSettings { }\"; sub = { musicOn = 7 } }\r\n");
        let before = read_values(&original, b"").unwrap();
        let mut next = before.clone(); next.music_volume = 0.01; next.sound_volume = 0.99; next.voice_chat_volume = 0.25;
        let result = patch(&original, &before, &next, None).unwrap();
        let position = original.windows(3).position(|part|part == b"0.6").unwrap();
        let mut expected = original; expected.splice(position..position + 3, b"0.25".iter().copied());
        assert_eq!(result, expected);
    }

    #[test]
    fn missing_values_use_defaults_then_documented_fallback() {
        let own = b"AudioSettings x { musicVolume = 0.75 }";
        let defaults = b"AudioSettings y { soundVolume = 0.6 ambientOn = 0 UserMusicPlayOnStartup = 1 }";
        let values = read_values(own, defaults).unwrap();
        assert_eq!(values.music_volume, 0.75); assert_eq!(values.sound_volume, 0.6);
        assert!(!values.ambient_on); assert!(values.music_on); assert!(values.user_music_on_startup);
        assert_eq!(read_values(b"", b"").unwrap(), Values::default());
    }

    #[test]
    fn rejects_bad_ranges_and_ambiguous_configuration() {
        let before = Values::default();
        for value in [f64::NAN, f64::INFINITY, -0.1, 1.1] {
            let mut next = before.clone(); next.music_volume = value;
            assert!(validate(&next).is_err());
            next.music_volume = before.music_volume; next.voice_chat_gain = value;
            assert!(validate(&next).is_err()); assert!(patch(b"", &before, &next, None).is_err());
        }
        for bytes in [b"AudioSettings x { musicOn = 1 musicOn = 0 }".as_slice(),
            b"AudioSettings x { musicOn = 1 MuSiCoN = 0 }",
            b"AudioSettings x {} AudioSettings y {}",
            b"AudioSettings x { UserMusicDirectory = \"A\" UserMusicDirectory = \"B\" }"] {
            assert!(read_values(bytes, b"").is_err()); assert!(patch(bytes, &before, &before, None).is_err());
        }
    }

    #[test]
    fn adds_only_changed_missing_fields_and_keeps_unknown_startup_default() {
        let original = b"AudioSettings x {\n   musicVolume = 0.75\n   unknown = [ { musicOn = 7 } ]\n}\n";
        let before = read_values(original, b"").unwrap(); let mut next = before.clone(); next.user_music_enabled = true;
        let result = patch(original, &before, &next, None).unwrap();
        assert!(result.windows(b"EnableUserMusic = 1".len()).any(|part|part == b"EnableUserMusic = 1"));
        assert!(!result.windows(b"UserMusicPlayOnStartup".len()).any(|part|part == b"UserMusicPlayOnStartup"));
        assert!(!result.windows(b"soundVolume".len()).any(|part|part == b"soundVolume"));
        assert_eq!(patch(original, &before, &before, None).unwrap(), original);
        assert_eq!(read_values(&result, b"").unwrap(), next);
        let zero = b"AudioSettings x { voiceChatVolume = 0.000 }";
        let mut before_zero = read_values(zero, b"").unwrap(); let mut next_zero = before_zero.clone();
        next_zero.voice_chat_volume = -0.0; before_zero.voice_chat_volume = 0.0;
        assert_eq!(patch(zero, &before_zero, &next_zero, None).unwrap(), zero);
    }

    #[test]
    fn restores_original_quoted_directory_token_without_decoding() {
        let mut token = b"\"D:/".to_vec(); token.extend_from_slice(&[0xd2, 0xf4, 0xc0, 0xd6]); token.extend_from_slice(b"/\"");
        let mut original = b"AudioSettings x {\r\n   UserMusicDirectory = ".to_vec(); original.extend_from_slice(&token); original.extend_from_slice(b" // path\r\n}\r\n");
        let before = read_values(&original, b"").unwrap();
        assert_eq!(directory(&original, b"").unwrap(), Some(token.clone()));
        let changed = patch(&original, &before, &before, Some(b"\"G:/UserMusic/Managed/\"")).unwrap();
        let restored = patch(&changed, &before, &before, Some(&token)).unwrap();
        assert_eq!(restored, original);
        assert!(patch(&original, &before, &before, Some(b"\"x\"\n musicOn = 0")).is_err());
    }

    #[test]
    fn creates_audio_block_for_new_document_and_preserves_existing_bytes_when_appending() {
        let before = Values::default(); let mut next = before.clone(); next.music_on = false;
        let created = patch(b"", &before, &next, Some(b"\"G:/UserMusic/\"")).unwrap();
        assert!(created.starts_with(b"AudioSettings default_AudioSettings {"));
        assert_eq!(read_values(&created, b"").unwrap(), next);
        assert!(!created.windows(b"musicVolume".len()).any(|part|part == b"musicVolume"));
        assert!(!created.windows(b"soundVolume".len()).any(|part|part == b"soundVolume"));
        assert!(!created.windows(b"UserMusicPlayOnStartup".len()).any(|part|part == b"UserMusicPlayOnStartup"));
        let existing = b"GeneralSettings x { untouched = 1 }";
        let appended = patch(existing, &before, &next, None).unwrap();
        assert!(appended.starts_with(existing)); assert_eq!(read_values(&appended, b"").unwrap().music_on, false);
    }

    #[test]
    fn never_writes_music_or_sound_volume_from_old_or_malicious_requests() {
        let original = b"AudioSettings x {\r\n   musicVolume = 0.8000 // music\r\n   soundVolume = 7.5e-1 // effect\r\n   ambientOn = 1\r\n}\r\n";
        let before = read_values(original, b"").unwrap();
        for (music, sound) in [(0.1, 0.2), (f64::NAN, f64::INFINITY), (-1.0, 3.0)] {
            let mut next = before.clone(); next.music_volume = music; next.sound_volume = sound; next.ambient_on = false;
            let result = patch(original, &before, &next, None).unwrap();
            let mut expected = original.to_vec();
            let position = original.windows(b"ambientOn = 1".len()).position(|part|part == b"ambientOn = 1").unwrap();
            expected[position + b"ambientOn = ".len()] = b'0';
            assert_eq!(result, expected);
        }
        let before = Values::default(); let mut next = before.clone();
        next.music_volume = 0.25; next.sound_volume = 0.75;
        let created = patch(b"", &before, &next, None).unwrap();
        assert!(!created.windows(b"musicVolume".len()).any(|part|part == b"musicVolume"));
        assert!(!created.windows(b"soundVolume".len()).any(|part|part == b"soundVolume"));
        let actual = read_values(&created, b"").unwrap();
        assert_eq!(actual.music_volume, before.music_volume); assert_eq!(actual.sound_volume, before.sound_volume);
    }
}
