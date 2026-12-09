"""在现有 80 端口站点增加 IP 证书 HTTP-01 Webroot 路径。"""

from pathlib import Path
import secrets
import sys
import time

from deploy_mirror_admin import connect, run, write_remote


ROOT = Path(__file__).resolve().parents[1]
CONFIG = "/etc/nginx/sites-available/image-relay"
BASELINE = "9f53af353926e5536630b33b3422e2e1f9da4ef28e1f0a810b4befaf91d6bb73"
WEBROOT = "/var/www/ee2x-acme"
LOCATION = """    location ^~ /.well-known/acme-challenge/ {
        root /var/www/ee2x-acme;
        default_type text/plain;
        try_files $uri =404;
    }

"""


def main() -> None:
    ssh = connect(ROOT / "DOC" / "服务器.md")
    backup = f"/opt/ee2x/backup/live-ip-acme-{int(time.time())}"
    changed = False
    try:
        if run(ssh, f"sha256sum {CONFIG}").split()[0] != BASELINE:
            raise RuntimeError("Nginx 80 端口站点已变化，停止覆盖")
        with ssh.open_sftp() as sftp:
            with sftp.open(CONFIG, "rb") as stream:
                original = stream.read().decode("utf-8")
        marker = "    location /api/ {"
        if original.count(marker) != 1:
            raise RuntimeError("无法唯一定位现有 API 路由")
        updated = original.replace(marker, LOCATION + marker, 1)
        run(ssh, f"install -d -m 700 {backup} && cp -a {CONFIG} {backup}/image-relay")
        run(ssh, f"install -d -m 755 {WEBROOT}/.well-known/acme-challenge")
        write_remote(ssh, CONFIG, updated)
        changed = True
        run(ssh, "nginx -t 2>&1 && systemctl reload nginx")
        nonce = secrets.token_hex(8)
        target = f"{WEBROOT}/.well-known/acme-challenge/ee2x-{nonce}"
        write_remote(ssh, target, nonce)
        try:
            answer = run(ssh, f"curl -fsS http://115.231.35.105/.well-known/acme-challenge/ee2x-{nonce}").strip()
            if answer != nonce:
                raise RuntimeError("公网 80 端口未返回原挑战内容")
        finally:
            run(ssh, f"unlink {target}")
        print(f"HTTP-01 Webroot 已就绪；Nginx 回滚副本：{backup}")
    except Exception:
        if changed:
            run(ssh, f"cp {backup}/image-relay {CONFIG} && nginx -t 2>&1 && systemctl reload nginx")
        raise
    finally:
        ssh.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(error, file=sys.stderr)
        sys.exit(1)
