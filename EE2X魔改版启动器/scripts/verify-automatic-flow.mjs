// 回放已发布 2.0.11 的更新函数，IPC 只返回回环下载并通过公钥验签的文件。
// 隔离环境不运行正式安装器，安装请求交由模拟魔塔验收.py 的 NSIS 夹具验证。
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import path from "node:path";
import ts from "typescript";
import vm from "node:vm";

const root=path.resolve(import.meta.dirname,"..");
const work=process.argv[2];
const read=(name)=>readFileSync(path.join(work,name));
const latest=JSON.parse(read("latest.json"));
const bytes=read("verified.zip");
assert.equal(createHash("sha256").update(bytes).digest("hex"),latest.sha256);
const pieces=[];
let callback;
function select(file, names) {
  const source=execFileSync("git",["show","0428215:"+file],{cwd:root,encoding:"utf8"});
  const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  const wanted=new Set(names.split(" "));
  function walk(n) {
    if(ts.isFunctionDeclaration(n)&&wanted.delete(n.name?.text))
      pieces.push(n.getText(ast).replace(/^export /,""));
    if(ts.isCallExpression(n)&&n.expression.getText(ast)==="useEffect"&&n.arguments[0]?.getText(ast).includes("void handleInstallLauncherInstaller()"))
      callback=n.arguments[0].getText(ast);
    ts.forEachChild(n,walk);
  }
  walk(ast);
  assert.equal(wanted.size,0);
}
select("src/lib/tauri.ts","createLauncherInstallerUpdateState snapshotLauncherInstallerUpdateState replacePendingLauncherInstallerUpdate checkLauncherInstallerUpdate downloadLauncherInstallerUpdate installLauncherInstallerUpdate");
select("src/App.tsx","hasLauncherInstallerPending runLauncherInstallerTask startLauncherInstallerBackgroundFlow handleInstallLauncherInstaller enforceLauncherInstallerUpdate");
assert.ok(callback);
pieces.push("const autoInstall="+callback+";");
const code=ts.transpileModule(pieces.join("\n"),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
async function replay(mode){
  const events=[];
  const ctx={
    window:{setInterval,clearInterval},
    isTauriRuntime:true,TEMPORARY_SKIP_FORCED_STARTUP_UPDATES:false,
    isolatedInstallerState:async()=>null,
    pendingLauncherInstallerUpdate:null,
    launcherInstallerBusy:false,launcherInstallerForceMode:false,
    launcherInstallerAutoInstallRequestedRef:{current:false},launcherInstallerBootstrapStartedRef:{current:false},
    launcherInstallerUpdateState:{currentVersion:"2.0.11"},
    getLauncherInstallerUpdateState:async()=>({...ctx.launcherInstallerUpdateState}),
    setLauncherInstallerUpdate:v=>{ctx.launcherInstallerUpdate=typeof v==="function"?v(ctx.launcherInstallerUpdate):v},
    setLauncherInstallerPromptDeferred:()=>{},
    setLauncherInstallerBusy:v=>{ctx.launcherInstallerBusy=v},
    setLauncherInstallerForceMode:v=>{ctx.launcherInstallerForceMode=v},
    checkInstallerUpdate:async()=>{
      events.push("check");
      if(mode==="latest")return null;
      return {currentVersion:"2.0.11",version:latest.version,body:latest.notes,date:latest.pub_date,
        download:async emit=>{
          events.push("download");
          if(mode==="invalid")throw Error("signature verification failed");
          emit({event:"Started",data:{contentLength:bytes.length}});
          emit({event:"Progress",data:{chunkLength:bytes.length}});
          emit({event:"Finished"});
        },
        install:async()=>{events.push("install")},
        close:async()=>{}};
    }
  };
  vm.createContext(ctx);
  const result=await vm.runInContext(code+"\nenforceLauncherInstallerUpdate()",ctx);
  assert.equal(result,mode==="latest");
  // 模拟 React 重复执行副作用，同一包只能提交一次安装请求。
  vm.runInContext("autoInstall();autoInstall()",ctx);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,mode==="latest"?["check"]:mode==="invalid"?["check","download"]:["check","download","install"]);
  if(mode==="valid")assert.equal(ctx.launcherInstallerUpdate.status,"done");
  return events;
}
const result={};
for(const mode of ["valid","invalid","latest"])result[mode]=await replay(mode);
writeFileSync(path.join(work,"automatic.json"),JSON.stringify(result,null,2));
console.log(result);
