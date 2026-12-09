use std::path::{Path, PathBuf};

/// 直接双击便携 EXE 与启动脚本必须使用相同资料目录。
pub fn resolve(executable: &Path, configured: Option<PathBuf>, fallback: PathBuf) -> PathBuf {
    if let Some(path) = configured {
        return path;
    }
    if let Some(parent) = executable.parent() {
        if parent.join("start-workshop.cmd").is_file() || parent.join("data").is_dir() {
            return parent.join("data");
        }
    }
    fallback
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn explicit_profile_overrides_portable_and_installed_defaults() {
        let path = resolve(Path::new("portable/app.exe"), Some(PathBuf::from("isolated")), PathBuf::from("installed"));
        assert_eq!(path, PathBuf::from("isolated"));
    }

    #[test]
    fn portable_marker_or_existing_data_matches_script_and_installed_falls_back() {
        let root = std::env::temp_dir().join(format!("workshop-profile-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let exe = root.join("app.exe");
        let fallback = root.join("installed");
        assert_eq!(resolve(&exe, None, fallback.clone()), fallback);
        fs::write(root.join("start-workshop.cmd"), b"test marker").unwrap();
        assert_eq!(resolve(&exe, None, fallback.clone()), root.join("data"));
        fs::remove_file(root.join("start-workshop.cmd")).unwrap();
        fs::create_dir(root.join("data")).unwrap();
        assert_eq!(resolve(&exe, None, fallback), root.join("data"));
        fs::remove_dir(root.join("data")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
