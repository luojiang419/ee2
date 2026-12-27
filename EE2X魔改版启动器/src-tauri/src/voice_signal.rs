//! 只代理语音信令；TLS在原生层验证专用根证书和服务器IP，媒体仍由WebRTC加密直连。
use std::sync::{Arc,OnceLock};
use futures_util::{SinkExt, StreamExt};
use tokio::{net::TcpListener, sync::OnceCell};
use tokio_tungstenite::{accept_hdr_async_with_config, connect_async_tls_with_config, Connector,
    tungstenite::{client::IntoClientRequest, handshake::server::{Request,Response}, http, protocol::WebSocketConfig}};

const SERVER:&str="wss://115.231.35.105:9444";
const ROOT:&[u8]=include_bytes!("../resources/voice/voice-root.der");
static PROXY:OnceCell<String>=OnceCell::const_new();
static AUTH:OnceLock<reqwest::Client>=OnceLock::new();

pub(super) fn authorization_request()->reqwest::RequestBuilder{
    AUTH.get_or_init(||reqwest::Client::builder().tls_built_in_root_certs(false)
        .add_root_certificate(reqwest::Certificate::from_der(ROOT).expect("embedded voice CA"))
        .https_only(true).redirect(reqwest::redirect::Policy::none()).connect_timeout(std::time::Duration::from_secs(2))
        .timeout(std::time::Duration::from_secs(4)).build().expect("voice authorization client"))
        .post("https://115.231.35.105:9444/api/voice/session")
}

pub(super) async fn client_url(url:&str)->Result<String,String>{
    let target=reqwest::Url::parse(url).map_err(|_|"语音服务地址无效")?;
    if cfg!(test)&&target.scheme()=="ws"&&target.host_str()==Some("127.0.0.1"){return Ok(url.into());}
    if target.scheme()!="wss"||target.host_str()!=Some("115.231.35.105")||target.port_or_known_default()!=Some(9444){return Err("语音服务器地址未通过安全校验".into());}
    if !target.username().is_empty()||target.password().is_some()||target.path()!="/"||target.query().is_some()||target.fragment().is_some(){return Err("语音服务地址不符合安全配置".into());}
    PROXY.get_or_try_init(start).await.cloned()
}

async fn start()->Result<String,String>{
    let mut roots=rustls::RootCertStore::empty();
    roots.add(rustls::pki_types::CertificateDer::from(ROOT.to_vec())).map_err(|_|"语音根证书配置无效")?;
    let tls=rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions().map_err(|_|"语音TLS配置无效")?.with_root_certificates(roots).with_no_client_auth();
    let tls=Arc::new(tls);let mut bytes=[0u8;32];getrandom::fill(&mut bytes).map_err(|_|"无法创建语音连接密钥")?;
    let nonce=Arc::new(bytes.iter().map(|b|format!("{b:02x}")).collect::<String>());
    let listener=TcpListener::bind("127.0.0.1:0").await.map_err(|_|"无法创建本机语音信令连接")?;
    let url=format!("ws://127.0.0.1:{}/{}",listener.local_addr().map_err(|_|"无法读取语音连接地址")?.port(),nonce);
    tokio::spawn(async move{while let Ok((socket,_))=listener.accept().await{let tls=tls.clone();let nonce=nonce.clone();tokio::spawn(async move{let _=relay(socket,nonce,tls).await;});}});
    Ok(url)
}

async fn relay(socket:tokio::net::TcpStream,nonce:Arc<String>,tls:Arc<rustls::ClientConfig>)->Result<(),Box<dyn std::error::Error+Send+Sync>>{
    let mut suffix=None;
    let mut config=WebSocketConfig::default();config.max_message_size=Some(2*1024*1024);config.max_frame_size=Some(2*1024*1024);
    let local=accept_hdr_async_with_config(socket,|request:&Request,response:Response|{
        let path=request.uri().path_and_query().map(|p|p.as_str()).unwrap_or("");let prefix=format!("/{nonce}");
        let tail=path.strip_prefix(&prefix).unwrap_or("");
        if !(tail.starts_with("/rtc?")||tail=="/rtc"||tail.starts_with("/rtc/")){return Err(http::Response::builder().status(403).body(Some("forbidden".into())).unwrap());}
        if let Some(origin)=request.headers().get("origin"){
            let valid=origin.to_str().ok().and_then(|s|reqwest::Url::parse(s).ok()).is_some_and(|u|matches!(u.host_str(),Some("127.0.0.1"|"localhost"|"tauri.localhost")));
            if !valid{return Err(http::Response::builder().status(403).body(Some("forbidden".into())).unwrap());}
        }
        suffix=Some(tail.to_owned());Ok(response)
    },Some(config)).await?;
    let request=format!("{SERVER}{}",suffix.ok_or("missing RTC path")?).into_client_request()?;
    let (upstream,_)=tokio::time::timeout(std::time::Duration::from_secs(10),connect_async_tls_with_config(request,None,false,Some(Connector::Rustls(tls)))).await??;
    let (mut local_sink,mut local_stream)=local.split();let(mut remote_sink,mut remote_stream)=upstream.split();
    tokio::select!{
        _=async{while let Some(Ok(message))=local_stream.next().await{let n=message.len();if remote_sink.send(message).await.is_err(){break;}crate::traffic::VOICE.add(n as u64,0);}}=>{},
        _=async{while let Some(Ok(message))=remote_stream.next().await{crate::traffic::VOICE.add(0,message.len() as u64);if local_sink.send(message).await.is_err(){break;}}}=>{}
    }Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    #[tokio::test]async fn only_designated_voice_endpoint_uses_proxy(){
        assert!(client_url("wss://example.com").await.is_err());
        assert!(client_url("wss://115.231.35.105:9444/other").await.is_err());
        let url=client_url(SERVER).await.unwrap();let other=client_url(SERVER).await.unwrap();assert_eq!(url,other);assert!(url.starts_with("ws://127.0.0.1:"));
        let wrong=format!("{url}-wrong/rtc");assert!(tokio_tungstenite::connect_async(wrong).await.is_err());
    }
    #[tokio::test]
    #[ignore="显式公网信令代理测试；仅写本机代理地址，无凭据"]
    async fn expose_native_proxy_for_public_test(){
        let path=std::env::var_os("EE2X_VOICE_SIGNAL_PROBE").expect("独立输出路径");let url=client_url(SERVER).await.unwrap();std::fs::write(path,url).unwrap();tokio::time::sleep(std::time::Duration::from_secs(180)).await;
    }
}
