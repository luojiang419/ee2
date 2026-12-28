use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::signature::{UnparsedPublicKey, ED25519};

const SOURCE: &str = "https://www.modelscope.cn/api/v1/datasets/wanglili157/ee2x-mod-updates/repo?Source=SDK&Revision=master&FilePath=online%2F";
const KEY: [u8; 32] = [
    0xfd, 0x34, 0xc4, 0xcc, 0x17, 0x5f, 0x25, 0x49, 0xa4, 0x38, 0x10, 0xb1, 0x13, 0x1d, 0x9c, 0x77,
    0xe1, 0x98, 0xff, 0x3d, 0xf3, 0x81, 0x69, 0x0b, 0xf8, 0xed, 0x0c, 0xff, 0xc3, 0xcf, 0x5c, 0x3d,
];
static CURRENT: tokio::sync::OnceCell<Release> = tokio::sync::OnceCell::const_new();

pub struct Release {
    pub size: u64,
    pub expanded: u64,
    pub hash: String,
    pub package: String,
    pub url: String,
    pub game: String,
    pub launcher: String,
}
fn version(v: &str) -> bool {
    v.len() <= 32
        && v.split('.').count() == 3
        && v.split('.').all(|n| {
            !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) && n.parse::<u32>().is_ok()
        })
}
fn parse(data: &[u8]) -> Result<Release> {
    verify_index(data, &KEY)
}
fn verify_index(data: &[u8], key: &[u8]) -> Result<Release> {
    let v: serde_json::Value = serde_json::from_slice(data)?;
    ensure!(v["schema"] == 1, "不支持的整包索引版本");
    let field = |name: &str| v[name].as_str().context("整包索引缺少字段");
    let (game, launcher, hash, file) = (
        field("game")?,
        field("launcher")?,
        field("sha256")?,
        field("file")?,
    );
    let size = v["size"].as_u64().context("缺少下载大小")?;
    let expanded = v["expanded"].as_u64().context("缺少安装大小")?;
    ensure!(
        version(game)
            && version(launcher)
            && hash.len() == 64
            && hash
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
        "版本或校验值异常"
    );
    ensure!(
        file == format!("EE2X-Mod-{launcher}-{}.zip", &hash[..16]),
        "整包文件名异常"
    );
    ensure!(
        (1..=1 << 40).contains(&size) && (1..=1 << 42).contains(&expanded),
        "安装大小异常"
    );
    let message =
        format!("EE2X-Mod-online-v1\n{game}\n{launcher}\n{file}\n{size}\n{expanded}\n{hash}\n");
    let sig = STANDARD.decode(field("signature")?)?;
    UnparsedPublicKey::new(&ED25519, key)
        .verify(message.as_bytes(), &sig)
        .map_err(|_| anyhow::anyhow!("整包索引签名无效"))?;
    Ok(Release {
        game: game.into(),
        launcher: launcher.into(),
        size,
        expanded,
        hash: hash.into(),
        package: format!("{file}.part"),
        url: format!("{SOURCE}{file}&View=False"),
    })
}
async fn fetch() -> Result<Release> {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_nanos();
    let mut r = reqwest::Client::builder()
        .https_only(true)
        .user_agent("EE2X-Installer/1.0")
        .timeout(Duration::from_secs(22))
        .build()?
        .get(format!(
            "{SOURCE}latest.json&View=False&download_nonce={nonce}"
        ))
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(reqwest::Error::without_url)?
        .error_for_status()
        .map_err(reqwest::Error::without_url)?;
    let mut data = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(reqwest::Error::without_url)? {
        ensure!(data.len() + chunk.len() <= 16384, "整包索引过大");
        data.extend_from_slice(&chunk);
    }
    parse(&data)
}
pub async fn load() -> Result<&'static Release> {
    CURRENT.get_or_try_init(fetch).await
}
pub fn current() -> &'static Release {
    CURRENT.get().expect("安装前必须先读取整包索引")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switching_releases_keeps_partials_separate() {
        use ring::signature::{Ed25519KeyPair, KeyPair};
        let keys = Ed25519KeyPair::generate_pkcs8(&ring::rand::SystemRandom::new()).unwrap();
        let pair = Ed25519KeyPair::from_pkcs8(keys.as_ref()).unwrap();
        let simulate = |launcher: &str, mark: &str| {
            let hash = mark.repeat(64);
            let file = format!("EE2X-Mod-{launcher}-{}.zip", &hash[..16]);
            let message =
                format!("EE2X-Mod-online-v1\n2.0.001\n{launcher}\n{file}\n1234\n5678\n{hash}\n");
            let doc = json!({"schema":1,"game":"2.0.001","launcher":launcher,"file":file,"size":1234,"expanded":5678,"sha256":hash,"signature":STANDARD.encode(pair.sign(message.as_bytes()))});
            let data = serde_json::to_vec(&doc).unwrap();
            assert!(parse(&data).is_err());
            verify_index(&data, pair.public_key().as_ref()).unwrap()
        };
        let a = simulate("2.2.7", "a");
        let b = simulate("2.2.8", "b");
        assert_ne!(a.package, b.package);
        assert_ne!(a.package, simulate("2.2.7", "b").package);
        assert!(b.url.starts_with(SOURCE) && b.url.contains("2.2.8-"));
    }
    #[test]
    fn signed_release() {
        let bytes = include_bytes!("../tests/online-v1.json");
        let a = parse(bytes).unwrap();
        assert_eq!(a.launcher, "2.2.7");
        assert!(a.package.ends_with("8f0783df7e0fc82c.zip.part"));
        let v: serde_json::Value = serde_json::from_slice(bytes).unwrap();
        for (k, val) in [
            ("game", json!("2.0.1")),
            ("launcher", json!("2.2.8")),
            ("size", json!(1)),
            ("expanded", json!(0)),
            ("file", json!("../bad.zip")),
            ("signature", json!("AAAA")),
            ("schema", json!(2)),
            ("sha256", json!("a".repeat(64))),
        ] {
            let mut bad = v.clone();
            bad[k] = val;
            assert!(parse(&serde_json::to_vec(&bad).unwrap()).is_err(), "{k}");
        }
    }
}
