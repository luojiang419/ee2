// 完整首页/设置布局验收，复用已有隔离业务桥接；不访问真实账号接口。
import path from 'node:path';
import {spawn} from 'node:child_process';
process.env.EE2X_BACKGROUND_QA='1';
process.env.EE2X_MODEL_CONTROLS_QA='1';
const script=path.resolve(import.meta.dirname,'run-native-qa.py');
const api=spawn('python',['-X','utf8','-u','-c',`import importlib.util;from http.server import ThreadingHTTPServer;s=importlib.util.spec_from_file_location('qa_api',${JSON.stringify(script)});m=importlib.util.module_from_spec(s);s.loader.exec_module(m);ThreadingHTTPServer(('127.0.0.1',18097),m.Api).serve_forever()`],{windowsHide:true,stdio:'ignore'});
process.on('exit',()=>api.kill());
await import('./browser-qa.mjs');
