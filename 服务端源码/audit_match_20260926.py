"""Read-only audit for the 2026-09-26 00:21 duplicate report."""

import json
import shlex
from pathlib import Path

from deploy_mirror_admin import connect, run


ROOT = Path(__file__).resolve().parents[1]
DB = "/www/APP/yuanhang-data/users.db"


def query(client, sql):
    output = run(client, f"sqlite3 -readonly -json -cmd '.timeout 5000' {shlex.quote(DB)} {shlex.quote(sql)}")
    return json.loads(output or "[]")


def main():
    client = connect(ROOT / "DOC" / "服务器.md")
    try:
        print("service", run(client, "systemctl is-active ee2x-user-admin.service").strip())
        print("source_hash", run(client, "sha256sum /opt/ee2x/ee2x_user-admin/identity-routes.js").split()[0])
        matches = query(client, """SELECT match_fingerprint, observed_at, duration_seconds,
            verification_status, match_id, winning_team_id, scored_at, finalized_at,
            report_synced_at, score_error,
            json_extract(raw_payload,'$.leaseId') AS lease_id,
            json_extract(raw_payload,'$.streamId') AS stream_id,
            json_extract(raw_payload,'$.gameExeHash') AS game_exe_hash,
            json_extract(raw_payload,'$.matchEvidence.room.rooms[0].id') AS room_id
            FROM probe_matches WHERE observed_at >= '2026-09-25T16:00:00'
            AND observed_at < '2026-09-25T17:00:00' ORDER BY observed_at""")
        print("matches", json.dumps(matches, ensure_ascii=False, indent=2))
        for match in matches:
            fingerprint = match["match_fingerprint"]
            payload = json.loads(query(client, f"SELECT raw_payload FROM probe_matches WHERE match_fingerprint = '{fingerprint}'")[0]["raw_payload"])
            print("payload", json.dumps({"fingerprint": fingerprint,
                "observedAt": payload.get("observedAt"), "durationSeconds": payload.get("durationSeconds"),
                "initialParticipants": payload.get("initialParticipants"),
                "players": [{k: p.get(k) for k in ("playerId", "gameName", "teamId", "defeated", "isComputer", "aiDifficulty")}
                    for p in payload.get("players", [])],
                "room": payload.get("matchEvidence", {}).get("room"),
                "gameInstance": payload.get("gameInstance")}, ensure_ascii=False))
            print("submissions", json.dumps(query(client, f"""SELECT submitted_by_user_id, lease_id,
                local_slot, created_at FROM probe_match_submissions
                WHERE match_fingerprint = '{fingerprint}' ORDER BY created_at"""), ensure_ascii=False))
            print("transactions", json.dumps(query(client, f"""SELECT user_id, result, points_before,
                points_change, points_after, created_at FROM rating_transactions
                WHERE match_fingerprint = '{fingerprint}' ORDER BY user_id"""), ensure_ascii=False))
        with client.open_sftp() as sftp:
            with sftp.open('/opt/ee2x/ee2x_user-admin/data/history.json', 'r') as stream:
                history = json.loads(stream.read().decode('utf-8'))
        fingerprints = {match["match_fingerprint"] for match in matches}
        print("reports", json.dumps([{k: m.get(k) for k in ("id", "date", "duration", "matchFingerprint")}
            for m in history.get("matches", []) if m.get("matchFingerprint") in fingerprints], ensure_ascii=False))
        print("users", json.dumps(query(client, """SELECT id, username, combat_power,
            rank_wins, rank_losses, json_array_length(battle_history) AS history_count
            FROM users WHERE id IN (3,478,486) ORDER BY id"""), ensure_ascii=False))
        print("corrections", json.dumps(query(client, """SELECT duplicate_fingerprint,
            canonical_fingerprint, user_id, points_change, wins_change, losses_change, reason
            FROM rating_corrections WHERE duplicate_fingerprint LIKE '9e782299%' ORDER BY user_id"""), ensure_ascii=False))
        for user_id in (3, 478, 486):
            profile = json.loads(run(client, f"curl -fsS http://127.0.0.1:3001/api/players/{user_id}/profile"))
            print("profile", json.dumps({"userId": user_id, "user": profile.get("user"),
                "matchingFingerprints": [item.get("fingerprint") for item in profile.get("matches", [])
                    if item.get("fingerprint") in fingerprints]}, ensure_ascii=False))
    finally:
        client.close()


if __name__ == "__main__":
    main()
