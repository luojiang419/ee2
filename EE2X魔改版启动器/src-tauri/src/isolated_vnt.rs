use super::*;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::System::{
    JobObjects::*, SystemServices::JOB_OBJECT_ASSIGN_PROCESS, Threading::GetCurrentProcess,
};

const HELPER: &str = "--start-isolated-vnt";
static JOB: Mutex<Option<OwnedHandle>> = Mutex::new(None);

fn wide(name: &str) -> Vec<u16> {
    name.encode_utf16().chain(Some(0)).collect()
}

// 提权助手先加入作业，再创建 VNT。启动器退出时 Windows 关闭最后一个句柄，
// 即使测试强制终止启动器，也会回收这个作业中的 VNT。
pub(super) fn run_helper() -> Option<Result<()>> {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(HELPER)) {
        return None;
    }
    Some((|| {
        let name = args.next().ok_or_else(|| anyhow!("缺少测试作业名"))?;
        let name: Vec<u16> = name.encode_wide().chain(Some(0)).collect();
        unsafe {
            let job = OpenJobObjectW(JOB_OBJECT_ASSIGN_PROCESS, 0, name.as_ptr());
            if job.is_null() {
                return Err(std::io::Error::last_os_error().into());
            }
            let job = OwnedHandle::from_raw_handle(job);
            if AssignProcessToJobObject(job.as_raw_handle(), GetCurrentProcess()) == 0 {
                return Err(std::io::Error::last_os_error().into());
            }
        }
        let dir = std::env::current_dir()?;
        spawn_hidden_process(
            &dir.join("vnt-cli.exe"),
            &["-f", "vnt-tun.yaml"],
            Some(&dir),
        )?;
        Ok(())
    })())
}

pub(super) fn stop() {
    JOB.lock().unwrap().take();
}

pub(super) fn owns_job() -> bool {
    JOB.lock().unwrap().is_some()
}

fn has_processes() -> bool {
    let guard = JOB.lock().unwrap();
    let Some(job) = guard.as_ref() else {
        return false;
    };
    unsafe {
        let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();
        let ok = QueryInformationJobObject(
            job.as_raw_handle(),
            JobObjectBasicAccountingInformation,
            &mut info as *mut _ as _,
            std::mem::size_of_val(&info) as u32,
            std::ptr::null_mut(),
        );
        ok != 0 && info.ActiveProcesses != 0
    }
}

pub(super) async fn finish() {
    let deadline = Instant::now() + Duration::from_secs(2);
    while has_processes() && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    stop();
}

pub(super) fn start(dir: &Path) -> Result<()> {
    stop();
    let mut nonce = [0; 16];
    getrandom::fill(&mut nonce).map_err(|error| anyhow!("无法生成测试作业名：{error}"))?;
    let name = format!("Local\\EE2X-VNT-{:032x}", u128::from_ne_bytes(nonce));
    let job = unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), wide(&name).as_ptr());
        if raw.is_null() {
            return Err(std::io::Error::last_os_error().into());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            &limits as *const _ as _,
            std::mem::size_of_val(&limits) as u32,
        ) == 0
        {
            return Err(std::io::Error::last_os_error().into());
        }
        job
    };
    let script = format!(
        "$ErrorActionPreference='Stop'; $p=Start-Process -FilePath '{}' -ArgumentList @('{}','{}') -WorkingDirectory '{}' -WindowStyle Hidden -Verb RunAs -PassThru; $p.WaitForExit(); exit $p.ExitCode",
        powershell_quote(&std::env::current_exe()?.to_string_lossy()), HELPER, name,
        powershell_quote(&dir.to_string_lossy()),
    );
    let (ok, _, error) = run_hidden_command_with_status(
        "powershell.exe",
        &["-NoProfile", "-Command", &script],
        None,
    )?;
    if !ok {
        return Err(anyhow!("无法启动隔离测试 VNT：{error}"));
    }
    *JOB.lock().unwrap() = Some(job);
    Ok(())
}
