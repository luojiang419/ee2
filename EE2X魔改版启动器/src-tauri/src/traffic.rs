//! 按业务统计应用层字节。只保留计数，不缓存请求内容、地址或凭证。
use http_body_util::BodyExt;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

pub(crate) struct Counter(AtomicU64, AtomicU64);
impl Counter {
    const fn new() -> Self {
        Self(AtomicU64::new(0), AtomicU64::new(0))
    }
    pub(crate) fn add(&self, tx: u64, rx: u64) {
        self.0.fetch_add(tx, Relaxed);
        self.1.fetch_add(rx, Relaxed);
    }
    fn totals(&self) -> [u64; 2] {
        [self.0.load(Relaxed), self.1.load(Relaxed)]
    }
}

static LIVE: Counter = Counter::new();
static MATCH: Counter = Counter::new();
static ACCOUNT: Counter = Counter::new();
static DOWNLOAD: Counter = Counter::new();
pub(crate) static VOICE: Counter = Counter::new();

pub(crate) fn totals() -> [[u64; 2]; 5] {
    [
        LIVE.totals(),
        MATCH.totals(),
        ACCOUNT.totals(),
        VOICE.totals(),
        DOWNLOAD.totals(),
    ]
}

fn classify(path: &str) -> &'static Counter {
    if path.starts_with("/api/live-match/authorize") {
        &LIVE
    } else if [
        "/api/live-match/",
        "/api/matches/",
        "/api/identity/",
        "/api/admin/",
    ]
    .iter()
    .any(|prefix| path.starts_with(prefix))
    {
        &MATCH
    } else if path.starts_with("/api/voice/") {
        &VOICE
    } else if path.contains("/datasets/")
        || path.contains("/releases/")
        || path.contains("/updates/")
    {
        &DOWNLOAD
    } else {
        &ACCOUNT
    }
}

// 保留请求体的可重试性及流式下载，不为统计额外缓冲整个资源。
pub(crate) trait Metered {
    async fn metered(self) -> reqwest::Result<reqwest::Response>;
}
impl Metered for reqwest::RequestBuilder {
    async fn metered(self) -> reqwest::Result<reqwest::Response> {
        let (client, request) = self.build_split();
        let request = request?;
        if matches!(
            request.url().host_str(),
            Some("127.0.0.1" | "localhost" | "[::1]")
        ) && !cfg!(test)
        {
            return client.execute(request).await;
        }
        let counter = classify(request.url().path());
        let sent = request
            .body()
            .and_then(|body| body.as_bytes())
            .map_or(0, |b| b.len());
        let response = client.execute(request).await?;
        counter.add(sent as u64, 0);
        let raw: tauri::http::Response<reqwest::Body> = response.into();
        Ok(raw
            .map(|body| {
                reqwest::Body::wrap(body.map_frame(move |frame| {
                    if let Some(data) = frame.data_ref() {
                        counter.add(0, data.len() as u64);
                    }
                    frame
                }))
            })
            .into())
    }
}

pub(crate) async fn watch_live(pipe: tokio::process::ChildStdout) {
    use tokio::io::{AsyncBufReadExt, BufReader};
    let mut lines = BufReader::new(pipe).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if let Some((up, down)) = line.split_once(' ') {
            if let (Ok(tx), Ok(rx)) = (up.parse::<u32>(), down.parse::<u32>()) {
                LIVE.add(tx.into(), rx.into());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn counts_post_and_streamed_reply() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut socket, _) = server.accept().unwrap();
            let mut buf = [0; 1024];
            let mut len = 0;
            while !buf[..len].ends_with(b"abc") {
                let n = socket.read(&mut buf[len..]).unwrap();
                assert!(n > 0);
                len += n;
            }
            socket.write_all(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nok\r\n3\r\n123\r\n0\r\n\r\n").unwrap();
        });
        let old = MATCH.totals();
        let response = reqwest::Client::builder()
            .no_proxy()
            .build()
            .unwrap()
            .post(format!("http://{addr}/api/matches/probe"))
            .body("abc")
            .metered()
            .await
            .unwrap();
        assert_eq!(response.text().await.unwrap(), "ok123");
        assert_eq!(MATCH.totals(), [old[0] + 3, old[1] + 5]);
    }
}
