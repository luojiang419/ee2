import * as THREE from 'three';

// 零件先沿各自工位的水平轨道送入，再沿高度方向落到接口。
const lanes = [[-1,0], [1,0], [0,-1], [0,1]];
const clamp = THREE.MathUtils.clamp;

export function arrangeWorkshop(parts, bounds) {
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.z);
  const ranked = parts.map(part => {
    const extent = part.bounds.getSize(new THREE.Vector3());
    return {part, area: extent.x * extent.z};
  }).sort((a,b) => b.area - a.area);

  // 原模型中最大的水平构件留在装配台，作为所有工位共用的视觉基准。
  const anchor = ranked.length > 4 ? ranked.shift().part : null;
  if (anchor) {
    anchor.offset.set(0, span * .035, 0);
    anchor.start = 0;
    anchor.end = .2;
  }
  const loads = [0,0,0,0];
  const capacity = Math.ceil(ranked.length / 4);
  for (const {part, area} of ranked) {
    const x = (part.at.x - center.x) / Math.max(size.x, .001);
    const z = (part.at.z - center.z) / Math.max(size.z, .001);
    const scores = lanes.map(([dx,dz], i) => loads[i] >= capacity ? -Infinity :
      3 * (dx*x + dz*z) - loads[i] / capacity);
    const lane = scores.indexOf(Math.max(...scores));
    const [dx,dz] = lanes[lane];
    const order = loads[lane]++;
    const height = clamp((part.at.y - bounds.min.y) / Math.max(size.y,.001),0,1);
    const travel = span * (.32 + .08 * Math.min(area / (span*span),1));
    part.offset.set(dx*travel, span*(.035 + .09*height), dz*travel);
    part.start = .055 + .23*height + .09*order/capacity + .025*lane;
    part.end = part.start + .48;
  }
}

function ease(t) {
  t = clamp(t,0,1);
  return t*t*(3-2*t);
}

export function poseWorkshopPart(part, progress) {
  const t = (progress-part.start)/(part.end-part.start);
  const feed = 1-ease(t/.78);
  const seat = 1-ease((t-.7)/.3);
  part.g.position.set(part.at.x + part.offset.x*feed,
    part.at.y + part.offset.y*seat, part.at.z + part.offset.z*feed);
}
