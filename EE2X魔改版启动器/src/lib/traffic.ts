import type { NetworkSnapshot } from "./types";

export const trafficLabels = ["游戏联机", "沙盘直播", "对局与战报", "账号与大厅", "语音", "更新与下载"];
export type Pair = [number, number];
export type Sample = { at: number; adapter: string; totals: Pair[] };

export function trafficSample(snapshot: NetworkSnapshot, audio: Pair, updates: number, at: number): Sample {
  const link = snapshot.connected && snapshot.adapterName && snapshot.txTotalBytes != null && snapshot.rxTotalBytes != null;
  const totals: Pair[] = [[link ? snapshot.txTotalBytes! : 0, link ? snapshot.rxTotalBytes! : 0]];
  for (let i = 0; i < trafficLabels.length - 1; i++) {
    const [up, down] = snapshot.traffic?.[i] ?? [0, 0];
    totals.push([up, down]);
  }
  totals[4][0] += audio[0];
  totals[4][1] += audio[1];
  totals[5][1] += updates;
  return { at, adapter: link ? snapshot.virtualIp + "|" + snapshot.adapterName : "", totals };
}

export function rates(previous: Sample | undefined, current: Sample): Pair[] {
  return current.totals.map(([up, down], i) => {
    if (!previous || current.at <= previous.at || (i === 0 && current.adapter !== previous.adapter)) return [0, 0];
    const seconds = (current.at - previous.at) / 1000;
    const [oldUp, oldDown] = previous.totals[i];
    return [Math.max(0, up - oldUp) / seconds, Math.max(0, down - oldDown) / seconds];
  });
}
