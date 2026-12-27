import {useEffect,useState,type ImgHTMLAttributes} from 'react';
import {gameResourceUrl} from '../lib/game-resources';

export function GameImage({src,...props}:ImgHTMLAttributes<HTMLImageElement>){
  const [url,setUrl]=useState<string>();
  useEffect(()=>{let active=true;setUrl(undefined);if(src)void gameResourceUrl(src).then(value=>{if(active)setUrl(value);}).catch(()=>{});return()=>{active=false;};},[src]);
  return url?<img {...props} src={url}/>:null;
}
