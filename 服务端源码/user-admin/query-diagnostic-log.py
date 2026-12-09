"""按类别、用户、关联 ID 和时间查询云端诊断事件。只读。"""

import argparse
import json
import os
import sqlite3
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default=os.environ.get("EE2X_DIAGNOSTIC_DB_PATH", str(Path(__file__).with_name("diagnostic-events.db"))))
    parser.add_argument("--category", choices=["auth", "launcher", "identity", "live_match", "match", "client"])
    parser.add_argument("--user-id", type=int)
    parser.add_argument("--correlation-id", help="租约 ID、实时会话键或对局指纹")
    parser.add_argument("--outcome")
    parser.add_argument("--since", help="UTC ISO 时间，例如 2026-09-23T00:00:00Z")
    parser.add_argument("--limit", type=int, default=100)
    args = parser.parse_args()
    if not Path(args.db).is_file():
        parser.error(f"日志库不存在：{args.db}")
    where, params = [], []
    for column, value in [("category", args.category), ("user_id", args.user_id),
                          ("correlation_id", args.correlation_id), ("outcome", args.outcome)]:
        if value is not None:
            where.append(f"{column} = ?")
            params.append(value)
    if args.since:
        where.append("created_at >= ?")
        params.append(args.since)
    sql = "SELECT id, created_at, category, action, outcome, user_id, correlation_id, details_json FROM diagnostic_events"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(max(1, min(args.limit, 1000)))
    with sqlite3.connect(f"file:{Path(args.db).resolve()}?mode=ro", uri=True) as db:
        for row in db.execute(sql, params):
            print(json.dumps(dict(zip(("id", "created_at", "category", "action", "outcome", "user_id", "correlation_id", "details"),
                                      (*row[:7], json.loads(row[7])))), ensure_ascii=False))


if __name__ == "__main__":
    main()
