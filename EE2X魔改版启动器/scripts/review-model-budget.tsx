// 隔离浏览器验收入口；正式index.html不会导入。
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import ModelExperience from '../src/model-library/ModelExperience';
import {modelTemplateStats,clearModelTemplates} from '../src/model-library/game-models.js';
import {gameFetch} from '../src/lib/game-resources';
import type {AppConfig} from '../src/lib/types';
import '../src/styles.css';
const qa=(window as any).__resourceQa;
qa.templates=modelTemplateStats;qa.clearTemplates=clearModelTemplates;qa.fetch=gameFetch;
const config={gameDir:'G:/只读资源夹具',backgroundType:'default',backgroundImagePath:'',backgroundVideoPath:''} as AppConfig;
function Review(){
  const [controls,setControls]=useState<HTMLDivElement|null>(null),[settings,setSettings]=useState<HTMLDivElement|null>(null),[page,setPage]=useState('home');
  useEffect(()=>{qa.page=setPage;},[]);
  return <div className="app-viewport tank-launcher-preview home-mode" style={{width:'100vw',height:'100vh'}}>
    <ModelExperience config={config} activePage={page} obscured={false} controlsHost={controls} settingsHost={page==='settings'?settings:null} onMedia={media=>{qa.media=media;}}/>
    <div style={{position:'absolute',zIndex:2,right:20,top:20,width:300}} ref={setControls}/>
    <div style={{position:'absolute',zIndex:2,left:20,top:20,width:600}} ref={setSettings}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Review/>);
