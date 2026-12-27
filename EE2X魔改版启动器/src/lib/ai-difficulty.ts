export type AiDifficulty = { schemaVersion: string; raw: number | null; status?: "conflict" };
// 仅使用完成现场对照验证的枚举；未知值保留原始值，不猜测等级。
const names: Record<number, string> = { 0: "最简单", 1: "较简单", 2: "简单", 3: "普通", 4: "困难", 5: "最难" };
export function aiDifficultyLabel(value?: AiDifficulty | null, missing = "难度待同步"): string {
  if (!value || value.schemaVersion !== "ee2x-playerinfo-difficulty-v1") return missing;
  if (value.status === "conflict") return "难度待确认";
  return value.raw != null && names[value.raw] ? names[value.raw] : "难度未知";
}
