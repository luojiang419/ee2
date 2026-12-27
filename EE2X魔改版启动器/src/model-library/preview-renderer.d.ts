export interface ModelViewer {setModel(id:string):Promise<void>;setClimate(value:import('./scene-climate').Climate):void;setScale(value:number):void;setView(mode:string):void;replay():void;dispose():void;}
export function createModelViewer(canvas:HTMLCanvasElement,options:{id?:string;scale?:number;signal?:AbortSignal;onProgress?:(value:number)=>void}):Promise<ModelViewer>;
export function loadModelThumbnails(ids:string[],onItem:(id:string,url:string)=>void):{done:Promise<void>;unsubscribe:()=>void};
