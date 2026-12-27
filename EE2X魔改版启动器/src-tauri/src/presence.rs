use crate::screen_probe;
use serde_json::json;
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const TRANSITION_HOLD: Duration = Duration::from_secs(30);
/// 服务器把它当作“没有明确状态”：先沿用上一状态，随后显示待确认，不会冒充大厅或在线。
const UNKNOWN_STATUS: &str = "状态待确认";

#[derive(Debug, Clone)]
pub(crate) struct PresenceSample {
    pub phase: &'static str,
    pub status: &'static str,
    pub process_id: Option<u32>,
    pub screen_vtable: Option<u32>,
    pub reason: &'static str,
}

impl PresenceSample {
    pub fn evidence_json(&self) -> String {
        let mut obj = json!({
            "phase": self.phase,
            "status": self.status,
            "reason": self.reason,
        });
        if let Some(pid) = self.process_id {
            obj["processId"] = json!(pid);
        }
        if let Some(vt) = self.screen_vtable {
            obj["screenVtable"] = json!(format!("0x{vt:08X}"));
        }
        obj.to_string()
    }
}

pub(crate) fn status_for_phase(phase: &str) -> Option<&'static str> {
    match phase {
        "offline" => Some("在线"),
        "menu" | "lobby" | "endgame" => Some("大厅"),
        "room" => Some("房间内"),
        "singleplayer_setup" => Some("人机局"),
        "playing" => Some("游戏中"),
        _ => None,
    }
}

fn phase_rank(phase: &str) -> u8 {
    match phase {
        "playing" => 5,
        "room" => 4,
        "singleplayer_setup" => 3,
        "lobby" => 2,
        "endgame" => 2,
        "menu" => 1,
        _ => 0,
    }
}

#[derive(Clone, Copy)]
struct LastPidPhase {
    pid: u32,
    phase: &'static str,
    at: Instant,
}

fn last_pid_phase() -> &'static Mutex<Option<LastPidPhase>> {
    static LAST: OnceLock<Mutex<Option<LastPidPhase>>> = OnceLock::new();
    LAST.get_or_init(|| Mutex::new(None))
}

fn remember_pid_phase(pid: u32, phase: &'static str) {
    if let Ok(mut guard) = last_pid_phase().lock() {
        *guard = Some(LastPidPhase { pid, phase, at: Instant::now() });
    }
}

/// within 为空时，只要还是同一个游戏进程就沿用。
fn recall_pid_phase(pid: u32, within: Option<Duration>) -> Option<&'static str> {
    let guard = last_pid_phase().lock().ok()?;
    let entry = (*guard)?;
    (entry.pid == pid && within.is_none_or(|limit| entry.at.elapsed() <= limit)).then_some(entry.phase)
}

fn clear_pid_phase() {
    if let Ok(mut guard) = last_pid_phase().lock() {
        *guard = None;
    }
}

fn normalize_path_prefix(root: &Path) -> Option<String> {
    let text = root.to_string_lossy();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let full = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let cleaned = full
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();
    if cleaned.is_empty() {
        None
    } else {
        Some(format!("{cleaned}\\"))
    }
}

fn path_matches_prefix(exe: &Path, prefix: &str) -> bool {
    let cleaned = exe
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_ascii_lowercase();
    cleaned.starts_with(prefix)
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
                PROCESS_VM_READ,
            },
        },
    };

    #[link(name = "kernel32")]
    extern "system" {
        fn ReadProcessMemory(
            h_process: HANDLE,
            lp_base_address: *const core::ffi::c_void,
            lp_buffer: *mut core::ffi::c_void,
            n_size: usize,
            lp_number_of_bytes_read: *mut usize,
        ) -> i32;
    }

    struct HandleGuard(HANDLE);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                unsafe { CloseHandle(self.0) };
            }
        }
    }

    fn process_image_path(pid: u32) -> Option<PathBuf> {
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return None;
        }
        let _guard = HandleGuard(handle);
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len) };
        if ok == 0 || len == 0 {
            return None;
        }
        Some(PathBuf::from(OsString::from_wide(&buf[..len as usize])))
    }

    pub fn list_game_processes() -> Vec<(u32, Option<PathBuf>)> {
        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() {
            return Vec::new();
        }
        let _guard = HandleGuard(snapshot);
        let mut entry: PROCESSENTRY32W = unsafe { std::mem::zeroed() };
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut out = Vec::new();
        if unsafe { Process32FirstW(snapshot, &mut entry) } != 0 {
            loop {
                let end = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                if name.eq_ignore_ascii_case("EE2X.exe") {
                    out.push((entry.th32ProcessID, process_image_path(entry.th32ProcessID)));
                }
                if unsafe { Process32NextW(snapshot, &mut entry) } == 0 {
                    break;
                }
            }
        }
        out
    }

    struct GameMemory(HandleGuard);
    impl crate::screen_probe::Memory for GameMemory {
        fn read(&self, address: u32, buffer: &mut [u8]) -> bool {
            let mut read = 0usize;
            let ok = unsafe {
                ReadProcessMemory(
                    self.0 .0,
                    address as usize as *const core::ffi::c_void,
                    buffer.as_mut_ptr() as *mut core::ffi::c_void,
                    buffer.len(),
                    &mut read,
                )
            };
            ok != 0 && read == buffer.len()
        }
    }

    pub fn read_screen(pid: u32) -> Result<Option<crate::screen_probe::Screen>, &'static str> {
        let handle = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return Err("open_process_denied");
        }
        crate::screen_probe::read(&GameMemory(HandleGuard(handle)), pid)
    }
}

