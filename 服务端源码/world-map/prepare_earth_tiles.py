"""从已验证NASA原图生成本地底图与按视野加载的高清纹理；不对低清图做放大。"""
from pathlib import Path
import argparse
import hashlib
import json
from PIL import Image

SOURCE_SHA256 = 'd225f1f35a6448a4d1d8f6de6e48f3433e470085b70a35800e64f384f269a7b0'
SOURCE_URL = 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg'
SOURCE_PAGE = 'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/'


def prepare(source, destination):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == SOURCE_SHA256, 'NASA影像哈希不符'
    Image.MAX_IMAGE_PIXELS = 250_000_000
    destination.mkdir(parents=True, exist_ok=True)
    tiles = destination/'earth-hd'
    tiles.mkdir(exist_ok=True)
    with Image.open(source) as image:
        assert image.size == (21600,10800), '原图分辨率不符'
        image.resize((4096,2048),Image.Resampling.LANCZOS).save(destination/'earth-hd-base.jpg',quality=92,subsampling=0,optimize=True)
        entries = []
        for row in range(6):
            for column in range(12):
                path = tiles/f'{row}-{column}.jpg'
                image.crop((column*1800,row*1800,(column+1)*1800,(row+1)*1800)).save(path,quality=92,subsampling=0,optimize=True)
                entries.append({'id':f'{row}-{column}','west':column*30-180,'east':(column+1)*30-180,
                    'north':90-row*30,'south':60-row*30,'width':1800,'height':1800,
                    'url':f'data/earth-hd/{path.name}','bytes':path.stat().st_size,
                    'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    manifest = {'source':SOURCE_URL,'sourcePage':SOURCE_PAGE,'sourceSha256':SOURCE_SHA256,
                'sourceSize':[21600,10800],'attribution':'NASA Earth Observatory / Blue Marble Next Generation, July 2004',
                'base':'data/earth-hd-base.jpg','baseSize':[4096,2048],'tiles':entries}
    (destination/'earth-hd.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'tiles':len(entries),'sourceSize':manifest['sourceSize'],'totalBytes':sum(item['bytes'] for item in entries)}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--destination',type=Path,default=Path(__file__).resolve().parent/'static/data')
    args = parser.parse_args()
    prepare(args.source,args.destination)
