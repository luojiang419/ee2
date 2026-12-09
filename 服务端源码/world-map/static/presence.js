export function displayStatus(player) {
  return player.game ? (player.game.role === 'observer' ? '观战中' : '对局中') : player.status;
}

export function sandboxHref(game) {
  // 只使用实时会话返回的真实轮次，不能拿房间指纹、昵称或地图游戏ID代替。
  return typeof game?.roundId==='string' && /^[0-9a-f]{64}$/.test(game.roundId)
    ? `http://115.231.35.105:4012/?mode=live&round=${game.roundId}` : null;
}

export function gameTime(game, now = Date.now()) {
  const seconds = Number(game?.seconds);
  if (!Number.isFinite(seconds)) return '—';
  const at = Date.parse(game.asOf);
  const total = Math.max(0,Math.floor(seconds+(Number.isFinite(at) ? Math.max(0,now-at)/1000 : 0)));
  const hours = Math.floor(total/3600), minutes = Math.floor(total/60)%60;
  return `${hours ? `${String(hours).padStart(2,'0')}:` : ''}${String(minutes).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
}

export function cityPresence(city) {
  const games = [...new Map(city.players.filter(player=>player.game?.role==='player').map(player=>[player.game.id,player.game])).values()];
  if (games.length === 1) return {playing:true,text:`⚔ ${games[0].title} · ${gameTime(games[0])}`};
  if (games.length > 1) return {playing:true,text:`⚔ ${games.length} 局进行中`};
  const watching = city.players.find(player=>player.game?.role==='observer');
  if (watching) return {playing:false,text:`观战 · ${watching.game.title} · ${gameTime(watching.game)}`};
  return {playing:false,text:city.players.length===1 ? displayStatus(city.players[0]) : `${city.players.length} 人在线`};
}

export function cityCardSignature(city, pinned) {
  // 计时基准不进入结构签名，15秒刷新只更新时间，不销毁正在悬停/聚焦的卡片。
  return JSON.stringify([city.id,city.city,city.country,city.region,city.longitude,city.latitude,
    city.locations?.map(location=>[location.id,location.longitude,location.latitude]),
    city.players.map(player=>[player.id,player.name,player.status,player.avatar,player.rankTier,player.combatPower,
      player.wins,player.losses,player.winRate,pinned(player),player.game && [player.game.id,player.game.title,
        player.game.role,player.game.humanCount,player.game.computerCount,player.game.roundId]])]);
}

export function groupCityCards(locations) {
  const groups = new Map();
  const normalize = value=>String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  for (const location of locations) {
    if (!location.players?.length) continue;
    const country = normalize(location.countryCode||location.country);
    const adminName = value=>{
      const name=normalize(value);
      return country==='cn' ? name.replace(/(?:省|市|(?:壮族|回族|维吾尔)?自治区|特别行政区)$/,'') : name;
    };
    const key=JSON.stringify([country,adminName(location.region),adminName(location.city)]);
    let group=groups.get(key);
    if (!group) {group={locations:[],members:new Map()};groups.set(key,group);}
    group.locations.push(location);
    for (const player of location.players) if(!group.members.has(String(player.id)))group.members.set(String(player.id),player);
  }
  return [...groups].map(([key,group])=>{
    group.locations.sort((a,b)=>String(a.id).localeCompare(String(b.id)));
    // 仅聚合展示；卡片锚在一个真实定位点，不平均或改写任何定位坐标。
    const first=group.locations[0];
    const id='city-'+[...new TextEncoder().encode(key)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
    const players=[...group.members.values()].sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
    return {...first,id,players,locations:group.locations};
  });
}
