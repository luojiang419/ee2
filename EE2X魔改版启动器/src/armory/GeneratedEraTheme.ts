import type {CSSProperties} from 'react';
import generated from '../../public/armory/generated-eras/catalog.json';

export interface DisplayTheme {id:string;epoch:number;topTexture:string;sideTexture:string;roughness:number;metalness:number;}
export function getEraTheme(epoch:number,category=''){
  const asset=generated.eras[Math.max(0,Math.min(15,epoch-1))];
  const service:'ground'|'air'|'naval'=category==='航空'?'air':category==='海军'?'naval':'ground';
  const backdrop=service==='ground'?'':`/armory/environments/${service==='air'?'sky':epoch<=10?'harbor-ancient':'shipyard'}.svg`;
  const rgb=[1,3,5].map(i=>parseInt(asset.accent.slice(i,i+2),16)).join(' ');
  return {...asset,service,files:{...asset.files,page:backdrop||asset.files.page,viewport:backdrop||asset.files.viewport},style:{'--era-accent':asset.accent,'--era-accent-rgb':rgb,'--era-viewport-image':`url("${backdrop||asset.files.viewport}")`} as CSSProperties,
    viewer:{id:asset.id,epoch:asset.epoch,topTexture:asset.files.top,sideTexture:asset.files.side,roughness:asset.roughness,metalness:asset.metalness} satisfies DisplayTheme};
}
export type EraTheme=ReturnType<typeof getEraTheme>;



