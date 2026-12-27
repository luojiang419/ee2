use std::{io::{BufRead,Read}, path::PathBuf, time::{Duration, Instant}};
use anyhow::{bail, Context, Result};
use flate2::{write::GzEncoder, Compression};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::{fs, process::Command, time::{sleep, timeout}};
#[cfg(windows)] use std::os::windows::process::CommandExt;

#[derive(Clone,Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    round_id: String,
    local_match_id: String,
    ticket: String,
    receiver_url: String,
    game_root: PathBuf,
    game_pid: u32,
    pwsh_path: PathBuf,
    probe_script: PathBuf,
    spool_directory: PathBuf,
    expires_at_ms: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Renewal {
    ticket: String,
    expires_at_ms: i64,
}

struct PendingFrame {
    sequence: u64,
    path: PathBuf,
    compressed: bool,
}

fn validate(config: &Config) -> Result<()> {
    let url = reqwest::Url::parse(&config.receiver_url).context("Invalid receiver URL")?;
    let http_ip = url.scheme() == "http" && url.host_str()
        .is_some_and(|host| host.parse::<std::net::Ipv4Addr>().is_ok()) && url.port().is_some();
    if config.round_id.len() != 64 || !config.round_id.bytes().all(|c| c.is_ascii_hexdigit()) ||
        config.local_match_id.len() != 64 || !config.local_match_id.bytes().all(|c| c.is_ascii_hexdigit()) ||
        config.game_pid == 0 || !(url.scheme() == "https" || http_ip) ||
        !config.probe_script.is_file() || !config.pwsh_path.is_file() || !config.game_root.is_dir() {
        bail!("Invalid isolated live configuration");
    }
    Ok(())
}

fn endpoint(base: &str, route: &str) -> String {
    format!("{}{}", base.trim_end_matches('/'), route)
}

fn powershell_path(path: &std::path::Path) -> PathBuf {
    #[cfg(windows)]
    {
        let path_text = path.to_string_lossy();
        if let Some(ordinary) = path_text.strip_prefix(r"\\?\") {
            if ordinary.as_bytes().get(1) == Some(&b':') {
                return PathBuf::from(ordinary);
            }
        }
    }
    path.to_path_buf()
}

// 只向父启动器发送字节差值，不输出帧内容、地址或凭证。管道关闭不影响投递。
fn traffic(tx: usize, rx: usize) {
    use std::io::Write;
    let _ = writeln!(std::io::stdout().lock(), "{tx} {rx}");
}

async fn next_sequence(client: &reqwest::Client, config: &Config) -> Result<u64> {
    let response = client.get(endpoint(&config.receiver_url, "/api/next-sequence"))
        .bearer_auth(&config.ticket).send().await?;
    if !response.status().is_success() { bail!("Live sequence request HTTP {}", response.status()); }
    let bytes = response.bytes().await?;
    traffic(0, bytes.len());
    let body: Value = serde_json::from_slice(&bytes)?;
    if body.get("closed").and_then(Value::as_bool) == Some(true) { bail!("Live round already closed"); }
    body.get("nextSequence").and_then(Value::as_u64).filter(|n| *n > 0)
        .context("Live sequence response invalid")
}

async fn capture(config: &Config) -> Result<Value> {
    let mut command = Command::new(powershell_path(&config.pwsh_path));
    command.args(["-NoProfile", "-NonInteractive", "-File"])
        .arg(powershell_path(&config.probe_script)).arg("-GameRoot").arg(&config.game_root)
        .arg("-GamePid").arg(config.game_pid.to_string()).arg("-IncludeUnits");
    #[cfg(windows)] command.as_std_mut().creation_flags(0x08000000);
    command.kill_on_drop(true);
    let output = timeout(Duration::from_secs(20), command.output()).await
        .context("Live capture timeout")??;
    if !output.status.success() { bail!("Live capture failed with exit {}", output.status); }
    if output.stdout.len() > 2 * 1024 * 1024 { bail!("Live capture exceeded size budget"); }
    let packet: Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| anyhow::anyhow!("Live capture JSON invalid: {error}"))?;
    Ok(packet)
}

