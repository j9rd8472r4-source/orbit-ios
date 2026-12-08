//! Dispatch for Windows: a thin native host around the shared web UI and engine.
//! Rust does what the web view can't do safely: provider HTTP (no CORS, no tokens in page-visible fetch caches),
//! Windows Credential Manager for OAuth tokens, a loopback listener for the system-browser sign-in, notifications
//! and saving attachments. Mail data itself lives in the web view's IndexedDB under the app's profile folder.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{Manager, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const SERVICE: &str = "Dispatch";

/// Only these hosts can be reached through the native HTTP bridge.
const ALLOWED_HOSTS: &[&str] = &[
    "graph.microsoft.com",
    "login.microsoftonline.com",
    "gmail.googleapis.com",
    "oauth2.googleapis.com",
    "www.googleapis.com",
    "people.googleapis.com",
    "api.github.com",
    "autoconfig.thunderbird.net",
];

/// Mail ports the socket bridge may open (IMAP, IMAPS, SMTP submission, SMTPS).
const ALLOWED_PORTS: &[u16] = &[143, 993, 465, 587, 25, 2525];

#[derive(Deserialize)]
struct HttpReq { method: String, url: String, headers: Option<HashMap<String, String>>, body: Option<String> }

#[derive(Serialize)]
struct HttpRes { status: u16, headers: HashMap<String, String>, body: String }

struct AppState {
    client: reqwest::Client,
    oauth: Mutex<HashMap<u16, Receiver<String>>>,
    sockets: tokio::sync::Mutex<HashMap<u32, Arc<Sock>>>,
    next_socket: std::sync::atomic::AtomicU32,
}

// ---------------- socket bridge (IMAP / SMTP) ----------------
// The shared engine speaks IMAP and SMTP itself; Rust only provides the TCP/TLS pipe. Data crosses as base64.

enum Stream { Plain(TcpStream), Tls(Box<tokio_native_tls::TlsStream<TcpStream>>), Gone }

struct Sock { host: String, stream: tokio::sync::Mutex<Stream> }

async fn tls_wrap(host: &str, tcp: TcpStream) -> Result<tokio_native_tls::TlsStream<TcpStream>, String> {
    let cx = native_tls::TlsConnector::builder().min_protocol_version(Some(native_tls::Protocol::Tlsv12)).build().map_err(|e| e.to_string())?;
    tokio_native_tls::TlsConnector::from(cx).connect(host, tcp).await.map_err(|e| format!("TLS: {e}"))
}

#[tauri::command]
async fn socket_open(state: State<'_, AppState>, host: String, port: u16, tls: bool) -> Result<u32, String> {
    if !ALLOWED_PORTS.contains(&port) { return Err(format!("port {port} not allowed")); }
    if host.is_empty() || host.contains(|c: char| c.is_whitespace() || c == '/') { return Err("bad host".into()); }
    let tcp = tokio::time::timeout(Duration::from_secs(20), TcpStream::connect((host.as_str(), port))).await
        .map_err(|_| format!("Couldn't reach {host}:{port} (timed out)"))?
        .map_err(|e| format!("Couldn't reach {host}:{port}: {e}"))?;
    let _ = tcp.set_nodelay(true);
    let stream = if tls { Stream::Tls(Box::new(tls_wrap(&host, tcp).await?)) } else { Stream::Plain(tcp) };
    let id = state.next_socket.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    state.sockets.lock().await.insert(id, Arc::new(Sock { host, stream: tokio::sync::Mutex::new(stream) }));
    Ok(id)
}

async fn sock(state: &State<'_, AppState>, id: u32) -> Result<Arc<Sock>, String> {
    state.sockets.lock().await.get(&id).cloned().ok_or_else(|| "socket closed".to_string())
}

#[tauri::command]
async fn socket_write(state: State<'_, AppState>, id: u32, data: String) -> Result<(), String> {
    let s = sock(&state, id).await?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let mut g = s.stream.lock().await;
    let r = match &mut *g { Stream::Plain(t) => t.write_all(&bytes).await, Stream::Tls(t) => t.write_all(&bytes).await, Stream::Gone => return Err("socket closed".into()) };
    r.map_err(|e| e.to_string())
}

/// Reads whatever arrives within `timeout_ms` (up to 256 KB). Returns "" on timeout, null on end of stream.
#[tauri::command]
async fn socket_read(state: State<'_, AppState>, id: u32, timeout_ms: u64) -> Result<Option<String>, String> {
    let s = sock(&state, id).await?;
    let mut buf = vec![0u8; 262_144];
    let mut g = s.stream.lock().await;
    let fut = async { match &mut *g { Stream::Plain(t) => t.read(&mut buf).await, Stream::Tls(t) => t.read(&mut buf).await, Stream::Gone => Ok(0) } };
    match tokio::time::timeout(Duration::from_millis(timeout_ms.min(300_000)), fut).await {
        Err(_) => Ok(Some(String::new())),
        Ok(Err(e)) => Err(e.to_string()),
        Ok(Ok(0)) => Ok(None),
        Ok(Ok(n)) => Ok(Some(base64::engine::general_purpose::STANDARD.encode(&buf[..n]))),
    }
}

