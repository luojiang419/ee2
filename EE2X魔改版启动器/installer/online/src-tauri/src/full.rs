use super::*;
use std::io::{Seek, SeekFrom};

// PE 映像之后依次存放微软 WebView2 离线运行库和已发布的 7z。
fn read_part(web: bool, mut out: impl Write) -> Result<()> {
    let mut file = package::locked(&std::env::current_exe()?)?;
    let web_size: u64 = env!("EE2X_WEB_SIZE").parse()?;
    let len = if web { web_size } else { archive_size() };
    let hash = if web {
        env!("EE2X_WEB_SHA")
    } else {
        ARCHIVE_HASH
    };
    let start = file
        .metadata()?
        .len()
        .checked_sub(archive_size() + if web { web_size } else { 0 })
        .context("完整安装包被截断")?;
    file.seek(SeekFrom::Start(start))?;
    let mut input = file.take(len);
    let mut digest = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    while input.limit() > 0 {
        let n = input.read(&mut buf)?;
        ensure!(n != 0, "内置文件不完整");
        digest.update(&buf[..n]);
        out.write_all(&buf[..n])?;
    }
    ensure!(
        format!("{:x}", digest.finalize()) == hash,
        "内置文件校验失败，请重新获取完整安装器"
    );
    Ok(())
}

pub fn verify_bundle() -> Result<()> {
    read_part(true, std::io::sink())?;
    read_part(false, std::io::sink())
}

pub fn extract(stage: &Path, path: &Path) -> Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(stage)?;
    read_part(false, &mut temp)?;
    temp.persist(path)?;
    Ok(())
}

pub fn runtime() -> Result<()> {
    if tauri::webview_version().is_ok() {
        return Ok(());
    }
    let work = tempfile::tempdir()?;
    let exe = work
        .path()
        .join("MicrosoftEdgeWebView2RuntimeInstallerX64.exe");
    read_part(true, File::create_new(&exe)?)?;
    let _lock = package::locked(&exe)?;
    Command::new(&exe).args(["/silent", "/install"]).status()?;
    tauri::webview_version()?;
    Ok(())
}
