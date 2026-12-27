interface DisplayTheme {id:string;epoch:number;topTexture:string;sideTexture:string;roughness:number;metalness:number;}
export interface ArmoryViewer {setAutoRotate(value:boolean):void;setTheme(theme:DisplayTheme):void;setAction(id:string):void;setPaused(value:boolean):void;setLoop(value:boolean):void;setSpeed(value:number):void;resetView():void;dispose(options?:{retainStage?:boolean}):void;}
export function createArmoryViewer(canvas:HTMLCanvasElement,bundle:any,options?:{signal?:AbortSignal;theme?:DisplayTheme;service?:'ground'|'air'|'naval';autoRotate?:boolean;onTiming?:(phase:string,milliseconds:number)=>void;onState?:(state:{action:string;paused:boolean;loop:boolean;speed:number;autoRotate:boolean;time:number;actions:number})=>void}):Promise<ArmoryViewer>;


export function releaseArmoryStage(canvas:HTMLCanvasElement):void;
