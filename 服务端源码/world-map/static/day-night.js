// 按浏览器当地时钟显示；晨间06–07、傍晚18–19渐变，不要求GPS权限。
export function mapTimeStyle(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const smooth = value => value * value * (3 - 2 * value);
  let night = 0, phase = 'day', label = '日间';
  if (hour < 6 || hour >= 19) { night = 1; phase = 'night'; label = '夜晚'; }
  else if (hour < 7) { night = 1 - smooth(hour - 6); phase = 'dawn'; label = '晨间'; }
  else if (hour >= 18) { night = smooth(hour - 18); phase = 'dusk'; label = '黄昏'; }
  return {night, phase, label};
}
