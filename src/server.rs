use crate::limits::{Limits, Refused, Slot};
use anyhow::{Result, ensure};
use axum::{
    Router,
    body::Bytes,
    extract::{
        Path, State, WebSocketUpgrade,
        ws::{CloseFrame, Message, WebSocket},
    },
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD},
};
use flate2::read::GzDecoder;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Read,
    net::{IpAddr, Ipv4Addr},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{mpsc, oneshot, watch},
    time::{interval, timeout},
};
include!(concat!(env!("OUT_DIR"), "/assets.rs"));

type HttpResult = std::result::Result<Response, StatusCode>;
type Ticket = oneshot::Sender<WebSocket>;
#[derive(Clone)]
struct Session {
    requests: mpsc::Sender<String>,
    closed: watch::Receiver<()>,
}
#[derive(Default)]
struct Registry {
    guests: HashMap<String, Session>,
    pending: HashMap<String, Ticket>,
}
struct App {
    ports: Vec<u16>,
    limits: Arc<Limits>,
    ip_header: Option<header::HeaderName>,
    disks: HashMap<&'static str, Disk>,
    origin: String,
    local: bool,
    registry: Mutex<Registry>,
}
struct Disk {
    gzip: &'static [u8],
    data: tokio::sync::OnceCell<(Bytes, String)>,
}
type Shared = Arc<App>;
fn random_id() -> String {
    format!("{:032x}", rand::random::<u128>())
}

