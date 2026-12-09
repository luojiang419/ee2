"""纪元范围生产暂存验证与启用；仅替换白名单源码，失败不回灌业务数据库。"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import stat
import subprocess
import time
import urllib.error
import urllib.request

ADMIN = Path('/opt/ee2x/ee2x_user-admin')
FILES = ('live-metadata.cjs', 'identity-routes.js', 'lobby-rooms.cjs')
SERVICE = 'ee2x-user-admin.service'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(stage, name, result):
    target = stage / name
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    target.chmod(0o600)


def command(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout.strip()


def check_sources(stage, manifest):
    assert set(manifest['baseline']) == set(FILES) == set(manifest['candidate']), '非三文件白名单'
    assert manifest['localTestsPassed'] == 19, '本机检查未通过'
    for name in FILES:
        assert digest(ADMIN / name) == manifest['baseline'][name], '生产基线已变化: ' + name
        assert digest(stage / name) == manifest['candidate'][name], '暂存源码已变化: ' + name
        command('node', '--check', str(stage / name))


def request(port, path, body=None, token=None, timeout=4):
    headers = {'Content-Type': 'application/json', 'X-EE2X-Voice-Transport': 'pinned-v1'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request('http://127.0.0.1:' + str(port) + path,
        data=json.dumps(body).encode() if body is not None else None, headers=headers)
    try:
        response = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, json.load(response)


def health():
    for service in [SERVICE, 'ee2x-voice.service', 'ee2x-voice-proxy.service']:
        assert command('systemctl', 'is-active', service) == 'active', '服务异常: ' + service
    for port in [3001, 4002]:
        code, data = request(port, '/api/live-match/sessions')
        assert code == 200 and isinstance(data.get('sessions'), list), '实时会话异常'
    with sqlite3.connect('file:' + str(ADMIN / 'users.db') + '?mode=ro', uri=True) as db:
        assert db.execute('pragma quick_check').fetchone()[0] == 'ok', '数据库检查失败'
        row = db.execute("select token from users where token is not null and token <> '' order by is_online desc limit 1").fetchone()
    assert row, '没有可用于只读兼容检查的已有登录态'
    code, data = request(3001, '/api/voice/session', {'protocol': 'rooms-v2', 'action': 'list'}, row[0])
    assert code == 200 and data.get('protocol') == 'rooms-v2' and isinstance(data.get('rooms'), list), '语音rooms-v2只读列表异常'
    code, _ = request(3001, '/api/voice/session', {'action': 'list'}, row[0])
    assert code == 426, '旧语音协议兼容边界变化'
    return {'loopbackSessions': [3001, 4002], 'databaseQuickCheck': 'ok', 'voiceProtocol': 'rooms-v2', 'oldVoiceProtocolStatus': 426}


def verify(stage, manifest):
    check_sources(stage, manifest)
    result = {'passed': True, 'candidate': manifest['candidate'], 'localTestsPassed': 19, **health()}
    save(stage, 'validation.json', result)
    print(json.dumps(result, ensure_ascii=False))


def restore(stage, manifest, backup):
    for name in FILES:
        assert digest(ADMIN / name) in {manifest['candidate'][name], manifest['baseline'][name]}, '线上出现后续改动，拒绝回滚覆盖: ' + name
    for name in FILES:
        shutil.copy2(backup / name, ADMIN / name)
    command('systemctl', 'restart', SERVICE)
    result = {'activated': False, 'sourceRolledBack': True, 'databaseRestored': False, 'backup': str(backup)}
    save(stage, 'activation.json', result)
    return result


def activate(stage, manifest):
    validation = json.loads((stage / 'validation.json').read_text())
    assert validation['passed'] and validation['candidate'] == manifest['candidate'], '未验证此候选'
    check_sources(stage, manifest)
    backup = Path('/opt/ee2x/backup') / ('epoch-range-' + time.strftime('%Y%m%d-%H%M%S'))
    backup.mkdir(mode=0o700)
    for name in FILES:
        shutil.copy2(ADMIN / name, backup / name)
    with sqlite3.connect('file:' + str(ADMIN / 'users.db') + '?mode=ro', uri=True) as src, sqlite3.connect(backup / 'users.db') as dst:
        src.backup(dst)
        assert dst.execute('pragma quick_check').fetchone()[0] == 'ok', '一致备份检查失败'
    (backup / 'users.db').chmod(0o600)
    save(backup, 'manifest.json', manifest)
    changed = False
    try:
        check_sources(stage, manifest)
        for name in FILES:
            metadata = (ADMIN / name).stat()
            tmp = ADMIN / (name + '.epoch-next')
            shutil.copy2(stage / name, tmp)
            tmp.chmod(stat.S_IMODE(metadata.st_mode))
            os.chown(tmp, metadata.st_uid, metadata.st_gid)
            changed = True
            os.replace(tmp, ADMIN / name)
        command('systemctl', 'restart', SERVICE)
        for attempt in range(30):
            try:
                code, data = request(3001, '/api/live-match/sessions', timeout=1)
                assert code == 200 and isinstance(data.get('sessions'), list), '服务尚未就绪'
                break
            except (AssertionError, OSError, ValueError, urllib.error.URLError, subprocess.SubprocessError):
                if attempt == 29:
                    raise
                time.sleep(.5)
        healthy = health()
        assert all(digest(ADMIN / name) == manifest['candidate'][name] for name in FILES), '启用源码哈希不一致'
        result = {'activated': True, 'backup': str(backup), 'databaseRestored': False, 'candidate': manifest['candidate'], **healthy}
        save(stage, 'activation.json', result)
        print(json.dumps(result, ensure_ascii=False))
    except BaseException:
        if changed:
            restore(stage, manifest, backup)
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('phase', choices=['verify', 'activate', 'rollback'])
    parser.add_argument('stage')
    args = parser.parse_args()
    stage = Path(args.stage).resolve()
    assert stage.parent == Path('/opt/ee2x/epoch-deployment') and stage.name.startswith('range-'), '非法暂存路径'
    manifest = json.loads((stage / 'manifest.json').read_text())
    if args.phase == 'rollback':
        backup = Path(json.loads((stage / 'activation.json').read_text())['backup'])
        assert backup.parent == Path('/opt/ee2x/backup') and backup.name.startswith('epoch-range-')
        print(json.dumps(restore(stage, manifest, backup), ensure_ascii=False))
    else:
        globals()[args.phase](stage, manifest)


if __name__ == '__main__':
    main()
