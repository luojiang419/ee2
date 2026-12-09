"""不停服导出用户系统、天梯和一致性数据库，下载并验证本机离线恢复包。"""

import hashlib
import json
import os
import secrets
import shlex
import sqlite3
import subprocess
import tarfile
import time
from datetime import datetime
from pathlib import Path

from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]

REMOTE_SCRIPT = r'''
import hashlib,json,os,shutil,sqlite3,subprocess,sys,tarfile,time
from pathlib import Path
stage=Path(sys.argv[1])
assert stage.parent==Path('/www/APP') and stage.name.startswith('.ee2x-local-backup-')
os.umask(0o077)
stage.mkdir(mode=0o700)
data=stage/'www-data'
shutil.copytree('/www/APP/yuanhang-data',data,symlinks=True,
    ignore=shutil.ignore_patterns('users.db','users.db-wal','users.db-shm','users.db-journal'))
source=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True,timeout=5)
dest=sqlite3.connect(str(data/'users.db'))
deadline=time.monotonic()+90
def progress(*_):
    if time.monotonic()>deadline: raise TimeoutError('数据库在线备份超过90秒')
try: source.backup(dest,pages=256,progress=progress,sleep=0.05)
finally: dest.close();source.close()
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
c=sqlite3.connect('file:'+str(data/'users.db')+'?mode=ro',uri=True)
integrity=c.execute('PRAGMA integrity_check').fetchone()[0]
assert integrity=='ok',integrity
tables={}
for (name,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
    tables[name]=c.execute('SELECT count(*) FROM "'+name.replace('"','""')+'"').fetchone()[0]
c.close()
config=stage/'config';config.mkdir()
for service in ('ee2x-user-admin.service','ee2x-rank.service'):
    text=subprocess.check_output(['systemctl','cat',service])
    (config/(service+'.effective.conf')).write_bytes(text)
runtime={name:subprocess.check_output(command,text=True).strip() for name,command in
    {'node':['node','--version'],'npm':['npm','--version'],'architecture':['uname','-m'],
     'os':['cat','/etc/os-release']}.items()}
(config/'runtime.json').write_text(json.dumps(runtime,ensure_ascii=False,indent=2))
data_files={p.relative_to(data).as_posix():digest(p) for p in sorted(data.rglob('*')) if p.is_file() and not p.is_symlink()}
data_links={p.relative_to(data).as_posix():os.readlink(p) for p in data.rglob('*') if p.is_symlink()}
apps=Path('/opt/ee2x')
key_hashes={str(p.relative_to(apps)):digest(p) for p in [apps/'ee2x_user-admin/server.js',
    apps/'ee2x_user-admin/identity-routes.js',apps/'rank/package.json'] if p.is_file()}
manifest={'schema':1,'created_at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),
    'scope':['ee2x_user-admin','rank','yuanhang-data','effective-systemd-config'],
    'database':{'integrity':integrity,'sha256':digest(data/'users.db'),'tables':tables},
    'player_files':sum(1 for p in (data/'data/players').rglob('*') if p.is_file()),
    'data_files':data_files,'data_links':data_links,'application_key_hashes':key_hashes,'files':{}}
for name,paths in [('apps.tar.gz',[(apps/'ee2x_user-admin','ee2x_user-admin'),(apps/'rank','rank')]),
                   ('data.tar.gz',[(data,'www-data')]),('config.tar.gz',[(config,'config')])]:
    print('归档 '+name,flush=True)
    with tarfile.open(stage/name,'w:gz',compresslevel=3) as tar:
        for path,arcname in paths:tar.add(path,arcname=arcname)
    manifest['files'][name]={'size':(stage/name).stat().st_size,'sha256':digest(stage/name)}
(stage/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'stage':str(stage),'users':tables.get('users'),'player_files':manifest['player_files'],
    'files':manifest['files']},ensure_ascii=False),flush=True)
'''


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def verify_archives(destination, manifest):
    counts = {}
    for archive in ('apps.tar.gz', 'data.tar.gz', 'config.tar.gz'):
        count = 0
        seen_data = set()
        seen_links = {}
        seen_keys = set()
        with tarfile.open(destination / archive, 'r|gz') as stream:
            for member in stream:
                assert not member.name.startswith('/') and '..' not in Path(member.name).parts
                if archive == 'data.tar.gz' and member.issym():
                    seen_links[member.name.removeprefix('www-data/')] = member.linkname
                if not member.isfile():
                    continue
                count += 1
                result = hashlib.sha256()
                database_path = destination / '.verify-users.db'
                output = database_path.open('wb') if member.name == 'www-data/users.db' else None
                try:
                    file = stream.extractfile(member)
                    for block in iter(lambda: file.read(1024 * 1024), b''):
                        result.update(block)
                        if output:
                            output.write(block)
                finally:
                    if output:
                        output.close()
                if archive == 'data.tar.gz':
                    relative = member.name.removeprefix('www-data/')
                    assert result.hexdigest() == manifest['data_files'][relative], relative
                    seen_data.add(relative)
                if archive == 'apps.tar.gz' and member.name in manifest['application_key_hashes']:
                    assert result.hexdigest() == manifest['application_key_hashes'][member.name]
                    seen_keys.add(member.name)
        if archive == 'data.tar.gz':
            assert seen_data == set(manifest['data_files'])
            assert seen_links == manifest['data_links']
        if archive == 'apps.tar.gz':
            assert seen_keys == set(manifest['application_key_hashes'])
        counts[archive] = count
    database_path = destination / '.verify-users.db'
    connection = sqlite3.connect(database_path.as_uri() + '?mode=ro', uri=True)
    try:
        assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        for table, expected in manifest['database']['tables'].items():
            quoted = '"' + table.replace('"', '""') + '"'
            assert connection.execute('SELECT count(*) FROM ' + quoted).fetchone()[0] == expected, table
    finally:
        connection.close()
    assert digest(database_path) == manifest['database']['sha256']
    database_path.unlink()
    return counts


