"""将已构建程序及声明资源交付为本地候选，不安装、不上传、不会携带RAD或用户数据。"""
from pathlib import Path
import hashlib
import json
import shutil
import argparse

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'output/武备库与游戏背景设置-20261025'
EVIDENCE = ROOT / 'output' / '临时验收/20261025-武备库与游戏背景设置'


def sha(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def main():
    global OUTPUT, EVIDENCE
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir',type=Path,default=OUTPUT)
    parser.add_argument('--evidence-dir',type=Path,default=EVIDENCE)
    args=parser.parse_args()
    OUTPUT=args.output_dir.resolve(); EVIDENCE=args.evidence_dir.resolve()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    executable = ROOT / 'src-tauri/target/release/ee2x_mod_launcher.exe'
    assert executable.is_file(), '请先完成tauri release构建'
    shutil.copy2(executable, OUTPUT / executable.name)
    config = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
    files = [OUTPUT / executable.name]
    for pattern in config['bundle']['resources']:
        sources = sorted((ROOT / 'src-tauri').glob(pattern))
        assert sources, f'缺失声明资源：{pattern}'
        for source in sources:
            if not source.is_file():
                continue
            relative = source.relative_to(ROOT / 'src-tauri')
            target = OUTPUT / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            assert sha(source) == sha(target)
            files.append(target)
    assert not list(OUTPUT.rglob('radvideo*.exe')), '禁止再分发RAD工具'
    assert not list(OUTPUT.rglob('config.json')), '不得打包用户配置'
    (OUTPUT / '使用说明.md').write_text(f'''# 游戏背景编辑本地候选

版本保持{config['version']}，仅本地候选，未发布线上、未安装覆盖。

请先退出旧启动器，再运行同目录的ee2x_mod_launcher.exe；保留resources目录。

- 武备库：读取动画覆盖名称、属性与模型整个预览框，并在就绪后淡出。
- 更换背景：新增地面模型与99A同类四周汇聚装配，原机械网格优先保留。
- 游戏设置 → 背景设置：分别选择图片或视频应用为游戏启动影片、游戏主菜单循环背景；图片可选3/5/10/15/30秒。
- “播放启动动画”开关独立控制是否播放启动影片；无需准备转换工具，关闭时保留现有影片。更换或恢复背景不会自动改变开关。
- 选择视频后自动打开编辑器：在16:9取景框中拖动画面，使用100%–400%缩放与水平/垂直位置控件选取区域；时间轴双端、秒数输入和当前位置按钮设置出入点，支持循环预览和重新裁剪。无法直接播放的格式自动使用逐帧预览。
- 首次使用需阅读并同意RAD工具许可，再点击“下载并准备转换工具”。缺少的FFmpeg和RAD工具从魔塔自动补齐，首次约36.5MB，已安装工具复用。RAD限制个人非商业用途，商业使用需另行取得许可。
- 应用/恢复前退出游戏。原始视频按游戏目录独立备份，支持恢复原版；媒体转换失败不替换游戏文件。启动动画开关同步维护游戏与UP启动器两份配置。
- 源视频最大64GB，可从长视频中截取0.1–180秒；输出1280×720、24fps、Bink1。视频按编辑框取景，图片按比例补边。菜单背景静音，启动视频可保留音轨。

游戏媒体位置与证据见工作区DOC/游戏背景视频分析-20261025.md。本轮已验证真实转码、备份恢复及游戏原DLL逐帧解码；未观察完整游戏窗口播放。此候选不会自动替换用户游戏背景，需在设置内主动应用。

工具目录为应用数据目录/game-background-tools；按游戏目录保存的原件位于应用数据目录/game-backgrounds。恢复原版前不要手工删除这些备份。
''', encoding='utf-8')
    records = [{'path': str(file.relative_to(OUTPUT)), 'size': file.stat().st_size, 'sha256': sha(file)} for file in files]
    manifest = {'candidate': str(OUTPUT / executable.name), 'version': config['version'], 'resources': len(files) - 1,
                'radRedistributed': False, 'installed': False, 'published': False, 'files': records}
    (OUTPUT / '文件校验.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    (EVIDENCE / 'candidate-delivery.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'candidate': manifest['candidate'], 'resources': manifest['resources'], 'exeSha256': records[0]['sha256']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
