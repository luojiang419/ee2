import {gameFetch,rewriteGameUrls} from '../lib/game-resources';
export interface GameEntry {id:string;modelId:string;name:string;code:string;category:string;icon:string;source:string;builtin:boolean;unitNames?:string[];nameStatus?:'game'|'alias'|'missing';}
export interface GameCatalog {models:GameEntry[];count:number;iconCount:number;chineseNameCount:number;gameUnitNameCount:number;}
let request:Promise<GameCatalog>|null=null;
export function loadGameCatalog(){if(!request)request=gameFetch('/game-library/catalog.json').then(r=>{if(!r.ok)throw new Error('游戏模型目录暂不可用');return r.json().then(rewriteGameUrls) as Promise<GameCatalog>;}).catch(e=>{request=null;throw e;});return request;}

window.addEventListener('game-resources-changed',()=>{request=null;});
