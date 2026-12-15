use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Clone, Debug)]
pub enum WorkerEvent {
    Progress(Value),
    SetupDone,
    Done(Value),
    Error(String),
    Stopped,
}

#[derive(Clone, Debug, Serialize)]
pub struct RenderJob {
    pub replay_path: String,
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub rounds_spec: String,
    pub appearance_path: String,
    pub graphics_preset: String,
    pub encoder: String,
    pub bg_opacity: u32,
    pub board_opacity: u32,
    pub bgm_volume: f32,
    pub sfx_volume: f32,
    pub engine_settings: Value,
    pub countdown: bool,
    pub first_round_countdown: bool,
    pub show_profile: bool,
    pub show_scoreboard: bool,
    pub show_winner_screen: bool,
    pub show_result_screen: bool,
    pub show_header: bool,
    pub split_rounds: bool,
    pub clip: String,
}

/// Locate how to invoke the Electron CLI renderer:
/// 1) Packaged sibling binary (`tetrio-replay-renderer` / `tetrio-replay-renderer.exe` or `renderer/tetrio-replay-renderer...`)
/// 2) Dev repo (`electron43` / `electron` with `package.json` root)
pub fn find_cli_command() -> Result<(String, Vec<String>, Option<PathBuf>), String> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));

    if let Some(dir) = &exe_dir {
        #[cfg(target_os = "windows")]
        let candidates = [
            dir.join("renderer").join("trdr-engine.exe"),
            dir.join("renderer").join("tetrio-replay-renderer.exe"),
            dir.join("tetrio-replay-renderer-engine.exe"),
            dir.join("tetrio-replay-renderer.exe"),
        ];
        #[cfg(not(target_os = "windows"))]
        let candidates = [
            dir.join("renderer").join("trdr-engine"),
            dir.join("renderer").join("tetrio-replay-renderer"),
            dir.join("tetrio-replay-renderer-engine"),
        ];
        for cand in candidates {
            if cand.is_file() {
                return Ok((
                    cand.to_string_lossy().to_string(),
                    vec!["--cli".to_string()],
                    Some(dir.clone()),
                ));
            }
        }
    }

    let mut search_roots = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        search_roots.push(cwd);
    }
    if let Some(dir) = &exe_dir {
        search_roots.push(dir.clone());
    }

    for start in search_roots {
        let mut cur = Some(start.as_path());
        while let Some(p) = cur {
            if p.join("package.json").is_file() && p.join("src").join("main.js").is_file() {
                let electron_bin = if which_exists("electron43") {
                    "electron43"
                } else if which_exists("electron") {
                    "electron"
                } else {
                    "npx"
                };
                let args = if electron_bin == "npx" {
                    vec!["electron".to_string(), ".".to_string(), "--cli".to_string()]
                } else {
                    vec![".".to_string(), "--cli".to_string()]
                };
                return Ok((electron_bin.to_string(), args, Some(p.to_path_buf())));
            }
            cur = p.parent();
        }
    }

    Err("Could not locate TETR.IO renderer engine (electron43 or packaged engine binary).".to_string())
}