pub async fn serve(port: u16, origin: Option<String>, ip_header: Option<String>) -> Result<()> {
    let local = origin.is_none();
    let origin = origin.unwrap_or_else(|| format!("http://127.0.0.1:{port}"));
    let origin = origin.trim_end_matches('/').to_string();
    let url = url::Url::parse(&origin)?;
    ensure!(
        url.origin().ascii_serialization() == origin && (local || url.scheme() == "https"),
        "Use an HTTPS origin without a path"
    );
    let disks = [
        (
            "/ubuntu.ext4",
            &include_bytes!("../guest/ubuntu.ext4.gz")[..],
        ),
        ("/spark.ext4", &include_bytes!("../guest/spark.ext4.gz")[..]),
        ("/arch.ext4", &include_bytes!("../guest/arch.ext4.gz")[..]),
        (
            "/alpine.ext4",
            &include_bytes!("../guest/alpine.ext4.gz")[..],
        ),
    ]
    .into_iter()
    .map(|(path, gzip)| {
        (
            path,
            Disk {
                gzip,
                data: Default::default(),
            },
        )
    })
    .collect();
    let state = Arc::new(App {
        ports: std::env::var("SPARKVM_TCP_PORTS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .map(str::parse)
            .collect::<Result<_, _>>()?,
        limits: Limits::new(),
        // Local servers have one visitor, so only the shared limit applies.
        ip_header: ip_header
            .filter(|_| !local)
            .map(|name| name.parse())
            .transpose()?,
        disks,
        origin: origin.clone(),
        local,
        registry: Mutex::default(),
    });
    let app = Router::new()
        .route("/download/sparkvm", get(download))
        .route("/health", get(|| async { "ok" }))
        .route("/spark.ext4", get(disk_range))
        .route("/ubuntu.ext4", get(disk_range))
        .route("/alpine.ext4", get(disk_range))
        .route("/arch.ext4", get(disk_range))
        .route("/register", get(register))
        .route("/stream/{ticket}", get(attach))
        .route("/ssh/{machine}", get(ssh))
        .route("/dns/{host}", post(dns))
        .route("/tcp/{ip}/{port}", get(tcp))
        .fallback(web)
        .with_state(state);
    let listener = TcpListener::bind((if local { "127.0.0.1" } else { "0.0.0.0" }, port)).await?;
    println!(
        "SparkVM → {origin}/play/\nEnable SSH in a running guest, then copy its sparkvm ssh command."
    );
    axum::serve(listener, app).await?;
    Ok(())
}
async fn download() -> HttpResult {
    let path = std::env::current_exe().map_err(|_| StatusCode::NOT_FOUND)?;
    let file = tokio::fs::File::open(path)
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?;
    let size = file
        .metadata()
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?
        .len();
    let body = axum::body::Body::from_stream(tokio_util::io::ReaderStream::new(file));
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (header::CONTENT_LENGTH, size.to_string()),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"sparkvm\"".to_string(),
            ),
        ],
        body,
    )
        .into_response())
}
async fn web(uri: Uri) -> HttpResult {
    let name = match uri.path() {
        "/" => "site/index.html",
        "/play" | "/play/" => "index.html",
        other => other.trim_start_matches('/'),
    };
    let content = asset(name).ok_or(StatusCode::NOT_FOUND)?;
    let mime = mime_guess::from_path(name)
        .first_or_octet_stream()
        .to_string();
    Ok((
        [
            (header::CONTENT_TYPE, mime),
            (header::X_FRAME_OPTIONS, "SAMEORIGIN".into()),
        ],
        content,
    )
        .into_response())
}
async fn disk_range(State(app): State<Shared>, uri: Uri, headers: HeaderMap) -> HttpResult {
    let image = app.disks.get(uri.path()).ok_or(StatusCode::NOT_FOUND)?;
    // Inflate only the requested distribution, once, off the relay's async threads.
    let (disk, etag) = image
        .data
        .get_or_try_init(|| async {
            let gzip = image.gzip;
            tokio::task::spawn_blocking(move || {
                let mut data = Vec::new();
                GzDecoder::new(gzip)
                    .read_to_end(&mut data)
                    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
                let etag = format!("\"{:x}\"", Sha256::digest(&data));
                Ok::<_, StatusCode>((Bytes::from(data), etag))
            })
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        })
        .await?;
    let size = disk.len();
    let mut response = if let Some(range) = headers.get(header::RANGE) {
        let bad = StatusCode::RANGE_NOT_SATISFIABLE;
        let (a, b) = range
            .to_str()
            .ok()
            .and_then(|s| s.strip_prefix("bytes="))
            .and_then(|s| s.split_once('-'))
            .ok_or(bad)?;
        let start: usize = a.parse().map_err(|_| bad)?;
        let end = b.parse::<usize>().map_err(|_| bad)?.min(size - 1);
        if start > end || end - start >= 16 * 1024 * 1024 {
            return Err(bad);
        }
        (
            StatusCode::PARTIAL_CONTENT,
            [(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))],
            disk.slice(start..=end),
        )
            .into_response()
    } else {
        disk.clone().into_response()
    };
    response
        .headers_mut()
        .insert(header::ETAG, etag.parse().unwrap());
    response
        .headers_mut()
        .insert(header::ACCEPT_RANGES, "bytes".parse().unwrap());
    Ok(response)
}
fn browser(app: &App, h: &HeaderMap) -> std::result::Result<(), StatusCode> {
    if h.get(header::ORIGIN).and_then(|v| v.to_str().ok()) != Some(&app.origin) {
        return Err(StatusCode::FORBIDDEN);
    }
    Ok(())
}
/// Takes a relay slot for the visitor named by the trusted proxy header.
fn slot(app: &App, h: &HeaderMap) -> std::result::Result<Slot, Refused> {
    let visitor = app.ip_header.as_ref().map(|name| {
        h.get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse().ok())
            // Visitors the proxy didn't identify share one allowance.
            .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
    });
    app.limits.acquire(visitor)
}
const DATA_LIMIT: &str = "Network limit reached (2 GiB per hour). Try again later.";
fn over_limit() -> Message {
    Message::Close(Some(CloseFrame {
        code: 1008,
        reason: DATA_LIMIT.into(),
    }))
}
async fn register(State(app): State<Shared>, h: HeaderMap, ws: WebSocketUpgrade) -> HttpResult {
    browser(&app, &h)?;
    Ok(ws.max_message_size(1024).on_upgrade(move|mut control|async move{
        let machine=random_id();
        let (requests,mut rx)=mpsc::channel(8);
        let (life,closed)=watch::channel(());
        app.registry.lock().unwrap().guests.insert(machine.clone(),Session{requests,closed});
        let mut heartbeat=interval(Duration::from_secs(25));
        let mut alive=true;
        if control.send(Message::Text(json!({"machine":machine}).to_string().into())).await.is_ok(){
            loop {
                let msg=tokio::select!{
                    req=rx.recv()=>match req{Some(s)=>Message::Text(s.into()),None=>break},
                    input=control.recv()=>match input{Some(Ok(Message::Pong(_)))=>{alive=true;continue},_=>break},
                    _=heartbeat.tick()=>{if !alive{break}alive=false;Message::Ping(Bytes::new())}
                };
                if control.send(msg).await.is_err(){break}
            }
        }
        app.registry.lock().unwrap().guests.remove(&machine);
        drop(life);
    }))
}
async fn attach(
    State(app): State<Shared>,
    h: HeaderMap,
    Path(ticket): Path<String>,
    ws: WebSocketUpgrade,
) -> HttpResult {
    browser(&app, &h)?;
    let sender = app
        .registry
        .lock()
        .unwrap()
        .pending
        .remove(&ticket)
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(ws
        .max_message_size(1024 * 1024)
        .on_upgrade(|socket| async move {
            let _ = sender.send(socket);
        }))
}
async fn ssh(
    State(app): State<Shared>,
    h: HeaderMap,
    Path(id): Path<String>,
    ws: WebSocketUpgrade,
) -> HttpResult {
    if h.contains_key(header::ORIGIN) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut session = {
        let registry = app.registry.lock().unwrap();
        if id == "local" && app.local && registry.guests.len() == 1 {
            registry.guests.values().next()
        } else {
            registry.guests.get(&id)
        }
        .cloned()
        .ok_or(StatusCode::NOT_FOUND)?
    };
    Ok(ws.max_message_size(1024*1024).on_upgrade(move|mut cli|async move{
        let Ok(Some(Ok(Message::Text(key))))=timeout(Duration::from_secs(10),cli.recv()).await else{return};
        let Some(raw)=key.strip_prefix("ssh-ed25519 ").filter(|s|s.len()==68).and_then(|s|STANDARD.decode(s).ok()) else{return};
        if !raw.starts_with(b"\0\0\0\x0bssh-ed25519\0\0\0\x20") || raw.len()!=51{return}
        let fingerprint=STANDARD_NO_PAD.encode(Sha256::digest(&raw));
        let ticket=random_id();
        let request=json!({"ticket":ticket,"key":key.as_str(),"fingerprint":fingerprint}).to_string();
        let (tx,rx)=oneshot::channel();
        app.registry.lock().unwrap().pending.insert(ticket.clone(),tx);
        let guest=if session.requests.try_send(request).is_ok(){
            tokio::select!{
                _=session.closed.changed()=>None,
                _=cli.recv()=>None,
                result=timeout(Duration::from_secs(75),rx)=>result.ok().and_then(Result::ok)
            }
        }else{None};
        app.registry.lock().unwrap().pending.remove(&ticket);
        if let Some(mut guest)=guest {
            loop{
                tokio::select!{
                    _=session.closed.changed()=>break,
                    from_user=cli.recv()=>match from_user{
                        Some(Ok(m@Message::Binary(_)))=>if guest.send(m).await.is_err(){break},
                        Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                        _=>break,
                    },
                    from_guest=guest.recv()=>match from_guest{
                        Some(Ok(m@(Message::Binary(_)|Message::Text(_))))=>if cli.send(m).await.is_err(){break},
                        _=>break,
                    },
                }
            }
        }
    }))
}

