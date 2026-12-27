import type {CSSProperties} from 'react';
import original from '../../public/armory/game-ui-themes.json';

const channels=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
function darken(hex:string,amount:number){return channels(hex).map((n,i)=>Math.round(n*amount+[8,11,14][i]*(1-amount)));}
const hex=(rgb:number[])=>'#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('');

export interface DisplayTheme {id:string;background:string;pedestal:string;ring:string;roughness:number;metalness:number;}
export function getGameUiTheme(epoch:number){
  const source=original.ranges.find(r=>epoch>=r.start&&epoch<=r.end)??original.ranges[0];
  const {palette,textures}=source;
  const panel=darken(palette.panel,.26),deep=darken(palette.surface,.09);
  const accent=source.id==='metal'?palette.accent:palette.highlight;
  const style={
    '--ui-accent':accent,'--ui-accent-rgb':channels(accent).join(' '),
    '--ui-panel-rgb':panel.join(' '),'--ui-deep-rgb':deep.join(' '),
    '--ui-text':source.id==='parch'?'#eee2c7':source.id==='stone'?'#e0e3d7':'#e0e6eb',
    '--ui-muted':source.id==='parch'?'#bcb096':source.id==='stone'?'#a5ad9b':'#9fadb8',
    '--ui-quiet':source.id==='parch'?'#a49475':source.id==='stone'?'#8b9680':'#8597a4',
    '--ui-header-texture':`url("${textures.header}")`,
    '--ui-panel-texture':`url("${textures.panel}")`,
    '--ui-button-texture':`url("${textures.button}")`,
    '--ui-surface':palette.surface,
  } as CSSProperties;
  return {...source,style,viewer:{id:source.id,background:hex(deep),pedestal:hex(darken(palette.panel,.32)),ring:accent,roughness:source.id==='metal'?.58:.9,metalness:source.id==='metal'?.58:.08} satisfies DisplayTheme};
}
export type GameUiTheme=ReturnType<typeof getGameUiTheme>;
