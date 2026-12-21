use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayInfo {
    pub path: String,
    pub filename: String,
    pub singleplayer: bool,
    pub mode: String,
    pub players: Vec<String>,
    pub round_count: usize,
    pub total_frames: u64,
    pub estimated_seconds: u64,
    pub round_frames: Vec<u64>,
    /// Season 1 rules: B2B chaining without surge (charging)
    pub season1: bool,
    /// Highest possible Win By (winner's wins - loser's wins), at least 1
    pub max_win_by: u32,
}

pub fn get_cache_dir() -> PathBuf {
    let base = dirs::config_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("trdr").join("tetrio-client")
}

pub fn is_client_ready(cache_dir: &Path) -> bool {
    let manifest_path = cache_dir.join("manifest.json");
    let Ok(raw) = fs::read_to_string(&manifest_path) else {
        return false;
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    let Some(game_key) = v.get("game").and_then(|g| g.as_str()) else {
        return false;
    };
    let Some(entries) = v.get("entries").and_then(|e| e.as_object()) else {
        return false;
    };
    if !entries.contains_key("GET https://tetr.io/") {
        return false;
    }
    let Some(hash) = entries
        .get(game_key)
        .and_then(|e| e.get("hash"))
        .and_then(|h| h.as_str())
    else {
        return false;
    };
    cache_dir.join("objects").join(hash).is_file()
}

pub fn inspect_replay(path: &Path) -> Result<ReplayInfo, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    let v: Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid replay JSON: {e}"))?;
    let obj = v.as_object().ok_or("Replay file is not a JSON object.")?;

    let raw_rounds = obj
        .get("replay")
        .and_then(|r| r.get("rounds"))
        .or_else(|| obj.get("rounds"))
        .and_then(|r| r.as_array());

    let singleplayer = raw_rounds.is_none();
    let mode = obj
        .get("gamemode")
        .and_then(|m| m.as_str())
        .or_else(|| {
            obj.get("game")
                .and_then(|g| g.get("gamemode"))
                .and_then(|m| m.as_str())
        })
        .unwrap_or(if singleplayer { "solo" } else { "versus" })
        .to_string();

    let mut players = Vec::new();
    let mut round_count = 1usize;
    let mut total_frames = 0u64;
    let mut estimated_seconds = 0u64;
    let mut round_frames: Vec<u64> = Vec::new();

    if singleplayer {
        let username = obj
            .get("user")
            .and_then(|u| u.get("username"))
            .and_then(|s| s.as_str())
            .or_else(|| {
                obj.get("users")
                    .and_then(|u| u.as_array())
                    .and_then(|a| a.first())
                    .and_then(|u| u.get("username"))
                    .and_then(|s| s.as_str())
            })
            .or_else(|| {
                obj.get("endcontext")
                    .and_then(|e| e.get("user"))
                    .and_then(|u| u.get("username"))
                    .and_then(|s| s.as_str())
            })
            .or_else(|| {
                obj.get("replay")
                    .and_then(|r| r.get("options"))
                    .and_then(|o| o.get("username"))
                    .and_then(|s| s.as_str())
            })
            .unwrap_or("Player");
        players.push(username.to_string());

        let replay_frames = obj
            .get("replay")
            .and_then(|r| r.get("frames"))
            .and_then(|f| f.as_u64())
            .unwrap_or(0);
        let events = obj
            .get("replay")
            .and_then(|r| r.get("events"))
            .or_else(|| obj.get("events"))
            .and_then(|e| e.as_array());
        let ev_max = events
            .map(|arr| {
                arr.iter()
                    .filter_map(|e| e.get("frame").and_then(|f| f.as_u64()))
                    .max()
                    .unwrap_or(0)
            })
            .unwrap_or(0);
        total_frames = replay_frames.max(ev_max);
        estimated_seconds = (total_frames + 59) / 60 + 6 + 5;
        round_frames.push(total_frames);
    } else if let Some(rounds) = raw_rounds {
        if rounds.is_empty() {
            return Err("Multiplayer replay contains no rounds.".to_string());
        }
        round_count = rounds.len();
        if let Some(lb) = obj
            .get("replay")
            .and_then(|r| r.get("leaderboard"))
            .or_else(|| obj.get("leaderboard"))
            .and_then(|l| l.as_array())
        {
            for p in lb {
                if let Some(name) = p
                    .get("username")
                    .and_then(|s| s.as_str())
                    .or_else(|| p.get("user").and_then(|u| u.get("username")).and_then(|s| s.as_str()))
                {
                    if !name.is_empty() {
                        players.push(name.to_string());
                    }
                }
            }
        }
        if players.is_empty() {
            if let Some(first_entries) = rounds[0].as_array() {
                for entry in first_entries {
                    let name = entry
                        .get("username")
                        .and_then(|s| s.as_str())
                        .or_else(|| entry.get("id").and_then(|s| s.as_str()))
                        .unwrap_or("Player");
                    players.push(name.to_string());
                }
            }
        }

        for r in rounds {
            let mut max_f = 0u64;
            let entries: Vec<&Value> = match r.as_array() {
                Some(a) => a.iter().collect(),
                None => vec![r],
            };
            for entry in entries {
                if let Some(events) = entry
                    .get("replay")
                    .and_then(|x| x.get("events"))
                    .or_else(|| entry.get("events"))
                    .and_then(|e| e.as_array())
                {
                    for ev in events {
                        if let Some(f) = ev.get("frame").and_then(|n| n.as_u64()) {
                            if f > max_f {
                                max_f = f;
                            }
                        }
                    }
                }
            }
            total_frames += max_f;
            round_frames.push(max_f);
            estimated_seconds += (max_f + 59) / 60 + 10;
        }
        estimated_seconds += 5;
    }

    let filename = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("replay")
        .to_string();

    Ok(ReplayInfo {
        path: path.to_string_lossy().to_string(),
        filename,
        singleplayer,
        mode,
        players,
        round_count,
        total_frames,
        estimated_seconds,
        round_frames,
        season1: !singleplayer && is_season1(&v),
        max_win_by: if singleplayer { 1 } else { max_win_by(&v) },
    })
}

