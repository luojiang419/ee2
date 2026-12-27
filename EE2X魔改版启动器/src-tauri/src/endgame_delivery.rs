//! 同一租约中的赛后快照共享上报流，每份落盘快照占用独立序号。
use anyhow::Result;
use serde_json::{json, Value};
use std::{fs, path::Path};

pub(super) fn next_sequence(directory: &Path) -> Result<u64> {
    let mut last = 0;
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if !name.starts_with("probe-") || !name.ends_with(".json") {
            continue;
        }
        let archive: Value = serde_json::from_slice(&fs::read(entry.path())?)?;
        last = last.max(archive["sequence"].as_u64().unwrap_or(1));
    }
    Ok(last + 1)
}

pub(super) fn result_signature(sample: &Value) -> Option<Value> {
    let players = sample["players"].as_array()?;
    let slots: Vec<_> = players
        .iter()
        .map(|p| {
            json!([
                p["playerId"],
                p["name"],
                p["teamCandidate"],
                p["isComputer"],
                p["isObserver"],
                p["defeated"],
                p["eliminationEvidence"]
            ])
        })
        .collect();
    Some(json!([
        slots,
        sample["teams"],
        sample["teamOutcomeResolved"]
    ]))
}

// 缺行的早退者仍可由已冻结的名单补足；若已出现槽位重用或队伍变化则不能用该名单关联收件流。
pub(super) fn matches_opening(sample: &Value, roster: &[Value]) -> bool {
    let Some(players) = sample["players"].as_array() else {
        return false;
    };
    if roster.is_empty() || players.is_empty() {
        return false;
    }
    let mut slots = std::collections::HashSet::new();
    if !roster.iter().all(|r| {
        r["slot"]
            .as_i64()
            .is_some_and(|slot| (1..=16).contains(&slot) && slots.insert(slot))
            && r["name"]
                .as_str()
                .is_some_and(|name| !name.trim().is_empty())
            && r["teamId"]
                .as_str()
                .is_some_and(|team| !team.trim().is_empty())
            && r["isComputer"].is_boolean()
            && r["isObserver"].is_boolean()
    }) {
        return false;
    }
    let mut present = std::collections::HashSet::new();
    players.iter().all(|p| {
        p["playerId"]
            .as_i64()
            .is_some_and(|slot| present.insert(slot))
            && roster.iter().any(|r| {
                p["playerId"] == r["slot"]
                    && p["name"] == r["name"]
                    && p["teamCandidate"]
                        .as_i64()
                        .map(|team| team.to_string())
                        .as_deref()
                        == r["teamId"].as_str()
                    && p["isComputer"] == r["isComputer"]
                    && p["isObserver"] == r["isObserver"]
            })
    })
}

