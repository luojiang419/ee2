from pathlib import Path
import json,hashlib,re,pefile
ROOT=Path(__file__).resolve().parent.parent
EVIDENCE=ROOT / 'output' / '临时验收/20261025-烽火长卷正式发布'
def main():
    package=json.loads((ROOT/'package.json').read_text(encoding='utf-8'));assert package['version']=='2.1.0'
    exe=ROOT/'src-tauri/target/release/ee2x_mod_launcher.exe';pe=pefile.PE(str(exe));info=pe.VS_FIXEDFILEINFO[0]
    version='.'.join(map(str,[info.FileVersionMS>>16,info.FileVersionMS&65535,info.FileVersionLS>>16]));assert version=='2.1.0'
    assert re.search(r'\[\[package\]\]\nname = "ee2x_yuanhang_launcher"\nversion = "2.1.0"',(ROOT/'src-tauri/Cargo.lock').read_text(encoding='utf-8'))
    source=ROOT/'public/loading/war-chronicle.html';built=ROOT/'dist/loading/war-chronicle.html';assert source.read_bytes()==built.read_bytes()
    text=source.read_text(encoding='utf-8');design=json.loads((ROOT/'src/loading/design-source.json').read_text(encoding='utf-8'))
    assert hashlib.sha256(text.encode()).hexdigest()==design['playerSha256'];assert 'background:#0b191e' in text
    compiled=''.join(f.read_text(encoding='utf-8') for f in (ROOT/'dist/assets').glob('*.js'));assert design['playerSha256'][:16] in compiled;assert 'armory-model-loading' in compiled
    for name in ['loading-integration-verification.json','real-model-fade-verification.json']:assert json.loads((EVIDENCE/name).read_text(encoding='utf-8'))['passed']
    assert json.loads((ROOT / 'output' / '临时验收/20261025-武备库两栏布局/two-column-layout-verification.json').read_text(encoding='utf-8'))['passed']
    result={'passed':True,'version':version,'sixMetadataAndPeVersion':True,'loadingBytes':source.stat().st_size,'loadingRawSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'canonicalPlayerSha256':design['playerSha256'],'designSha256':design['sha256'],'cacheVersionInProduction':True,'twoColumnAndFadeChecks':True,'exeSha256':hashlib.sha256(exe.read_bytes()).hexdigest()}
    (EVIDENCE/'version-and-assets-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(result,ensure_ascii=False))
if __name__=='__main__':main()