#[tauri::command]
async fn socket_starttls(state: State<'_, AppState>, id: u32) -> Result<(), String> {
    let s = sock(&state, id).await?;
    let mut g = s.stream.lock().await;
    match std::mem::replace(&mut *g, Stream::Gone) {
        Stream::Plain(t) => { *g = Stream::Tls(Box::new(tls_wrap(&s.host, t).await?)); Ok(()) }
        other => { *g = other; Err("already secure".into()) }
    }
}

#[tauri::command]
async fn socket_close(state: State<'_, AppState>, id: u32) -> Result<(), String> {
    if let Some(s) = state.sockets.lock().await.remove(&id) {
        let mut g = s.stream.lock().await;
        match &mut *g { Stream::Plain(t) => { let _ = t.shutdown().await; } Stream::Tls(t) => { let _ = t.shutdown().await; } Stream::Gone => {} }
        *g = Stream::Gone;
    }
    Ok(())
}

#[tauri::command]
async fn http_request(state: State<'_, AppState>, req: HttpReq) -> Result<HttpRes, String> {
    let url = reqwest::Url::parse(&req.url).map_err(|e| e.to_string())?;
    if url.scheme() != "https" || !ALLOWED_HOSTS.contains(&url.host_str().unwrap_or("")) {
        return Err(format!("blocked host: {}", url.host_str().unwrap_or("")));
    }
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut rb = state.client.request(method, url);
    for (k, v) in req.headers.unwrap_or_default() { rb = rb.header(k, v); }
    if let Some(b) = req.body { rb = rb.body(b); }
    let res = rb.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let mut headers = HashMap::new();
    for (k, v) in res.headers() { if let Ok(s) = v.to_str() { headers.insert(k.as_str().to_lowercase(), s.to_string()); } }
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(HttpRes { status, headers, body })
}

fn entry(key: &str) -> Result<keyring::Entry, String> {
    if !key.starts_with("dispatch.") { return Err("invalid key".into()); }
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
fn secure_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secure_set(key: String, value: String) -> Result<(), String> { entry(&key)?.set_password(&value).map_err(|e| e.to_string()) }

#[tauri::command]
fn secure_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() { Ok(()) | Err(keyring::Error::NoEntry) => Ok(()), Err(e) => Err(e.to_string()) }
}

/// Start a one-shot loopback listener on 127.0.0.1 (and ::1 when available) for the OAuth redirect.
#[tauri::command]
fn oauth_listen(state: State<'_, AppState>) -> Result<u16, String> {
    let v4 = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = v4.local_addr().map_err(|e| e.to_string())?.port();
    let v6 = TcpListener::bind(("::1", port)).ok();
    let (tx, rx) = channel::<String>();
    let serve = move |l: TcpListener, tx: std::sync::mpsc::Sender<String>| {
        std::thread::spawn(move || {
            for stream in l.incoming().take(8) {
                let Ok(mut s) = stream else { continue };
                let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = s.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
                if !path.contains("code=") && !path.contains("error=") {
                    let _ = s.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    continue;
                }
                let page = "<!doctype html><meta charset=utf-8><title>Dispatch</title><body style=\"font-family:Segoe UI,system-ui;background:#111;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div><h2>You're signed in.</h2><p>You can close this tab and return to Dispatch.</p></div>";
                let _ = s.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", page.len(), page).as_bytes());
                let _ = tx.send(format!("http://localhost:{}{}", port, path));
                break;
            }
        });
    };
    serve(v4, tx.clone());
    if let Some(l) = v6 { serve(l, tx); }
    state.oauth.lock().unwrap().insert(port, rx);
    Ok(port)
}

#[tauri::command]
async fn oauth_wait(state: State<'_, AppState>, port: u16, timeout_secs: u64) -> Result<String, String> {
    let rx = state.oauth.lock().unwrap().remove(&port).ok_or("no listener")?;
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(timeout_secs)).map_err(|_| "Sign-in timed out".to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) { return Err("unsupported link".into()); }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn notify(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// Saves an attachment into Downloads (never overwriting) and shows it in Explorer.
#[tauri::command]
fn save_file(app: tauri::AppHandle, name: String, base64: String) -> Result<String, String> {
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let clean: String = name.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let clean = if clean.trim().is_empty() { "attachment".to_string() } else { clean };
    let (stem, ext) = match clean.rfind('.') { Some(i) if i > 0 => (clean[..i].to_string(), clean[i..].to_string()), _ => (clean.clone(), String::new()) };
    let mut path = dir.join(&clean);
    let mut n = 1;
    while path.exists() { path = dir.join(format!("{stem} ({n}){ext}")); n += 1; }
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64.trim()).map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    let _ = app.opener().reveal_item_in_dir(&path);
    Ok(path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client = reqwest::Client::builder()
        .user_agent(concat!("Dispatch/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(60))
        .build()
        .expect("http client");
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState { client, oauth: Mutex::new(HashMap::new()), sockets: tokio::sync::Mutex::new(HashMap::new()), next_socket: std::sync::atomic::AtomicU32::new(1) })
        .invoke_handler(tauri::generate_handler![http_request, secure_get, secure_set, secure_delete, oauth_listen, oauth_wait, open_external, notify, save_file, socket_open, socket_write, socket_read, socket_starttls, socket_close])
        .run(tauri::generate_context!())
        .expect("error while running Dispatch");
}
