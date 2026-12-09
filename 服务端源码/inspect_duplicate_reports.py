"""Read-only production audit for the September 24 duplicate battle reports."""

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
        matches = query(client, """SELECT match_fingerprint, observed_at, duration_seconds,
            verification_status, match_id, winning_team_id, scored_at, finalized_at, report_synced_at
            FROM probe_matches WHERE observed_at >= '2026-09-24T14:20:00'
            AND observed_at < '2026-09-24T14:45:00' ORDER BY observed_at""")
        print(json.dumps(matches, ensure_ascii=True, indent=2))
        for match in matches:
            fingerprint = match["match_fingerprint"]
            raw = query(client, f"SELECT raw_payload FROM probe_matches WHERE match_fingerprint = '{fingerprint}'")[0]
            payload = json.loads(raw["raw_payload"])
            print(json.dumps({"fingerprint": fingerprint, "payloadKeys": list(payload),
                "identity": {key: payload.get(key) for key in (
                    "streamId", "sequence", "leaseId", "observedAt", "durationSeconds",
                    "gameInstance", "processId", "processStartedAt", "roomId", "gameExeHash")},
                "players": [{key: item.get(key) for key in (
                    "slot", "playerId", "name", "teamId", "initialTeamId", "defeated", "isComputer")}
                    for item in payload.get("players", [])]}, ensure_ascii=True, indent=2))
            print("evidence", json.dumps({"matchEvidence": payload.get("matchEvidence"),
                "initialParticipants": payload.get("initialParticipants"),
                "gameInfoCopiesType": type(payload.get("gameInfoCopies")).__name__}, ensure_ascii=True)[:3000])
            print("submissions", json.dumps(query(client, f"""SELECT submitted_by_user_id,
                lease_id, local_slot, payload_hash, created_at FROM probe_match_submissions
                WHERE match_fingerprint = '{fingerprint}'"""), ensure_ascii=True))
            print("transactions", json.dumps(query(client, f"""SELECT user_id, result,
                points_before, points_change, points_after, created_at FROM rating_transactions
                WHERE match_fingerprint = '{fingerprint}'"""), ensure_ascii=True))
        all_matches = query(client, """SELECT match_fingerprint, observed_at, duration_seconds,
            verification_status, json_extract(raw_payload,'$.initialParticipants') AS roster,
            json_extract(raw_payload,'$.matchEvidence.room.rooms[0].id') AS room_id
            FROM probe_matches WHERE observed_at >= '2026-09-20' ORDER BY observed_at""")
        nearby = []
        from datetime import datetime
        for index, left in enumerate(all_matches):
            if not left["roster"]:
                continue
            left_start = datetime.fromisoformat(left["observed_at"].replace("Z", "+00:00")).timestamp() - left["duration_seconds"]
            for right in all_matches[index + 1:]:
                if left["match_fingerprint"] == right["match_fingerprint"] or left["roster"] != right["roster"]:
                    continue
                right_start = datetime.fromisoformat(right["observed_at"].replace("Z", "+00:00")).timestamp() - right["duration_seconds"]
                observed_gap = abs(datetime.fromisoformat(left["observed_at"].replace("Z", "+00:00")).timestamp()
                    - datetime.fromisoformat(right["observed_at"].replace("Z", "+00:00")).timestamp())
                if abs(left_start - right_start) <= 15 and observed_gap <= 90:
                    nearby.append({"left": left["match_fingerprint"][:12], "right": right["match_fingerprint"][:12],
                        "roomLeft": left["room_id"], "roomRight": right["room_id"],
                        "startGapSeconds": round(abs(left_start - right_start), 3),
                        "observedGapSeconds": round(observed_gap, 3),
                        "statusLeft": left["verification_status"], "statusRight": right["verification_status"]})
        print("nearbyCandidates", json.dumps(nearby, ensure_ascii=True, indent=2))
        for pair in nearby:
            if pair["statusLeft"] != "scored" or pair["statusRight"] != "scored":
                continue
            print("scoredPair", json.dumps({"pair": pair,
                "matches": query(client, f"""SELECT match_fingerprint, observed_at, duration_seconds, match_id
                    FROM probe_matches WHERE substr(match_fingerprint,1,12) IN ('{pair['left']}','{pair['right']}')"""),
                "transactions": query(client, f"""SELECT substr(match_fingerprint,1,12) AS fingerprint,
                    user_id, result, points_before, points_change, points_after FROM rating_transactions
                    WHERE substr(match_fingerprint,1,12) IN ('{pair['left']}','{pair['right']}') ORDER BY user_id, created_at""")},
                ensure_ascii=True))
        print("affectedUsers", json.dumps(query(client, """SELECT id, username, combat_power,
            rank_tier, rank_wins, rank_losses, json_array_length(battle_history) AS history_count
            FROM users WHERE id IN (3,297,5,68,176) ORDER BY id"""), ensure_ascii=True))
        print("laterTransactions", json.dumps(query(client, """SELECT user_id,
            COUNT(*) AS count, SUM(points_change) AS delta FROM rating_transactions
            WHERE user_id IN (3,297,5,68,176) AND created_at > '2026-09-24T14:31:29Z'
            GROUP BY user_id ORDER BY user_id"""), ensure_ascii=True))
        print("user3Timeline", json.dumps(query(client, """SELECT substr(match_fingerprint,1,12) AS fingerprint,
            created_at, points_before, points_change, points_after FROM rating_transactions
            WHERE user_id=3 AND created_at >= '2026-09-20T15:33:30Z' ORDER BY created_at"""), ensure_ascii=True))
        with client.open_sftp() as sftp:
            with sftp.open('/opt/ee2x/ee2x_user-admin/data/history.json', 'r') as stream:
                history = json.loads(stream.read().decode('utf-8'))
        prefixes = {pair['right'] for pair in nearby if pair['statusLeft'] == pair['statusRight'] == 'scored'}
        print("historyDuplicates", json.dumps([{"id": item.get('id'), "fingerprint": item.get('matchFingerprint'),
            "date": item.get('date')} for item in history.get('matches', [])
            if str(item.get('matchFingerprint', ''))[:12] in prefixes], ensure_ascii=True))
    finally:
        client.close()


if __name__ == "__main__":
    main()