pub(crate) fn probe_game_presence(game_dir: &Path) -> PresenceSample {
    #[cfg(not(windows))]
    {
        let _ = game_dir;
        return PresenceSample {
            phase: "offline",
            status: "在线",
            process_id: None,
            screen_vtable: None,
            reason: "non_windows",
        };
    }

    #[cfg(windows)]
    {
        let all = win::list_game_processes();
        if all.is_empty() {
            clear_pid_phase();
            return PresenceSample {
                phase: "offline",
                status: "在线",
                process_id: None,
                screen_vtable: None,
                reason: "no_game_process",
            };
        }

        let prefix = normalize_path_prefix(game_dir);
        let scoped: Vec<(u32, Option<PathBuf>)> = match prefix.as_deref() {
            Some(p) => {
                let matched: Vec<_> = all
                    .iter()
                    .filter(|(_, path)| path.as_deref().is_some_and(|exe| path_matches_prefix(exe, p)))
                    .cloned()
                    .collect();
                if matched.is_empty() { all } else { matched }
            }
            None => all,
        };

        // 游戏每次更新都会改动文件，因此不核对文件和哈希，只看运行中的画面对象是什么类。
        let mut best: Option<PresenceSample> = None;
        let mut fallback_reason = "launcher_window_only";
        // 根目录入口只是启动窗口。补丁目录下的进程才是游戏本体，读不出它的画面时必须如实说不知道。
        let engine = scoped.iter().find(|(_, path)| path.as_deref().is_none_or(|exe| {
            exe.to_string_lossy().to_ascii_lowercase().contains("\\unofficial patch files\\")
        })).map(|(pid, _)| *pid);
        let fallback_pid = engine.unwrap_or(scoped[0].0);

        for (pid, _) in scoped {
            let (screen, error) = match win::read_screen(pid) {
                Ok(screen) => (screen, None),
                Err(error) => (None, Some(error)),
            };
            let known = screen.as_ref().and_then(|screen| screen_probe::phase_for_class(&screen.class));
            let (phase, reason) = if let Some(phase) = known {
                remember_pid_phase(pid, phase);
                (Some(phase), if screen.as_ref().is_some_and(|screen| screen.relocated) { "screen_class_relocated" } else { "screen_class" })
            } else if screen.is_some() {
                // 加载、设置等过渡画面：沿用进入前的状态，刚启动时视为在菜单。
                (Some(recall_pid_phase(pid, None).unwrap_or("menu")), "held_other_screen")
            } else {
                (recall_pid_phase(pid, Some(TRANSITION_HOLD)), if error.is_some() { "held_read_error" } else { "held_screen_transition" })
            };
            let Some(phase) = phase else {
                if engine == Some(pid) { fallback_reason = error.unwrap_or("screen_empty"); }
                continue;
            };
            if best.as_ref().is_none_or(|b| phase_rank(phase) > phase_rank(b.phase)) {
                best = Some(PresenceSample {
                    phase,
                    status: status_for_phase(phase).unwrap_or(UNKNOWN_STATUS),
                    process_id: Some(pid),
                    screen_vtable: screen.map(|screen| screen.vtable),
                    reason,
                });
            }
        }

        best.unwrap_or(PresenceSample {
            phase: if engine.is_some() { "unknown" } else { "menu" },
            status: if engine.is_some() { UNKNOWN_STATUS } else { "大厅" },
            process_id: Some(fallback_pid),
            screen_vtable: None,
            reason: fallback_reason,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_known_screen_has_a_status() {
        for (class, status) in [("MainScreen_Imp", "大厅"), ("ScreenPlayerSkirmish_Imp", "人机局"),
            ("MPScreen_LANLobby_Imp", "大厅"), ("MPScreen_Node_Imp", "房间内"), ("MPScreen_Host_Imp", "房间内"),
            ("UIScreenMain_Imp", "游戏中"), ("UIScreenEndGameStats", "大厅")] {
            assert_eq!(screen_probe::phase_for_class(class).and_then(status_for_phase), Some(status));
        }
        assert_eq!(screen_probe::phase_for_class("ProgressScreen_Imp"), None);
    }

    #[test]
    fn recalls_phase_for_same_pid_and_clears_on_exit() {
        remember_pid_phase(4242, "playing");
        assert_eq!(recall_pid_phase(4242, None), Some("playing"));
        assert_eq!(recall_pid_phase(9999, None), None);
        clear_pid_phase();
        assert_eq!(recall_pid_phase(4242, None), None);
    }
}
