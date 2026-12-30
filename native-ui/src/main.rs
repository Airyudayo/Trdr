#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod replay;
mod worker;

use serde_json::{json, Value};
use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::io::Write;
use std::net::TcpStream;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::{UserAttentionType, WindowBuilder};
#[cfg(windows)]
use tao::platform::windows::IconExtWindows;
use worker::{RenderJob, WorkerEvent};
use wry::http::Response;
use wry::{DragDropEvent, WebViewBuilder};

const INDEX_HTML: &[u8] = include_bytes!("../../src/ui/index.html");
const STYLES_CSS: &[u8] = include_bytes!("../../src/ui/styles.css");
const APP_JS: &[u8] = include_bytes!("../../src/ui/app.js");

const INIT_SCRIPT: &str = r#"
(() => {
  const pending = new Map();
  const progressListeners = new Set();
  let nextId = 1;

  window.__resolveIpc = (id, ok, payload) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (ok) entry.resolve(payload);
    else entry.reject(new Error(typeof payload === 'string' ? payload : (payload?.message || 'IPC error')));
  };

  window.__emitProgress = (data) => {
    for (const cb of progressListeners) {
      try { cb(data); } catch (e) { console.error(e); }
    }
  };

  window.__onNativeFileDrop = (paths) => {
    if (paths && typeof openReplayFiles === 'function') {
      openReplayFiles(paths);
    }
  };

  function invoke(method, args = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      window.ipc.postMessage(JSON.stringify({ id, method, args }));
    });
  }

  window.api = {
    getClientStatus: () => invoke('getClientStatus'),
    setupClient: (replayPath) => invoke('setupClient', { replayPath }),
    pickReplay: () => invoke('pickReplay'),
    pickOutput: (defaultPath) => invoke('pickOutput', { defaultPath }),
    pickOutputDir: (current) => invoke('pickOutputDir', { current }),
    pickAppearance: () => invoke('pickAppearance'),
    pickMedia: (kind) => invoke('pickMedia', { kind }),
    pickTpAsset: (kind) => invoke('pickTpAsset', { kind }),
    inspectReplay: (filePath) => invoke('inspectReplay', { filePath }),
    fetchReplayById: (replayId) => invoke('fetchReplayById', { replayId }),
    searchPlayerReplays: (username) => invoke('searchPlayerReplays', { username }),
    getPlayerMini: (userId) => invoke('getPlayerMini', { userId }),
    startRender: (options) => invoke('startRender', { options }),
    stopRender: () => invoke('stopRender'),
    renderClip: (options) => invoke('renderClip', { options }),
    renderLayoutPreview: (options) => invoke('renderLayoutPreview', { options }),
    getLayoutAssets: () => invoke('getLayoutAssets'),
    stopClip: () => invoke('stopClip'),
    openFolder: (filePath) => invoke('openFolder', { filePath }),
    openExternal: (url) => invoke('openExternal', { url }),
    checkUpdate: () => invoke('checkUpdate'),
    checkEngineUpdate: () => invoke('checkEngineUpdate'),
    getAudioDuration: (source) => invoke('getAudioDuration', { source }),
    clearMusicCache: () => invoke('clearMusicCache'),
    setClearMusicOnExit: (enabled) => invoke('setClearMusicOnExit', { enabled }),
    windowAction: (action) => invoke('windowAction', { action }),
    onProgress: (cb) => {
      progressListeners.add(cb);
      return () => progressListeners.delete(cb);
    },
  };
})();
"#;

#[derive(Debug)]
enum UserEvent {
    IpcRequest(String),
    ResolveIpc {
        id: u64,
        ok: bool,
        payload: Value,
    },
    Progress(Value),
    FileDrop(Vec<String>),
    WindowAction(String),
}

fn send_resolve(proxy: &EventLoopProxy<UserEvent>, id: u64, ok: bool, payload: Value) {
    let _ = proxy.send_event(UserEvent::ResolveIpc { id, ok, payload });
}

