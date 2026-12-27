import os
"""游戏松散目录与ZIP统一只读资源索引。"""
from pathlib import Path
import io
import json
import struct
import zipfile
import hashlib
import tempfile
import zlib
from PIL import Image
from ee2_nif import read_nif
from model_cache_support import atomic_json
from source_store import SourceStore

ROOT = Path(os.environ['EE2X_MODEL_CACHE']).resolve()
GAME = Path(os.environ['EE2X_GAME_ROOT']).resolve()
INDEX = ROOT / 'public/armory/resource-index.json'


def game_files():
    # 保留Path.rglob原有遍历顺序，避免改变同名松散资产的覆盖优先级。
    # 缓存目录的任何文件均不加入索引，也不作为模型、纹理或图标来源。
    # Path.rglob('*')按“父目录的所有子目录，再深入”列出各目录内容。
    # 保留这一覆盖顺序，同时从walk入口剪掉缓存树。
    excluded={'.ee2x-cache','.segra-cache'}
    with os.scandir(GAME) as entries:
        for entry in entries:
            if entry.name.lower() not in excluded:yield Path(entry.path)
    for directory,dirs,_ in os.walk(GAME):
        if Path(directory)==GAME:dirs[:]=[name for name in dirs if name.lower() not in excluded]
        for name in dirs:
            child=Path(directory)/name
            if child.is_symlink():continue
            with os.scandir(child) as entries:
                for entry in entries:yield Path(entry.path)



class GameResources:
    def __init__(self, rebuild=False):
        self._archives = {}
        self.source_store=SourceStore(GAME)
        if not rebuild:
            try:
                self.items = json.loads(INDEX.read_text(encoding='utf-8'))
                return
            except (OSError, ValueError):
                pass
        self.items = {}
        extensions = {'.nif', '.nifcache', '.kf', '.tga', '.dds', '.texcache', '.bmp', '.png', '.jpg', '.jpeg'}
        for folder in ['zips', 'zips_ee2x']:
            for path in sorted((GAME / folder).glob('*.zip')):
                if any(x in path.name.lower() for x in ['sound', 'music', 'font', 'campaign']):
                    continue
                with zipfile.ZipFile(path) as archive:
                    for member in archive.namelist():
                        if Path(member).suffix.lower() in extensions:
                            self.items[Path(member).name.lower()] = {'archive': path.relative_to(GAME).as_posix(), 'member': member}
        for path in game_files():
            if path.is_file() and path.suffix.lower() in extensions:
                self.items[path.name.lower()] = {'file': path.relative_to(GAME).as_posix()}
        INDEX.parent.mkdir(parents=True, exist_ok=True)
        atomic_json(INDEX, self.items)

    def resolve(self, name, regional=True):
        name = Path(name.replace('\\', '/')).name.lower()
        names = [name]
        if name.endswith('.nif'):
            names += [name[:-4] + '.nifcache']
            if regional:
                names += [name[:-4] + suffix + '.nifcache' for suffix in ['_we', '_fe', '_am', '_me', '_af']]
        if name.endswith(('.tga', '.dds', '.bmp', '.png', '.jpg', '.jpeg')):
            stem = Path(name).stem
            names += [stem + suffix for suffix in ['.texcache', '.tga', '.dds', '.bmp', '.png'] if stem + suffix != name]
            if regional:
                names += [Path(name).stem + suffix + '.texcache' for suffix in ['_we','_fe','_am','_me','_af']]
        for candidate in names:
            if candidate in self.items:
                return candidate
        return ''

    def read(self, name):
        key = self.resolve(name)
        if not key:
            raise FileNotFoundError(f'游戏缺少资源：{name}')
        item = self.items[key]
        try:return self.source_store.read(key,item)
        except PermissionError:pass  # 只读游戏目录仍可展示，完整建立入口会明确报告写入失败。
        if 'file' in item:
            return (GAME / item['file']).read_bytes()
        archive_path = GAME / item['archive']
        archive = self._archives.get(item['archive'])
        if archive is None:
            archive = self._archives[item['archive']] = zipfile.ZipFile(archive_path)
        info = archive.getinfo(item['member'])
        stat = archive_path.stat()
        key = hashlib.sha256(json.dumps([item, stat.st_size, stat.st_mtime_ns, info.CRC, info.file_size], sort_keys=True).encode()).hexdigest()
        target = ROOT / 'raw-resources' / (key + '.bin')
        try:
            raw = target.read_bytes()
            if len(raw) == info.file_size and zlib.crc32(raw) == info.CRC:
                return raw
        except OSError:
            pass
        raw = archive.read(info)
        target.parent.mkdir(parents=True, exist_ok=True)
        # 多个转换进程可同时读同一ZIP；唯一临时文件避免半成品和互相覆盖暂存。
        handle, stage = tempfile.mkstemp(dir=target.parent, suffix='.tmp')
        try:
            with os.fdopen(handle, 'wb') as stream:
                stream.write(raw)
            os.replace(stage, target)
        finally:
            if os.path.exists(stage):
                os.unlink(stage)
        return raw

    def prepare_source_store(self):
        return self.source_store.prepare(self.items)

    def close(self):
        self.source_store.close()
        for archive in self._archives.values():
            archive.close()
        self._archives.clear()

    def __del__(self):
        self.close()

    def origin(self, name):
        item = self.items.get(self.resolve(name), {})
        return item.get('file') or item.get('archive', '') + ':' + item.get('member', '')

    def image(self, name, nif_format=None):
        raw = self.read(name)
        try:
            return Image.open(io.BytesIO(raw)).convert('RGBA')
        except Exception:
            if nif_format is None:
                raise
        data = read_nif(raw, nif_format)
        pixel = next((b for b in data.get_global_iterator() if isinstance(b, (nif_format.NiPixelData, nif_format.NiPersistentSrcTextureRendererData))), None)
        if pixel is None or not len(pixel.mipmaps):
            raise ValueError(f'无法解码原贴图：{name}')
        w, h = pixel.mipmaps[0].width, pixel.mipmaps[0].height
        payload = bytes(pixel.pixel_data[0])
        fmt = int(pixel.pixel_format)
        if fmt in [4, 5, 6]:
            fourcc = {4: b'DXT1', 5: b'DXT3', 6: b'DXT5'}[fmt]
            pf = struct.pack('<II4sIIIII', 32, 4, fourcc, 0, 0, 0, 0, 0)
            linear = max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * (8 if fmt == 4 else 16)
        elif fmt in [0, 1]:
            masks = [int(pixel.red_mask), int(pixel.green_mask), int(pixel.blue_mask), int(pixel.alpha_mask)]
            bits = int(pixel.bits_per_pixel) or (32 if fmt == 1 else 24)
            if not any(masks):
                masks = [255, 65280, 16711680, 4278190080 if bits == 32 else 0]
            pf = struct.pack('<IIIIIIII', 32, 65 if fmt == 1 else 64, 0, bits, *masks)
            linear = w * h * bits // 8
        else:
            raise ValueError(f'原贴图编码暂不支持：{name} ({fmt})')
        header = b'DDS ' + struct.pack('<IIIIIII', 124, 0x81007, h, w, linear, 0, 1) + bytes(44) + pf + struct.pack('<IIIII', 0x1000, 0, 0, 0, 0)
        return Image.open(io.BytesIO(header + payload[:linear])).convert('RGBA')