def main():
    snapshot = datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    destination = ROOT / '本地容灾备份' / snapshot
    destination.mkdir(parents=True)
    # 恢复包包含生产账号数据库与运行配置，仅授予本机当前用户和系统访问权限。
    identity = subprocess.check_output(['whoami'], text=True).strip()
    subprocess.run(['icacls', str(destination), '/inheritance:r', '/grant:r',
                    identity + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'], check=True, capture_output=True)
    stage = '/www/APP/.ee2x-local-backup-' + snapshot
    client = connect(ROOT / 'DOC/服务器.md')
    try:
        with client.open_sftp() as sftp:
            script = '/tmp/ee2x-backup-' + snapshot + '.py'
            with sftp.open(script, 'w') as remote:
                remote.write(REMOTE_SCRIPT)
            sftp.chmod(script, 0o600)
        print('本地目录：' + str(destination), flush=True)
        print(run(client, 'python3 ' + shlex.quote(script) + ' ' + shlex.quote(stage), timeout=600), flush=True)
        with client.open_sftp() as sftp:
            sftp.get(stage + '/manifest.json', str(destination / 'manifest.json'))
            manifest = json.loads((destination / 'manifest.json').read_text(encoding='utf8'))
            for name, metadata in manifest['files'].items():
                assert name in ('apps.tar.gz', 'data.tar.gz', 'config.tar.gz')
                print(f'下载 {name}：{metadata["size"] / 1024 / 1024:.1f} MiB', flush=True)
                previous = [time.monotonic()]
                def progress(done, total):
                    if time.monotonic() - previous[0] >= 20:
                        print(f'{name} {done/1024/1024:.1f}/{total/1024/1024:.1f} MiB', flush=True)
                        previous[0] = time.monotonic()
                partial = destination / (name + '.part')
                sftp.get(stage + '/' + name, str(partial), callback=progress, max_concurrent_prefetch_requests=16)
                assert partial.stat().st_size == metadata['size']
                assert digest(partial) == metadata['sha256'], name
                partial.replace(destination / name)
        print('传输哈希通过，校验归档全部文件和数据库…', flush=True)
        counts = verify_archives(destination, manifest)
        report = {'ok': True, 'verified_at': datetime.now().astimezone().isoformat(),
                  'archive_files': counts, 'tables': manifest['database']['tables'],
                  'player_files': manifest['player_files'], 'integrity': 'ok',
                  'cloud_services_stopped': False, 'remote_stage_cleaned': False}
        (destination / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
        # 只清理由本次随机编号创建、且已验证下载成功的暂存目录。
        cleanup = "import shutil,pathlib; p=pathlib.Path(" + repr(stage) + "); assert p.parent==pathlib.Path('/www/APP') and p.name==" + repr('.ee2x-local-backup-' + snapshot) + "; shutil.rmtree(p)"
        run(client, 'python3 -c ' + shlex.quote(cleanup))
        with client.open_sftp() as sftp:
            sftp.remove(script)
        report['remote_stage_cleaned'] = True
        (destination / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
        names = [*manifest['files'], 'manifest.json', 'verification.json']
        (destination / 'SHA256SUMS').write_text(''.join(f'{digest(destination/name)}  {name}\n' for name in names), encoding='ascii')
        print(json.dumps({'ok': True, 'destination': str(destination), 'users': report['tables'].get('users'),
                          'tables': len(report['tables']), 'player_files': report['player_files'],
                          'archive_files': counts}, ensure_ascii=False), flush=True)
    finally:
        client.close()


if __name__ == '__main__':
    main()
