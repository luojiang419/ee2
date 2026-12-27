import hiddenObjects from './hidden-objects.json';

const hidden = new Set(hiddenObjects.map(id=>id.toLowerCase()));

export function hiddenHotkey(key:{event:string;arg:string;objectId?:string}) {
  if (key.objectId && hidden.has(key.objectId.toLowerCase())) return true;
  if (!['ui_startproduction','ui_cancelproduction'].includes(key.event.toLowerCase())) return false;
  return [...key.arg.matchAll(/\bunit\d+\s*=\s*([\w.-]+)/gi)].some(match=>hidden.has(match[1].toLowerCase()));
}
