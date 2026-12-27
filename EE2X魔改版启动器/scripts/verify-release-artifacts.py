"""核验精简NSIS完整包和Stored更新包、旧客户端公钥及全部受管资源。"""
from pathlib import Path
import argparse,base64,hashlib,json,subprocess,tomllib,zipfile
import minisign
ROOT=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser();parser.add_argument('--evidence-dir',type=Path,required=True)
parser.add_argument('--previous-config',type=Path,required=True);args=parser.parse_args()
out=args.evidence_dir.resolve();out.mkdir(parents=True,exist_ok=True)
config=json.loads((ROOT/'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
previous=json.loads(args.previous_config.read_text(encoding='utf-8'))
version=config['version'];stem=f"{config['productName']}_{version}_x64-setup"
assert json.loads((ROOT/'package.json').read_text())['version']==version
cargo=tomllib.loads((ROOT/'src-tauri/Cargo.toml').read_text())
lock=tomllib.loads((ROOT/'src-tauri/Cargo.lock').read_text())
assert cargo['package']['version']==version
assert next(p for p in lock['package'] if p['name']==cargo['package']['name'])['version']==version
assert previous['plugins']['updater']['pubkey']==config['plugins']['updater']['pubkey']
full=ROOT/'output'/f'{stem}.exe';package=ROOT/'output'/f'{stem}.nsis.zip';signature=package.with_suffix('.zip.sig')
key=minisign.PublicKey.from_base64(base64.b64decode(previous['plugins']['updater']['pubkey']).decode().splitlines()[1])
key.verify_file(package,minisign.Signature.from_file(signature))
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
with zipfile.ZipFile(package) as z:
    assert all(i.compress_type==zipfile.ZIP_STORED for i in z.infolist())
    assert z.testzip() is None
    assert z.namelist()==[f'{stem}.exe']
    embedded=out/'update-installer.exe';embedded.write_bytes(z.read(z.namelist()[0]))
expected={}
for pattern in config['bundle']['resources']:
    for p in (ROOT/'src-tauri').glob(pattern):
        if p.is_file():expected[str(p.relative_to(ROOT/'src-tauri')).replace('\\','/')]=digest(p)
binary=ROOT/'src-tauri/target/release/ee2x_mod_launcher.exe'
binary_hash=digest(binary)
raw_binary=binary.read_bytes()
seven=ROOT/'src-tauri/resources/media-tools/7z.exe'
def inspect(name,installer):
    dest=out/f'extracted-{name}';dest.mkdir(exist_ok=True)
    run=subprocess.run([str(seven),'x','-y',str(installer),'-o'+str(dest)],capture_output=True,text=True,errors='replace')
    assert run.returncode==0,run.stdout+run.stderr
    packed=dest/'ee2x_mod_launcher.exe';packed_bytes=packed.read_bytes()
    # Tauri将包内标记写成NSS，打包结束后把target中的标记复原为UNK；只允许这一处三字节差异。
    marker=b'__TAURI_BUNDLE_TYPE_VAR_'
    if packed_bytes!=raw_binary:
        assert raw_binary.count(marker+b'UNK')==1
        assert packed_bytes==raw_binary.replace(marker+b'UNK',marker+b'NSS',1)
    resources={str(p.relative_to(dest)).replace('\\','/'):digest(p) for p in (dest/'resources').rglob('*') if p.is_file()}
    assert resources==expected,{'missing':list(expected.keys()-resources.keys()),'extra':list(resources.keys()-expected.keys())}
    assert not any(p.suffix.lower()=='.glb' for p in dest.rglob('*'))
    assert not any(p.name.lower() in ['ffmpeg.exe','segra.exe'] for p in dest.rglob('*'))
    return {'bytes':installer.stat().st_size,'sha256':digest(installer),'resourceCount':len(resources),
        'mainExeSha256':digest(packed),'buildExeSha256':binary_hash,'tauriBundleMarkerVerified':True}
report={'version':version,'full':inspect('full',full),'updater':inspect('updater',embedded),
    'updaterBytes':package.stat().st_size,'updaterSha256':digest(package),
    'signatureVerified':True,'signatureVerifiedWithExistingClientPublicKey':True,'storedZip':True,
    'managedFiles':len(expected)+1,'nativeBridgeIncluded':'mod native_lobby_bridge' in (ROOT/'src-tauri/src/lib.rs').read_text(encoding='utf-8')}
assert report['full']['mainExeSha256']==report['updater']['mainExeSha256']
(out/'release-local-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
