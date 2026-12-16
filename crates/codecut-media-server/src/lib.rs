//! Micro-servidor loopback para servir medios del usuario con HTTP `Range`.
//!
//! Solo sirve rutas previamente registradas como [`UserMediaPath`] bajo un
//! `mediaId` opaco y un token de sesión. Nunca acepta rutas en la URL y nunca
//! borra ni escribe sobre el archivo servido.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

pub mod range;

use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::thread::JoinHandle;
use std::time::Duration;

use codecut_core::error::CoreError;
use codecut_core::temp::UserMediaPath;
use rand::rngs::OsRng;
use rand::RngCore;

use range::{mime_for_path, resolve_range, RangeResolution};

pub const DEFAULT_ALLOWED_ORIGINS: [&str; 4] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:5173",
];

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MediaId(pub String);

impl std::fmt::Display for MediaId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

fn is_valid_media_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[derive(Debug, Clone)]
pub struct SessionToken(String);

impl SessionToken {
    pub fn generate() -> Result<Self, CoreError> {
        let mut bytes = [0u8; 32];
        OsRng
            .try_fill_bytes(&mut bytes)
            .map_err(|_| CoreError::internal("Could not generate media session token."))?;
        let mut token = String::with_capacity(64);
        for byte in bytes {
            token.push_str(&format!("{byte:02x}"));
        }
        Ok(Self(token))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    fn matches(&self, candidate: &str) -> bool {
        let expected = self.0.as_bytes();
        let provided = candidate.as_bytes();
        if expected.len() != provided.len() {
            return false;
        }
        let mut diff = 0u8;
        for (expected_byte, provided_byte) in expected.iter().zip(provided.iter()) {
            diff |= expected_byte ^ provided_byte;
        }
        diff == 0
    }
}

#[derive(Debug, Default)]
pub struct MediaRegistry {
    entries: RwLock<HashMap<MediaId, UserMediaPath>>,
}

impl MediaRegistry {
    pub fn new() -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
        }
    }

    pub fn register(&self, path: UserMediaPath) -> Result<MediaId, CoreError> {
        let id = MediaId(uuid::Uuid::new_v4().to_string());
        let mut entries = self
            .entries
            .write()
            .map_err(|_| CoreError::internal("Media registry lock poisoned."))?;
        entries.insert(id.clone(), path);
        Ok(id)
    }

    pub fn register_path(&self, path: impl Into<PathBuf>) -> Result<MediaId, CoreError> {
        self.register(UserMediaPath::new(path))
    }

    pub fn get(&self, id: &MediaId) -> Result<Option<UserMediaPath>, CoreError> {
        let entries = self
            .entries
            .read()
            .map_err(|_| CoreError::internal("Media registry lock poisoned."))?;
        Ok(entries.get(id).cloned())
    }

    pub fn release(&self, id: &MediaId) -> Result<bool, CoreError> {
        let mut entries = self
            .entries
            .write()
            .map_err(|_| CoreError::internal("Media registry lock poisoned."))?;
        Ok(entries.remove(id).is_some())
    }

    pub fn len(&self) -> Result<usize, CoreError> {
        let entries = self
            .entries
            .read()
            .map_err(|_| CoreError::internal("Media registry lock poisoned."))?;
        Ok(entries.len())
    }

    pub fn is_empty(&self) -> Result<bool, CoreError> {
        Ok(self.len()? == 0)
    }

    pub fn registered_paths(&self) -> Result<Vec<PathBuf>, CoreError> {
        let entries = self
            .entries
            .read()
            .map_err(|_| CoreError::internal("Media registry lock poisoned."))?;
        Ok(entries.values().map(UserMediaPath::as_path_buf).collect())
    }
}

#[derive(Debug, Clone)]
pub struct MediaServerConfig {
    pub allowed_origins: Vec<String>,
}

impl Default for MediaServerConfig {
    fn default() -> Self {
        Self {
            allowed_origins: DEFAULT_ALLOWED_ORIGINS
                .iter()
                .map(|origin| (*origin).to_string())
                .collect(),
        }
    }
}

struct Request {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .get(&name.to_ascii_lowercase())
            .map(String::as_str)
    }
}

