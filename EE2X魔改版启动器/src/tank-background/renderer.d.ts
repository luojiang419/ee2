export interface TankState { ready:boolean; progress:number; playing:boolean; follow:boolean; autoRotate:boolean;formation:boolean;aircraftShot:string;carrierShot:string;carrierTime:number;carrierDuration:number;carrierPhase:string;combatTime:number;combatDuration:number;combatShot:string;combatPhase:string;combatMissiles:number;depthOfField:boolean;exhaust:boolean;exhaustAvailable:boolean; quality:string; finish:string; exposure:number; yaw:number; fps:number; page:string; modelId:string; modelScale:number; }
export interface TankController { replay():void; togglePlay():void; setProgress(value:number):void; setFollow(value:boolean):void;setAutoRotate(value:boolean):void;setFormation(value:boolean):void;setAircraftShot(value:string):void;setCarrierShot(value:string):void;setCombatShot(value:string):void;setDepthOfField(value:boolean):void;setExhaust(value:boolean):void; setQuality(value:string):void; setFinish(value:string):void; setExposure(value:number):void; setPage(value:string):void; setVisible(value:boolean):void; setModel(id:string):Promise<void>;setScale(value:number):void;resetView():void;dispose():void; }
export function mountTankBackground(host:HTMLElement,options?:{signal?:AbortSignal;onState?:(state:TankState)=>void;modelId?:string;modelScale?:number}):Promise<TankController>;




