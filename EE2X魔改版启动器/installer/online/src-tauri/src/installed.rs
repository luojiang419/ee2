use super::{launcher, local};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn probe(
    config: &Path,
    target: &Path,
    candidates: impl IntoIterator<Item = PathBuf>,
    has_launcher: bool,
) -> Value {
    let settings = fs::read_to_string(config)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(s.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_default();
    let dir = settings["gameDir"].as_str().map(PathBuf::from);
    let exe_dir = settings["gameExePath"]
        .as_str()
        .and_then(|s| Path::new(s).parent())
        .map(PathBuf::from);
    let existing = std::iter::once(target.to_owned())
        .chain(dir)
        .chain(exe_dir)
        .chain(candidates)
        .find(|p| {
            p.is_absolute()
                && (p.join("EE2X.exe").is_file()
                    || (p.join("魔改版启动界面/launcher-pid-v1").is_file()
                        && p.join("zips_ee2x/EE2X_db.zip").is_file()))
        });
    if existing.is_none() && !has_launcher {
        return Value::Null;
    }
    let manual = existing.as_ref().is_some_and(|p| {
        !p.to_string_lossy()
            .eq_ignore_ascii_case(&target.to_string_lossy())
    });
    json!({"game":existing,"launcher":has_launcher,"manual":manual,"target":target})
}

pub fn detect(config: &Path, target: &Path) -> Value {
    // 只检查配置与约定位置，不递归搜索用户磁盘。
    let dirs = std::iter::once(local().join(r"GAME\MG\Empire Earth II")).chain(
        (b'C'..=b'Z').map(|d| PathBuf::from(format!(r"{}:\GAME\MG\Empire Earth II", d as char))),
    );
    probe(config, target, dirs, launcher().is_file())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installation_choices() {
        let tmp = std::env::temp_dir().join(format!(
            "ee2x146-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let config = tmp.join("config.json");
        let game = tmp.join("中文 自定义");
        let target = tmp.join("default");
        fs::create_dir_all(&game).unwrap();
        assert!(probe(&config, &target, [], false).is_null());
        assert_eq!(probe(&config, &target, [], true)["launcher"], true);
        fs::write(&config, json!({"gameDir":game}).to_string()).unwrap();
        assert!(probe(&config, &target, [], false).is_null());
        fs::write(game.join("EE2X.exe"), []).unwrap();
        assert_eq!(probe(&config, &target, [], false)["manual"], true);
        assert_eq!(probe(&config, &game, [], true)["manual"], false);
        fs::write(
            &config,
            json!({"gameExePath":game.join("EE2X.exe")}).to_string(),
        )
        .unwrap();
        assert_eq!(probe(&config, &target, [], false)["game"], json!(game));
        fs::write(&config, "invalid").unwrap();
        assert_eq!(
            probe(&config, &target, [game.clone()], false)["game"],
            json!(game)
        );
        fs::remove_dir_all(tmp).unwrap();
    }
}
