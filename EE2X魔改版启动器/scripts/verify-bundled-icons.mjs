import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root=path.resolve(import.meta.dirname,'..');
const directory=process.argv.includes('--dist')?'dist':'public';
const declared=JSON.parse(fs.readFileSync(path.join(root,'src/lib/bundled-model-icons.json'),'utf8'));
const manifestPath=path.join(root,directory,'game-icons/manifest.json');
if(!fs.existsSync(manifestPath))throw new Error('缺少内置游戏图标。请按README运行 package-model-icons.py，从已验证展示缓存补齐图标后再构建。');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
const rows=new Map(manifest.files.map(row=>[row.file,row]));
if(rows.size!==declared.length)throw new Error('图标清单数量与声明不一致。');
for(const name of declared){
  if(path.basename(name)!==name)throw new Error('图标文件名无效。');
  const row=rows.get(name),file=path.join(root,directory,'game-icons',name);
  if(!row||!fs.existsSync(file))throw new Error(`内置图标缺失：${name}`);
  const raw=fs.readFileSync(file);
  if(raw.length!==row.bytes||!raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||crypto.createHash('sha256').update(raw).digest('hex')!==row.sha256)throw new Error(`内置图标校验失败：${name}`);
}
console.log(JSON.stringify({icons:declared.length,directory,allHashesMatch:true}));