// The guest stack speaks IPv4. Exclude special-use ranges and cloud platform
// endpoints even when a guest skips DNS and requests a literal address.
fn public(ip: Ipv4Addr) -> bool {
    !matches!(
        ip.octets(),
        [0 | 10 | 127 | 224..=255, ..]
            | [100, 64..=127, ..]
            | [169, 254, ..]
            | [172, 16..=31, ..]
            | [192, 168, ..]
            | [192, 0, 0 | 2, _]
            | [192, 88, 99, _]
            | [198, 18 | 19, ..]
            | [198, 51, 100, _]
            | [203, 0, 113, _]
            | [168, 63, 129, 16]
    )
}

async fn dns(State(app): State<Shared>, h: HeaderMap, Path(host): Path<String>) -> HttpResult {
    browser(&app, &h)?;
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if host.len() > 253
        || !host.contains('.')
        || host.split('.').any(|label| {
            label.is_empty()
                || label.len() > 63
                || !label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
        || [".internal", ".local", ".localhost", ".home.arpa"]
            .iter()
            .any(|s| host.ends_with(s))
    {
        return Err(StatusCode::NOT_FOUND);
    }
    let _slot = slot(&app, &h).map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    // Absolute name: never append the relay host's resolver search domains.
    let answers = timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((format!("{host}."), 0)),
    )
    .await
    .map_err(|_| StatusCode::GATEWAY_TIMEOUT)?
    .map_err(|_| StatusCode::NOT_FOUND)?;
    let addresses: Vec<_> = answers
        .filter_map(|a| match a.ip() {
            std::net::IpAddr::V4(ip) if public(ip) => Some(ip),
            _ => None,
        })
        .take(8)
        .collect();
    Ok(axum::Json(addresses).into_response())
}

async fn tcp(
    State(app): State<Shared>,
    h: HeaderMap,
    Path((ip, port)): Path<(Ipv4Addr, u16)>,
    ws: WebSocketUpgrade,
) -> HttpResult {
    browser(&app, &h)?;
    if !public(ip)
        || matches!(port, 0 | 25 | 465 | 587)
        || (!app.local && !matches!(port, 80 | 443) && !app.ports.contains(&port))
    {
        return Err(StatusCode::FORBIDDEN);
    }
    let slot = match slot(&app, &h) {
        Ok(slot) => slot,
        // Browsers can't read a refused handshake, so say why in the close frame.
        Err(Refused::Data) => {
            return Ok(ws.on_upgrade(|mut socket| async move {
                let _ = socket.send(over_limit()).await;
            }));
        }
        Err(Refused::Busy) => return Err(StatusCode::TOO_MANY_REQUESTS),
    };
    // Dial only the checked address, never re-resolve after validation.
    let mut remote = timeout(Duration::from_secs(10), TcpStream::connect((ip, port)))
        .await
        .map_err(|_| StatusCode::GATEWAY_TIMEOUT)?
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    Ok(ws.max_message_size(1024*1024).on_upgrade(move|mut socket|async move{
        let mut buf=[0;32768];
        loop{
            tokio::select!{
                _=tokio::time::sleep(Duration::from_secs(120))=>break,
                r=remote.read(&mut buf)=>match r{
                    Ok(0)|Err(_)=>break,
                    Ok(n)=>{
                        if !slot.count(n){let _=socket.send(over_limit()).await;return}
                        if socket.send(Message::Binary(Bytes::copy_from_slice(&buf[..n]))).await.is_err(){break}
                    }
                },
                m=socket.recv()=>match m{
                    Some(Ok(Message::Binary(bytes)))=>{
                        if !slot.count(bytes.len()){let _=socket.send(over_limit()).await;return}
                        if remote.write_all(&bytes).await.is_err(){break}
                    }
                    Some(Ok(Message::Text(s))) if s=="fin"=>if remote.shutdown().await.is_err(){break},
                    _=>break
                }
            }
        }
        let _=socket.send(Message::Close(None)).await;
    }))
}

#[test]
fn destination_policy() {
    for addr in [
        "0.0.0.0",
        "10.0.1.2",
        "100.64.0.1",
        "127.1.2.3",
        "169.254.169.254",
        "172.31.255.255",
        "192.168.1.1",
        "198.18.0.1",
        "224.0.0.1",
        "255.255.255.255",
        "168.63.129.16",
    ] {
        assert!(!public(addr.parse().unwrap()), "{addr}");
    }
    for addr in ["1.1.1.1", "172.32.0.1", "100.128.0.1"] {
        assert!(public(addr.parse().unwrap()), "{addr}");
    }
}
