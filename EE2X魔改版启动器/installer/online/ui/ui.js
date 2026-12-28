const $=id=>document.getElementById(id);
const api=window.__TAURI__;
let full=false;
let phase='ready', timer, slide=0, done=0;
function select(i){
  slide=i;
  document.querySelectorAll('.scene').forEach((el,n)=>el.classList.toggle('active',n===i));
  document.querySelectorAll('.dot').forEach((el,n)=>el.classList.toggle('on',n===i));
  $('caption').textContent=document.querySelectorAll('.dot')[i].title;
  clearTimeout(timer);
  timer=setTimeout(()=>select(1-i),8500);
}
document.querySelectorAll('.dot').forEach((el,i)=>el.onclick=()=>select(i));
select(0);
function show({stage,title,detail,percent,rate,folder}){
  phase=stage;
  $('picker').hidden=stage!=='select';
  document.querySelector('.track').hidden=stage==='select';
  $('detail').title=detail;
  done=stage==='verify'?0:percent??done;
  $('status').textContent=title;
  $('detail').textContent=detail;
  $('rate').textContent=rate||'';
  $('percent').textContent=percent==null?'':percent.toFixed(percent<10?2:1)+'%';
  $('bar').style.width=(percent==null?25:percent)+'%';
  document.body.classList.toggle('busy',percent==null);
  const labels={indexError:'重新获取',select:'开始安装',download:'暂停下载',paused:'继续下载',cancelled:'重新检查',error:'返回选址',done:'打开启动器'};
  $('action').textContent=labels[stage]||'请稍候';
  $('action').disabled=!labels[stage];
  $('close').disabled=stage==='install';
  $('close').title=stage==='install'?'正在安装，请先最小化':'关闭';
  if(folder) $('note').textContent=$('note').title=folder;
}
function choose(found){
  document.body.classList.add('choosing');
  $('choice').hidden=false;
  $('message').textContent='';
  $('question').textContent=found.game?'已检测到魔改版，请确认安装位置':'已检测到启动器，是否安装完整游戏？';
  $('location').textContent='本次安装到　'+target();
  $('warning').textContent=(found.game?'已安装在 '+found.game+'。':'')+
    '继续将更新启动器和游戏路径，替换目标目录中的同名文件。请关闭游戏和启动器，备份自定义内容。';
  $('open').hidden=!found.launcher;
  $('overwrite').textContent=found.game?.toLowerCase()===target().toLowerCase()?'覆盖安装':'继续安装';
  $(found.launcher?'open':'cancel').focus();
}
function hideChoice(){
  $('choice').hidden=true;
  document.body.classList.remove('choosing');
}
const base=()=>$('dir').value.trim().replaceAll('/','\\').replace(/\\+$/,'');
const target=()=>{
  const dir=base().replace(/\\Empire Earth II$/i,'');
  return dir+(/\\GAME$/i.test(dir)?'\\MG':'')+'\\Empire Earth II';
};
function selectPath(){
  hideChoice();
  show({stage:'select',title:'选择安装位置',detail:'游戏目录　'+target(),folder:full?'已内置游戏本体、启动器和 DX9 组件':'支持断点续传 · 安装后清理暂存包'});
}
$('dir').oninput=selectPath;
$('browse').onclick=async()=>{
  if(!api){$('detail').textContent='浏览器预览请直接输入路径，正式版将打开文件夹选择框';return}
  try{
    const dir=await api.core.invoke('pick_folder');
    if(dir){$('dir').value=dir;selectPath()}
  }catch(e){$('detail').textContent=String(e)}
};
$('cancel').textContent='返回修改';
$('cancel').onclick=selectPath;
let approved=null;
const error=e=>show({stage:'error',title:'安装未完成',detail:String(e),percent:done,folder:full?'请检查安装目录后重试':'同一位置可继续下载或重新安装'});
async function run(){
  hideChoice();
  show({stage:'ready',title:'正在准备安装',detail:'正在检查磁盘空间…',folder:target()});
  if(!api){
    show({stage:'download',title:'正在下载游戏',percent:42.6,detail:'42.6%　·　界面预览',rate:'12.8 MB/s'});
    return;
  }
  try{await api.core.invoke('install',{approved,dir:$('dir').value.trim()})}catch(e){error(e)}
}
$('overwrite').onclick=run;
async function launch(){
  if(!api)return $('message').textContent='预览模式，不会启动应用';
  try{await api.core.invoke('launch');await api.window.getCurrentWindow().close()}
  catch(e){$($('choice').hidden?'detail':'message').textContent=String(e)}
}
$('open').onclick=launch;
$('action').onclick=async()=>{
  if(phase==='download'){
    if(api)return api.core.invoke('pause');
    return show({stage:'paused',title:'下载已暂停',percent:42.6,detail:'界面预览'});
  }
  if(phase==='indexError')return checkLatest();
  if(phase==='error')return selectPath();
  if(phase==='done')return launch();
  if(phase==='paused')return run();
  if(phase!=='select')return;
  if(!/^[a-z]:[\\/]/i.test($('dir').value.trim()))return $('detail').textContent='请输入完整的本地路径，例如 D:\\GAME\\MG';
  done=0;
  show({stage:'scan',title:'正在检查安装位置',detail:target()});
  try{
    approved=api?await api.core.invoke('inspect_install',{dir:$('dir').value.trim()}):
      location.search==='?installed'?{game:'D:\\GAME\\MG\\Empire Earth II',launcher:true}:null;
    if(approved)choose(approved);else await run();
  }catch(e){error(e)}
};
async function checkLatest(){
  $('versions').textContent='魔改版 · UP1.7 · DX9';
  show({stage:'checking',title:'正在获取最新版本',detail:'正在检查魔塔整包索引…'});
  try{
    const r=await api.core.invoke('latest_release');
    $('versions').textContent='魔改版 · UP1.7 · DX9 ◆ 游戏 '+r.game+' · 启动器 '+r.launcher;
    selectPath();
  }catch(e){show({stage:'indexError',title:'无法确认最新版本',detail:String(e),percent:0,folder:'请检查网络后重试'})}
}
if(api){
  const win=api.window.getCurrentWindow();
  $('min').onclick=()=>win.minimize();
  $('close').onclick=()=>win.close();
  Promise.all([api.event.listen('progress',e=>show(e.payload)),api.core.invoke('full_mode')]).then(([,mode])=>{
    full=mode;
    if(full){
      document.title='地球帝国 II · 魔改版完整安装';
      document.querySelector('header span').textContent='魔改版 · 完整安装';
      win.setTitle(document.title).catch(()=>{});
    }
    if(full)selectPath();else checkLatest();
    $("versions").hidden=false;
  }).catch(error);
}else{
  $('versions').hidden=false;
  document.querySelector('.tools').hidden=true;
  selectPath();
}
