from pathlib import Path
import hashlib, struct, sys
base=Path(sys.argv[1])
exe,=base.glob("*.exe")
parts=sorted(base.glob("*.bin"))
assert parts and exe.stat().st_size>100000
with exe.open("rb") as f: assert f.read(2)==b"MZ"
for number,path in enumerate(parts,1):
    assert path.stem==f"{exe.stem}-{number}"
    with path.open("rb") as f:
        marker,size=struct.unpack("<8sQ",f.read(16))
    assert marker==b"idskb32\x1a" and size==path.stat().st_size,(marker,size,path.stat().st_size)
lines=[]
for path in [exe,*parts]:
    with path.open("rb") as f:
        sha=hashlib.file_digest(f,"sha256").hexdigest()
    lines.append(f"{sha}  {path.name}")
    print(path.name,path.stat().st_size,sha[:10])
(base/"SHA256SUMS.txt").write_text("\n".join(lines)+"\n",encoding="utf8")
print("total",sum(path.stat().st_size for path in [exe,*parts]))
