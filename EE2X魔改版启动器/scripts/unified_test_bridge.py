"""主项目浏览器回归共用的隔离IPC传输；不能代替原生存储和游戏进程验收。"""
import json
import re

def make_bridge(ROOT,endpoint,simulate_upgrade=False):
    launcher_version=json.loads((ROOT/'package.json').read_text('utf-8'))['version']
    catalog=json.loads((ROOT/'src/hotkeys/catalog.json').read_text('utf-8'))
    config_source=re.search(r'const defaultConfig: AppConfig = (\{.*?\n\});',(ROOT/'src/lib/tauri.ts').read_text('utf-8'),re.S)[1]
    bridge = r'''
    const DEFAULT_NETWORK_SERVER='127.0.0.1:1',DEFAULT_RECORDING_SAVE_DIR='isolated/recording';
    const config=CONFIG;
    Object.assign(config,{gameDir:'D:/isolated-game',gameExePath:'D:/isolated-game/EE2X.exe',setupCompleted:true,autoConnect:false,updateServerWs:'ws://127.0.0.1:1'});
    let gameVersion=INITIAL_GAME_VERSION;
    const user={userId:1,username:'统一功能验收',avatar:'',token:'local-test-only',loginTime:'2026-11-02T00:00:00Z'};
    const network={connected:false,status:'离线',mode:'test',virtualIp:'',adapterName:'',txTotalBytes:0,rxTotalBytes:0,txFallbackBps:0,rxFallbackBps:0};
    window.__unifiedTest={catalog:CATALOG,bindings:{},saved:null,sequence:0,callbacks:{},listeners:{},calls:[],unknown:[],phases:[],budget:{enabled:ENABLED,suspended:false,gameRunning:false,paused:false,resourceGeneration:0,windowActive:true,maxFps:60,maxDpr:1,revision:1}};
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(event,id)=>delete window.__unifiedTest.listeners[id]};
    window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
    transformCallback:callback=>{const t=window.__unifiedTest,id=++t.sequence;t.callbacks[id]=callback;return id;},
    unregisterCallback:id=>delete window.__unifiedTest.callbacks[id],
    convertFileSrc:path=>path,
    invoke:async(command,args={})=>{
     const t=window.__unifiedTest;t.calls.push(command);
     if(command==='plugin:event|listen'){const id=++t.sequence;t.listeners[id]={event:args.event,callback:t.callbacks[args.handler]};return id;}
     if(command==='plugin:event|unlisten'||command==='plugin:window|set_size'||command==='plugin:window|center'||command==='plugin:window|set_focus'||command==='report_online')return;
     if(command==='report_armory_runtime'){(t.armoryPhases??=[]).push({...args,at:performance.now()});return;}
     if(command==='report_model_runtime'){t.phases.push({...args,at:performance.now()});return;}
     if(command==='is_isolated_environment')return true;
     if(command==='plugin:updater|check')return null;
     if(command==='graphics_setup_pending')return false;
     if(command==='plugin:autostart|is_enabled'||command==='plugin:window|is_minimized')return false;
     if(command==='auth_startup')return {status:'authenticated',username:user.username,avatar:'',autoLogin:false,message:''};
     if(command==='bootstrap_state')return {config,user,gamePath:{valid:true,gameDir:config.gameDir,gameExePath:config.gameExePath,markers:[],reason:'ok'},launcherVersion:LAUNCHER_VERSION,gameVersion,installDir:'isolated',defaultBackgroundPath:'/backgrounds/default-background.png'};
     if(command==='check_updates'){
      const pending=gameVersion!=='1.0.79';
      return {currentLauncherVersion:LAUNCHER_VERSION,currentGameVersion:gameVersion,latestVersion:'1.0.79',chainVersions:pending?['1.0.79']:[],hasLauncherUpdate:false,hasGameUpdate:pending,canUpdate:pending,notes:[]};
     }
     if(command==='run_update'){
      const appliedVersions=gameVersion==='1.0.79'&&!args.force?[]:['1.0.79'];
      gameVersion='1.0.79';
      return {ok:true,targetVersion:gameVersion,appliedVersions,restartRequired:false,launcherStageReady:false,message:'已完成隔离模拟更新',notes:[],releaseNotes:[]};
     }
     if(command==='network_status'||command==='ensure_network'||command==='stop_network')return network;
     if(command==='fetch_online_players')return [];
     if(command==='voice_set_enabled'){t.voiceArmed=args.enabled;return;}
     if(command==='voice_rooms'){if(args.payload?.action==='list')return {protocol:'rooms-v2',rooms:[],current:null,invitations:[],online:[],teammates:[]};throw Error('此隔离夹具不修改语音房间');}
     if(command==='voice_session'){if(args.leave)return {left:true};throw Error('此隔离界面夹具未配置语音媒体服务');}
     if(command==='fetch_battle_reports')return {matches:[],tierChanges:[],reports:[],liveSessions:[]};
     if(command==='get_profile')return {id:1,username:user.username,avatar:'',rankTier:'1',signature:'',notice:''};
     if(command==='fetch_player_archive')return {user:{id:1,username:user.username,avatar:''},matches:[]};
     if(command==='fetch_identity_history')return {success:true,userId:1,currentLauncherName:user.username,launcherNames:[],gameNames:[]};
     if(command==='fetch_lobby_rooms')return {rooms:[],devices:[]};
     if(command==='recording_status')return {ok:true,ready:false,displays:[]};
     if(command==='recording_content')return {content:[]};
     if(command==='load_game_display_settings')return {windowMode:2,resolutionGroup:21};
     if(command==='save_game_display_settings')return args.settings;
     if(command==='save_config'||command==='set_optional_plugin'){Object.assign(config,args.config||{});return config;}
     if(command==='get_model_resource_budget')return {...t.budget};
     if(command==='read_cached_armory_catalog'){const response=await fetch(ENDPOINT+'/armory/catalog.json');if(!response.ok)throw Error('档案缓存未命中');return {catalog:await response.json(),iconRoot:ENDPOINT+'/armory/icons'};}
     if(command==='read_cached_armory_asset_tag'){const response=await fetch(ENDPOINT+'/__armory/load',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});if(!response.ok)throw Error('单位来源已变化');return (await response.json()).url;}
     if(command==='read_cached_armory_asset'){const response=await fetch(ENDPOINT+'/__armory/load',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});if(!response.ok)throw Error('单位缓存未命中');const metadata=await response.json(),key=metadata.url.split('/').pop();return (await fetch(ENDPOINT+'/armory/cache/'+key+'.json.gz')).arrayBuffer();}
     if(command==='read_cached_model'){const response=await fetch(ENDPOINT+'/game-assets/'+args.id+'.glb');if(!response.ok)throw Error('缓存未命中');return response.arrayBuffer();}
     if(command==='start_model_resource_service')return ENDPOINT;
     if(command==='prepare_model_resource')throw Error('夹具不允许转换未准备的真实资源');
     if(command==='load_game_audio_settings')return JSON.parse(JSON.stringify(t.audio||={values:{musicOn:true,ambientOn:true,musicVolume:0.8,soundVolume:0.6,voiceChatEnabled:true,voiceChatAutoMute:true,voiceChatVolume:0.5,voiceChatGain:0.5,userMusicEnabled:false,userMusicOnStartup:false},tracks:[{id:'game-1',title:'原配主题音乐',fileName:'theme.mp3',duration:120,bytes:3000000,sampleRate:44100,bitRate:192000,converted:false,importedAt:'',origin:'game',enabled:false,removed:false},{id:'existing-1',title:'已有目录音乐',fileName:'existing.mp3',duration:95,bytes:2300000,sampleRate:48000,bitRate:192000,converted:false,importedAt:'',origin:'existing',enabled:false,removed:false}],playlistPending:false,enabledCount:0,removedCount:0,revision:'audio-0',settingsPath:'isolated/settings/settings.cfg',libraryPath:'isolated/game/UserMusic/EE2XLauncher',usingManagedDirectory:false,gameRunning:false,toolsReady:true}));
     if(command==='save_game_audio_settings'){t.audio.values={...args.request.values,musicVolume:t.audio.values.musicVolume,soundVolume:t.audio.values.soundVolume};t.audio.usingManagedDirectory=t.audio.tracks.some(track=>track.enabled&&!track.removed)&&t.audio.values.userMusicEnabled;if(!t.audio.tracks.some(track=>track.enabled&&!track.removed)){t.audio.values.userMusicEnabled=false;t.audio.values.userMusicOnStartup=false;}t.audio.playlistPending=false;t.audio.revision='audio-'+(++t.sequence);t.audioSaved=args.request;return JSON.parse(JSON.stringify(t.audio));}
     if(command==='import_game_music'){const imported=[],errors=[];for(const path of args.request.paths){const name=path.split(/[\\/]/).pop();if(/bad|损坏/.test(name)){errors.push({name,message:'无法解码这个文件'});continue;}const id='track-'+(++t.sequence);t.audio.tracks.push({id,title:name.replace(/\.[^.]+$/,''),fileName:id+'.mp3',duration:75.5,bytes:3000000,sampleRate:48000,bitRate:320000,converted:!name.endsWith('.mp3'),importedAt:'2026-11-06',origin:'imported',enabled:true,removed:false});imported.push(id);}t.audio.enabledCount=t.audio.tracks.filter(track=>track.enabled&&!track.removed).length;t.audio.playlistPending=imported.length>0||t.audio.playlistPending;t.audio.revision='audio-'+(++t.sequence);t.audioImports??=[];t.audioImports.push(args.request.paths);return {snapshot:JSON.parse(JSON.stringify(t.audio)),imported,errors};}
     if(command==='delete_game_music'){for(const track of t.audio.tracks)if(track.id===args.request.id){track.enabled=false;track.removed=true;}t.audio.enabledCount=t.audio.tracks.filter(track=>track.enabled&&!track.removed).length;t.audio.removedCount=t.audio.tracks.filter(track=>track.removed).length;t.audio.playlistPending=true;if(!t.audio.enabledCount&&t.audio.usingManagedDirectory){t.audio.values.userMusicEnabled=false;t.audio.values.userMusicOnStartup=false;t.audio.usingManagedDirectory=false;}t.audio.revision='audio-'+(++t.sequence);t.audioDeleted??=[];t.audioDeleted.push(args.request.id);return JSON.parse(JSON.stringify(t.audio));}
     if(command==='set_game_music_enabled'){const ids=args.request.ids||[args.request.id];for(const track of t.audio.tracks)if(ids.includes(track.id)){track.enabled=args.request.enabled;if(args.request.enabled)track.removed=false;}t.audio.enabledCount=t.audio.tracks.filter(track=>track.enabled&&!track.removed).length;t.audio.removedCount=t.audio.tracks.filter(track=>track.removed).length;t.audio.playlistPending=true;if(!t.audio.enabledCount){t.audio.values.userMusicEnabled=false;t.audio.values.userMusicOnStartup=false;t.audio.usingManagedDirectory=false;}t.audio.revision='audio-'+(++t.sequence);t.audioToggled??=[];t.audioToggled.push(args.request);return JSON.parse(JSON.stringify(t.audio));}
     if(command==='read_game_music'){t.audioPreviewed=args.id;return Uint8Array.from(atob(t.audioPreviewBase64||''),char=>char.charCodeAt(0)).buffer;}
     if(command==='load_hotkeys')return {catalog:t.catalog,bindings:t.bindings,revision:'test',configPath:'isolated/settings/hotkeys_remap.csv',documentPath:'isolated/我的游戏快捷键.md',extensionPath:'isolated/game/myhotkeys.csv',modeLabel:'高级方案'};
     if(command==='save_hotkeys'){t.saved=args.request;t.bindings=args.request.bindings;return {catalog:t.catalog,bindings:t.bindings,revision:'saved',configPath:'isolated/settings/hotkeys_remap.csv',documentPath:'isolated/我的游戏快捷键.md',extensionPath:'isolated/game/myhotkeys.csv',modeLabel:'高级方案'};}
     t.unknown.push(command);throw Error('未声明的原生命令 '+command);
    }};
    window.__unifiedTest.suspend=value=>{const t=window.__unifiedTest;Object.assign(t.budget,{suspended:value,paused:value||!t.budget.windowActive,gameRunning:value,resourceGeneration:t.budget.resourceGeneration+(value?1:0),revision:t.budget.revision+1});for(const item of Object.values(t.listeners)){if(item.event==='model-resource-budget')item.callback({payload:{...t.budget}});}};
    window.__unifiedTest.focus=value=>{const t=window.__unifiedTest;Object.assign(t.budget,{windowActive:value,paused:t.budget.suspended||!value,revision:t.budget.revision+1});for(const item of Object.values(t.listeners)){if(item.event==='model-resource-budget')item.callback({payload:{...t.budget}});}};
    window.__modelContexts=[];const nativeContext=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){const result=nativeContext.call(this,kind,...args);if(result&&['webgl','webgl2'].includes(kind)&&!window.__modelContexts.includes(result))window.__modelContexts.push(result);return result;};
    '''.replace('CONFIG', config_source).replace('CATALOG', json.dumps(catalog, ensure_ascii=False)).replace('ENABLED', 'true' if endpoint else 'false').replace('ENDPOINT', json.dumps(endpoint))
    bridge=bridge.replace("INITIAL_GAME_VERSION",json.dumps("1.0.78" if simulate_upgrade else "1.0.79"))
    return bridge.replace('LAUNCHER_VERSION', json.dumps(launcher_version))