fn parse_render_job(opts: &Value) -> RenderJob {
    RenderJob {
        replay_path: opts.get("replayPath").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        output_path: opts.get("outputPath").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        width: opts.get("width").and_then(|n| n.as_u64()).unwrap_or(1920) as u32,
        height: opts.get("height").and_then(|n| n.as_u64()).unwrap_or(1080) as u32,
        fps: opts.get("fps").and_then(|n| n.as_u64()).unwrap_or(60) as u32,
        rounds_spec: opts.get("roundsSpec").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        appearance_path: opts.get("appearancePath").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        graphics_preset: opts.get("graphicsPreset").and_then(|s| s.as_str()).unwrap_or("high").to_string(),
        encoder: opts.get("encoder").and_then(|s| s.as_str()).unwrap_or("auto").to_string(),
        bg_opacity: opts.get("bgOpacity").and_then(|n| n.as_u64()).unwrap_or(100) as u32,
        board_opacity: opts.get("boardOpacity").and_then(|n| n.as_u64()).unwrap_or(85) as u32,
        bgm_volume: opts.get("bgmVolume").and_then(|n| n.as_f64()).unwrap_or(1.0) as f32,
        sfx_volume: opts.get("sfxVolume").and_then(|n| n.as_f64()).unwrap_or(1.0) as f32,
        engine_settings: opts.get("engineSettings").cloned().unwrap_or_else(|| json!({})),
        tetrio_plus: opts.get("tetrioPlus").cloned().unwrap_or(Value::Null),
        hud_layout: opts.get("hudLayout").cloned().unwrap_or(Value::Null),
        countdown: opts.get("countdown").and_then(|b| b.as_bool()).unwrap_or(false),
        first_round_countdown: opts.get("firstRoundCountdown").and_then(|b| b.as_bool()).unwrap_or(true),
        show_profile: opts.get("showProfile").and_then(|b| b.as_bool()).unwrap_or(true),
        show_now_playing: opts.get("showNowPlaying").and_then(|b| b.as_bool()).unwrap_or(false),
        show_scoreboard: opts.get("showScoreboard").and_then(|b| b.as_bool()).unwrap_or(true),
        show_winner_screen: opts.get("showWinnerScreen").and_then(|b| b.as_bool()).unwrap_or(true),
        show_finish_game: opts.get("showFinishGame").and_then(|b| b.as_bool()).unwrap_or(true),
        show_result_screen: opts.get("showResultScreen").and_then(|b| b.as_bool()).unwrap_or(true),
        show_header: opts.get("showHeader").and_then(|b| b.as_bool()).unwrap_or(false),
        split_rounds: opts.get("splitRounds").and_then(|b| b.as_bool()).unwrap_or(false),
        clip: opts.get("clip").and_then(|s| s.as_str()).unwrap_or("").to_string(),
        swap_sides: opts.get("swapSides").and_then(|b| b.as_bool()).unwrap_or(false),
        round_screen: opts.get("roundScreen").and_then(|b| b.as_bool()).unwrap_or(false),
        win_by: opts.get("winBy").and_then(|n| n.as_u64()).unwrap_or(1).max(1) as u32,
    }
}

// Engine-tab preview clip state
static CLIP_GEN: AtomicU64 = AtomicU64::new(0);
static CLIP_PATH: Mutex<Option<PathBuf>> = Mutex::new(None);
static CLIP_SERVER: Mutex<Option<(Child, TcpStream)>> = Mutex::new(None);
static CLIP_PENDING: Mutex<Vec<(u64, u64)>> = Mutex::new(Vec::new()); // (gen, ipc id)
static CLIP_SPAWN_LOCK: Mutex<()> = Mutex::new(());

fn take_pending(gen: u64) -> Option<u64> {
    let mut list = CLIP_PENDING.lock().ok()?;
    let idx = list.iter().position(|(g, _)| *g == gen)?;
    Some(list.remove(idx).1)
}

fn resolve_all_pending(proxy: &EventLoopProxy<UserEvent>, msg: &str) {
    let ids: Vec<(u64, u64)> = CLIP_PENDING.lock().map(|mut l| l.drain(..).collect()).unwrap_or_default();
    for (_, id) in ids {
        send_resolve(proxy, id, false, Value::String(msg.to_string()));
    }
}

