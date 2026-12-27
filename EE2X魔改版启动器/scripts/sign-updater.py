"""把当前版本安装器打成 Stored 更新 ZIP 并用本机 updater 私钥签名（与 build-release.mjs 相同）。"""
import base64, json, os, tempfile, zipfile
from pathlib import Path
import minisign

ROOT = Path(__file__).resolve().parent.parent
config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
stem = ROOT / "src-tauri/target/release/bundle/nsis" / f"{config['productName']}_{config['version']}_x64-setup"
installer, package = Path(f"{stem}.exe"), Path(f"{stem}.nsis.zip")
with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_STORED) as target:
    target.writestr(installer.name, installer.read_bytes())
raw = (Path.home() / ".tauri/ee2x-updater.key").read_text(encoding="utf-8").strip()
if not raw.startswith("untrusted comment:"):
    raw = base64.b64decode(raw).decode("utf-8").strip()
handle, name = tempfile.mkstemp()
try:
    with os.fdopen(handle, "w", encoding="utf-8") as key:
        key.write(raw + "\n")
    secret = minisign.SecretKey.from_file(name)
finally:
    os.unlink(name)
secret.decrypt("")
Path(f"{package}.sig").write_bytes(bytes(secret.sign_file(package, prehash=False, trusted_comment="EE2X launcher updater")))
print("已签名", package.name, package.stat().st_size)
