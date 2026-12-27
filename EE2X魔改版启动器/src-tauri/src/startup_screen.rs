use anyhow::{anyhow, Context, Result};
use std::path::{Path, PathBuf};

const RUNTIME_FILES: &[&str] = &[
    "启动地球帝国魔改版.exe",
    "魔改版启动界面.svg",
    "Microsoft.Web.WebView2.Core.dll",
    "Microsoft.Web.WebView2.WinForms.dll",
    "WebView2Loader.dll",
    "launcher-pid-v1",
];

fn screen_helper(executable: &Path, directory: &Path) -> Result<Option<PathBuf>> {
    if !executable.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("EE2X.exe")) {
        return Ok(None);
    }
    let edition = if directory.join("远航版启动界面").is_dir() && !directory.join("魔改版启动界面").exists() { "远航版" } else { "魔改版" };
    let startup = directory.join(format!("{edition}启动界面"));
    for name in RUNTIME_FILES {
        let name = name.replace("魔改版", edition);
        if !startup.join(&name).is_file() {
            return Err(anyhow!("新启动动画文件缺失：{name}。请先完成游戏文件更新（8.62.5 或更高版本），再开始游戏。"));
        }
    }
    Ok(Some(startup.join(format!("启动地球帝国{edition}.exe"))))
}

pub(super) async fn start_game(executable: &Path, directory: &Path) -> Result<u32> {
    #[cfg(windows)]
    if let Some(helper) = screen_helper(executable, directory)? {
        return start_with_screen(&helper, directory).await;
    }

    Ok(super::spawn_hidden_process(executable, &[], Some(directory))?.id())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_or_partial_animation_requires_game_update_instead_of_old_splash() {
        let directory = std::env::temp_dir().join(format!("ee2x-screen-preflight-{}", std::process::id()));
        let startup = directory.join("魔改版启动界面");
        std::fs::create_dir_all(&startup).unwrap();
        let executable = directory.join("EE2X.exe");
        assert!(screen_helper(&executable, &directory).unwrap_err().to_string().contains("游戏文件更新"));
        for name in RUNTIME_FILES.iter().filter(|name| **name != "WebView2Loader.dll") {
            std::fs::write(startup.join(name), b"fixture").unwrap();
        }
        assert!(screen_helper(&executable, &directory).unwrap_err().to_string().contains("WebView2Loader.dll"));
        std::fs::write(startup.join("WebView2Loader.dll"), b"fixture").unwrap();
        // backgrounds是可选扩展目录，缺少时仍可使用SVG内置背景。
        assert_eq!(screen_helper(&executable, &directory).unwrap(), Some(startup.join("启动地球帝国魔改版.exe")));
        assert!(screen_helper(&directory.join("EE2.exe"), &directory).unwrap().is_none());
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[cfg(windows)]
    #[tokio::test]
    #[ignore = "requires a compiled startup screen and isolated native game fixture"]
    async fn installed_runtime_reports_game_pid() {
        let directory = PathBuf::from(std::env::var("EE2X_STARTUP_TEST_GAME_DIR").expect("isolated fixture required"));
        let pid = start_game(&directory.join("EE2X.exe"), &directory).await.unwrap();
        tokio::time::sleep(std::time::Duration::from_secs(8)).await;
        let actual = std::fs::read_to_string(directory.join("native-started.pid")).unwrap();
        assert_eq!(actual.trim(), pid.to_string());
    }
}

#[cfg(windows)]
async fn start_with_screen(helper: &Path, directory: &Path) -> Result<u32> {
    use std::{process::Stdio, time::Duration};
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

    let mut child = tokio::process::Command::new(helper)
        .arg("--report-game-pid")
        .current_dir(directory)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("无法打开游戏启动界面")?;
    let stdout = child.stdout.take().context("启动界面未建立回执通道")?;
    let mut response = String::new();
    // 辅助进程会在游戏窗口接手前继续显示动画，因此只等回执，无需等进程退出。
    tokio::time::timeout(
        Duration::from_secs(30),
        BufReader::new(stdout.take(1024)).read_line(&mut response),
    )
    .await
    .context("等待启动界面返回游戏进程超时")?
    .context("读取游戏启动回执失败")?;

    if let Some(message) = response.trim_end().strip_prefix("error=") {
        return Err(anyhow!("{message}"));
    }
    response
        .trim_end()
        .strip_prefix("pid=")
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|pid| *pid > 0)
        .context("启动界面未返回有效的游戏进程")
}