fn max_win_by(v: &Value) -> u32 {
    let lb = v
        .get("replay")
        .and_then(|r| r.get("leaderboard"))
        .or_else(|| v.get("leaderboard"))
        .and_then(|l| l.as_array());
    let mut wins: Vec<u64> = lb
        .map(|a| a.iter().map(|p| p.get("wins").and_then(|w| w.as_u64()).unwrap_or(0)).collect())
        .unwrap_or_default();
    if wins.len() < 2 {
        return 1;
    }
    wins.sort_unstable_by(|a, b| b.cmp(a));
    (wins[0].saturating_sub(wins[1]) as u32).max(1)
}

/// First game options object in the replay (has b2bchaining) -> chaining on, charging off
fn is_season1(v: &Value) -> bool {
    fn find(v: &Value) -> Option<&serde_json::Map<String, Value>> {
        match v {
            Value::Object(m) => {
                if m.contains_key("b2bchaining") {
                    return Some(m);
                }
                m.values().find_map(find)
            }
            Value::Array(a) => a.iter().find_map(find),
            _ => None,
        }
    }
    find(v).map_or(false, |o| {
        o.get("b2bchaining").and_then(|x| x.as_bool()) == Some(true)
            && o.get("b2bcharging").and_then(|x| x.as_bool()) != Some(true)
    })
}

pub fn extract_replay_id(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let candidate = if let Some(idx) = s.to_ascii_lowercase().rfind("r:") {
        &s[idx + 2..]
    } else if let Some(idx) = s.to_ascii_lowercase().rfind("/replay/") {
        &s[idx + 8..]
    } else if let Some(idx) = s.to_ascii_lowercase().rfind("/r/") {
        &s[idx + 3..]
    } else {
        s
    };
    let clean: String = candidate
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if (6..=32).contains(&clean.len()) {
        Some(clean)
    } else {
        None
    }
}

