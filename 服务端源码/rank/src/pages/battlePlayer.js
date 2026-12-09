export function battlePlayerId(player) {
  if (player.isComputer || String(player.id || '').startsWith('computer-')) return null;
  // 实时数据的 accountId 是权威身份，空值不能降级使用槽位或其他 id。
  const value = Object.hasOwn(player, 'accountId') ? player.accountId : player.id;
  const text = String(value ?? '');
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)) ? text : null;
}
export function battleAvatarUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const source = value.trim();
  if (/^https?:\/\//i.test(source) || /^data:(image\/[a-z0-9.+-]+|application\/octet-stream);base64,/i.test(source)) return source;
  if (source.startsWith('/') && !source.startsWith('//')) return `http://115.231.35.105:3001${source}`;
  return null;
}
