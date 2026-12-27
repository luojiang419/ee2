import {createTank} from '../tank-background/tank.js';
import {createFighter,createDrone} from './aircraft.js';
import {createHQ9,createPatriot} from './air-defense.js';
import {createCarrier} from './carrier.js';
import {embarkedAircraft} from './fleet-presets';
import {getModel} from './catalog';
import {registerModelSource,hasGameModel,prepareGameModel,createGameModel} from './game-models.js';
export async function prepareModel(id){
  const members=getModel(id).fleet;
  if(!members)return prepareGameModel(id);
  // 依次实例化，避免后一艘的模板缓存淘汰仍在等待组队的前一艘。
  const ships=new Map();
  try{
    for(const member of members){
      if(ships.has(member.id))continue;
      if(!hasGameModel(member.id))registerModelSource(member.id,{url:'/background-models/naval/'+member.id+'.glb',kind:'naval',source:'game',requireMaps:true});
      await prepareGameModel(member.id);
      const ship=createGameModel(member.id);ship.setProgress(1);ships.set(member.id,ship);
    }
    const flagship=ships.get(members[0].id),release=flagship.dispose;
    flagship.escorts=members.slice(1).map(member=>({ship:ships.get(member.id),size:member.size}));
    const aircraft=embarkedAircraft(members[0].id);
    if(aircraft){
      if(!hasGameModel(aircraft.id))registerModelSource(aircraft.id,{url:'/background-models/aircraft/'+aircraft.id+'.glb',kind:'aircraft',source:'game',requireMaps:true});
      await prepareGameModel(aircraft.id);
      flagship.aircraft=createGameModel(aircraft.id);
      flagship.aircraft.setProgress(1);
      ships.set(aircraft.id,flagship.aircraft);
    }
    flagship.dispose=()=>{for(const ship of ships.values())if(ship!==flagship)ship.dispose();release();ships.clear();};
    return flagship;
  }catch(error){for(const ship of ships.values())ship.dispose();throw error;}
}
export {disposeAsset} from './geometry.js';

export function createModel(id,M,prepared){
  if(prepared)return prepared;
  if(hasGameModel(id))return createGameModel(id);
  if(id==='gj11')return createDrone(M);
  if(id==='hq9')return createHQ9(M);
  if(id==='patriot')return createPatriot(M);
  if(id==='shandong')return createCarrier(M);
  if(['j20','f22','f35','su57'].includes(id))return createFighter(id,M);
  const tank=createTank(M);return {...tank,height:1.4,camera:[11.4,7.3,13.8],kind:'tank'};
}