fn gzip_payload(data: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::new(6));
    use std::io::Write;
    encoder.write_all(data)?;
    Ok(encoder.finish()?)
}

fn spool_path(config: &Config, sequence: u64) -> PathBuf {
    config.spool_directory.join(format!("{}-{sequence:012}.json.gz", config.round_id))
}

async fn spool(config: &Config, sequence: u64, packet: &Value) -> Result<()> {
    let data = serde_json::to_vec(packet)?;
    // 500×500 地图、数百块领土时格网可达数百 KB；与接收端上限保持一致。
    if data.len() > 1024 * 1024 { bail!("Live frame exceeded receiver budget"); }
    let compressed = gzip_payload(&data)?;
    if compressed.len() > 512 * 1024 { bail!("Compressed live frame exceeded receiver budget"); }
    let mut used = 0_u64;
    let mut entries = fs::read_dir(&config.spool_directory).await?;
    while let Some(entry) = entries.next_entry().await? {
        match entry.metadata().await {
            Ok(meta) if meta.is_file() => used += meta.len(),
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    if used + compressed.len() as u64 > 64 * 1024 * 1024 { bail!("Live outbox disk budget exhausted"); }
    let target = spool_path(config, sequence);
    let staging = target.with_extension("gz.next");
    let mut file = fs::File::create(&staging).await?;
    use tokio::io::AsyncWriteExt;
    file.write_all(&compressed).await?;
    file.sync_all().await?;
    drop(file);
    fs::rename(staging, target).await?;
    Ok(())
}

fn parse_spool_name(name: &str, prefix: &str) -> Option<(u64, bool)> {
    let tail = name.strip_prefix(prefix)?;
    if let Some(number) = tail.strip_suffix(".json.gz") {
        return number.parse::<u64>().ok().map(|sequence| (sequence, true));
    }
    tail.strip_suffix(".json")?.parse::<u64>().ok().map(|sequence| (sequence, false))
}

async fn pending(config: &Config) -> Result<Vec<PendingFrame>> {
    let mut files = Vec::new();
    let mut entries = fs::read_dir(&config.spool_directory).await?;
    let prefix = format!("{}-", config.round_id);
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name().to_string_lossy().to_string();
        if let Some((sequence, compressed)) = parse_spool_name(&name, &prefix) {
            files.push(PendingFrame { sequence, path: entry.path(), compressed });
        }
    }
    files.sort_by_key(|item| item.sequence);
    Ok(files)
}

async fn send_pending(client: &reqwest::Client, config: &Config, server_next: &mut u64) -> Result<()> {
    for frame in pending(config).await? {
        let sequence = frame.sequence;
        if sequence < *server_next { fs::remove_file(frame.path).await?; continue; }
        if sequence != *server_next { bail!("Live outbox has a sequence gap"); }
        let stored = fs::read(&frame.path).await?;
        let compressed = if frame.compressed { stored } else { gzip_payload(&stored)? };
        if compressed.len() > 512 * 1024 { bail!("Live upload exceeds receiver budget"); }
        let sent = compressed.len();
        let request = client.post(endpoint(&config.receiver_url, "/api/ingest"))
            .bearer_auth(&config.ticket).header("Content-Type", "application/json")
            .header("Content-Encoding", "gzip").body(compressed);
        let response = request.send().await?;
        traffic(sent, 0);
        if !response.status().is_success() { bail!("Live upload HTTP {}", response.status()); }
        let bytes = response.bytes().await?;
        traffic(0, bytes.len());
        let ack: Value = serde_json::from_slice(&bytes)?;
        if ack.get("accepted").and_then(Value::as_bool) != Some(true) ||
            ack.get("sequence").and_then(Value::as_u64) != Some(sequence) {
            bail!("Live upload acknowledgement invalid");
        }
        fs::remove_file(frame.path).await?;
        *server_next += 1;
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    let mut input = String::new();
    std::io::stdin().lock().read_line(&mut input)?;
    let config: Config = serde_json::from_str(&input).context("Live sidecar configuration invalid")?;
    validate(&config)?;
    let (credentials, updates) = std::sync::mpsc::channel::<Renewal>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if let Ok(update) = serde_json::from_str(&line) {
                if credentials.send(update).is_err() { break; }
            }
        }
    });
    fs::create_dir_all(&config.spool_directory).await?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build()?;
    let mut next = next_sequence(&client, &config).await?;
    let queued = pending(&config).await?;
    let first = next.max(queued.last().map_or(next, |frame| frame.sequence + 1));
    let tail_is_final = if let Some(tail) = queued.last() {
        let stored = fs::read(&tail.path).await?;
        let raw = if tail.compressed {
            let mut bytes = Vec::new();
            flate2::read::GzDecoder::new(stored.as_slice()).read_to_end(&mut bytes)?;
            bytes
        } else { stored };
        serde_json::from_slice::<Value>(&raw)?["phase"] == "endgame"
    } else { false };
    let (finished, mut completion) = tokio::sync::oneshot::channel();
    let capture_config = &config;
    let capture_loop = async {
        let mut sequence = first;
        if !tail_is_final {
            loop {
                let cycle = Instant::now();
                match capture(capture_config).await {
                    Ok(mut packet) => {
                        if packet["matchId"].as_str() != Some(&capture_config.local_match_id) {
                            bail!("Local match changed; isolated live sidecar stopped");
                        }
                        packet["matchId"] = json!(capture_config.round_id);
                        packet["sequence"] = json!(sequence);
                        spool(capture_config, sequence, &packet).await?;
                        if packet["phase"] == "endgame" { break; }
                        sequence += 1;
                    }
                    Err(error) => eprintln!("Live capture waiting: {error}"),
                }
                sleep(Duration::from_secs(3).saturating_sub(cycle.elapsed())).await;
            }
        }
        let _ = finished.send(());
        Ok(())
    };
    let mut upload_config = config.clone();
    let upload_loop = async {
        let mut ended = false;
        loop {
            while let Ok(update) = updates.try_recv() {
                upload_config.ticket = update.ticket;
                upload_config.expires_at_ms = update.expires_at_ms;
            }
            if !ended { ended = completion.try_recv().is_ok(); }
            if chrono::Utc::now().timestamp_millis() < upload_config.expires_at_ms {
                match send_pending(&client, &upload_config, &mut next).await {
                    Ok(()) if ended && pending(&upload_config).await?.is_empty() => {
                        let response = client.post(endpoint(&upload_config.receiver_url, "/api/close"))
                            .bearer_auth(&upload_config.ticket).send().await;
                        if let Ok(r) = response {
                            if r.status().is_success() {
                                if let Ok(bytes) = r.bytes().await { traffic(0, bytes.len()); }
                                return Ok(());
                            }
                        }
                    }
                    Err(error) => eprintln!("Live upload waiting: {error}"),
                    _ => {}
                }
            }
            sleep(Duration::from_millis(500)).await;
        }
    };
    tokio::try_join!(capture_loop, upload_loop)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{gzip_payload, parse_spool_name};
    use flate2::read::GzDecoder;
    use std::io::Read;

    #[test]
    fn gzip_spool_round_trips_and_shrinks_repeated_telemetry() {
        let raw = br#"{"players":[{"name":"player","score":123}],"units":[{"id":1,"x":10,"y":20}]}"#.repeat(128);
        let compressed = gzip_payload(&raw).unwrap();
        assert!(compressed.len() < raw.len() / 4);
        let mut restored = Vec::new();
        GzDecoder::new(compressed.as_slice()).read_to_end(&mut restored).unwrap();
        assert_eq!(restored, raw);
    }

    #[test]
    fn spool_name_parser_accepts_compressed_and_legacy_frames() {
        let prefix = "abc-";
        assert_eq!(parse_spool_name("abc-000000000007.json.gz", prefix), Some((7, true)));
        assert_eq!(parse_spool_name("abc-000000000008.json", prefix), Some((8, false)));
        assert_eq!(parse_spool_name("abc-000000000009.json.next", prefix), None);
    }
}
