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
}

pub fn get_cache_dir() -> PathBuf {
    let base = dirs::config_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("tetrio-replay-renderer").join("tetrio-client")
}

pub fn is_client_ready(cache_dir: &Path) -> bool {
    cache_dir.join("manifest.json").is_file() && cache_dir.join("js").join("tetrio.js").is_file()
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
    let resp = ureq::get(&url)
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| format!("Failed to download replay: {e}"))?;
    let text = resp
        .into_string()
        .map_err(|e| format!("Failed to read response: {e}"))?;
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

