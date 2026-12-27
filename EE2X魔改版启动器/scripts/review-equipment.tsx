import React from 'react';
import {createRoot} from 'react-dom/client';
import {BackgroundProvider,useBackground} from '../src/model-library/BackgroundContext';
import {TankBackground} from '../src/tank-background/TankBackground';
import '../src/styles.css';
import {MODEL_CATALOG} from '../src/model-library/catalog';

// fixture只在独立测试key下建立旧收藏，正式收藏不读不写。
const params=new URLSearchParams(location.search);
if(params.get('seed')==='legacy'&&params.get('libraryTest')){
  const m=MODEL_CATALOG.find(m=>m.id==='f22')!;
  localStorage.setItem('ee2x.background-library.v2.test.'+params.get('libraryTest'),JSON.stringify({assets:[{id:'model:f22',kind:'model',name:m.name,source:'game',modelId:m.id,meta:m}],activeId:'model:f22',selectedModel:'f22',scales:{f22:1.65}}));
}
function Review(){const bg=useBackground();return <div className="app-viewport" style={{width:'100vw',height:'100vh',position:'relative'}}><TankBackground activePage="home"/><div className="home-main-fill" style={{position:'absolute',left:'22%',top:'12%',width:'60%',height:'70%',pointerEvents:'none'}}/><nav style={{position:'absolute',top:18,left:20,zIndex:30,display:'flex',gap:10}}><button onClick={()=>bg.openLibrary()}>更换背景</button><span>本地真实模型验收 · {bg.activeAsset?.name} · {Math.round(bg.scale*100)}%</span></nav></div>;}
const reviewRoot=createRoot(document.getElementById('root')!);
reviewRoot.render(<BackgroundProvider><Review/></BackgroundProvider>);
if(import.meta.hot)import.meta.hot.dispose(()=>reviewRoot.unmount());