fn parse_request(stream: &mut TcpStream) -> Result<Option<Request>, io::Error> {
    let mut buffer: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 1024];
    loop {
        if buffer.windows(4).any(|window| window == b"\r\n\r\n") {
            break;
        }
        if buffer.len() > 16 * 1024 {
            return Ok(None);
        }
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(None);
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
    let text = String::from_utf8_lossy(&buffer);
    let mut lines = text.split("\r\n");
    let Some(first) = lines.next() else {
        return Ok(None);
    };
    let mut parts = first.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else {
        return Ok(None);
    };
    let (path, query_text) = match target.split_once('?') {
        Some((path, query)) => (path.to_string(), query.to_string()),
        None => (target.to_string(), String::new()),
    };
    let mut query = HashMap::new();
    for pair in query_text.split('&').filter(|pair| !pair.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        query.insert(key.to_string(), value.to_string());
    }
    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    Ok(Some(Request {
        method: method.to_string(),
        path,
        query,
        headers,
    }))
}

fn status_text(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        206 => "Partial Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        416 => "Range Not Satisfiable",
        500 => "Internal Server Error",
        _ => "OK",
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    headers: &[(String, String)],
    body: Option<(&mut File, u64, u64)>,
) -> Result<(), io::Error> {
    let mut head = format!("HTTP/1.1 {status} {}\r\n", status_text(status));
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("Connection: close\r\n\r\n");
    stream.write_all(head.as_bytes())?;
    if let Some((file, start, length)) = body {
        file.seek(SeekFrom::Start(start))?;
        let mut remaining = length;
        let mut buffer = vec![0u8; 64 * 1024];
        while remaining > 0 {
            let to_read = remaining.min(buffer.len() as u64) as usize;
            let read = file.read(&mut buffer[..to_read])?;
            if read == 0 {
                break;
            }
            stream.write_all(&buffer[..read])?;
            remaining = remaining.saturating_sub(read as u64);
        }
    }
    stream.flush()
}

fn cors_headers(config: &MediaServerConfig, request: &Request) -> Option<Vec<(String, String)>> {
    let origin = request.header("origin")?;
    if !config
        .allowed_origins
        .iter()
        .any(|allowed| allowed == origin)
    {
        return None;
    }
    Some(vec![
        (
            "Access-Control-Allow-Origin".to_string(),
            origin.to_string(),
        ),
        ("Vary".to_string(), "Origin".to_string()),
        (
            "Access-Control-Allow-Methods".to_string(),
            "GET, HEAD, OPTIONS".to_string(),
        ),
        (
            "Access-Control-Allow-Headers".to_string(),
            "Range, Authorization, X-Codecut-Token".to_string(),
        ),
        (
            "Access-Control-Expose-Headers".to_string(),
            "Accept-Ranges, Content-Range, Content-Length".to_string(),
        ),
    ])
}

struct ServerState {
    registry: Arc<MediaRegistry>,
    token: SessionToken,
    config: MediaServerConfig,
}

