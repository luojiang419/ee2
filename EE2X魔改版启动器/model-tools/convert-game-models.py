import os
"""只读导入本机游戏NIF，保留真实网格/UV/法线/原贴图，输出隔离GLB。

依赖：python -m pip install --target tools/python-deps PyFFI==2.2.3
运行：python tools/convert-game-models.py
"""
from pathlib import Path
import hashlib
import inspect
import io
import json
import struct
import sys
import time

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ['EE2X_MODEL_CACHE']).resolve()
GAME = Path(os.environ['EE2X_GAME_ROOT']).resolve()
OUT = ROOT / 'public' / 'game-assets'
sys.path.insert(0, str(HERE / 'python-deps'))
if not hasattr(inspect, 'getargspec'):
    inspect.getargspec = inspect.getfullargspec
if not hasattr(time, 'clock'):
    time.clock = time.perf_counter
from pyffi.formats.nif import NifFormat

SOURCES = [
    ('ticonderoga', 'TiconderogaCruiser14.nifcache', '提康德罗加级 巡洋舰', 'naval', 11.3),
    ('tu160', 'tu160.nifcache', '图-160 战略轰炸机', 'aircraft', 11.2),
    ('leopard2a6', 'Leopard2A6.nifcache', '豹2A6 主战坦克', 'rigid', 9.5),
    ('type055', 'Ch055.nifcache', '055型 导弹驱逐舰', 'naval', 11.3),
    ('f22', 'F22A.nifcache', 'F-22 猛禽', 'aircraft', 9.6),
    ('j20', 'J20B.nifcache', '歼-20', 'aircraft', 10.4),
    ('f35', 'F35B.nifcache', 'F-35B 闪电 II', 'aircraft', 9.2),
    ('su57', 'Su57.nifcache', '苏-57', 'aircraft', 10.2),
    ('hq9', 'Hq9.nifcache', '红旗-9 防空系统', 'rigid', 9.8),
    ('shandong', 'Shandong.nifcache', '山东舰 航空母舰', 'rigid', 11.3),
    ('game99a', 'China_T99A.nifcache', '99A · 游戏原模型', 'rigid', 9.5),
    ('x47', 'X47.nifcache', 'X-47 无人机', 'aircraft', 10.2),
]


