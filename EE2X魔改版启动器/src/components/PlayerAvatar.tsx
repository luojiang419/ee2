import { useEffect, useState } from "react";
import { getAvatarUrl } from "../lib/avatar";

export function PlayerAvatar({ avatar, name, isComputer = false }: { avatar?: string | null; name: string; isComputer?: boolean }) {
  const url = !isComputer ? getAvatarUrl(avatar || "") : "";
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (url && !failed) return <img alt={`${name}的头像`} className="battle-player-avatar" src={url} onError={() => setFailed(true)} />;
  return <span className="battle-player-avatar battle-player-avatar-fallback" role="img" aria-label={isComputer ? "电脑玩家" : `${name}暂无头像`}>{isComputer ? "机" : Array.from(name)[0] || "?"}</span>;
}