pub fn fetch_replay_by_id(raw: &str, cache_dir: &Path) -> Result<(String, PathBuf, PathBuf), String> {
    let id = extract_replay_id(raw)
        .ok_or("Invalid Replay ID. Example: 6e4710799417 or https://tetr.io/#r:6e4710799417")?;
    let url = format!("https://inoue.szy.lol/api/replay/{id}");
    // The replay server can be slow to send big replays: a longer time limit, no 10 MB cap on the
    // body, and up to 3 tries when the connection drops or times out (not on 404 / server errors).
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build();
    let mut last_err = String::new();
    let mut text: Option<String> = None;
    for attempt in 0..3 {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(1500));
        }
        let resp: ureq::Response = match agent.get(&url).set("User-Agent", "Trdr/0.7.0").call() {
            Ok(r) => r,
            Err(ureq::Error::Status(404, _)) => return Err(format!("Replay {id} not found.")),
            Err(ureq::Error::Status(code, _)) => return Err(format!("Replay server error (HTTP {code}).")),
            Err(other) => {
                last_err = format!("Couldn't reach the replay server: {}", other.kind());
                continue;
            }
        };
        let mut body = String::new();
        match std::io::Read::read_to_string(&mut resp.into_reader(), &mut body) {
            Ok(_) => {
                text = Some(body);
                break;
            }
            Err(e) => last_err = format!("Failed to read response: {e}"),
        }
    }
    let text = text.ok_or(last_err)?;
    let parsed: Value = serde_json::from_str(&text)
        .map_err(|_| "Downloaded replay is not valid JSON.".to_string())?;
    if parsed.get("success").and_then(|s| s.as_bool()) == Some(false) {
        let msg = parsed
            .get("error")
            .and_then(|e| e.as_str())
            .unwrap_or("Replay not found.");
        return Err(msg.to_string());
    }

    let is_multi = parsed
        .get("replay")
        .and_then(|r| r.get("rounds"))
        .or_else(|| parsed.get("rounds"))
        .and_then(|r| r.as_array())
        .is_some();
    let ext = if is_multi { "ttrm" } else { "ttr" };
    let replays_dir = cache_dir.join("replays");
    let _ = fs::remove_dir_all(&replays_dir);
    fs::create_dir_all(&replays_dir).map_err(|e| e.to_string())?;
    let saved_path = replays_dir.join(format!("{id}.{ext}"));
    fs::write(&saved_path, text).map_err(|e| e.to_string())?;

    let downloads = dirs::download_dir().unwrap_or_else(|| PathBuf::from("."));
    let suggested = downloads.join(format!("{id}.mp4"));
    Ok((id, saved_path, suggested))
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerReplayEntry {
    pub replay_id: String,
    pub ts: String,
    pub title: String,
    pub subtitle: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<Value>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSearchResult {
    pub id: String,
    pub username: String,
    pub country: Option<String>,
    pub avatar_revision: Option<u64>,
    pub tr: Option<f64>,
    pub rank: Option<String>,
    pub standing: Option<i64>,
    pub league: Vec<PlayerReplayEntry>,
    pub zenith: Vec<PlayerReplayEntry>,
    pub lines40: Vec<PlayerReplayEntry>,
    pub blitz: Vec<PlayerReplayEntry>,
}

fn format_ms(ms: f64) -> String {
    let total_sec = (ms / 1000.0).max(0.0);
    let mins = (total_sec / 60.0).floor() as u64;
    let secs = total_sec - (mins as f64) * 60.0;
    format!("{mins}:{secs:06.3}")
}

fn fetch_mode_recent(user_id: &str, mode: &str, target_user: &str) -> Vec<PlayerReplayEntry> {
    let url = format!("https://ch.tetr.io/api/users/{user_id}/records/{mode}/recent");
    let Ok(resp) = ureq::get(&url)
        .set("User-Agent", "Trdr/0.4.3")
        .timeout(Duration::from_secs(12))
        .call()
    else {
        return Vec::new();
    };
    let Ok(text) = resp.into_string() else {
        return Vec::new();
    };
    let Ok(parsed) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    let Some(entries) = parsed
        .get("data")
        .and_then(|d| d.get("entries"))
        .and_then(|e| e.as_array())
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for e in entries {
        let Some(rid) = e.get("replayid").and_then(|s| s.as_str()) else {
            continue;
        };
        if rid.is_empty() {
            continue;
        }
        let ts = e
            .get("ts")
            .and_then(|s| s.as_str())
            .unwrap_or("")
            .to_string();

        let (title, subtitle) = match mode {
            "league" => {
                let lb = e
                    .get("results")
                    .and_then(|r| r.get("leaderboard"))
                    .and_then(|l| l.as_array());
                if let Some(arr) = lb {
                    if arr.len() >= 2 {
                        let p1 = arr[0].get("username").and_then(|s| s.as_str()).unwrap_or("?").to_uppercase();
                        let w1 = arr[0].get("wins").and_then(|n| n.as_u64()).unwrap_or(0);
                        let p2 = arr[1].get("username").and_then(|s| s.as_str()).unwrap_or("?").to_uppercase();
                        let w2 = arr[1].get("wins").and_then(|n| n.as_u64()).unwrap_or(0);
                        let won = p1.eq_ignore_ascii_case(target_user);
                        (
                            format!("{p1}  {w1} - {w2}  {p2}"),
                            if won { "Victory".to_string() } else { "Defeat".to_string() },
                        )
                    } else {
                        ("Tetra League Match".to_string(), rid.to_string())
                    }
                } else {
                    ("Tetra League Match".to_string(), rid.to_string())
                }
            }
            "zenith" => {
                let alt = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("zenith"))
                    .and_then(|z| z.get("altitude"))
                    .and_then(|n| n.as_f64())
                    .unwrap_or(0.0);
                let ft = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("finaltime"))
                    .and_then(|n| n.as_f64())
                    .unwrap_or(0.0);
                (
                    format!("{alt:.1} m"),
                    format!("Time {}", format_ms(ft)),
                )
            }
            "40l" => {
                let ft = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("finaltime"))
                    .and_then(|n| n.as_f64())
                    .unwrap_or(0.0);
                let pieces = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("piecesplaced"))
                    .and_then(|n| n.as_u64())
                    .unwrap_or(0);
                (
                    format_ms(ft),
                    format!("{pieces} pieces"),
                )
            }
            "blitz" => {
                let score = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("score"))
                    .and_then(|n| n.as_u64())
                    .unwrap_or(0);
                let lines = e
                    .get("results")
                    .and_then(|r| r.get("stats"))
                    .and_then(|s| s.get("lines"))
                    .and_then(|n| n.as_u64())
                    .unwrap_or(0);
                (
                    format!("{score} pts"),
                    format!("{lines} lines"),
                )
            }
            _ => (rid.to_string(), mode.to_string()),
        };

        let detail = if mode == "league" {
            Some(serde_json::json!({
                "rounds": e.get("results").and_then(|r| r.get("rounds")),
                "leaderboard": e.get("results").and_then(|r| r.get("leaderboard")),
                "league": e.get("extras").and_then(|x| x.get("league")),
            }))
        } else {
            None
        };

        out.push(PlayerReplayEntry {
            replay_id: rid.to_string(),
            ts,
            title,
            subtitle,
            detail,
        });
    }
    out
}