// 比赛画面里提前封存时，要求完整开局名单与原生淘汰时间，且所有败者均已淘汰、仅剩一个存活队伍。
pub(super) fn live_terminal_signature(sample: &Value, roster: &[Value]) -> Option<Value> {
    if sample["phase"] != "playing"
        || sample["teamOutcomeResolved"] != true
        || !matches_opening(sample, roster)
    {
        return None;
    }
    let players = sample["players"].as_array()?;
    let duration = sample["durationSeconds"].as_f64()?;
    if players.len() != roster.len() || duration <= 0.0 {
        return None;
    }
    let mut standing = std::collections::HashSet::new();
    let mut teams = std::collections::HashSet::new();
    for p in players.iter().filter(|p| p["isObserver"] == false) {
        let team = p["teamCandidate"].as_i64()?;
        teams.insert(team);
        let evidence = &p["eliminationEvidence"];
        if evidence["schemaVersion"] != "ee2x-playerstats-defeat-time-v1" {
            return None;
        }
        let lost = evidence["gameTimeLost"].as_f64()?;
        let resigned = evidence["gameTimeResigned"].as_f64()?;
        if !(0.0..=duration + 0.5).contains(&lost) || !(0.0..=duration + 0.5).contains(&resigned) {
            return None;
        }
        let eliminated = lost > 0.0 || resigned > 0.0;
        if p["defeated"].as_bool()? != eliminated {
            return None;
        }
        if !eliminated {
            standing.insert(team);
        }
    }
    if standing.len() != 1 || teams.len() < 2 {
        return None;
    }
    result_signature(sample)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_requires_frozen_roster_and_outcome() {
        let mut sample = json!({"phase":"playing","teamOutcomeResolved":true,"teams":[{"teamId":0},{"teamId":1}],
            "players":[{"playerId":1,"name":"甲","teamCandidate":0,"isComputer":false,"isObserver":false,"defeated":false},
                {"playerId":2,"name":"乙","teamCandidate":1,"isComputer":false,"isObserver":false,"defeated":true}]});
        sample["durationSeconds"] = json!(200);
        for (i, p) in sample["players"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .enumerate()
        {
            p["eliminationEvidence"] = json!({"schemaVersion":"ee2x-playerstats-defeat-time-v1",
                "gameTimeLost":100*i,"gameTimeResigned":0});
        }
        let roster = vec![
            json!({"slot":1,"name":"甲","teamId":"0","isComputer":false,"isObserver":false}),
            json!({"slot":2,"name":"乙","teamId":"1","isComputer":false,"isObserver":false}),
        ];
        let signature = live_terminal_signature(&sample, &roster).unwrap();
        sample["durationSeconds"] = json!(725);
        assert_eq!(live_terminal_signature(&sample, &roster), Some(signature));
        sample["teamOutcomeResolved"] = json!(false);
        assert!(live_terminal_signature(&sample, &roster).is_none());
        sample["teamOutcomeResolved"] = json!(true);
        sample["players"][1]["eliminationEvidence"]["gameTimeLost"] = json!(0);
        assert!(
            live_terminal_signature(&sample, &roster).is_none(),
            "瞬态战败位缺乏淘汰时间"
        );
        sample["players"][1]["eliminationEvidence"]["gameTimeLost"] = json!(100);
        assert!(!matches_opening(&sample, &[]));
        sample["players"][1]["name"] = json!("新玩家");
        assert!(live_terminal_signature(&sample, &roster).is_none());
    }

    #[test]
    fn archives_continue_sequence_after_restart() {
        let path = std::env::temp_dir().join(format!("scoring-sequence-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        assert_eq!(next_sequence(&path).unwrap(), 1);
        fs::write(path.join("probe-legacy.json"), b"{}").unwrap();
        fs::write(path.join("probe-newer.json"), br#"{"sequence":3}"#).unwrap();
        fs::write(path.join("probe-torn.json.tmp"), b"{").unwrap();
        assert_eq!(next_sequence(&path).unwrap(), 4);
        fs::remove_dir_all(path).unwrap();
    }
    #[test]
    fn archive_round_trip_uses_immutable_event_numbers() {
        use crate::{mark_endgame_archive_received, persist_endgame_probe};
        let path = std::env::temp_dir().join(format!("scoring-archive-{}", std::process::id()));
        let lease = "a".repeat(64);
        let mut probe = json!({"phase":"endgame","players":[{"playerId":1,"name":"甲",
            "teamCandidate":0,"isComputer":false,"isObserver":false}]});
        let opening = json!({
            "participants":[{"slot":1,"name":"甲","teamId":"0","isComputer":false,"isObserver":false}],
            "matchEvidence":{"room":{"startTicket":"本局开局票据","rooms":[{"id":"0123456789ABCDEF"}]}}
        });
        let write = |sample: &Value, roster: Option<&Value>| {
            persist_endgame_probe(
                &path,
                &lease,
                "hash",
                sample,
                roster,
                Some("测试账号".to_owned()),
            )
            .unwrap()
            .1
        };
        let first = write(&probe, None);
        let original: Value = serde_json::from_slice(&fs::read(&first).unwrap()).unwrap();
        assert_eq!(original["probeRoundStream"], false);
        assert_eq!(original["sequence"], 1);
        mark_endgame_archive_received(&first, &original, &json!({"matchFingerprint":"fp"}))
            .unwrap();
        assert_eq!(write(&probe, None), first);
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(&first).unwrap()).unwrap()["deliveryStatus"],
            "accepted"
        );
        probe["players"][0]["defeated"] = json!(true);
        let next = write(&probe, Some(&opening));
        let second: Value = serde_json::from_slice(&fs::read(&next).unwrap()).unwrap();
        assert_eq!(second["probeRoundStream"], true);
        assert_eq!(second["matchEvidence"], opening["matchEvidence"]);
        assert_eq!(second["ownerUsername"], "测试账号");
        assert_eq!(second["sequence"], 2);
        assert_eq!(second["streamId"], original["streamId"]);
        assert_eq!(second["deliveryStatus"], "pending");
        assert_eq!(second["probe"], probe);
        fs::remove_dir_all(path).unwrap();
    }
}
