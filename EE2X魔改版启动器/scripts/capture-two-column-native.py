from pathlib import Path
import ctypes
from ctypes import wintypes
import json
import sys
from PIL import Image

evidence=Path('G:/EE2XYH/临时验收/20261025-武备库两栏布局')
session=json.loads((evidence/'native-session.json').read_text(encoding='utf-8'))
user32=ctypes.windll.user32
gdi32=ctypes.windll.gdi32
user32.GetWindowDC.restype=wintypes.HDC
gdi32.CreateCompatibleDC.restype=wintypes.HDC
gdi32.CreateCompatibleBitmap.restype=wintypes.HBITMAP
gdi32.SelectObject.restype=wintypes.HANDLE
user32.GetWindowDC.argtypes=[wintypes.HWND]
gdi32.CreateCompatibleDC.argtypes=[wintypes.HDC]
gdi32.CreateCompatibleBitmap.argtypes=[wintypes.HDC,ctypes.c_int,ctypes.c_int]
gdi32.SelectObject.argtypes=[wintypes.HDC,wintypes.HANDLE]
user32.PrintWindow.argtypes=[wintypes.HWND,wintypes.HDC,wintypes.UINT]
gdi32.GetDIBits.argtypes=[wintypes.HDC,wintypes.HBITMAP,wintypes.UINT,wintypes.UINT,ctypes.c_void_p,ctypes.c_void_p,wintypes.UINT]
gdi32.DeleteObject.argtypes=[wintypes.HANDLE]
gdi32.DeleteDC.argtypes=[wintypes.HDC]
user32.ReleaseDC.argtypes=[wintypes.HWND,wintypes.HDC]
windows=[]
@ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
def visit(hwnd,_):
    pid=wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
    if pid.value==session['pid'] and user32.IsWindowVisible(hwnd):
        windows.append(hwnd)
    return True
user32.EnumWindows(visit,0)
hwnd=int(sys.argv[1])
assert hwnd in windows,windows
rect=wintypes.RECT()
user32.GetWindowRect(hwnd,ctypes.byref(rect))
width,height=rect.right-rect.left,rect.bottom-rect.top
dc=user32.GetWindowDC(hwnd)
memory=gdi32.CreateCompatibleDC(dc)
bitmap=gdi32.CreateCompatibleBitmap(dc,width,height)
old=gdi32.SelectObject(memory,bitmap)
try:
    assert user32.PrintWindow(hwnd,memory,2)
    class Header(ctypes.Structure):
        _fields_=[('size',wintypes.DWORD),('width',wintypes.LONG),('height',wintypes.LONG),('planes',wintypes.WORD),('bits',wintypes.WORD),('compression',wintypes.DWORD),('imageSize',wintypes.DWORD),('x',wintypes.LONG),('y',wintypes.LONG),('used',wintypes.DWORD),('important',wintypes.DWORD)]
    info=Header(ctypes.sizeof(Header),width,-height,1,32,0,0,0,0,0,0)
    buffer=ctypes.create_string_buffer(width*height*4)
    assert gdi32.GetDIBits(memory,bitmap,0,height,buffer,ctypes.byref(info),0)==height
    Image.frombuffer('RGB',(width,height),buffer.raw,'raw','BGRX',0,1).save(evidence/(sys.argv[2] if len(sys.argv)>2 else '原生启动器-武备库.png'))
finally:
    gdi32.SelectObject(memory,old)
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(memory)
    user32.ReleaseDC(hwnd,dc)
print(json.dumps({'window':{'width':width,'height':height},'screenshot':str(evidence/'原生启动器-武备库.png')},ensure_ascii=False))