pub fn search_player_replays(raw_username: &str) -> Result<PlayerSearchResult, String> {
    let uname = raw_username.trim().to_ascii_lowercase();
    if uname.len() < 2 || uname.len() > 32 || !uname.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("Invalid username.".to_string());
    }
    let url = format!("https://ch.tetr.io/api/users/{uname}");
    let resp = ureq::get(&url)
        .set("User-Agent", "Trdr/0.4.3")
        .timeout(Duration::from_secs(12))
        .call()
        .map_err(|_| format!("Player \"{uname}\" not found."))?;
    let text = resp
        .into_string()
        .map_err(|e| format!("Failed to read player data: {e}"))?;
    let parsed: Value = serde_json::from_str(&text)
        .map_err(|_| "Invalid response from ch.tetr.io.".to_string())?;
    if parsed.get("success").and_then(|s| s.as_bool()) != Some(true) {
        return Err(format!("Player \"{uname}\" not found."));
    }
    let data = parsed
        .get("data")
        .ok_or_else(|| format!("Player \"{uname}\" not found."))?;
    let user_id = data
        .get("_id")
        .and_then(|s| s.as_str())
        .ok_or("Missing player ID.")?
        .to_string();
    let username = data
        .get("username")
        .and_then(|s| s.as_str())
        .unwrap_or(&uname)
        .to_string();
    let country = data
        .get("country")
        .and_then(|s| s.as_str())
        .map(|s| s.to_string());
    let avatar_revision = data
        .get("avatar_revision")
        .and_then(|n| n.as_u64())
        .filter(|v| *v > 0);
    let tr = data
        .get("league")
        .and_then(|l| l.get("tr"))
        .and_then(|n| n.as_f64())
        .filter(|v| *v > 0.0);
    let rank = data
        .get("league")
        .and_then(|l| l.get("rank"))
        .and_then(|s| s.as_str())
        .filter(|r| *r != "z" && !r.is_empty())
        .map(|s| s.to_uppercase());

    // Fetch league summary (TR, rank, global standing) and all 4 modes concurrently
    let uid_lg = user_id.clone();
    let t_summary = std::thread::spawn(move || -> (Option<f64>, Option<String>, Option<i64>) {
        let url = format!("https://ch.tetr.io/api/users/{uid_lg}/summaries/league");
        let Ok(resp) = ureq::get(&url)
            .set("User-Agent", "Trdr/0.4.3")
            .timeout(Duration::from_secs(12))
            .call()
        else {
            return (None, None, None);
        };
        let Ok(text) = resp.into_string() else {
            return (None, None, None);
        };
        let Ok(v) = serde_json::from_str::<Value>(&text) else {
            return (None, None, None);
        };
        let Some(d) = v.get("data") else {
            return (None, None, None);
        };
        let tr = d.get("tr").and_then(|n| n.as_f64()).filter(|x| *x > 0.0);
        let rank = d
            .get("rank")
            .and_then(|s| s.as_str())
            .filter(|r| *r != "z" && !r.is_empty())
            .map(|s| s.to_ascii_lowercase());
        let standing = d
            .get("standing")
            .and_then(|n| n.as_i64())
            .filter(|s| *s > 0);
        (tr, rank, standing)
    });

    let uid1 = user_id.clone();
    let un1 = username.clone();
    let t_league = std::thread::spawn(move || fetch_mode_recent(&uid1, "league", &un1));
    let uid2 = user_id.clone();
    let un2 = username.clone();
    let t_zenith = std::thread::spawn(move || fetch_mode_recent(&uid2, "zenith", &un2));
    let uid3 = user_id.clone();
    let un3 = username.clone();
    let t_40l = std::thread::spawn(move || fetch_mode_recent(&uid3, "40l", &un3));
    let uid4 = user_id.clone();
    let un4 = username.clone();
    let t_blitz = std::thread::spawn(move || fetch_mode_recent(&uid4, "blitz", &un4));

    let (sum_tr, sum_rank, sum_standing) = t_summary.join().unwrap_or((None, None, None));

    Ok(PlayerSearchResult {
        id: user_id,
        username,
        country,
        avatar_revision,
        tr: sum_tr.or(tr),
        rank: sum_rank.or_else(|| rank.map(|r| r.to_ascii_lowercase())),
        standing: sum_standing,
        league: t_league.join().unwrap_or_default(),
        zenith: t_zenith.join().unwrap_or_default(),
        lines40: t_40l.join().unwrap_or_default(),
        blitz: t_blitz.join().unwrap_or_default(),
    })
}