fn which_exists(bin: &str) -> bool {
    Command::new("which")
        .arg(bin)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn spawn_setup<F>(
    replay_path: Option<String>,
    active_child: Arc<Mutex<Option<Child>>>,
    cancel_flag: Arc<AtomicBool>,
    emit: F,
) where
    F: Fn(WorkerEvent) + Send + 'static,
{
    std::thread::spawn(move || {
        cancel_flag.store(false, Ordering::SeqCst);
        let (bin, mut args, cwd) = match find_cli_command() {
            Ok(v) => v,
            Err(e) => {
                emit(WorkerEvent::Error(e));
                return;
            }
        };
        args.push("--setup".to_string());
        args.push("--json".to_string());
        if let Some(rp) = replay_path {
            if !rp.is_empty() {
                args.push(rp);
            }
        }
        run_cli_process(bin, args, cwd, active_child, cancel_flag, emit);
    });
}

pub fn spawn_render<F>(
    job: RenderJob,
    active_child: Arc<Mutex<Option<Child>>>,
    cancel_flag: Arc<AtomicBool>,
    emit: F,
) where
    F: Fn(WorkerEvent) + Send + 'static,
{
    std::thread::spawn(move || {
        cancel_flag.store(false, Ordering::SeqCst);
        let (bin, mut args, cwd) = match find_cli_command() {
            Ok(v) => v,
            Err(e) => {
                emit(WorkerEvent::Error(e));
                return;
            }
        };

        args.extend(render_args(job));

        run_cli_process(bin, args, cwd, active_child, cancel_flag, emit);
    });
}

/// Engine-tab preview: long-running engine process that renders clips on request.
/// Returns the child and a connected control socket; every JSON event it prints goes to `on_event`.
pub fn spawn_clip_server<F>(on_event: F) -> Result<(Child, TcpStream), String>
where
    F: Fn(Value) + Send + 'static,
{
    let (bin, mut args, cwd) = find_cli_command()?;
    args.push("--clip-server".to_string());
    let mut cmd = Command::new(&bin);
    cmd.args(&args)
        .env_remove("ELECTRON_RUN_AS_NODE")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch preview engine: {e}"))?;
    let stdout = child.stdout.take();
    if let Some(err_stream) = child.stderr.take() {
        // keep stderr drained so the engine never blocks on it
        std::thread::spawn(move || {
            let reader = BufReader::new(err_stream);
            for _ in reader.lines().map_while(Result::ok) {}
        });
    }
    let (port_tx, port_rx) = std::sync::mpsc::channel::<u16>();
    if let Some(out_stream) = stdout {
        std::thread::spawn(move || {
            let reader = BufReader::new(out_stream);
            for line in reader.lines().map_while(Result::ok) {
                let Some(json_str) = line.strip_prefix("@@JSON@@") else {
                    continue;
                };
                let Ok(v) = serde_json::from_str::<Value>(json_str) else {
                    continue;
                };
                if v.get("type").and_then(|t| t.as_str()) == Some("control-port") {
                    if let Some(port) = v.get("port").and_then(|p| p.as_u64()) {
                        let _ = port_tx.send(port as u16);
                    }
                    continue;
                }
                on_event(v);
            }
            on_event(serde_json::json!({ "type": "server-exit" }));
        });
    }
    let port = match port_rx.recv_timeout(std::time::Duration::from_secs(60)) {
        Ok(p) => p,
        Err(_) => {
            kill_child_tree(&mut child);
            return Err("Preview engine did not start.".to_string());
        }
    };
    let sock = match TcpStream::connect(("127.0.0.1", port)) {
        Ok(s) => s,
        Err(e) => {
            kill_child_tree(&mut child);
            return Err(format!("Could not connect to preview engine: {e}"));
        }
    };
    let _ = sock.set_nodelay(true);
    Ok((child, sock))
}

fn render_args(job: RenderJob) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    args.push(job.replay_path);
    args.push(job.output_path);
    args.push("--json".to_string());
    args.push("--width".to_string());
    args.push(job.width.to_string());
    args.push("--height".to_string());
    args.push(job.height.to_string());
    args.push("--fps".to_string());
    args.push(job.fps.to_string());
    if !job.clip.is_empty() {
        args.push("--clip".to_string());
        args.push(job.clip);
    }
    if !job.rounds_spec.is_empty() {
        args.push("--rounds".to_string());
        args.push(job.rounds_spec);
    }
    if !job.appearance_path.is_empty() {
        args.push("--appearance".to_string());
        args.push(job.appearance_path);
    }
    args.push("--graphics".to_string());
    args.push(job.graphics_preset);
    args.push("--encoder".to_string());
    args.push(job.encoder);
    args.push("--bg-opacity".to_string());
    args.push(job.bg_opacity.to_string());
    args.push("--board-opacity".to_string());
    args.push(job.board_opacity.to_string());
    args.push("--bgm-volume".to_string());
    args.push(format!("{:.2}", job.bgm_volume));
    args.push("--sfx-volume".to_string());
    args.push(format!("{:.2}", job.sfx_volume));
    args.push("--engine-settings".to_string());
    args.push(job.engine_settings.to_string());
    args.push(if job.countdown { "--countdown" } else { "--no-countdown" }.to_string());
    args.push(if job.first_round_countdown { "--first-countdown" } else { "--no-first-countdown" }.to_string());
    args.push(if job.show_profile { "--profile" } else { "--no-profile" }.to_string());
    args.push(if job.show_scoreboard { "--scoreboard" } else { "--no-scoreboard" }.to_string());
    args.push(if job.show_winner_screen { "--winner-screen" } else { "--no-winner-screen" }.to_string());
    args.push(if job.show_result_screen { "--result-screen" } else { "--no-result-screen" }.to_string());
    if job.show_header {
        args.push("--header".to_string());
    }
    if job.split_rounds {
        args.push("--split-rounds".to_string());
    }
    args
}

