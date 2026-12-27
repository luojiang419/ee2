"""通过正式资源服务测量预设GLB；不修改原游戏文件，不将文件大小冒充进程内存。"""
import ast
import hashlib
import json
import struct
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT.parents[2] / '临时验收/20261025-控制条与模型占用'
CACHE = EVIDENCE / 'clean-model-cache'


def measure(data, identifier, name, route):
    assert data[:4] == b'glTF'
    length = struct.unpack_from('<I', data, 12)[0]
    document = json.loads(data[20:20 + length])
    binary = data[28 + length:]
    textures, decoded, mipmapped = [], 0, 0
    for entry in document.get('images', []):
        view = document['bufferViews'][entry['bufferView']]
        start = view.get('byteOffset', 0)
        raw = binary[start:start + view['byteLength']]
        assert raw[:8] == b'\x89PNG\r\n\x1a\n', '需要补充非PNG贴图尺寸解析'
        width, height = struct.unpack_from('>II', raw, 16)
        decoded += width * height * 4
        w, h = width, height
        total = 0
        while True:
            total += w * h * 4
            if w == h == 1:
                break
            w, h = max(1, w // 2), max(1, h // 2)
        mipmapped += total
        textures.append({'name': entry.get('name', ''), 'width': width, 'height': height,
                         'encodedBytes': len(raw), 'rgbaWithMipsBytes': total})
    geometry = sum(view['byteLength'] for view in document['bufferViews'] if view.get('target') in (34962, 34963))
    triangles = sum(document['accessors'][primitive['indices']]['count'] // 3
                    for mesh in document['meshes'] for primitive in mesh['primitives'])
    return {'id': identifier, 'name': name, 'route': route, 'glbBytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(),
            'source': document.get('extras', {}).get('sourceFile'), 'triangles': triangles, 'meshes': len(document['meshes']),
            'geometryBufferBytes': geometry, 'encodedTextureBytes': sum(t['encodedBytes'] for t in textures),
            'rgbaBaseBytes': decoded, 'rgbaWithMipsBytes': mipmapped, 'baseGeometryAndTextureBytes': geometry + mipmapped,
            'textures': textures}


def main():
    base = json.loads((CACHE / 'browser-service.json').read_text(encoding='utf-8'))['url']
    tree = ast.parse((ROOT / 'model-tools/convert-game-models.py').read_text(encoding='utf-8'))
    sources = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'SOURCES' for t in n.targets))
    presets = []
    for identifier, _, name, _, _ in sources:
        route = '/game-assets/' + identifier + '.glb'
        with urlopen(base + route, timeout=180) as response:
            presets.append(measure(response.read(), identifier, name, route))
        print(identifier, presets[-1]['glbBytes'], flush=True)
    dependencies = []
    for identifier, name in [('type055a', '055A驱逐舰'), ('type054a', '054A护卫舰'), ('j15', '歼15舰载机'),
                             ('fujian', '福建舰'), ('kj2000', '空警2000'), ('support', '补给舰')]:
        route = '/carrier-cinema/' + identifier + '.glb'
        with urlopen(base + route, timeout=180) as response:
            dependencies.append(measure(response.read(), identifier, name, route))
    total = sum(row['glbBytes'] for row in presets)
    extra = sum(row['glbBytes'] for row in dependencies)
    carrier = next(row['glbBytes'] for row in presets if row['id'] == 'shandong') + extra
    disk = {}
    for label, folder in [('backgroundCopies', EVIDENCE / 'backgrounds/models'), ('conversions', CACHE / 'public/game-assets'),
                          ('carrierDependencies', CACHE / 'public/carrier-cinema'), ('aircraftEffects', CACHE / 'public/armory/aircraft-effects'), ('icons', CACHE / 'public/game-icons'),
                          ('catalogMetadata', CACHE / 'public/game-library'), ('armoryMetadata', CACHE / 'public/armory'),
                          ('serviceScripts', CACHE / 'service-tools')]:
        files = [p for p in folder.rglob('*') if p.is_file()] if folder.exists() else []
        disk[label] = {'files': len(files), 'bytes': sum(p.stat().st_size for p in files)}
    plugin=json.loads((ROOT/'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))['models']
    runtime={'zipBytes':plugin['bytes'],'expandedBytes':sum(f['bytes'] for f in plugin['files']),'files':len(plugin['files'])}
    cache_ceiling=2*sum(sorted((r['glbBytes'] for r in presets),reverse=True)[:10])+extra
    report = {'sharedModelRuntime':runtime,'modelGlbCacheCeilingBytes':cache_ceiling,'unit': 'MiB = 1,048,576 bytes', 'presets': presets, 'carrierDependencies': dependencies,
              'totals': {'presetFiles': len(presets), 'presetGlbBytes': total, 'carrierExtraBytes': extra,
                         'allUniqueGlbBytes': total + extra, 'carrierSceneGlbBytes': carrier,
                         'largestTenPresetGlbBytes': sum(sorted((r['glbBytes'] for r in presets), reverse=True)[:10]),
                         'baseGeometryAndTexturesBytes': sum(r['baseGeometryAndTextureBytes'] for r in presets + dependencies)},
              'isolatedCacheAfterAudit': disk,
              'limits': ['GLB已包含原贴图，不应再次把贴图文件相加。', '几何+RGBA/mipmap仅为基础数据理论量，不是实际进程内存或显存峰值。',
                         '装配分组克隆、模板/实例、编队、材质、海面和后处理还会额外占用。',
                         '磁盘最多10个背景副本；航母六项依赖与页面内存模板不受该十项限制。']}
    (EVIDENCE / 'preset-model-sizes.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    lines = ['# 预设模型占用实测', '', 'GLB包含原贴图；MiB按1,048,576字节换算。', '',
             '| 预设 | GLB（MiB） | 原三角面 | 基础几何+贴图/mipmap（MiB，理论量） |', '|---|---:|---:|---:|']
    for row in presets:
        lines.append(f"| {row['name']} | {row['glbBytes']/1048576:.3f} | {row['triangles']:,} | {row['baseGeometryAndTextureBytes']/1048576:.2f} |")
    lines += ['', f'12个主模型合计：{total/1048576:.3f} MiB。', f'航母额外六种模型：{extra/1048576:.3f} MiB；航母整套场景：{carrier/1048576:.3f} MiB。',
              f'全部预设及航母依赖共18个GLB：{(total+extra)/1048576:.3f} MiB。', '', '| 航母依赖 | GLB（MiB） |', '|---|---:|']
    lines += [f"| {row['name']} | {row['glbBytes']/1048576:.3f} |" for row in dependencies]
    lines += ['', '## 磁盘与内存的区别', '',
              '模型从用户已安装的游戏只读转换，GLB不打入基础安装器。后台同时保留转换GLB与独立背景副本时，磁盘通常约两份模型文件；另有图标、JSON元数据与航母依赖。',
              '最近10项限制针对背景副本；航母CG的6种依赖单独缓存。十二艘舰和多架飞机会复用模型，不会在磁盘按舰艇或飞机数量重复保存GLB。',
              'RGBA8贴图及mipmap、网格缓冲的理论字节量已列出，但不能代替整个启动器内存/显存的实际测量。编队共享几何与贴图；模板和展示实例、装配分组、渲染目标及WebView仍有额外占用。',
              f'按最大的10个主模型两份副本及单份航母依赖计算，模型GLB缓存约{cache_ceiling/1048576:.2f} MiB，另有元数据、图标和脚本。',
              f'独立模型读取组件为共用开销：下载ZIP {runtime["zipBytes"]/1048576:.2f} MiB，清单内解包文件共{runtime["expandedBytes"]/1048576:.2f} MiB（{runtime["files"]}项），不应按预设数量重复计算。若保留下载ZIP与解包目录，两者都会占磁盘。',
              '实际缓存示例只来自本次隔离验收目录，不代表用户电脑现有缓存或全盘空间。']
    (EVIDENCE / '预设模型占用分析.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(json.dumps(report['totals'], ensure_ascii=False))


if __name__ == '__main__':
    main()
