export type AssetKind='model'|'image'|'video';
export interface BackgroundAsset {id:string;kind:AssetKind;name:string;source:'game'|'local';modelId?:string;icon?:string;url?:string;blobId?:string;poster?:string;unavailable?:boolean;meta?:import('./catalog').ModelMeta;}
let database:Promise<IDBDatabase>|null=null;
function open(){if(!database)database=new Promise((resolve,reject)=>{const req=indexedDB.open('ee2x.background-library.v2',1);req.onupgradeneeded=()=>req.result.createObjectStore('files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>{database=null;reject(new Error('背景文件存储不可用'));};});return database;}
export async function putFile(id:string,file:Blob){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').put(file,id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(new Error('文件保存失败，请检查可用存储空间'));tx.onabort=()=>reject(new Error('文件保存已中断'));});}
export async function getFile(id:string):Promise<Blob|undefined>{const db=await open();return new Promise((resolve,reject)=>{const req=db.transaction('files').objectStore('files').get(id);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(new Error('背景文件读取失败'));});}
export async function deleteFile(id:string){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(new Error('背景文件移除失败'));});}

export async function validateFile(file:File,kind:AssetKind,url:string){
  if(kind==='model'){
    const bytes=await file.arrayBuffer(),view=new DataView(bytes);
    if(bytes.byteLength<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.byteLength)throw new Error(`${file.name} 不是有效的GLB 2.0模型`);
    const length=view.getUint32(12,true);if(length+20>bytes.byteLength)throw new Error('GLB内容不完整');
    let doc;try{doc=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+length)));}catch{throw new Error('GLB模型描述无效');}
    if([...doc.buffers??[],...doc.images??[]].some((x:{uri?:string})=>x.uri&&!x.uri.startsWith('data:')))throw new Error('请添加已打包贴图的单文件GLB模型');
    return '';
  }
  if(kind==='image')return new Promise<string>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve('');im.onerror=()=>reject(new Error(`${file.name} 不是可读取的图片`));im.src=url;});
  return new Promise<string>((resolve,reject)=>{
    const video=document.createElement('video');video.preload='metadata';video.muted=true;let timer=window.setTimeout(()=>done(new Error('视频读取超时，请选择MP4或WebM文件')),12000);
    function done(error?:Error,poster=''){window.clearTimeout(timer);video.onloadeddata=null;video.onseeked=null;video.onerror=null;video.removeAttribute('src');video.load();if(error)reject(error);else resolve(poster);}
    function capture(){requestAnimationFrame(()=>{try{const canvas=document.createElement('canvas');canvas.width=480;canvas.height=Math.max(1,Math.round(480*video.videoHeight/video.videoWidth));canvas.getContext('2d')?.drawImage(video,0,0,canvas.width,canvas.height);done(undefined,canvas.toDataURL('image/jpeg',.8));}catch{done();}});}
    video.onerror=()=>done(new Error(`${file.name} 的视频编码无法播放`));video.onloadeddata=()=>{if(Number.isFinite(video.duration)&&video.duration>.1){video.onseeked=capture;video.currentTime=Math.min(.25,video.duration/4);}else capture();};video.src=url;video.load();
  });
}
