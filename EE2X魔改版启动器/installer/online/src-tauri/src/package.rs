use super::*;

use std::os::windows::fs::{MetadataExt, OpenOptionsExt};

pub fn paths(dir: &str) -> Result<(PathBuf, PathBuf)> {
    let dir = dir.trim().replace('/', "\\");
    let bytes = dir.as_bytes();
    ensure!(
        bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && &bytes[1..3] == b":\\"
            && dir[3..].split('\\').all(|s| !s.ends_with(['.', ' '])
                && !s.contains(['<', '>', ':', '"', '|', '?', '*', '\n', '\r'])),
        "请选择本地磁盘上的有效绝对路径"
    );
    let mut base = PathBuf::from(dir);
    if base
        .file_name()
        .is_some_and(|s| s.eq_ignore_ascii_case("Empire Earth II"))
    {
        base.pop();
    }
    if base
        .file_name()
        .is_some_and(|n| n.eq_ignore_ascii_case("GAME"))
    {
        base.push("MG");
    }
    ensure!(
        base.to_string_lossy().encode_utf16().count() < 110,
        "路径过长，请选择较短的安装位置"
    );
    Ok((
        base.join("Empire Earth II"),
        base.join("EE2X-Mod-OnlineSetup"),
    ))
}

pub fn stage_name() -> &'static str {
    if cfg!(feature = "full") {
        "EE2X-Mod-Full.7z.part"
    } else {
        &current().package
    }
}
pub fn prepare(game: &Path, stage: &Path) -> Result<()> {
    guard(game)?;
    for path in [game, stage] {
        fs::create_dir_all(path)
            .with_context(|| format!("无法创建 {}，请检查盘符和权限", path.display()))?;
        ensure!(
            fs::symlink_metadata(path)?.file_attributes() & 0x400 == 0,
            "请选择普通文件夹，不能使用链接或目录联接"
        );
        tempfile::NamedTempFile::new_in(path)
            .with_context(|| format!("无法写入 {}", path.display()))?;
    }
    let p = stage.join(stage_name());
    if let Ok(m) = fs::symlink_metadata(&p) {
        ensure!(
            m.is_file() && m.file_attributes() & 0x400 == 0,
            "暂存文件异常，请更换安装位置"
        );
    }
    let cached = size(&p);
    let remaining = if cfg!(feature = "full") {
        archive_size()
    } else if cached > current().size {
        current().size
    } else {
        current().size - cached
    };
    let gib = 1u64 << 30;
    let same = stage.components().next() == local().components().next();
    let need = remaining + current().expanded + gib + if same { gib } else { 0 };
    ensure!(
        free(stage) >= need,
        "安装盘空间不足，请预留 {:.1} GB",
        need as f64 / 1e9
    );
    ensure!(free(&local()) >= gib, "系统盘需为启动器预留 1 GB");
    Ok(())
}

include!("deploy.rs");

fn execute(
    app: &AppHandle,
    work: &Path,
    mut log: &File,
    title: &str,
    cmd: &mut Command,
) -> Result<()> {
    writeln!(log, "{title}")?;
    let mut child = cmd
        .current_dir(work)
        .creation_flags(HIDDEN)
        .stdout(log.try_clone()?)
        .stderr(log.try_clone()?)
        .spawn()
        .with_context(|| format!("{title}，无法启动子程序"))?;
    let start = Instant::now();
    loop {
        let secs = start.elapsed().as_secs();
        progress(
            app,
            "install",
            title,
            "请勿关闭窗口，安装详情已记录到 install.log",
            None,
            &format!("已用时 {secs} 秒"),
        );
        if let Some(status) = child.try_wait()? {
            writeln!(log, "{status}")?;
            ensure!(status.success(), "{title}失败（{status}）");
            return Ok(());
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

pub fn locked(p: &Path) -> Result<File> {
    Ok(OpenOptions::new().read(true).share_mode(1).open(p)?)
}

#[test]
fn selected_paths() {
    assert_eq!(paths(r"D:\GAME").unwrap(), paths(r"D:\GAME\MG").unwrap());
    assert_eq!(
        paths(r"D:\GAME\MG").unwrap(),
        (
            PathBuf::from(r"D:\GAME\MG\Empire Earth II"),
            PathBuf::from(r"D:\GAME\MG\EE2X-Mod-OnlineSetup")
        )
    );
    assert_eq!(
        paths(r"D:\GAME\MG\Empire Earth II").unwrap(),
        paths(r"D:\GAME\MG").unwrap()
    );
    assert_eq!(
        paths(r"D:\game\Empire Earth II").unwrap(),
        paths(r"D:\game\MG").unwrap()
    );
    for bad in [
        "",
        r"C:",
        r"..\foo",
        r"D:\a\..\b",
        r"\\server\foo",
        r"D:\a:b",
    ] {
        assert!(paths(bad).is_err())
    }
    assert_eq!(
        paths("E:/中文 路径/").unwrap().0,
        PathBuf::from(r"E:\中文 路径\Empire Earth II")
    );
}
