import os
"""只读适配EE2X中标记10.2、实际采用10.1字段布局的缓存资源。"""
import io
import logging
import struct


def read_nif(raw, nif):
    logger = logging.getLogger('pyffi.nif.data')
    disabled = logger.disabled
    try:
        logger.disabled = True
        data = nif.Data()
        data.read(io.BytesIO(raw))
        return data
    except Exception:
        header_end = raw.find(b'\n') + 1
        if not raw.startswith(b'Gamebryo File Format, Version 10.2.0.0\n') or raw[header_end:header_end+4] != struct.pack('<I', 0x0a020000):
            raise
    finally:
        logger.disabled = disabled

    # 仅在内存中采用原游戏缓存的实际字段布局；不修改游戏源文件。
    normalized = raw[:header_end].replace(b'10.2.0.0', b'10.1.0.0') + struct.pack('<I', 0x0a010000) + raw[header_end+4:]
    original = nif.NiGeometry.read

    def geometry_read(self, stream, data):
        original(self, stream, data)
        if stream.read(4) != bytes(4):
            raise ValueError('EE2X几何扩展字段校验失败')

    # 导出器运行于独立Python进程；补充字段读取仅在本次解码期间生效。
    nif.NiGeometry.read = geometry_read
    try:
        data = nif.Data()
        stream = io.BytesIO(normalized)
        data.read(stream)
        if stream.tell() != len(normalized):
            raise ValueError('EE2X模型尾部校验失败')
        data.ee2x_compatibility = '10.2-header/10.1-layout/geometry-extension'
        return data
    finally:
        nif.NiGeometry.read = original