fn handle_connection(mut stream: TcpStream, state: Arc<ServerState>) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));
    let Ok(Some(request)) = parse_request(&mut stream) else {
        return;
    };

    let origin_allowed = match request.header("origin") {
        None => true,
        Some(origin) => state
            .config
            .allowed_origins
            .iter()
            .any(|allowed| allowed == origin),
    };
    let mut extra = cors_headers(&state.config, &request).unwrap_or_default();

    if request.method == "OPTIONS" {
        if !origin_allowed {
            let _ = write_response(&mut stream, 403, &extra, None);
            return;
        }
        extra.push(("Content-Length".to_string(), "0".to_string()));
        let _ = write_response(&mut stream, 204, &extra, None);
        return;
    }
    if !origin_allowed {
        let _ = write_response(&mut stream, 403, &extra, None);
        return;
    }
    if request.method != "GET" && request.method != "HEAD" {
        extra.push(("Allow".to_string(), "GET, HEAD, OPTIONS".to_string()));
        let _ = write_response(&mut stream, 405, &extra, None);
        return;
    }

    let provided_token = request
        .query
        .get("token")
        .map(String::as_str)
        .or_else(|| request.header("x-codecut-token"))
        .or_else(|| {
            request
                .header("authorization")
                .and_then(|value| value.strip_prefix("Bearer "))
        })
        .unwrap_or("");
    if !state.token.matches(provided_token) {
        let _ = write_response(&mut stream, 403, &extra, None);
        return;
    }

    let Some(media_key) = request.path.strip_prefix("/media/") else {
        let _ = write_response(&mut stream, 404, &extra, None);
        return;
    };
    if !is_valid_media_id(media_key) {
        let _ = write_response(&mut stream, 404, &extra, None);
        return;
    }
    let media_id = MediaId(media_key.to_string());
    let registered = match state.registry.get(&media_id) {
        Ok(value) => value,
        Err(_) => {
            let _ = write_response(&mut stream, 500, &extra, None);
            return;
        }
    };
    let Some(user_path) = registered else {
        let _ = write_response(&mut stream, 404, &extra, None);
        return;
    };

    let mut file = match File::open(user_path.path()) {
        Ok(file) => file,
        Err(_) => {
            let _ = write_response(&mut stream, 404, &extra, None);
            return;
        }
    };
    let full_len = match file.metadata() {
        Ok(metadata) if metadata.is_file() => metadata.len(),
        Ok(_) => {
            let _ = write_response(&mut stream, 404, &extra, None);
            return;
        }
        Err(_) => {
            let _ = write_response(&mut stream, 500, &extra, None);
            return;
        }
    };

    let resolution = resolve_range(request.header("range"), full_len);
    if matches!(resolution, RangeResolution::Unsatisfiable) {
        extra.push(("Content-Range".to_string(), format!("bytes */{full_len}")));
        extra.push(("Accept-Ranges".to_string(), "bytes".to_string()));
        extra.push(("Content-Length".to_string(), "0".to_string()));
        let _ = write_response(&mut stream, 416, &extra, None);
        return;
    }

    let (status, start, length) = match &resolution {
        RangeResolution::Full => (200u16, 0u64, full_len),
        RangeResolution::Partial { start, end } => {
            (206u16, *start, end.saturating_sub(*start).saturating_add(1))
        }
        RangeResolution::Unsatisfiable => (416u16, 0u64, 0u64),
    };
    extra.push(("Accept-Ranges".to_string(), "bytes".to_string()));
    extra.push((
        "Content-Type".to_string(),
        mime_for_path(user_path.path()).to_string(),
    ));
    extra.push(("Content-Length".to_string(), length.to_string()));
    if status == 206 {
        if let RangeResolution::Partial { start, end } = resolution {
            extra.push((
                "Content-Range".to_string(),
                format!("bytes {start}-{end}/{full_len}"),
            ));
        }
    }

    if request.method == "HEAD" {
        let _ = write_response(&mut stream, status, &extra, None);
    } else {
        let _ = write_response(
            &mut stream,
            status,
            &extra,
            Some((&mut file, start, length)),
        );
    }
}

pub struct MediaServer {
    addr: SocketAddr,
    token: SessionToken,
    registry: Arc<MediaRegistry>,
    shutdown: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
}

impl MediaServer {
    pub fn start(
        registry: Arc<MediaRegistry>,
        config: MediaServerConfig,
    ) -> Result<Self, CoreError> {
        let token = SessionToken::generate()?;
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        listener.set_nonblocking(true)?;
        let addr = listener.local_addr()?;
        let shutdown = Arc::new(AtomicBool::new(false));
        let state = Arc::new(ServerState {
            registry: Arc::clone(&registry),
            token: token.clone(),
            config,
        });
        let loop_shutdown = Arc::clone(&shutdown);
        let join = std::thread::spawn(move || loop {
            if loop_shutdown.load(Ordering::SeqCst) {
                break;
            }
            match listener.accept() {
                Ok((stream, _)) => {
                    let conn_state = Arc::clone(&state);
                    std::thread::spawn(move || handle_connection(stream, conn_state));
                }
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(error) => {
                    tracing::warn!(error = %error, "media server accept failed");
                    std::thread::sleep(Duration::from_millis(25));
                }
            }
        });
        Ok(Self {
            addr,
            token,
            registry,
            shutdown,
            join: Some(join),
        })
    }

    pub fn local_addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn port(&self) -> u16 {
        self.addr.port()
    }

    pub fn token(&self) -> &SessionToken {
        &self.token
    }

    pub fn registry(&self) -> Arc<MediaRegistry> {
        Arc::clone(&self.registry)
    }

    pub fn media_url(&self, id: &MediaId) -> String {
        format!(
            "http://127.0.0.1:{}/media/{}?token={}",
            self.addr.port(),
            id.0,
            self.token.as_str()
        )
    }

    pub fn shutdown(mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(join) = self.join.take() {
            let _ = join.join();
        }
    }
}

impl Drop for MediaServer {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(join) = self.join.take() {
            let _ = join.join();
        }
    }
}
