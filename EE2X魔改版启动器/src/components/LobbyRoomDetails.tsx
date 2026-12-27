import type { LiveMatchDetails } from "../lib/types";

type Props = {
  details?: Partial<LiveMatchDetails> | null;
  humans: number;
  computers: number;
  observers: number;
  membersKnown?: boolean;
  staleDetails?: boolean;
};

export function LobbyRoomDetails({ details, humans, computers, observers, membersKnown = true, staleDetails = false }: Props) {
  const { epochStart, epochEnd } = details ?? {};
  const epochRange = typeof epochStart === "number" && Number.isInteger(epochStart)
    && typeof epochEnd === "number" && Number.isInteger(epochEnd)
    && epochStart >= 1 && epochStart <= epochEnd && epochEnd <= 15
    ? `${epochStart} 至 ${epochEnd}` : "待同步";
  return <div className="lobby-room-details">
    <div className="lobby-room-settings">
      <div><span>游戏模式</span><strong>{details?.conflicts?.includes("gameType") ? "待确认" : details?.gameType || "待同步"}</strong></div>
      <div><span>地图类型</span><strong>{details?.conflicts?.includes("mapType") ? "待确认" : details?.mapType || "待同步"}</strong></div>
      <div><span>纪元范围</span><strong>{details?.conflicts?.includes("epochRange") ? "待确认" : epochRange}</strong></div>
      <div><span>地图尺寸</span><strong>{details?.conflicts?.includes("mapSize") ? "待确认" : details?.mapWidth && details.mapHeight ? `${details.mapWidth} × ${details.mapHeight}` : "待同步"}</strong></div>
    </div>
    <div className="lobby-room-counts">{membersKnown ? <>{staleDetails && '上次同步：'}{humans} 位玩家 · {computers} 个电脑 · {observers} 位观战</> : '成员人数待同步'}</div>
    {staleDetails && <div className="lobby-room-pending">详情待更新，暂时保留上次同步信息</div>}
    {!details && <div className="lobby-room-pending">已发现房间，正在同步房主、地图、模式与纪元</div>}
  </div>;
}