// Windows: preview commands go over the engine's TCP control port
static PREVIEW_CTRL: Mutex<Option<TcpStream>> = Mutex::new(None);

fn send_preview_ctrl_line(line: &str) -> bool {
    if let Ok(mut guard) = PREVIEW_CTRL.lock() {
        if let Some(sock) = guard.as_mut() {
            if writeln!(sock, "{line}").is_ok() && sock.flush().is_ok() {
                return true;
            }
            *guard = None;
        }
    }
    false
}

pub fn stop_preview(
    preview_child: &Arc<Mutex<Option<Child>>>,
    preview_stdin: &Arc<Mutex<Option<ChildStdin>>>,
) {
    let _ = send_preview_ctrl_line("{\"cmd\":\"stop\"}");
    if let Ok(mut ctrl) = PREVIEW_CTRL.lock() {
        *ctrl = None;
    }
    if let Ok(mut sin_guard) = preview_stdin.lock() {
        if let Some(mut sin) = sin_guard.take() {
            let _ = writeln!(sin, "{{\"cmd\":\"stop\"}}");
            let _ = sin.flush();
        }
    }
    if let Ok(mut guard) = preview_child.lock() {
        if let Some(mut child) = guard.take() {
            kill_child_tree(&mut child);
            let _ = child.wait();
        }
    }
}

pub fn send_preview_command(preview_stdin: &Arc<Mutex<Option<ChildStdin>>>, cmd: &Value) -> bool {
    if let Ok(line) = serde_json::to_string(cmd) {
        if send_preview_ctrl_line(&line) {
            return true;
        }
    }
    if let Ok(mut guard) = preview_stdin.lock() {
        if let Some(sin) = guard.as_mut() {
            if let Ok(line) = serde_json::to_string(cmd) {
                if writeln!(sin, "{line}").is_ok() && sin.flush().is_ok() {
                    return true;
                }
            }
        }
    }
    false
}

