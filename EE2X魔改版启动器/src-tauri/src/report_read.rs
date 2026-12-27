use super::{send_json_request, JsonRequestError, JsonRequestErrorKind};
use serde::de::DeserializeOwned;
use std::time::Duration;

// 仅用于战报 GET，避免登录、上传等写操作被重复执行。
pub(super) async fn get_json<T: DeserializeOwned>(label: &str, url: &str) -> Result<T, JsonRequestError> {
    get_with_policy(label, url, Duration::from_secs(8), Duration::from_millis(400)).await
}

async fn get_with_policy<T: DeserializeOwned>(
    label: &str,
    url: &str,
    request_timeout: Duration,
    retry_delay: Duration,
) -> Result<T, JsonRequestError> {
    for attempt in 0..2 {
        // 每次重试重建客户端，避免网络切换后沿用失败的连接。
        let client = reqwest::Client::builder()
            .user_agent(concat!("EE2X-Yuanhang-Launcher/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(3))
            .build()
            .map_err(|error| JsonRequestError::new(JsonRequestErrorKind::Transport, label, error.to_string()))?;
        let result = match tokio::time::timeout(
            request_timeout,
            send_json_request(label, client.get(url).timeout(request_timeout)),
        ).await {
            Ok(result) => result,
            Err(_) => Err(JsonRequestError::new(JsonRequestErrorKind::Transport, label, "网络读取超时")),
        };
        match result {
            Err(error) if attempt == 0 && error.kind == JsonRequestErrorKind::Transport => {
                tokio::time::sleep(retry_delay).await;
            }
            result => return result,
        }
    }
    unreachable!("最后一次读取必定返回")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::{io::{Read, Write}, net::TcpListener, thread, time::Instant};

    fn server(responses: Vec<(&'static str, Duration)>) -> (String, thread::JoinHandle<usize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/api/admin/history", listener.local_addr().unwrap());
        let worker = thread::spawn(move || {
            let mut handlers = Vec::new();
            let mut accepted = 0;
            for (response, delay) in responses {
                let (mut socket, _) = listener.accept().unwrap();
                accepted += 1;
                handlers.push(thread::spawn(move || {
                    socket.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
                    let mut request = [0; 4096];
                    let _ = socket.read(&mut request);
                    let _ = socket.write_all(response.as_bytes());
                    thread::sleep(delay);
                }));
            }
            drop(listener);
            for handler in handlers { handler.join().unwrap(); }
            accepted
        });
        (url, worker)
    }

    const OK: &str = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 14\r\nConnection: close\r\n\r\n{\"matches\":[]}";

    async fn read(url: &str) -> Result<Value, JsonRequestError> {
        get_with_policy("历史战报", url, Duration::from_millis(200), Duration::from_millis(10)).await
    }

    #[tokio::test]
    async fn reconnects_after_transport_failure() {
        let (url, worker) = server(vec![("", Duration::ZERO), (OK, Duration::ZERO)]);
        assert_eq!(read(&url).await.unwrap()["matches"], serde_json::json!([]));
        assert_eq!(worker.join().unwrap(), 2);
    }

    #[tokio::test]
    async fn body_timeout_recovers_with_fresh_request() {
        let partial = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{";
        let (url, worker) = server(vec![(partial, Duration::from_millis(500)), (OK, Duration::ZERO)]);
        assert!(read(&url).await.is_ok());
        assert_eq!(worker.join().unwrap(), 2);
    }

    #[tokio::test]
    async fn persistent_timeout_is_bounded() {
        let (url, worker) = server(vec![("", Duration::from_millis(500)); 2]);
        let started = Instant::now();
        let error = read(&url).await.unwrap_err();
        assert_eq!(error.kind, JsonRequestErrorKind::Transport);
        assert!(started.elapsed() < Duration::from_secs(2));
        assert_eq!(worker.join().unwrap(), 2);
    }

    #[tokio::test]
    async fn http_and_auth_errors_are_not_retried() {
        for (status, kind) in [("500 Internal Server Error", JsonRequestErrorKind::Http), ("401 Unauthorized", JsonRequestErrorKind::AuthInvalid)] {
            let response = Box::leak(format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}").into_boxed_str());
            let (url, worker) = server(vec![(response, Duration::ZERO)]);
            assert_eq!(read(&url).await.unwrap_err().kind, kind);
            assert_eq!(worker.join().unwrap(), 1);
        }
    }

    #[tokio::test]
    async fn malformed_json_is_not_retried() {
        let response = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1\r\nConnection: close\r\n\r\n{";
        let (url, worker) = server(vec![(response, Duration::ZERO)]);
        assert_eq!(read(&url).await.unwrap_err().kind, JsonRequestErrorKind::Decode);
        assert_eq!(worker.join().unwrap(), 1);
    }
}