fn stop_clip_server() {
    let server = CLIP_SERVER.lock().ok().and_then(|mut g| g.take());
    if let Some((mut child, mut sock)) = server {
        let _ = writeln!(sock, "{{\"cmd\":\"stop\"}}");
        let _ = sock.flush();
        drop(sock);
        for _ in 0..30 {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        worker::kill_child_tree(&mut child);
        let _ = child.wait();
    }
}

fn on_clip_event(v: Value, proxy: &EventLoopProxy<UserEvent>, dir: &Path) {
    let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
    let gen = v.get("id").and_then(|n| n.as_u64()).unwrap_or(0);
    match kind {
        "clip-progress" => {
            if gen == CLIP_GEN.load(Ordering::SeqCst) {
                let _ = proxy.send_event(UserEvent::Progress(json!({
                    "type": "clip-progress",
                    "gen": gen,
                    "stage": v.get("stage").cloned().unwrap_or(Value::Null),
                    "progress": v.get("progress").cloned().unwrap_or(Value::Null),
                })));
            }
        }
        "clip-done" => {
            let out = PathBuf::from(v.get("outputPath").and_then(|s| s.as_str()).unwrap_or(""));
            match take_pending(gen) {
                Some(id) if gen == CLIP_GEN.load(Ordering::SeqCst) => {
                    if let Ok(mut g) = CLIP_PATH.lock() {
                        *g = Some(out.clone());
                    }
                    if let Ok(entries) = std::fs::read_dir(dir) {
                        for ent in entries.flatten() {
                            let p = ent.path();
                            let name = ent.file_name().to_string_lossy().to_string();
                            if p != out && name.starts_with("clip-") && name.ends_with(".mp4") {
                                let _ = std::fs::remove_file(p);
                            }
                        }
                    }
                    send_resolve(proxy, id, true, json!({ "gen": gen, "url": format!("clip.mp4?g={gen}") }));
                }
                other => {
                    let _ = std::fs::remove_file(&out);
                    if let Some(id) = other {
                        send_resolve(proxy, id, false, Value::String("superseded".to_string()));
                    }
                }
            }
        }
        "clip-error" | "snapshot-error" => {
            if let Some(id) = take_pending(gen) {
                let msg = v.get("message").and_then(|s| s.as_str()).unwrap_or("Preview failed").to_string();
                send_resolve(proxy, id, false, Value::String(msg));
            }
        }
        "snapshot-done" => {
            match take_pending(gen) {
                Some(id) if gen == CLIP_GEN.load(Ordering::SeqCst) => {
                    let snap = v.get("snapshot").cloned().unwrap_or(Value::Null);
                    send_resolve(proxy, id, true, snap);
                }
                Some(id) => {
                    send_resolve(proxy, id, false, Value::String("superseded".to_string()));
                }
                None => {}
            }
        }
        "server-exit" => {
            if let Ok(mut g) = CLIP_SERVER.lock() {
                if let Some((mut child, _)) = g.take() {
                    let _ = child.wait();
                }
            }
            resolve_all_pending(proxy, "Preview engine stopped unexpectedly.");
        }
        _ => {}
    }
}

fn parse_clip_spec(spec: &str) -> Value {
    let parts: Vec<f64> = spec.split(':').map(|p| p.trim().parse::<f64>().unwrap_or(0.0)).collect();
    json!({
        "round": parts.first().copied().unwrap_or(1.0),
        "startSec": parts.get(1).copied().unwrap_or(0.0),
        "durSec": parts.get(2).copied().unwrap_or(3.0),
    })
}

fn start_clip(opts: &Value, id: u64, proxy: EventLoopProxy<UserEvent>, cache_dir: &Path) {
    let gen = CLIP_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    // older requests are superseded
    resolve_all_pending(&proxy, "superseded");
    if let Ok(mut l) = CLIP_PENDING.lock() {
        l.push((gen, id));
    }
    let opts = opts.clone();
    let dir = cache_dir.join("preview-clips");
    std::thread::spawn(move || {
        let _serial = CLIP_SPAWN_LOCK.lock();
        if CLIP_GEN.load(Ordering::SeqCst) != gen {
            return;
        }
        let _ = std::fs::create_dir_all(&dir);
        let running = CLIP_SERVER
            .lock()
            .map(|mut g| matches!(g.as_mut().map(|(c, _)| c.try_wait()), Some(Ok(None))))
            .unwrap_or(false);
        if !running {
            let ev_proxy = proxy.clone();
            let ev_dir = dir.clone();
            match worker::spawn_clip_server(move |v| on_clip_event(v, &ev_proxy, &ev_dir)) {
                Ok(server) => {
                    if let Ok(mut g) = CLIP_SERVER.lock() {
                        *g = Some(server);
                    }
                }
                Err(e) => {
                    if let Some(id) = take_pending(gen) {
                        send_resolve(&proxy, id, false, Value::String(e));
                    }
                    return;
                }
            }
        }
        let out = dir.join(format!("clip-{gen}.mp4"));
        let clip = parse_clip_spec(opts.get("clip").and_then(|s| s.as_str()).unwrap_or(""));
        let line = json!({
            "cmd": "render",
            "id": gen,
            "options": opts,
            "clip": clip,
            "output": out.to_string_lossy(),
        })
        .to_string();
        let sent = CLIP_SERVER
            .lock()
            .ok()
            .and_then(|mut g| {
                g.as_mut()
                    .map(|(_, sock)| writeln!(sock, "{line}").is_ok() && sock.flush().is_ok())
            })
            .unwrap_or(false);
        if !sent {
            // the engine stopped answering: drop it so the next request starts a fresh one
            stop_clip_server();
            if let Some(id) = take_pending(gen) {
                send_resolve(&proxy, id, false, Value::String("Could not reach the preview engine.".to_string()));
            }
        }
    });
}

fn start_layout_preview(opts: &Value, id: u64, proxy: EventLoopProxy<UserEvent>, cache_dir: &Path) {
    let gen = CLIP_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    resolve_all_pending(&proxy, "superseded");
    if let Ok(mut l) = CLIP_PENDING.lock() {
        l.push((gen, id));
    }
    let opts = opts.clone();
    let dir = cache_dir.join("preview-clips");
    std::thread::spawn(move || {
        let _serial = CLIP_SPAWN_LOCK.lock();
        if CLIP_GEN.load(Ordering::SeqCst) != gen {
            return;
        }
        let _ = std::fs::create_dir_all(&dir);
        let running = CLIP_SERVER
            .lock()
            .map(|mut g| matches!(g.as_mut().map(|(c, _)| c.try_wait()), Some(Ok(None))))
            .unwrap_or(false);
        if !running {
            let ev_proxy = proxy.clone();
            let ev_dir = dir.clone();
            match worker::spawn_clip_server(move |v| on_clip_event(v, &ev_proxy, &ev_dir)) {
                Ok(server) => {
                    if let Ok(mut g) = CLIP_SERVER.lock() {
                        *g = Some(server);
                    }
                }
                Err(e) => {
                    if let Some(id) = take_pending(gen) {
                        send_resolve(&proxy, id, false, Value::String(e));
                    }
                    return;
                }
            }
        }
        let clip = parse_clip_spec(opts.get("clip").and_then(|s| s.as_str()).unwrap_or("1:0:1"));
        let line = json!({
            "cmd": "snapshot",
            "id": gen,
            "options": opts,
            "clip": clip,
        })
        .to_string();
        let sent = CLIP_SERVER
            .lock()
            .ok()
            .and_then(|mut g| {
                g.as_mut()
                    .map(|(_, sock)| writeln!(sock, "{line}").is_ok() && sock.flush().is_ok())
            })
            .unwrap_or(false);
        if !sent {
            stop_clip_server();
            if let Some(id) = take_pending(gen) {
                send_resolve(&proxy, id, false, Value::String("Could not reach the preview engine.".to_string()));
            }
        }
    });
}

fn serve_clip(req: &wry::http::Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = CLIP_PATH.lock().ok().and_then(|g| g.clone());
    let Some(data) = path.and_then(|p| std::fs::read(p).ok()) else {
        return Response::builder()
            .status(404)
            .header("Content-Type", "text/plain")
            .body(Cow::Borrowed(&b"Not Found"[..]))
            .unwrap();
    };
    let total = data.len();
    let range = req
        .headers()
        .get("range")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().strip_prefix("bytes="))
        .map(|s| s.to_string());
    if let Some(range) = range {
        let mut it = range.splitn(2, '-');
        let start: usize = it.next().and_then(|s| s.trim().parse().ok()).unwrap_or(0);
        let end: usize = it
            .next()
            .and_then(|s| s.trim().parse().ok())
            .unwrap_or(total.saturating_sub(1))
            .min(total.saturating_sub(1));
        if start < total && start <= end {
            let body = data[start..=end].to_vec();
            return Response::builder()
                .status(206)
                .header("Content-Type", "video/mp4")
                .header("Accept-Ranges", "bytes")
                .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                .header("Content-Length", body.len().to_string())
                .body(Cow::Owned(body))
                .unwrap();
        }
    }
    Response::builder()
        .status(200)
        .header("Content-Type", "video/mp4")
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", total.to_string())
        .body(Cow::Owned(data))
        .unwrap()
}