pub fn spawn_preview<F>(
    job: RenderJob,
    preview_child: Arc<Mutex<Option<Child>>>,
    preview_stdin: Arc<Mutex<Option<ChildStdin>>>,
    emit: F,
) where
    F: Fn(WorkerEvent) + Send + 'static,
{
    std::thread::spawn(move || {
        stop_preview(&preview_child, &preview_stdin);

        let (bin, mut args, cwd) = match find_cli_command() {
            Ok(v) => v,
            Err(e) => {
                emit(WorkerEvent::Error(e));
                return;
            }
        };

        args.push(job.replay_path);
        args.push("--preview".to_string());
        args.push("--json".to_string());
        args.push("--width".to_string());
        args.push(job.width.to_string());
        args.push("--height".to_string());
        args.push(job.height.to_string());
        if !job.rounds_spec.is_empty() {
            args.push("--rounds".to_string());
            args.push(job.rounds_spec);
        }
        if !job.appearance_path.is_empty() {
            args.push("--appearance".to_string());
            args.push(job.appearance_path);
        }
        args.push("--graphics".to_string());
        args.push(job.graphics_preset);
        args.push("--bg-opacity".to_string());
        args.push(job.bg_opacity.to_string());
        args.push("--board-opacity".to_string());
        args.push(job.board_opacity.to_string());
        args.push("--engine-settings".to_string());
        args.push(job.engine_settings.to_string());
        args.push(if job.countdown { "--countdown" } else { "--no-countdown" }.to_string());
        args.push(if job.first_round_countdown { "--first-countdown" } else { "--no-first-countdown" }.to_string());
        args.push(if job.show_profile { "--profile" } else { "--no-profile" }.to_string());
        args.push(if job.show_scoreboard { "--scoreboard" } else { "--no-scoreboard" }.to_string());
        args.push(if job.show_winner_screen { "--winner-screen" } else { "--no-winner-screen" }.to_string());
        args.push(if job.show_result_screen { "--result-screen" } else { "--no-result-screen" }.to_string());
        if job.show_header {
            args.push("--header".to_string());
        }

        let mut cmd = Command::new(&bin);
        cmd.args(&args)
            .env_remove("ELECTRON_RUN_AS_NODE")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(dir) = cwd {
            cmd.current_dir(dir);
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                emit(WorkerEvent::Error(format!("Failed to launch preview engine: {e}")));
                return;
            }
        };

        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        if let Ok(mut sin_guard) = preview_stdin.lock() {
            *sin_guard = stdin;
        }
        if let Ok(mut guard) = preview_child.lock() {
            *guard = Some(child);
        }

        let stderr_buf = Arc::new(Mutex::new(String::new()));
        let stderr_buf_clone = stderr_buf.clone();
        if let Some(err_stream) = stderr {
            std::thread::spawn(move || {
                let reader = BufReader::new(err_stream);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut b) = stderr_buf_clone.lock() {
                        if b.len() < 4096 {
                            b.push_str(&line);
                            b.push('\n');
                        }
                    }
                }
            });
        }

        if let Some(out_stream) = stdout {
            let reader = BufReader::new(out_stream);
            for line in reader.lines().map_while(Result::ok) {
                if let Some(json_str) = line.strip_prefix("@@JSON@@") {
                    if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                        let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
                        if kind == "control-port" {
                            if let Some(port) = v.get("port").and_then(|p| p.as_u64()) {
                                if let Ok(sock) = TcpStream::connect(("127.0.0.1", port as u16)) {
                                    let _ = sock.set_nodelay(true);
                                    if let Ok(mut ctrl) = PREVIEW_CTRL.lock() {
                                        *ctrl = Some(sock);
                                    }
                                }
                            }
                            continue;
                        }
                        if kind == "error" {
                            let msg = v
                                .get("message")
                                .and_then(|s| s.as_str())
                                .unwrap_or("Preview error")
                                .to_string();
                            emit(WorkerEvent::Error(msg));
                        } else {
                            emit(WorkerEvent::Progress(v));
                        }
                    }
                }
            }
        }

        if let Ok(mut sin_guard) = preview_stdin.lock() {
            *sin_guard = None;
        }
        if let Ok(mut guard) = preview_child.lock() {
            if let Some(mut c) = guard.take() {
                let _ = c.wait();
            }
        }
        emit(WorkerEvent::Stopped);
    });
}

