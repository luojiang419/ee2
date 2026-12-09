"""将NASA原始夜光影像切片；只降采样底图和裁切，不生成虚构城市灯光。"""
from pathlib import Path
import argparse
import hashlib
import json
from PIL import Image

SOURCE_SHA256 = '230aac448ae68c358be433dd518888cccb3a85ccf66f7b44326441c324ad6725'
SOURCE_URL = 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg'
SOURCE_PAGE = 'https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/'


def prepare(source, destination):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == SOURCE_SHA256, 'NASA夜光影像SHA不符'
    Image.MAX_IMAGE_PIXELS = 100_000_000
    destination.mkdir(parents=True, exist_ok=True)
    folder = destination/'earth-night-hd'
    folder.mkdir(exist_ok=True)
    entries = []
    with Image.open(source) as image:
        assert image.size == (13500, 6750), '原图尺寸不符'
        image.resize((4096, 2048), Image.Resampling.LANCZOS).save(destination/'earth-night-base.jpg', quality=94, subsampling=0, optimize=True)
        for row in range(3):
            for column in range(6):
                path = folder/f'{row}-{column}.jpg'
                # 额外两像素边缘供光晕采样，UV只显示内部，避免分块接缝。
                left, top = column*2250, row*2250
                box = (max(0,left-2), max(0,top-2), min(13500,left+2252), min(6750,top+2252))
                image.crop(box).save(path, quality=94, subsampling=0, optimize=True)
                entries.append({'id':f'{row}-{column}', 'west':column*60-180, 'east':(column+1)*60-180,
                                'north':90-row*60, 'south':30-row*60,
                                'uvInset':[(left-box[0])/(box[2]-box[0]), (box[3]-top-2250)/(box[3]-box[1]),
                                           2250/(box[2]-box[0]), 2250/(box[3]-box[1])],
                                'width':box[2]-box[0], 'height':box[3]-box[1],
                                'url':f'data/earth-night-hd/{path.name}', 'bytes':path.stat().st_size,
                                'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    manifest = {'source':SOURCE_URL, 'sourcePage':SOURCE_PAGE, 'sourceSha256':SOURCE_SHA256,
                'sourceSize':[13500,6750], 'attribution':'NASA Earth Observatory / Black Marble 2016 / Suomi NPP VIIRS',
                'base':'data/earth-night-base.jpg', 'baseSize':[4096,2048], 'tiles':entries}
    (destination/'earth-night-hd.json').write_bytes(json.dumps(manifest,ensure_ascii=False,indent=2).encode('utf-8'))
    print(json.dumps({'tiles':len(entries),'totalBytes':sum(t['bytes'] for t in entries)}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--destination',type=Path,default=Path(__file__).resolve().parent/'static/data')
    args = parser.parse_args()
    prepare(args.source,args.destination)
