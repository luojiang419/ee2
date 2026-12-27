export function hasGameModel(id:string):boolean;
export function registerModelSource(id:string,options:{url:string;kind?:string;source?:string;normalize?:boolean;requireMaps?:boolean}):void;
export function prepareGameModel(id:string):Promise<void>;
export function createGameModel(id:string):any;
export function releaseModelTemplate(id:string):void;

export function clearModelTemplates():void;
export function modelTemplateStats():{count:number;bytes:number;limit:number;pending:number};