def text(value):
    return value.decode('utf-8', errors='replace') if isinstance(value, bytes) else str(value)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def convert(model_id, source, name, kind, target_length, file_index, resources=None, binding=None):
    path = file_index[source.lower()][0]
    data = NifFormat.Data()
    with (io.BytesIO(resources.read(source)) if resources else path.open('rb')) as stream:
        data.read(stream)
    meshes = []
    for root in data.roots:
        # Each NiAVObject instance occurs once in the normal scene tree.
        for shape in root.tree():
            if not isinstance(shape, NifFormat.NiTriBasedGeom) or not shape.data:
                continue
            # HQ9中的ball1是发射时独立显示的飞行弹体，静态运输展示不显示它。
            if model_id == 'hq9' and text(shape.name) == 'ball1':
                continue
            geo = shape.data
            if shape.flags & 1 or not len(geo.vertices):
                continue
            matrix = np.array(shape.get_transform(root).as_list(), dtype=np.float64)
            v = np.array([p.as_tuple() for p in geo.vertices], dtype=np.float64)
            v = (np.column_stack([v, np.ones(len(v))]) @ matrix)[:, :3]
            # NIF Z-up -> glTF Y-up, right handed; aircraft nose -Y becomes +Z.
            v = v[:, [0, 2, 1]] * [1, 1, -1]
            indices = np.array(list(geo.get_triangles()), dtype=np.uint32).reshape(-1)
            if not len(indices):
                continue
            normals = None
            # 原NIF可能含零尺度附件。奇异变换不能逆转法线，交给网格重算法线；顶点/UV仍保留。
            if len(geo.normals) == len(v) and abs(np.linalg.det(matrix[:3, :3])) > 1e-12:
                normals = np.array([p.as_tuple() for p in geo.normals]) @ np.linalg.inv(matrix[:3, :3]).T
                normals = normals[:, [0, 2, 1]] * [1, 1, -1]
                normals /= np.maximum(np.linalg.norm(normals, axis=1)[:, None], 1e-12)
            if np.linalg.det(matrix[:3, :3]) < 0:
                indices = indices.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
            uv = np.array([[p.u, p.v] for p in geo.uv_sets[0]]) if len(geo.uv_sets) else None
            tex_name = None
            for prop in shape.properties:
                if isinstance(prop, NifFormat.NiTexturingProperty) and prop.has_base_texture and prop.base_texture.source:
                    candidate = text(prop.base_texture.source.file_name).replace('\\', '/').split('/')[-1]
                    # 部分旧模型在有效贴图后附带作者电脑的截断目录。
                    if Path(candidate).suffix.lower() in {'.tga','.dds','.bmp','.png','.jpg','.jpeg','.texcache'}:
                        tex_name = candidate
            glass = 'glass' in (text(shape.name) + ' ' + (tex_name or '')).lower()
            meshes.append({'name': text(shape.name), 'v': v, 'n': normals, 'uv': uv,
                           'indices': indices, 'texture': tex_name, 'glass': glass})
    if not meshes:
        raise ValueError(f'没有可用可见网格：{path}')
    all_v = np.concatenate([m['v'] for m in meshes])
    low, high = all_v.min(0), all_v.max(0)
    scale = target_length / max(high - low)
    center = (high + low) / 2
    center[1] = low[1]
    blob = bytearray()
    gltf = {'asset': {'version': '2.0', 'generator': 'EE2X isolated NIF importer / PyFFI 2.2.3'},
            'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'materials': [],
            'textures': [], 'images': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
            'accessors': [], 'bufferViews': [], 'buffers': [],
            'extras': {'sourceFile': str(path.relative_to(GAME)), 'sourceSha256': digest(path),
                       'originalGeometry': True, 'normalOrMetalRoughMapsInSource': False}}

    if binding:
        gltf['extras']['presetBinding']=binding

    def view(raw, target=None):
        while len(blob) % 4:
            blob.append(0)
        index = len(gltf['bufferViews'])
        item = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw)}
        if target:
            item['target'] = target
        gltf['bufferViews'].append(item)
        blob.extend(raw)
        return index

    def accessor(values, type_name, indices=False):
        a = np.asarray(values, dtype='<u4' if indices else '<f4')
        item = {'bufferView': view(a.tobytes(), 34963 if indices else 34962),
                'componentType': 5125 if indices else 5126, 'count': len(a), 'type': type_name}
        if type_name == 'VEC3':
            item.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        gltf['accessors'].append(item)
        return len(gltf['accessors']) - 1

    textures, texture_info = {}, []
    archive_textures = resources
    for m in meshes:
        texture_name = m['texture']
        if texture_name and texture_name.lower() not in textures:
            candidates = file_index.get(texture_name.lower(), [])
            if not candidates and archive_textures is None:
                from game_resources import GameResources
                archive_textures = GameResources()
            texture_source = resources if candidates else archive_textures
            texture_path = candidates[0] if candidates else None
            with (texture_source.image(texture_name, NifFormat) if texture_source else Image.open(texture_path)) as im:
                # Team-color alpha in old diffuse maps is not physical transparency.
                image = im.convert('RGB')
                stream = io.BytesIO()
                image.save(stream, format='PNG')
                img_index = len(gltf['images'])
                gltf['images'].append({'bufferView': view(stream.getvalue()), 'mimeType': 'image/png', 'name': texture_name})
                textures[texture_name.lower()] = len(gltf['textures'])
                gltf['textures'].append({'sampler': 0, 'source': img_index})
                texture_info.append({'name': texture_name, 'width': im.width, 'height': im.height,
                                     'source': str(texture_path.relative_to(GAME)) if texture_path else texture_source.origin(texture_name),
                                     'sha256': hashlib.sha256(texture_source.read(texture_name)).hexdigest() if texture_source else digest(texture_path)})
        name_lower = m['name'].lower()
        rubber = any(x in name_lower for x in ['track', 'tire', 'tyre', 'rubber'])
        pbr = {'baseColorFactor': [1, 1, 1, .5 if m['glass'] else 1],
               'metallicFactor': .05 if rubber else .4,
               'roughnessFactor': .82 if rubber else .58}
        if texture_name:
            pbr['baseColorTexture'] = {'index': textures[texture_name.lower()]}
        mat = {'name': m['name'], 'pbrMetallicRoughness': pbr, 'doubleSided': m['glass']}
        if m['glass']:
            pbr.update(metallicFactor=.25, roughnessFactor=.15)
            mat['alphaMode'] = 'BLEND'
        mat_index = len(gltf['materials'])
        gltf['materials'].append(mat)
        vertices = (m['v'] - center) * scale
        attributes = {'POSITION': accessor(vertices, 'VEC3')}
        if m['n'] is not None:
            attributes['NORMAL'] = accessor(m['n'], 'VEC3')
        if m['uv'] is not None:
            attributes['TEXCOORD_0'] = accessor(m['uv'], 'VEC2')
        mesh_index = len(gltf['meshes'])
        gltf['meshes'].append({'name': m['name'], 'primitives': [{'attributes': attributes,
                              'indices': accessor(m['indices'], 'SCALAR', True), 'material': mat_index}]})
        gltf['scenes'][0]['nodes'].append(len(gltf['nodes']))
        gltf['nodes'].append({'mesh': mesh_index, 'name': m['name']})
    while len(blob) % 4:
        blob.append(0)
    gltf['buffers'] = [{'byteLength': len(blob)}]
    encoded = json.dumps(gltf, separators=(',', ':'), ensure_ascii=True).encode()
    encoded += b' ' * ((-len(encoded)) % 4)
    result = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(encoded) + 8 + len(blob))
    result += struct.pack('<II', len(encoded), 0x4E4F534A) + encoded
    result += struct.pack('<II', len(blob), 0x004E4942) + blob
    if archive_textures is not None and archive_textures is not resources:
        archive_textures.close()
    dest = OUT / f'{model_id}.glb'
    temporary=dest.with_suffix('.glb.tmp')
    temporary.write_bytes(result)
    temporary.replace(dest)
    report = {'id': model_id, 'name': name, 'kind': kind, 'file': dest.name,
              'source': str(path.relative_to(GAME)), 'sourceSha256': digest(path),
              'glbSha256': digest(dest), 'parts': len(meshes),
              'vertices': sum(len(m['v']) for m in meshes),
              'triangles': sum(len(m['indices']) // 3 for m in meshes),
              'height': float((high[1] - low[1]) * scale), 'textures': texture_info,
              'assembly': 'source-mesh-parts' if len(meshes) > 1 else 'whole-model-entry',
              'sourcePBRMaps': False, 'bytes': len(result)}
    if binding:
        report.update(bindingRevision=binding['revision'],presetBinding=binding)
    print(json.dumps({k: report[k] for k in ['id', 'parts', 'triangles', 'height', 'bytes']}), flush=True)
    return report


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    index = {}
    for p in GAME.rglob('*'):
        if p.is_file() and p.suffix.lower() in ['.nifcache', '.tga', '.dds']:
            index.setdefault(p.name.lower(), []).append(p)
    reports = [convert(*spec, index) for spec in SOURCES]
    (OUT / 'manifest.json').write_text(json.dumps({'sourceRoot': str(GAME), 'models': reports},
                                                ensure_ascii=False, indent=2), encoding='utf-8')
