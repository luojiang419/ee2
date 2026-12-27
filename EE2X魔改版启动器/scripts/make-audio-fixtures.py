"""用本机已有FFmpeg生成无版权短合成音，供原生音乐导入回归；不写游戏目录。"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=ROOT/'output/声音设置验收/fixtures')
    args = parser.parse_args()
    ffmpeg, ffprobe = shutil.which('ffmpeg'), shutil.which('ffprobe')
    if not ffmpeg or not ffprobe:
        raise SystemExit('需要本机已有FFmpeg和ffprobe')
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    samples = [
        ('中文 立体声样本.wav', ['-ar','44100','-c:a','pcm_s16le']),
        ('hires-96k-24bit.wav', ['-ar','96000','-c:a','pcm_s24le']),
        ('lossless-96k.flac', ['-ar','96000','-c:a','flac']),
        ('vorbis-48k.ogg', ['-ar','48000','-c:a','libvorbis']),
        ('AAC 有损样本.m4a', ['-ar','44100','-c:a','aac','-b:a','192k']),
        ('compatible-320k-48k.mp3', ['-ar','48000','-c:a','libmp3lame','-b:a','320k']),
        ('lowbitrate-64k-mono.mp3', ['-ar','22050','-ac','1','-c:a','libmp3lame','-b:a','64k']),
    ]
    flags = {'creationflags': subprocess.CREATE_NO_WINDOW} if hasattr(subprocess,'CREATE_NO_WINDOW') else {}
    tone = 'aevalsrc=0.04*sin(2*PI*440*t)|0.04*sin(2*PI*660*t):s=44100:d=1.25'
    for name, options in samples:
        subprocess.run([ffmpeg,'-v','error','-nostdin','-y','-f','lavfi','-i',tone,*options,str(out/name)],check=True,**flags)
    video = out/'带音轨的小视频.mp4'
    subprocess.run([ffmpeg,'-v','error','-nostdin','-y','-f','lavfi','-i','color=c=black:s=128x72:r=10:d=1.25','-f','lavfi','-i',tone,'-c:v','mpeg4','-c:a','aac','-ar','48000','-shortest',str(video)],check=True,**flags)
    (out/'损坏音频.mp3').write_bytes(b'EE2X audio test: deliberately invalid')
    report=[]
    for path in [*(out/name for name,_ in samples),video,out/'损坏音频.mp3']:
        probe=subprocess.run([ffprobe,'-v','error','-show_streams','-show_format','-of','json',str(path)],capture_output=True,**flags)
        report.append({'path':str(path),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size,'probeSucceeded':probe.returncode==0,'probe':json.loads(probe.stdout) if probe.returncode==0 else None})
    (out/'fixtures.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
    print(json.dumps({'output':str(out),'samples':len(report)},ensure_ascii=False))


if __name__=='__main__':
    main()