static CLEAR_MUSIC_ON_EXIT: AtomicBool = AtomicBool::new(true);

fn handle_ipc_request(
    req_str: &str,
    proxy: EventLoopProxy<UserEvent>,
    cache_dir: PathBuf,
    active_child: Arc<Mutex<Option<Child>>>,
    cancel_flag: Arc<AtomicBool>,
) {
    let Ok(v) = serde_json::from_str::<Value>(req_str) else {
        return;
    };
    let id = v.get("id").and_then(|n| n.as_u64()).unwrap_or(0);
    let method = v.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let args = v.get("args").cloned().unwrap_or(Value::Null);

    match method {
        "getClientStatus" => {
            let ready = replay::is_client_ready(&cache_dir);
            let version = replay::get_cached_engine_version(&cache_dir);
            send_resolve(
                &proxy,
                id,
                true,
                json!({
                    "ready": ready,
                    "version": version,
                    "cacheDir": cache_dir.to_string_lossy(),
                }),
            );
        }
        "pickReplay" => {
            std::thread::spawn(move || {
                let path = rfd::FileDialog::new()
                    .set_title("Select TETR.IO Replays")
                    .add_filter("TETR.IO Replays", &["ttr", "ttrm", "json"])
                    .pick_files()
                    .map(|ps| {
                        Value::Array(
                            ps.iter()
                                .map(|p| Value::String(p.to_string_lossy().to_string()))
                                .collect(),
                        )
                    })
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "pickOutput" => {
            let default_path = args
                .get("defaultPath")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            std::thread::spawn(move || {
                let mut dlg = rfd::FileDialog::new()
                    .set_title("Save MP4 Video")
                    .add_filter("MP4 Video", &["mp4"]);
                if let Some(dp) = default_path {
                    let p = Path::new(&dp);
                    if let Some(dir) = p.parent() {
                        if dir.exists() {
                            dlg = dlg.set_directory(dir);
                        }
                    }
                    if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                        dlg = dlg.set_file_name(name);
                    }
                }
                let path = dlg
                    .save_file()
                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "pickOutputDir" => {
            let current = args
                .get("current")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            std::thread::spawn(move || {
                let mut dlg = rfd::FileDialog::new().set_title("Choose Default Output Folder");
                if let Some(c) = current {
                    let p = Path::new(&c);
                    if p.is_dir() {
                        dlg = dlg.set_directory(p);
                    }
                }
                let path = dlg
                    .pick_folder()
                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "pickMedia" => {
            let is_bgm = args.get("kind").and_then(|s| s.as_str()) == Some("bgm");
            std::thread::spawn(move || {
                if is_bgm {
                    let paths = rfd::FileDialog::new()
                        .set_title("Select Custom BGM (one or more audio files)")
                        .add_filter("Audio", &["mp3", "ogg", "wav", "flac", "m4a", "aac", "opus"])
                        .pick_files()
                        .map(|list| {
                            Value::Array(
                                list.into_iter()
                                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                                    .collect(),
                            )
                        })
                        .unwrap_or(Value::Null);
                    send_resolve(&proxy, id, true, paths);
                    return;
                }
                let path = rfd::FileDialog::new()
                    .set_title("Select Custom Background")
                    .add_filter("Image", &["jpg", "jpeg", "png", "webp"])
                    .pick_file()
                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "pickAppearance" => {
            std::thread::spawn(move || {
                let path = rfd::FileDialog::new()
                    .set_title("Select TETR.IO Config (.ttc) or TETR.IO+ (.tpse)")
                    .add_filter("TETR.IO Appearance", &["ttc", "tpse"])
                    .pick_file()
                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "pickTpAsset" => {
            let kind = args
                .get("kind")
                .and_then(|s| s.as_str())
                .unwrap_or("tpse")
                .to_string();
            std::thread::spawn(move || {
                if kind == "sfx" {
                    let paths = rfd::FileDialog::new()
                        .set_title("Select Custom SFX (.tpse, .zip, .mp3, .ogg, .wav)")
                        .add_filter("Custom SFX (.tpse, .zip, audio)", &["tpse", "zip", "mp3", "ogg", "wav"])
                        .add_filter("TETR.IO+ Pack (.tpse)", &["tpse"])
                        .add_filter("Audio (.mp3, .ogg, .wav)", &["mp3", "ogg", "wav"])
                        .add_filter("ZIP Archive (.zip)", &["zip"])
                        .pick_files()
                        .map(|list| {
                            Value::Array(
                                list.into_iter()
                                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                                    .collect(),
                            )
                        })
                        .unwrap_or(Value::Null);
                    send_resolve(&proxy, id, true, paths);
                    return;
                }
                if kind == "sfx_folder" {
                    let path = rfd::FileDialog::new()
                        .set_title("Select Custom SFX Folder")
                        .pick_folder()
                        .map(|p| Value::Array(vec![Value::String(p.to_string_lossy().to_string())]))
                        .unwrap_or(Value::Null);
                    send_resolve(&proxy, id, true, path);
                    return;
                }
                let mut dlg = rfd::FileDialog::new();
                dlg = match kind.as_str() {
                    "image" => dlg
                        .set_title("Select Custom Image (PNG / JPG / WEBP)")
                        .add_filter("Images", &["png", "jpg", "jpeg", "webp"]),
                    "audio" => dlg
                        .set_title("Select Custom BGM Audio (OGG / MP3 / WAV / FLAC)")
                        .add_filter("Audio", &["ogg", "mp3", "wav", "flac"]),
                    _ => dlg
                        .set_title("Select TETR.IO+ Pack (.tpse)")
                        .add_filter("TETR.IO+ Pack", &["tpse"]),
                };
                let path = dlg
                    .pick_file()
                    .map(|p| Value::String(p.to_string_lossy().to_string()))
                    .unwrap_or(Value::Null);
                send_resolve(&proxy, id, true, path);
            });
        }
        "inspectReplay" => {
            let file_path = args
                .get("filePath")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            std::thread::spawn(move || match replay::inspect_replay(Path::new(&file_path)) {
                Ok(info) => send_resolve(&proxy, id, true, serde_json::to_value(info).unwrap_or(Value::Null)),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "fetchReplayById" => {
            let replay_id = args
                .get("replayId")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            std::thread::spawn(move || {
                match replay::fetch_replay_by_id(&replay_id, &cache_dir) {
                    Ok((fetched_id, saved_path, suggested_out)) => send_resolve(
                        &proxy,
                        id,
                        true,
                        json!({
                            "id": fetched_id,
                            "path": saved_path.to_string_lossy(),
                            "suggestedOutputPath": suggested_out.to_string_lossy(),
                        }),
                    ),
                    Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
                }
            });
        }
        "searchPlayerReplays" => {
            let username = args
                .get("username")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            std::thread::spawn(move || match replay::search_player_replays(&username) {
                Ok(res) => send_resolve(&proxy, id, true, serde_json::to_value(res).unwrap_or(Value::Null)),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "getPlayerMini" => {
            let user_id = args
                .get("userId")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            std::thread::spawn(move || match replay::get_player_mini(&user_id) {
                Ok(res) => send_resolve(&proxy, id, true, res),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "setupClient" => {
            let replay_path = args
                .get("replayPath")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            let cache_c = cache_dir.clone();
            worker::spawn_setup(replay_path, active_child, cancel_flag, move |ev| match ev {
                WorkerEvent::Progress(p) => {
                    let _ = proxy.send_event(UserEvent::Progress(p));
                }
                WorkerEvent::SetupDone => {
                    send_resolve(
                        &proxy,
                        id,
                        true,
                        json!({ "ready": true, "cacheDir": cache_c.to_string_lossy() }),
                    );
                }
                WorkerEvent::Error(msg) => send_resolve(&proxy, id, false, Value::String(msg)),
                WorkerEvent::Stopped => {
                    send_resolve(&proxy, id, false, Value::String("Setup stopped by user.".to_string()));
                }
                WorkerEvent::Done(_) => {}
            });
        }
        "startRender" => {
            let opts = args.get("options").cloned().unwrap_or(Value::Null);
            let job = parse_render_job(&opts);
            worker::spawn_render(job, active_child, cancel_flag, move |ev| match ev {
                WorkerEvent::Progress(p) => {
                    let _ = proxy.send_event(UserEvent::Progress(p));
                }
                WorkerEvent::Done(res) => send_resolve(&proxy, id, true, res),
                WorkerEvent::Error(msg) => send_resolve(&proxy, id, false, Value::String(msg)),
                WorkerEvent::Stopped => {
                    send_resolve(&proxy, id, false, Value::String("Render stopped by user.".to_string()));
                }
                WorkerEvent::SetupDone => {}
            });
        }
        "renderClip" => {
            let opts = args.get("options").cloned().unwrap_or(Value::Null);
            start_clip(&opts, id, proxy, &cache_dir);
        }
        "renderLayoutPreview" => {
            let opts = args.get("options").cloned().unwrap_or(Value::Null);
            start_layout_preview(&opts, id, proxy, &cache_dir);
        }
        "getLayoutAssets" => {
            let cdir = cache_dir.clone();
            std::thread::spawn(move || {
                let mut map = serde_json::Map::new();
                for (key, slug) in [
                    ("hunFont", "hun"),
                    ("queuePng", "queue"),
                    ("gridPng", "grid"),
                    ("boardPng", "board"),
                    ("minoPng", "mino"),
                ] {
                    if lookup_cached_tetrio_asset(&cdir, slug).is_some() {
                        map.insert(key.to_string(), Value::String(format!("tetrio-asset/{slug}")));
                    }
                }
                send_resolve(&proxy, id, true, Value::Object(map));
            });
        }
        "stopClip" => {
            CLIP_GEN.fetch_add(1, Ordering::SeqCst);
            resolve_all_pending(&proxy, "superseded");
            std::thread::spawn(move || {
                let _serial = CLIP_SPAWN_LOCK.lock();
                stop_clip_server();
                send_resolve(&proxy, id, true, Value::Bool(true));
            });
        }
        "stopRender" => {
            cancel_flag.store(true, Ordering::SeqCst);
            // ending the engine's process tree can take a few seconds on Windows: do it off the UI thread
            // so the window doesn't freeze
            let child_ref = active_child.clone();
            std::thread::spawn(move || {
                if let Ok(mut guard) = child_ref.lock() {
                    if let Some(child) = guard.as_mut() {
                        worker::kill_child_tree(child);
                    }
                }
            });
            send_resolve(&proxy, id, true, Value::Bool(true));
        }
        "openFolder" => {
            if let Some(fp) = args.get("filePath").and_then(|s| s.as_str()) {
                worker::open_folder_containing(Path::new(fp));
            }
            send_resolve(&proxy, id, true, Value::Null);
        }
        "openExternal" => {
            if let Some(url) = args.get("url").and_then(|s| s.as_str()) {
                if url.starts_with("https://") || url.starts_with("http://") {
                    #[cfg(target_os = "windows")]
                    let _ = std::process::Command::new("cmd")
                        .args(["/C", "start", "", url])
                        .spawn();
                    #[cfg(target_os = "linux")]
                    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
                    #[cfg(target_os = "macos")]
                    let _ = std::process::Command::new("open").arg(url).spawn();
                }
            }
            send_resolve(&proxy, id, true, Value::Null);
        }
        "checkUpdate" => {
            std::thread::spawn(move || {
                let current = env!("CARGO_PKG_VERSION").to_string();
                let parse_ver = |v: &str| -> (u32, u32, u32) {
                    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
                    let clean = clean.split('-').next().unwrap_or(clean);
                    let mut parts = clean.split('.').map(|p| p.parse::<u32>().unwrap_or(0));
                    (
                        parts.next().unwrap_or(0),
                        parts.next().unwrap_or(0),
                        parts.next().unwrap_or(0),
                    )
                };
                let res = ureq::get("https://api.github.com/repos/Airyudayo/Trdr/releases/latest")
                    .set("User-Agent", &format!("Trdr/{}", current))
                    .set("Accept", "application/vnd.github+json")
                    .timeout(std::time::Duration::from_secs(10))
                    .call();
                match res {
                    Ok(resp) => match resp.into_json::<Value>() {
                        Ok(json_val) => {
                            let tag = json_val
                                .get("tag_name")
                                .and_then(|s| s.as_str())
                                .unwrap_or("")
                                .to_string();
                            let latest = tag.trim_start_matches('v').trim_start_matches('V').to_string();
                            let html_url = json_val
                                .get("html_url")
                                .and_then(|s| s.as_str())
                                .unwrap_or("https://github.com/Airyudayo/Trdr/releases")
                                .to_string();
                            let release_name = json_val
                                .get("name")
                                .and_then(|s| s.as_str())
                                .unwrap_or(&tag)
                                .to_string();
                            let has_update = !latest.is_empty() && parse_ver(&latest) > parse_ver(&current);
                            send_resolve(
                                &proxy,
                                id,
                                true,
                                json!({
                                    "currentVersion": current,
                                    "latestVersion": latest,
                                    "hasUpdate": has_update,
                                    "releaseUrl": html_url,
                                    "releaseName": release_name,
                                }),
                            );
                        }
                        Err(e) => send_resolve(&proxy, id, false, Value::String(format!("Invalid response: {}", e))),
                    },
                    Err(e) => send_resolve(&proxy, id, false, Value::String(format!("Request failed: {}", e))),
                }
            });
        }
        "checkEngineUpdate" => {
            let cache_c = cache_dir.clone();
            std::thread::spawn(move || match replay::check_engine_update(&cache_c) {
                Ok(res) => send_resolve(&proxy, id, true, res),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "getAudioDuration" => {
            let source = args
                .get("source")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            let cache_c = cache_dir.clone();
            std::thread::spawn(move || match replay::get_audio_duration(&source, &cache_c) {
                Ok(res) => send_resolve(&proxy, id, true, res),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "clearMusicCache" => {
            let cache_c = cache_dir.clone();
            std::thread::spawn(move || match replay::clear_music_cache(&cache_c) {
                Ok(res) => send_resolve(&proxy, id, true, res),
                Err(err) => send_resolve(&proxy, id, false, Value::String(err)),
            });
        }
        "setClearMusicOnExit" => {
            let enabled = args.get("enabled").and_then(|b| b.as_bool()).unwrap_or(true);
            CLEAR_MUSIC_ON_EXIT.store(enabled, Ordering::Relaxed);
            send_resolve(&proxy, id, true, json!({ "enabled": enabled }));
        }
        "windowAction" => {
            let action = args
                .get("action")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .to_string();
            let _ = proxy.send_event(UserEvent::WindowAction(action));
            send_resolve(&proxy, id, true, Value::Null);
        }
        _ => {
            send_resolve(&proxy, id, false, Value::String(format!("Unknown IPC method: {method}")));
        }
    }
}

fn lookup_cached_tetrio_asset(cache_dir: &Path, slug: &str) -> Option<(PathBuf, String)> {
    let patterns: &[&str] = match slug {
        "hun" => &["/res/font/hun2.ttf", "/res/font/hun.ttf"],
        "queue" => &["/res/skins/board/generic/queue.png"],
        "grid" => &["/res/skins/board/generic/grid.png"],
        "board" => &["/res/skins/board/generic/board.png"],
        "mino" => &["/res/skins/minos/tetrio.2x.png", "/res/skins/minos/tetrio.png"],
        _ => return None,
    };
    let raw = std::fs::read_to_string(cache_dir.join("manifest.json")).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let entries = val.get("entries")?.as_object()?;
    for pat in patterns {
        for (k, ent) in entries {
            if !k.starts_with("GET ") {
                continue;
            }
            let pathname = k[4..].split('?').next().unwrap_or("");
            if pathname.ends_with(pat) {
                if let Some(hash) = ent.get("hash").and_then(|h| h.as_str()) {
                    let p = cache_dir.join("objects").join(hash);
                    if p.is_file() {
                        let mime = ent
                            .get("type")
                            .and_then(|t| t.as_str())
                            .unwrap_or(if slug == "hun" { "font/ttf" } else { "image/png" })
                            .to_string();
                        return Some((p, mime));
                    }
                }
            }
        }
    }
    None
}

fn serve_tetrio_asset(cache_dir: &Path, slug: &str) -> Response<Cow<'static, [u8]>> {
    if let Some((path, mime)) = lookup_cached_tetrio_asset(cache_dir, slug) {
        if let Ok(bytes) = std::fs::read(path) {
            return Response::builder()
                .status(200)
                .header("Content-Type", mime)
                .header("Cache-Control", "public, max-age=3600")
                .body(Cow::Owned(bytes))
                .unwrap();
        }
    }
    Response::builder()
        .status(404)
        .header("Content-Type", "text/plain")
        .body(Cow::Borrowed(&b"Not Found"[..]))
        .unwrap()
}

fn serve_asset(path: &str) -> Response<Cow<'static, [u8]>> {
    let clean = path.trim_start_matches('/');
    let (mime, body): (&str, &'static [u8]) = match clean {
        "" | "index.html" => ("text/html; charset=utf-8", INDEX_HTML),
        "styles.css" => ("text/css; charset=utf-8", STYLES_CSS),
        "app.js" => ("application/javascript; charset=utf-8", APP_JS),
        _ => ("text/plain", b"Not Found"),
    };
    let status = if mime == "text/plain" { 404 } else { 200 };
    Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .body(Cow::Borrowed(body))
        .unwrap()
}

// Window icon. Windows: the trdr.ico resource embedded by build.rs.
// Other platforms: raw 128x128 RGBA pixels of the logo (native-ui/trdr-icon.rgba).
#[cfg(windows)]
fn app_icon() -> Option<tao::window::Icon> {
    tao::window::Icon::from_resource(1, None).ok()
}

#[cfg(not(windows))]
fn app_icon() -> Option<tao::window::Icon> {
    const ICON_RGBA: &[u8] = include_bytes!("../trdr-icon.rgba");
    tao::window::Icon::from_rgba(ICON_RGBA.to_vec(), 128, 128).ok()
}

fn main() -> wry::Result<()> {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title("Trdr — TETR.IO Renderer")
        .with_window_icon(app_icon())
        .with_decorations(false)
        .with_inner_size(LogicalSize::new(920.0, 760.0))
        .with_min_inner_size(LogicalSize::new(760.0, 620.0))
        .build(&event_loop)
        .unwrap();

    let cache_dir = replay::get_cache_dir();
    let active_child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let cancel_flag = Arc::new(AtomicBool::new(false));

    let ipc_proxy = proxy.clone();
    let drop_proxy = proxy.clone();

    let proto_cache = cache_dir.clone();
    let builder = WebViewBuilder::new()
        .with_custom_protocol("app".into(), move |_webview_id, req| {
            let p = req.uri().path();
            if p == "/clip.mp4" {
                serve_clip(&req)
            } else if let Some(slug) = p.strip_prefix("/tetrio-asset/") {
                serve_tetrio_asset(&proto_cache, slug)
            } else {
                serve_asset(p)
            }
        })
        .with_url("app://localhost/index.html")
        .with_initialization_script(INIT_SCRIPT)
        .with_initialization_script(&format!(
            "window.__trdrVersion = {:?};",
            env!("CARGO_PKG_VERSION")
        ))
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::IpcRequest(req.body().clone()));
        })
        .with_drag_drop_handler(move |ev| {
            if let DragDropEvent::Drop { paths, .. } = ev {
                if !paths.is_empty() {
                    let _ = drop_proxy.send_event(UserEvent::FileDrop(
                        paths.iter().map(|p| p.to_string_lossy().to_string()).collect(),
                    ));
                }
            }
            false
        });

    #[cfg(target_os = "linux")]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window.default_vbox().expect("GTK default vbox");
        builder.build_gtk(vbox)?
    };
    #[cfg(not(target_os = "linux"))]
    let webview = builder.build(&window)?;

    let child_on_exit = active_child.clone();
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if let Ok(mut guard) = child_on_exit.lock() {
                    if let Some(child) = guard.as_mut() {
                        worker::kill_child_tree(child);
                    }
                }
                stop_clip_server();
                if CLEAR_MUSIC_ON_EXIT.load(Ordering::Relaxed) {
                    let _ = replay::clear_music_cache(&cache_dir);
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(ue) => match ue {
                UserEvent::IpcRequest(body) => {
                    handle_ipc_request(
                        &body,
                        proxy.clone(),
                        cache_dir.clone(),
                        active_child.clone(),
                        cancel_flag.clone(),
                    );
                }
                UserEvent::ResolveIpc { id, ok, payload } => {
                    let js = format!(
                        "window.__resolveIpc({id}, {}, {});",
                        if ok { "true" } else { "false" },
                        serde_json::to_string(&payload).unwrap_or_else(|_| "null".to_string())
                    );
                    let _ = webview.evaluate_script(&js);
                }
                UserEvent::Progress(data) => {
                    let js = format!(
                        "window.__emitProgress({});",
                        serde_json::to_string(&data).unwrap_or_else(|_| "{}".to_string())
                    );
                    let _ = webview.evaluate_script(&js);
                }
                UserEvent::FileDrop(paths) => {
                    let js = format!(
                        "window.__onNativeFileDrop({});",
                        serde_json::to_string(&paths).unwrap_or_else(|_| "null".to_string())
                    );
                    let _ = webview.evaluate_script(&js);
                }
                UserEvent::WindowAction(action) => match action.as_str() {
                    "drag" => {
                        let _ = window.drag_window();
                    }
                    "minimize" => {
                        window.set_minimized(true);
                    }
                    // render finished: flash the taskbar button until the user comes back to Trdr
                    "attention" => {
                        if !window.is_focused() {
                            window.request_user_attention(Some(UserAttentionType::Informational));
                        }
                    }
                    "maximize" => {
                        window.set_maximized(!window.is_maximized());
                    }
                    "close" => {
                        if let Ok(mut guard) = child_on_exit.lock() {
                            if let Some(child) = guard.as_mut() {
                                worker::kill_child_tree(child);
                            }
                        }
                                stop_clip_server();
                        if CLEAR_MUSIC_ON_EXIT.load(Ordering::Relaxed) {
                            let _ = replay::clear_music_cache(&cache_dir);
                        }
                        *control_flow = ControlFlow::Exit;
                    }
                    _ => {}
                },
            },
            _ => {}
        }
    });
}
