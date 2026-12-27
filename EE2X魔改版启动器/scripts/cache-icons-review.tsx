// 仅开发验收：模拟原生桥接不可用，确认图标完全来自安装包。
import React from 'react';
import {createRoot} from 'react-dom/client';
import {GameImage} from '../src/model-library/GameImage';
import {MODEL_CATALOG} from '../src/model-library/catalog';
import {gameResourceUrl} from '../src/lib/game-resources';
import icons from '../src/lib/bundled-model-icons.json';
const state={iconCount:icons.length,bridgeCalls:0,portableResolved:false};
Object.defineProperty(window,'__TAURI_INTERNALS__',{value:{invoke(){state.bridgeCalls++;throw new Error('静态图标不应调用模型服务');}},configurable:true});
const legacy='http://127.0.0.1:65500/'+'a'.repeat(64)+'/game-icons/preset-type055.png';
void gameResourceUrl(legacy).then(url=>{state.portableResolved=url==='/game-icons/preset-type055.png';document.querySelector('output')!.textContent=JSON.stringify(state);});
createRoot(document.getElementById('root')!).render(<main style={{background:'#101924',color:'#d6e7ec',minHeight:'100vh',padding:24,fontFamily:'Microsoft YaHei'}}><h2>随安装包保留的游戏原图标</h2><output/>
  <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}>{MODEL_CATALOG.map(model=><figure key={model.id} style={{border:'1px solid #385364',padding:12}}><GameImage src={model.icon} alt={model.name} style={{width:64,height:64,objectFit:'contain'}}/><figcaption>{model.name}</figcaption></figure>)}</div></main>);
