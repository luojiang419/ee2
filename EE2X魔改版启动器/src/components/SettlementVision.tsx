import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "../lib/tauri";
import type {
  AppConfig,
  SettlementVisionRecordSummary,
  VisionArchiveCsvResult,
  VisionBattleResult,
  VisionBattleSubmitResult,
  VisionCaptureResult
} from "../lib/types";

type Props = {
  config: AppConfig;
  visible: boolean;
  onChange: (config: AppConfig) => void;
};

function formatDurationForCsv(result: VisionBattleResult) {
  if (typeof result.durationSeconds === "number" && Number.isFinite(result.durationSeconds)) {
    const totalSeconds = Math.max(0, Math.floor(result.durationSeconds));
    const hours = Math.floor(totalSeconds / 3600).toString().padStart(2, "0");
    const minutes = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, "0");
    const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
    return `${hours}:${minutes}:${seconds}`;
  }
  const normalized = String(result.duration ?? "").trim();
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(normalized)) {
    return normalized
      .split(":")
      .map((part) => part.padStart(2, "0"))
      .join(":");
  }
  return "00:00:00";
}

function escapeCsvField(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function scoreForCsv(value: number | null, spectator: boolean) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return spectator ? 0 : "";
  }
  return Math.max(0, Math.round(value));
}

function buildVisionBattleCsv(result: VisionBattleResult) {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  const rows: Array<Array<string | number | null | undefined>> = [
    ["游戏时长", formatDurationForCsv(result)],
    ["玩家姓名", "队伍", "获胜/落败", "游戏分数", "帝国分数", "经济分数", "军事分数", "总分数"]
  ];

  for (const player of result.players) {
    const spectator = player.result === "spectator";
    rows.push([
      player.name,
      player.team === "red" ? "红方" : player.team === "blue" ? "蓝方" : "未知",
      player.result === "win"
        ? "获胜"
        : player.result === "lose"
          ? "落败"
          : player.result === "spectator"
            ? "观战"
            : "未知",
      scoreForCsv(player.gameScore, spectator),
      scoreForCsv(player.empireScore, spectator),
      scoreForCsv(player.economyScore, spectator),
      scoreForCsv(player.militaryScore, spectator),
      scoreForCsv(player.totalScore, spectator)
    ]);
  }

  return {
    csv: rows.map((row) => row.map(escapeCsvField).join(",")).join("\n"),
    csvFile: `ee2x-launcher-vision-${timestamp}.csv`
  };
}



export default function SettlementVision({ config, visible, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<{csv: string; csvFile: string}>();
  const [records, setRecords] = useState<SettlementVisionRecordSummary[]>([]);
  const refresh = useCallback(async () => {
    setRecords(await invoke<SettlementVisionRecordSummary[]>("list_settlement_vision_records"));
  }, []);

  const submit = useCallback(async (value: {csv: string; csvFile: string}) => {
    const result = await invoke<VisionBattleSubmitResult>("submit_vision_battle_csv", {
      payload: { ...value, serverUrl: config.settlementServerUrl }
    });
    setMessage(result.message || "战报已提交");
  }, [config.settlementServerUrl]);

  const recognize = useCallback(async () => {
    if (!isTauriRuntime || !config.settlementEnabled || !config.settlementVisionEnabled || busy) return;
    setBusy(true);
    setMessage("正在截图并识别结算结果…");
    try {
      const capture = await invoke<VisionCaptureResult>("capture_vision_screenshot", {payload: {showFeedback: true}});
      const result = await invoke<VisionBattleResult>("recognize_vision_battle", {
        payload: {
          apiUrl: config.settlementVisionApiUrl,
          apiKey: config.settlementVisionApiKey,
          model: config.settlementVisionModel,
          pngBase64: capture.pngBase64,
          width: capture.width,
          height: capture.height
        }
      });
      const csv = buildVisionBattleCsv(result);
      await invoke<VisionArchiveCsvResult>("archive_vision_battle_csv", {payload: csv});
      setDraft(csv);
      await refresh();
      setMessage("已归档截图和 CSV");
      if (config.settlementVisionAutoSubmit && !config.settlementVisionConfirmBeforeSubmit &&
          result.confidence >= config.settlementVisionMinConfidence && result.players.length > 0) {
        await submit(csv);
      }
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }, [config, busy, refresh, submit]);

  useEffect(() => {
    if (!isTauriRuntime) return;
    const unlisten = listen("settlement-vision-hotkey", () => void recognize());
    return () => { void unlisten.then(dispose => dispose()); };
  }, [recognize]);

  useEffect(() => {
    if (visible && isTauriRuntime) void refresh().catch(error => setMessage(String(error)));
  }, [refresh, visible]);

  if (!visible) return null;
  return (
    <section className="settings-form" aria-label="截图结算">
      <label className="setting-row">
        <span>游戏结算</span>
        <input type="checkbox" checked={config.settlementEnabled} onChange={event => onChange({...config, settlementEnabled: event.target.checked})} />
      </label>
      <label className="setting-row">
        <span>截图识别结算</span>
        <input type="checkbox" checked={config.settlementVisionEnabled} onChange={event => onChange({...config, settlementVisionEnabled: event.target.checked})} />
      </label>
      <label className="setting-row">
        <span>识别服务地址</span>
        <input value={config.settlementVisionApiUrl} onChange={event => onChange({...config, settlementVisionApiUrl: event.target.value})} />
      </label>
      <label className="setting-row">
        <span>识别模型</span>
        <input value={config.settlementVisionModel} onChange={event => onChange({...config, settlementVisionModel: event.target.value})} />
      </label>
      <label className="setting-row">
        <span>识别服务密钥</span>
        <input type="password" autoComplete="off" value={config.settlementVisionApiKey} onChange={event => onChange({...config, settlementVisionApiKey: event.target.value})} />
      </label>
      <div className="settings-recording-actions">
        <button className="mini-action" type="button" disabled={busy || !isTauriRuntime || !config.settlementEnabled || !config.settlementVisionEnabled} onClick={() => void recognize()}>截图识别</button>
        <button className="mini-action" type="button" disabled={busy || !draft} onClick={() => {
          if (draft) void submit(draft).catch(error => setMessage(String(error)));
        }}>提交战报</button>
      </div>
      {message && <p role="status">{message}</p>}
      {draft && <label className="setting-row"><span>战报 CSV</span><textarea value={draft.csv} onChange={event => setDraft({...draft, csv: event.target.value})} /></label>}
      {records.length > 0 && <ul>{records.map(record => <li key={record.id}>{record.createdAt} · {record.status}</li>)}</ul>}
    </section>
  );
}
