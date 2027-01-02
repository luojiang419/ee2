"""从同一份核验清单生成日志、索引及可复制的属性表，默认预览。"""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def plan(root, entries, stamp):
    logs = (root/"单位修改日志").resolve()
    index = logs/"INDEX.md"
    text = index.read_text(encoding="utf8")
    jobs = {}
    report = ["|单位ID|修改前|修改后|依据与影响|", "|---|---|---|---|"]
    if not isinstance(entries, dict) or not entries:
        raise ValueError("需要非空 ID 映射")
    for uid, row in entries.items():
        if not re.fullmatch(r"[\w.-]+", uid) or uid in (".", ".."):
            raise ValueError(uid)
        fields = [row[k] for k in ("before", "after", "note")]
        if any(not isinstance(v, str) or not v.strip() or any(c in v for c in "\r\n|") for v in fields):
            raise ValueError(uid)
        before, after, note = fields
        matches = list(re.finditer(r"(?m)^\| "+re.escape(uid)+r" \| \[[^]]+\]\(([^)]+)\) \| (\d+) \| [\d-]+ \|$", text))
        if len(matches)>1 or (not matches and "| "+uid+" |" in text):
            raise ValueError("索引歧义 "+uid)
        if matches:
            m = matches[0]
            file = (logs/m[1]).resolve()
            if file.is_dir():
                file = (file/(uid+".md")).resolve()
            count = int(m[2])+1
        else:
            file = (logs/row["path"]).resolve()
            count = 1
            if file.exists():
                raise ValueError("未索引的现有文件 "+uid)
        if (not file.is_relative_to(logs) or file.stem.casefold()!=uid.casefold()
                or file.suffix!=".md" or file==index or file in jobs or file.is_symlink()):
            raise ValueError("路径冲突 "+uid)
        old = file.read_bytes() if matches else ("# "+uid+"\n").encode()
        body = f"修改前　{before}\n\n修改后　{after}\n\n依据与影响　{note}\n"
        if body.strip() in old.decode("utf8").replace("\r","").split("## 第")[-1]:
            raise ValueError("重复记录 "+uid)
        jobs[file] = old + f"\n---\n\n## 第{count}次修改 — {stamp}\n\n{body}".encode()
        link = file.relative_to(logs).as_posix()
        if any(c in link for c in "[]()|\r\n"):
            raise ValueError("不支持的索引路径 "+uid)
        line = f"| {uid} | [{link}]({link}) | {count} | {stamp[:10]} |"
        if matches:
            text = text[:m.start()] + line + text[m.end():]
        else:
            text = text.rstrip()+"\n"+line+"\n"
        report.append("|"+"|".join([uid]+fields)+"|")
    jobs[index] = re.sub("最后更新: [0-9: -]+","最后更新: "+stamp,text,count=1).encode()
    return jobs, "\n".join(report)


def unique(pairs):
    data = dict(pairs)
    if len(data)!=len(pairs):
        raise ValueError("清单有重复键")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--table", action="store_true")
    args = parser.parse_args()
    entries = json.loads(args.manifest.read_text(encoding="utf-8-sig"),object_pairs_hook=unique)
    jobs, table = plan(ROOT, entries, datetime.now().strftime("%Y-%m-%d %H:%M"))
    if args.write:
        for file, data in jobs.items():
            file.parent.mkdir(parents=True,exist_ok=True)
            file.write_bytes(data)
    if args.table:
        print(table)
    else:
        print("已写入" if args.write else "预览", len(entries), "条单位日志及索引")
