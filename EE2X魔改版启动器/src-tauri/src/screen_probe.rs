//! 识别游戏当前画面，不依赖程序文件、哈希或虚表地址。
//!
//! 游戏由 MSVC 编译并保留类名：对象 → 虚表 → 虚表前 4 字节的定位器 → 类型描述 → 类名。
//! 正常情况下直接读固定指针处的画面对象。指针搬家时，按类名在程序映像中重新找到它。
use std::{
    collections::{HashMap, HashSet},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const SCREEN_PTR: u32 = 0xDD4BCC;
const IMAGE_BASE: u32 = 0x400000;
const RESCAN: Duration = Duration::from_secs(10);

pub(crate) trait Memory {
    fn read(&self, address: u32, buffer: &mut [u8]) -> bool;
    fn u32(&self, address: u32) -> Option<u32> {
        let mut bytes = [0; 4];
        self.read(address, &mut bytes).then(|| u32::from_le_bytes(bytes))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Screen {
    pub class: String,
    pub vtable: u32,
    pub relocated: bool,
}

/// 画面类名对应的阶段。未列出的画面（加载、设置、过场动画）沿用进入前的状态。
const SCREENS: [(&str, &str); 22] = [
    ("MainScreen_Imp", "menu"),
    ("MPScreen_Main_Imp", "menu"),
    ("MPScreen_GameSpyLogin_Imp", "menu"),
    ("ScreenSinglePlayer_Imp", "menu"),
    ("ScreenCampaign_Imp", "menu"),
    ("ScreenCredits_Imp", "menu"),
    ("ScreenCustomCiv_Imp", "menu"),
    ("ScreenCustomQuickStart_Imp", "menu"),
    ("ToolsScreen_Imp", "menu"),
    ("ScreenPlayerSkirmish_Imp", "singleplayer_setup"),
    ("QuickStartScreen_Imp", "singleplayer_setup"),
    ("MPScreen_LANLobby_Imp", "lobby"),
    ("MPScreen_GameSpyLobby_Imp", "lobby"),
    ("MPScreen_Host_Imp", "room"),
    ("MPScreen_Node_Imp", "room"),
    ("MPScreen_Host_GameSpy_Imp", "room"),
    ("MPScreen_Node_GameSpy_Imp", "room"),
    ("MPScreen_TOWHost", "room"),
    ("MPScreen_TOWNode", "room"),
    ("UIScreenMain_Imp", "playing"),
    ("UIScreenFullmap_Imp", "playing"),
    ("UIScreenEndGameStats", "endgame"),
];

pub(crate) fn phase_for_class(class: &str) -> Option<&'static str> {
    SCREENS.iter().find(|(name, _)| *name == class).map(|(_, phase)| *phase)
}

/// 读取对象的类名；任何一环不符都返回 None。
fn class_of(memory: &impl Memory, object: u32) -> Option<(String, u32)> {
    if object < 0x10000 || object % 4 != 0 { return None; }
    let vtable = memory.u32(object)?;
    if vtable < 0x10000 || vtable % 4 != 0 { return None; }
    let locator = memory.u32(vtable - 4)?;
    if memory.u32(locator)? != 0 { return None; }
    let descriptor = memory.u32(locator.checked_add(12)?)?;
    let mut name = [0; 96];
    if !memory.read(descriptor.checked_add(8)?, &mut name) { return None; }
    let end = name.iter().position(|byte| *byte == 0)?;
    let class = std::str::from_utf8(&name[..end]).ok()?.strip_prefix(".?AV")?.strip_suffix("@@")?;
    Some((class.to_owned(), vtable))
}

fn screen_at(memory: &impl Memory, slot: u32) -> Option<Screen> {
    let object = memory.u32(slot)?;
    let (class, vtable) = class_of(memory, object)?;
    // 两次读取一致才采信，避免切换画面时读到一半。
    (class.contains("Screen") && memory.u32(slot) == Some(object) && memory.u32(object) == Some(vtable))
        .then_some(Screen { class, vtable, relocated: slot != SCREEN_PTR })
}

struct Section { address: u32, bytes: Vec<u8>, writable: bool, code: bool }

fn image(memory: &impl Memory) -> Option<Vec<Section>> {
    let mut head = vec![0; 4096];
    if !memory.read(IMAGE_BASE, &mut head) { return None; }
    let word = |at: usize| Some(u16::from_le_bytes(head.get(at..at + 2)?.try_into().ok()?));
    let long = |at: usize| Some(u32::from_le_bytes(head.get(at..at + 4)?.try_into().ok()?));
    if word(0)? != 0x5A4D { return None; }
    let pe = long(0x3C)? as usize;
    if long(pe)? != 0x4550 { return None; }
    let table = pe + 24 + word(pe + 20)? as usize;
    let mut out = Vec::new();
    for index in 0..word(pe + 6)?.min(32) as usize {
        let at = table + 40 * index;
        let (size, rva, flags) = (long(at + 8)?, long(at + 12)?, long(at + 36)?);
        if size == 0 || size > 0x400_0000 { continue; }
        let address = IMAGE_BASE.checked_add(rva)?;
        let mut bytes = vec![0; size as usize];
        for (page, chunk) in bytes.chunks_mut(4096).enumerate() {
            // 不可读的页保持为零。
            if !memory.read(address + page as u32 * 4096, chunk) { chunk.fill(0); }
        }
        out.push(Section { address, bytes, writable: flags & 0x8000_0000 != 0, code: flags & 0x2000_0000 != 0 });
    }
    Some(out)
}

fn words(section: &Section) -> impl Iterator<Item = (u32, u32)> + '_ {
    section.bytes.chunks_exact(4).enumerate()
        .map(|(index, word)| (section.address + index as u32 * 4, u32::from_le_bytes(word.try_into().unwrap())))
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    let mut from = 0;
    while let Some(at) = haystack.get(from..)?.iter().position(|byte| *byte == needle[0]) {
        if haystack[from + at..].starts_with(needle) { return Some(from + at); }
        from += at + 1;
    }
    None
}

/// 在程序映像中找到所有指向画面对象的全局变量，按代码引用次数从多到少排列。
pub(crate) fn locate(memory: &impl Memory) -> Vec<(u32, usize)> {
    let Some(sections) = image(memory) else { return Vec::new(); };
    let mut descriptors = HashSet::new();
    for (class, _) in SCREENS {
        let name = format!(".?AV{class}@@\0");
        for section in &sections {
            let mut from = 0;
            while let Some(at) = find(&section.bytes[from..], name.as_bytes()) {
                descriptors.insert((section.address + (from + at) as u32).wrapping_sub(8));
                from += at + 1;
            }
        }
    }
    if descriptors.is_empty() { return Vec::new(); }
    let mut locators = HashSet::new();
    for section in &sections {
        for (address, value) in words(section) {
            if descriptors.contains(&value) { locators.insert(address.wrapping_sub(12)); }
        }
    }
    let mut vtables = HashSet::new();
    for section in &sections {
        for (address, value) in words(section) {
            if locators.contains(&value) { vtables.insert(address.wrapping_add(4)); }
        }
    }
    let mut seen = HashMap::new();
    let mut slots = HashMap::new();
    for section in sections.iter().filter(|section| section.writable) {
        for (address, value) in words(section) {
            if value < 0x10000 || value % 4 != 0 { continue; }
            if *seen.entry(value).or_insert_with(|| memory.u32(value).is_some_and(|word| vtables.contains(&word))) {
                slots.insert(address, 0usize);
            }
        }
    }
    if slots.is_empty() { return Vec::new(); }
    for section in sections.iter().filter(|section| section.code) {
        for word in section.bytes.windows(4) {
            if let Some(count) = slots.get_mut(&u32::from_le_bytes(word.try_into().unwrap())) { *count += 1; }
        }
    }
    let mut out: Vec<_> = slots.into_iter().collect();
    out.sort_by_key(|(address, count)| (std::cmp::Reverse(*count), *address));
    out
}

#[derive(Default)]
struct State { confirmed: bool, slot: Option<u32>, candidate: Option<u32>, scanned: Option<Instant> }

/// 读取当前画面。Ok(None) 表示画面位置已确认，但暂时没有画面对象（切换中）。
pub(crate) fn read(memory: &impl Memory, pid: u32) -> Result<Option<Screen>, &'static str> {
    static STATES: OnceLock<Mutex<HashMap<u32, State>>> = OnceLock::new();
    let mut states = STATES.get_or_init(Default::default).lock().map_err(|_| "state_poisoned")?;
    if states.len() > 16 && !states.contains_key(&pid) { states.clear(); }
    read_with(memory, states.entry(pid).or_default(), RESCAN)
}

