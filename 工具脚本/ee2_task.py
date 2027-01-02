"""EE2 按需查阅、验证及提交后同步。默认只显示帮助。"""
import argparse
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def sections():
    text = (ROOT / "地球帝国游戏开发规则.md").read_text(encoding="utf-8-sig")
    found = []
    for m in re.finditer(r"^#{2,4} (.+)$", text, re.M):
        title = m[1]
        first = re.match(r"([一二三四五六七八九十])、", title)
        num = re.match(r"(\d+(?:\.\d+)+)\s", title)
        if first:
            key = str(" 一二三四五六七八九十".index(first[1]))
        elif num:
            key = num[1]
        else:
            continue
        found.append((key, m.start(), title))
    return text, found


def rules(keys):
    text, found = sections()
    missing = set(keys) - {row[0] for row in found}
    if missing:
        raise SystemExit("无此章节，请查 headings：" + ", ".join(sorted(missing)))
    for i, (key, start, title) in enumerate(found):
        if not keys:
            print(title if title.startswith(key+" ") else key+" "+title)
        elif any(key == k or key.startswith(k + ".") for k in keys):
            end = found[i+1][1] if i+1 < len(found) else len(text)
            print(text[start:end].rstrip())


def latest(folder):
    numbered = [(int(m[1]), p) for p in folder.glob("*.md")
                if (m := re.match(r"^(\d+)", p.name)) and p.is_file()]
    if not numbered:
        raise SystemExit("没有编号快照")
    highest = max(n for n, p in numbered)
    matches = [p for n, p in numbered if n == highest]
    if len(matches) != 1:
        raise SystemExit("最大序号重复，请先核对 " + str(highest))
    return matches[0]


def check(names):
    scripts = {p.stem[6:-2]: p for p in sorted((ROOT/"工具脚本").glob("check_*14.py"))}
    if names == ["all"]:
        names = list(scripts)
    if not names or set(names) - scripts.keys():
        raise SystemExit("可用检查：" + " ".join(scripts))
    failures = []
    for name in dict.fromkeys(names):
        proc = subprocess.run([sys.executable, "-X", "utf8", str(scripts[name])],
                              cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              encoding="utf8", errors="replace")
        if proc.returncode:
            failures.append(name)
            print(name, proc.stdout[-1500:])
    print(f"{len(set(names))} 组检查，失败 {len(failures)}", *failures)
    return int(bool(failures))


def sync(root=ROOT):
    def git(*args, optional=False):
        proc = subprocess.run(["git", *args], cwd=root, stdout=subprocess.PIPE,
                              text=True, check=not optional)
        return proc.stdout.strip()
    if git("branch", "--show-current") != "main":
        raise SystemExit("仅限 main，未推送")
    head = git("rev-parse", "HEAD")
    if head != git("rev-parse", "--verify", "--quiet", "refs/remotes/origin/main", optional=True):
        git("push", "origin", "main")
        if head != git("rev-parse", "--verify", "--quiet", "refs/remotes/origin/main", optional=True):
            if git("ls-remote", "--exit-code", "origin", "refs/heads/main").split()[0] != head:
                raise SystemExit("远端与提交不一致")
        print("已补推", head[:10])
    else:
        print("本地 origin/main 与 HEAD 一致，跳过重复推送", head[:10])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest="cmd")
    for cmd in ["resume", "sync", "headings"]:
        cmds.add_parser(cmd)
    for cmd in ["rules", "check"]:
        cmds.add_parser(cmd).add_argument("items", nargs="+")
    args = parser.parse_args()
    if args.cmd == "sync":
        sync()
    elif args.cmd == "check":
        return check(args.items)
    elif args.cmd == "resume":
        p = latest(ROOT / "进度快照")
        print(p.name, p.read_text(encoding="utf-8-sig"), sep="\n")
    elif args.cmd in ("rules", "headings"):
        rules(getattr(args, "items", []))
    else:
        parser.print_help()


if __name__ == "__main__":
    sys.exit(main())
