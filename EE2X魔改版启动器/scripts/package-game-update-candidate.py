"""仅在真实原生验收通过且字节一致后生成成对隔离候选。"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import zipfile

cli = argparse.ArgumentParser()
for name in ("native-report", "delivery-root", "workshop-base", "workshop-engine"):
    cli.add_argument("--" + name, required=True)
args = cli.parse_args()
ROOT = Path(__file__).resolve().parents[1]
report_path = Path(args.native_report).resolve()
report = json.loads(report_path.read_text(encoding="utf-8"))
assert report["passed"] and len(report["checks"]) == 8 and not report["errors"]
output = ROOT / "output/统一启动器"
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
exe = "ee2x_mod_launcher.exe"
assert digest(output / exe) == digest(report_path.parent / "launcher" / exe)
build = json.loads((output / "resources/game-update/build-record.json").read_text(encoding="utf-8"))
assert build["engineSha256"] == digest(output / "resources/game-update/game-update-engine.exe")
assert build["engineSha256"].encode() in (output / exe).read_bytes()
delivery = Path(args.delivery_root).resolve()
delivery.mkdir(parents=True, exist_ok=False)
shutil.copytree(output, delivery / "游戏更新接收候选")
(delivery / "游戏更新接收候选/launcher-profile.json").write_text('{"isolatedGameUpdate":true}\n', encoding="utf-8")
shutil.copytree(Path(args.workshop_base), delivery / "更新工坊候选")
shutil.copy2(Path(args.workshop_engine), delivery / "更新工坊候选/resources/studio-engine.exe")
instructions = """# 游戏文件更新链路隔离候选

本交付用于更新游戏文件。接收候选沿用代码基线2.1.11，不递增或发布正式启动器版本。

1. 在“更新工坊候选”打开工坊，选择同一游戏的旧版/新版目录，按内容比对并勾选发布文件，核对真实基准版本、目标版本和更新仓库后打包发布。删除项需显式选择。
2. 在工坊“连接与安全”导出更新公钥JSON；此候选引擎会同时导出仓库、公钥和基准版本。将该文件作为可信游戏更新源分发，不分发Token或签名私钥。
3. 打开“游戏更新接收候选”中的EXE，选择独立游戏副本。点击顶部“版本 · 更新”进入游戏更新中心，导入源文件后检查并更新游戏，完成后点击“开始游戏”。首次基准必须与此游戏副本一致；已有目录状态优先，不跳过中间增量。

保留同目录launcher-profile.json。直接双击也使用同目录isolated-profile，不注册正式安装包更新插件；移走隔离标记将改变这一行为。工坊会沿用本机已有配置，发布前应核对仓库。

已验证：真实魔塔三版发布、逐版及跨三版接收、重复更新、文件/目录互换、存档保留、错签名/错基准拒绝、硬退出后恢复；最终release通过真实WebView2和原生IPC完成游戏更新、导入源、重复更新及启动EXE。

验收使用合成游戏文件与可记录启动标记的独立EXE；账号为本机合成服务，VPN命令为隔离替身。未发布正式游戏索引，未以此替代真实完整游戏玩法、多GB容量或长期弱网验收。接收用户不需要Python、Git或发布凭据。
"""
(delivery / "使用说明.md").write_text(instructions, encoding="utf-8")
(delivery / "原生验收结果.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
files = [{"path": p.relative_to(delivery).as_posix(), "bytes": p.stat().st_size, "sha256": digest(p)}
         for p in sorted(delivery.rglob("*")) if p.is_file()]
commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
record = {"sourceCommit": commit, "isolated": True, "published": False, "nativeAcceptancePassed": True, "files": files}
(delivery / "交付校验.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
archive = delivery.with_suffix(".zip")
with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED) as output_zip:
    for p in sorted(delivery.rglob("*")):
        if p.is_file(): output_zip.write(p, p.relative_to(delivery.parent).as_posix())
with zipfile.ZipFile(archive) as checked:
    assert checked.testzip() is None
    for item in files:
        member = delivery.name + "/" + item["path"]
        assert hashlib.sha256(checked.read(member)).hexdigest() == item["sha256"]
print(json.dumps({"delivery": str(delivery), "archive": str(archive), "archiveSha256": digest(archive), "files": len(files), "verified": True}, ensure_ascii=False))