fn read_with(memory: &impl Memory, state: &mut State, rescan: Duration) -> Result<Option<Screen>, &'static str> {
    // 原位置始终优先，重新定位的结果不会盖过它。
    if let Some(screen) = screen_at(memory, SCREEN_PTR) {
        *state = State { confirmed: true, ..State::default() };
        return Ok(Some(screen));
    }
    if state.confirmed { return Ok(None); }
    if let Some(slot) = state.slot { return Ok(screen_at(memory, slot)); }
    if state.scanned.is_some_and(|at| at.elapsed() < rescan) { return Err("screen_not_located"); }
    let found = locate(memory).first().map(|(slot, _)| *slot);
    state.scanned = Some(Instant::now());
    // 游戏启动途中也会短暂读不到原位置，连续两次定位一致才采用。
    if found.is_some() && found == state.candidate {
        state.slot = found;
        return Ok(found.and_then(|slot| screen_at(memory, slot)));
    }
    state.candidate = found;
    Err("screen_not_located")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 按真实布局搭建的最小程序：PE 头、代码、只读数据和可写数据各一节。
    struct Fake { image: Vec<u8>, heap: Vec<u8> }
    const HEAP: u32 = 0x2000_0000;
    impl Fake {
        fn new(shift: u32) -> Self {
            let mut fake = Self { image: vec![0; 0xA00000], heap: vec![0; 0x1000] };
            fake.put(0x400000, 0x5A4D);
            fake.put(0x40003C, 0x80);
            fake.put(0x400080, 0x4550);
            fake.put(0x400086, 3);
            fake.put(0x400094, 0xE0);
            for (index, (rva, size, flags)) in
                [(0x1000, 0x1000, 0x6000_0020u32), (0x2000, 0x3000, 0x4000_0040), (0x9D0000, 0x8000, 0xC000_0040)].into_iter().enumerate() {
                let at = 0x400080 + 24 + 0xE0 + 40 * index as u32;
                fake.put(at + 8, size);
                fake.put(at + 12, rva);
                fake.put(at + 36, flags);
            }
            // 当前画面指针被代码引用三次，另一个常驻画面对象只被引用一次。
            for index in 0..3 { fake.put(0x401001 + 8 * index, SCREEN_PTR + shift); }
            fake.put(0x401101, 0xDD1000);
            fake
        }
        fn put(&mut self, address: u32, value: u32) {
            let (bytes, at) = if address >= HEAP { (&mut self.heap, address - HEAP) } else { (&mut self.image, address - IMAGE_BASE) };
            bytes[at as usize..at as usize + 4].copy_from_slice(&value.to_le_bytes());
        }
        /// 在给定编号处放置一个类，并让 slot 指向它的对象。
        fn show(&mut self, slot: u32, index: u32, class: &str) {
            let base = 0x402000 + 0x100 * index;
            let object = HEAP + 0x10 * (index + 1);
            self.put(base + 12, base + 0x20);
            let name = format!(".?AV{class}@@\0");
            let at = (base + 0x28 - IMAGE_BASE) as usize;
            self.image[at..at + name.len()].copy_from_slice(name.as_bytes());
            self.put(base + 0x80, base);
            self.put(object, base + 0x84);
            self.put(slot, object);
        }
    }
    impl Memory for Fake {
        fn read(&self, address: u32, buffer: &mut [u8]) -> bool {
            let (bytes, at) = if address >= HEAP { (&self.heap, address - HEAP) }
                else if address >= IMAGE_BASE { (&self.image, address - IMAGE_BASE) } else { return false; };
            let Some(source) = bytes.get(at as usize..at as usize + buffer.len()) else { return false; };
            buffer.copy_from_slice(source);
            true
        }
    }
    fn phase(fake: &Fake, state: &mut State) -> Option<&'static str> {
        read_with(fake, state, Duration::ZERO).ok().flatten().and_then(|screen| phase_for_class(&screen.class))
    }

    #[test]
    fn follows_every_known_screen_by_class_name() {
        for (class, expected) in [("MainScreen_Imp", "menu"), ("ScreenPlayerSkirmish_Imp", "singleplayer_setup"),
            ("MPScreen_LANLobby_Imp", "lobby"), ("MPScreen_Node_Imp", "room"), ("MPScreen_Host_Imp", "room"),
            ("UIScreenMain_Imp", "playing"), ("UIScreenEndGameStats", "endgame")] {
            for index in [0, 5] {
                let mut fake = Fake::new(0);
                fake.show(SCREEN_PTR, index, class);
                assert_eq!(phase(&fake, &mut State::default()), Some(expected));
            }
        }
    }

    #[test]
    fn relocates_moved_pointer_and_prefers_the_current_screen() {
        let mut fake = Fake::new(0x40);
        let mut state = State::default();
        fake.show(0xDD1000, 1, "ScreenPlayerSkirmish_Imp");
        fake.show(SCREEN_PTR + 0x40, 2, "UIScreenMain_Imp");
        assert_eq!(phase(&fake, &mut state), None);
        assert_eq!(phase(&fake, &mut state), Some("playing"));
        fake.show(SCREEN_PTR + 0x40, 3, "UIScreenEndGameStats");
        assert_eq!(phase(&fake, &mut state), Some("endgame"));
    }

    #[test]
    fn original_pointer_wins_after_a_slow_start() {
        let mut fake = Fake::new(0);
        let mut state = State::default();
        fake.show(0xDD1000, 1, "ScreenPlayerSkirmish_Imp");
        phase(&fake, &mut state);
        phase(&fake, &mut state);
        fake.show(SCREEN_PTR, 2, "MainScreen_Imp");
        assert_eq!(phase(&fake, &mut state), Some("menu"));
        fake.put(SCREEN_PTR, 0);
        assert_eq!(read_with(&fake, &mut state, Duration::ZERO), Ok(None));
    }

    #[test]
    fn unrelated_objects_are_never_reported() {
        let mut fake = Fake::new(0);
        fake.show(SCREEN_PTR, 0, "TerritoryManager");
        assert_eq!(phase(&fake, &mut State::default()), None);
        fake.put(SCREEN_PTR, 0xFFFF_FFFC);
        assert_eq!(phase(&fake, &mut State::default()), None);
    }
}
