import type {ModelMeta} from './catalog';
export type CombatService='air'|'naval'|'tank';
export interface CombatShot {id:string;label:string;start:number;end:number;}
export const AIR_COMBAT_SHOTS:CombatShot[];
export const fleetCameraOptions:CombatShot[];
export const NAVAL_COMBAT_SHOTS:CombatShot[];
export const TANK_CG_SHOTS:CombatShot[];
export function combatService(meta:ModelMeta):CombatService|null;
export function skipsAssembly(meta:ModelMeta):boolean;
export function combatShots(service:CombatService):CombatShot[];
export function sampleCombatShot(service:CombatService,time:number,selection?:string):CombatShot;
