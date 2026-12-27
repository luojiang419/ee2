import path from 'node:path';
import {createServer} from 'vite';
const root=path.resolve(import.meta.dirname,'..');
const server=await createServer({root,optimizeDeps:{entries:['scripts/cache-icons-review.tsx']},server:{host:'127.0.0.1',port:1435,strictPort:true,watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},plugins:[{name:'bundled-icon-review',configureServer(vite){vite.middlewares.use('/cache-icons-review',async(req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await vite.transformIndexHtml('/cache-icons-review','<!doctype html><html lang="zh"><meta charset="utf-8"><title>安装包原图标验收</title><div id="root"></div><script type="module" src="/scripts/cache-icons-review.tsx"></script></html>'));});}}]});
await server.listen();console.log('http://127.0.0.1:1435/cache-icons-review');
process.on('SIGINT',async()=>{await server.close();process.exit();});