fn run_cli_process<F>(
    bin: String,
    args: Vec<String>,
    cwd: Option<PathBuf>,
    active_child: Arc<Mutex<Option<Child>>>,
    cancel_flag: Arc<AtomicBool>,
    emit: F,
) where
    F: Fn(WorkerEvent) + Send + 'static,
{
    let mut cmd = Command::new(&bin);
    cmd.args(&args)
        .env_remove("ELECTRON_RUN_AS_NODE")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            emit(WorkerEvent::Error(format!("Failed to launch renderer: {e}")));
            return;
        }
    };

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    if let Ok(mut guard) = active_child.lock() {
        *guard = Some(child);
        // stopped while launching
        if cancel_flag.load(Ordering::SeqCst) {
            if let Some(c) = guard.as_mut() {
                kill_child_tree(c);
            }
        }
    }

    let stderr_buf = Arc::new(Mutex::new(String::new()));
    let stderr_buf_clone = stderr_buf.clone();
    if let Some(err_stream) = stderr {
        std::thread::spawn(move || {
            let reader = BufReader::new(err_stream);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut b) = stderr_buf_clone.lock() {
                    if b.len() < 4096 {
                        b.push_str(&line);
                        b.push('\n');
                    }
                }
            }
        });
    }

    let mut saw_terminal_event = false;
    if let Some(out_stream) = stdout {
        let reader = BufReader::new(out_stream);
        for line in reader.lines().map_while(Result::ok) {
            if let Some(json_str) = line.strip_prefix("@@JSON@@") {
                if let Ok(v) = serde_json::from_str::<Value>(json_str) {
                    let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
                    match kind {
                        "progress" => emit(WorkerEvent::Progress(v)),
                        "setup-done" => {
                            saw_terminal_event = true;
                            emit(WorkerEvent::SetupDone);
                        }
                        "done" => {
                            saw_terminal_event = true;
                            emit(WorkerEvent::Done(v));
                        }
                        "error" => {
                            saw_terminal_event = true;
                            let msg = v
                                .get("message")
                                .and_then(|s| s.as_str())
                                .unwrap_or("Unknown error")
                                .to_string();
                            emit(WorkerEvent::Error(msg));
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    let exit_status = if let Ok(mut guard) = active_child.lock() {
        guard.take().and_then(|mut c| c.wait().ok())
    } else {
        None
    };

    if cancel_flag.load(Ordering::SeqCst) {
        emit(WorkerEvent::Stopped);
    } else if !saw_terminal_event {
        let ok = exit_status.map(|s| s.success()).unwrap_or(false);
        if !ok {
            let err_tail = stderr_buf
                .lock()
                .map(|b| b.trim().to_string())
                .unwrap_or_default();
            let msg = if err_tail.is_empty() {
                "Renderer process exited unexpectedly.".to_string()
            } else {
                err_tail
            };
            emit(WorkerEvent::Error(msg));
        } else {
            emit(WorkerEvent::Error(
                "Renderer process exited without reporting completion.".to_string(),
            ));
        }
    }
}

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn kill_child_tree(child: &mut Child) {
    let pid = child.id();
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("pkill")
            .args(["-KILL", "-P", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
}

pub fn open_folder_containing(path: &Path) {
    let target = path.parent().unwrap_or(path);
    #[cfg(target_os = "linux")]
    let _ = Command::new("xdg-open").arg(target).spawn();
    #[cfg(target_os = "windows")]
    {
        let mut win_path = path.to_string_lossy().replace('/', "\\");
        if let Some(stripped) = win_path.strip_prefix("\\\\?\\") {
            win_path = stripped.to_string();
        }
        if path.exists() {
            let _ = Command::new("explorer")
                .arg("/select,")
                .arg(&win_path)
                .spawn();
        } else {
            let mut win_dir = target.to_string_lossy().replace('/', "\\");
            if let Some(stripped) = win_dir.strip_prefix("\\\\?\\") {
                win_dir = stripped.to_string();
            }
            let _ = Command::new("explorer").arg(&win_dir).spawn();
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = target;
        let _ = Command::new("open").arg("-R").arg(path).spawn();
    }
}
