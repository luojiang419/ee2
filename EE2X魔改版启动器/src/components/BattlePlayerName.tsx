import { aiDifficultyLabel, type AiDifficulty } from "../lib/ai-difficulty";

interface PlayerName {
  name: string;
  accountName?: string | null;
  isComputer?: boolean;
  aiDifficulty?: AiDifficulty | null;
}

export function BattlePlayerName({ player, historical = false }: { player: PlayerName; historical?: boolean }) {
  const account = player.isComputer
    ? `电脑玩家 · ${aiDifficultyLabel(player.aiDifficulty, historical ? "难度未记录" : "难度待同步")}`
    : player.accountName;
  return <span className="battle-player-names">
    {account && <span className="battle-account-name" title={player.isComputer ? "本局采集的电脑难度" : "注册账号"}>{account}</span>}
    <span className={account ? "battle-game-name" : "battle-account-name"} title="游戏名称">{player.name || "游戏名称未知"}</span>
  </span>;
}
