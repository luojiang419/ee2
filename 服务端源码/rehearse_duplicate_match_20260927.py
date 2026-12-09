"""Stage and rehearse the audited 2026-09-27 correction on a DB snapshot."""
from hashlib import sha256
from pathlib import Path
import time
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
LOCAL = Path(__file__).with_name('repair_duplicate_match_20260927.py')
REMOTE = '/opt/ee2x/backup/repair_duplicate_match_20260927.py'
DB = '/www/APP/yuanhang-data/users.db'
HISTORY = '/opt/ee2x/ee2x_user-admin/data/history.json'

def main():
    source = LOCAL.read_bytes()
    digest = sha256(source).hexdigest()
    client = connect(ROOT / 'DOC/服务器.md')
    rehearsal = f'/opt/ee2x/backup/dedup-rehearsal-20260927-{int(time.time())}'
    try:
        with client.open_sftp() as sftp:
            with sftp.open(REMOTE, 'wb') as stream:
                stream.write(source)
        if run(client, f'sha256sum {REMOTE}').split()[0] != digest:
            raise RuntimeError('correction script upload mismatch')
        print('production_dry_run', run(client, f'python3 {REMOTE}').strip())
        run(client, f'mkdir -p {rehearsal}/data')
        run(client, f'sqlite3 {DB} ".backup \'{rehearsal}/users.db\'"')
        run(client, f'cp -a {HISTORY} {rehearsal}/data/history.json')
        print('snapshot_apply', run(client,
            f'python3 {REMOTE} --db {rehearsal}/users.db --data {rehearsal}/data '
            f'--apply --backup {rehearsal}/backup', timeout=90).strip())
        print('integrity', run(client, f'sqlite3 -readonly {rehearsal}/users.db "PRAGMA integrity_check"').strip())
        print('corrections', run(client, f'sqlite3 -readonly {rehearsal}/users.db "SELECT COUNT(*) FROM rating_corrections WHERE reason=\'same_room_long_match_duplicate\'"').strip())
        print('rehearsal', rehearsal, 'script_sha256', digest)
    finally:
        client.close()

if __name__ == '__main__':
    main()