pub fn get_player_mini(user_id: &str) -> Result<Value, String> {
    let uid = user_id.trim();
    if uid.is_empty() {
        return Err("Missing user ID.".to_string());
    }
    let url = format!("https://ch.tetr.io/api/users/{uid}");
    let resp = ureq::get(&url)
        .set("User-Agent", "Trdr/0.4.3")
        .timeout(Duration::from_secs(10))
        .call()
        .map_err(|e| format!("Failed to fetch user: {e}"))?;
    let text = resp.into_string().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let d = v.get("data").ok_or("User not found.")?;
    Ok(serde_json::json!({
        "id": d.get("_id").and_then(|s| s.as_str()).unwrap_or(uid),
        "username": d.get("username").and_then(|s| s.as_str()).unwrap_or(""),
        "country": d.get("country").and_then(|s| s.as_str()),
        "avatarRevision": d.get("avatar_revision").and_then(|n| n.as_u64()).filter(|x| *x > 0),
    }))
}

fn extract_hv(text: &str) -> Option<String> {
    let idx = text.find("?hv=").or_else(|| text.find("&hv="))?;
    let rest = &text[idx + 4..];
    let end = rest
        .find(|c: char| c == '"' || c == '\'' || c == '&' || c == '<' || c == '>' || c.is_whitespace())
        .unwrap_or(rest.len());
    let hv = rest[..end].trim();
    if hv.is_empty() { None } else { Some(hv.to_string()) }
}

pub fn get_cached_engine_version(cache_dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(cache_dir.join("manifest.json")).ok()?;
    let v: Value = serde_json::from_str(&raw).ok()?;
    let game = v.get("game").and_then(|g| g.as_str())?;
    extract_hv(game)
}

pub fn check_engine_update(cache_dir: &Path) -> Result<Value, String> {
    let ready = is_client_ready(cache_dir);
    let current = get_cached_engine_version(cache_dir);
    let resp = ureq::get("https://tetr.io/")
        .set("User-Agent", &format!("Trdr/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(10))
        .call()
        .map_err(|e| format!("Failed to reach tetr.io: {e}"))?;
    let html = resp.into_string().map_err(|e| format!("Failed to read tetr.io response: {e}"))?;
    let latest = extract_hv(&html)
        .ok_or_else(|| "Could not determine live TETR.IO engine version.".to_string())?;
    let has_update = !ready || current.as_deref() != Some(latest.as_str());
    Ok(serde_json::json!({
        "ready": ready,
        "currentVersion": current,
        "latestVersion": latest,
        "hasUpdate": has_update,
    }))
}

