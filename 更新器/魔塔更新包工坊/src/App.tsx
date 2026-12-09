import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import SelfUpdate from "./SelfUpdate";
import packageInfo from "../package.json";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileCheck2,
  FileCode2,
  FileDiff,
  FilePlus2,
  FileText,
  Filter,
  Folder,
  FolderOpen,
  GitCompareArrows,
  History,
  Info,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
  HardDriveDownload,
  Save,
  ExternalLink,
} from "lucide-react";
import {
  bytes,
  DiffFile,
  kindNames,
  ScanResult,
  versionValid,
  newer,
} from "./model";
import {
  Artifact,
  AgentAPIStatus,
  bootstrapOnce,
  command,
  Credential,
  emptySettings,
  Environment,
  FIXED_REPO_ID,
  HistoryRecord,
  native,
  Progress,
  Settings,
} from "./native";

type Page = "compare" | "package" | "history" | "receive" | "cloud";
type Chain = {
  currentVersion: string;
  latestVersion: string;
  releases: Artifact[];
  packageBytes: number;
};
type ReleaseVersions = { previousVersion: string; nextVersion: string };
const menus = [
  {
    id: "compare",
    title: "版本比对",
    sub: "扫描目录与内容差异",
    icon: GitCompareArrows,
  },
  {
    id: "package",
    title: "打包与发布",
    sub: "提取差异，校验后发布",
    icon: Box,
  },
  { id: "history", title: "发布历史", sub: "记录、下载与复用", icon: History },
  {
    id: "receive",
    title: "发布前验证",
    sub: "游戏副本与更新验证",
    icon: HardDriveDownload,
  },
  { id: "cloud", title: "魔塔连接", sub: "仓库、签名与智能体 API", icon: Cloud },
] as const;

export default function App() {
  const [page, setPage] = useState<Page>("compare"),
    [cfg, setCfg] = useState<Settings>(emptySettings);
  const [ready, setReady] = useState(!native),
    [busy, setBusy] = useState(native ? "初始化本机引擎" : ""),
    [progress, setProgress] = useState<Progress | null>(null),
    [logs, setLogs] = useState<string[]>([]),
    [toast, setToast] = useState("");
  const [credential, setCredential] = useState<Credential>({
      configured: false,
    }),
    [environment, setEnvironment] = useState<Environment>({
      git: false,
      gitLfs: false,
      gitPath: "",
    }),
    [localLogin, setLocalLogin] = useState(false),
    [dataDir, setDataDir] = useState(""),
    [defaultReceiveDir, setDefaultReceiveDir] = useState(""),
    [ownKey, setOwnKey] = useState("");
  const [result, setResult] = useState<
      (ScanResult & { scanId: string }) | null
    >(null),
    [selected, setSelected] = useState(new Set<string>()),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [excludesOpen, setExcludesOpen] = useState(false);
  const [artifact, setArtifact] = useState<Artifact | null>(null),
    [records, setRecords] = useState<HistoryRecord[]>([]),
    [officialLatest, setOfficialLatest] = useState(""),
    [latest, setLatest] = useState(""),
    [historyMessage, setHistoryMessage] = useState(""),
    [signed, setSigned] = useState(false),
    [allowDelete, setAllowDelete] = useState(false),
    [lastFolder, setLastFolder] = useState("");
  const [token, setToken] = useState(""),
    [tokenKind, setTokenKind] = useState("accessToken"),
    [showToken, setShowToken] = useState(false),
    [connectionMessage, setConnectionMessage] = useState(""),
    [chain, setChain] = useState<Chain | null>(null),
    [receiveResult, setReceiveResult] = useState(""),
    [recovery, setRecovery] = useState<
      { target: string; status: string; message?: string }[]
    >([]);
  const [modal, setModal] = useState<"publish" | "help" | "receive" | "withdraw" | null>(
      null,
    ),
    [confirmed, setConfirmed] = useState(false);
  const [withdrawal, setWithdrawal] = useState<{
    version: string;
    versions: string[];
    latest: string;
    revision: string;
  } | null>(null);
  const [agentAPI, setAgentAPI] = useState<AgentAPIStatus | null>(null),
    [apiPort, setAPIPort] = useState("1439"),
    [agentToken, setAgentToken] = useState("");
  const [releaseVersions, setReleaseVersions] = useState<ReleaseVersions | null>(null),
    [releaseVersionError, setReleaseVersionError] = useState("");
  const manualVersion = useRef(false);
  const outputSave = useRef<Promise<unknown>>(Promise.resolve());
  const main = useRef<HTMLElement>(null),
    dialog = useRef<HTMLDivElement>(null);
  const disabled = !!busy || !ready || !native;
  const receiveDir = cfg.targetPath || defaultReceiveDir;
  const baseVersions = useMemo(
    () => [...new Set(records.map((record) => record.version))].sort(
      (a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0),
    ),
    [records],
  );
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 6500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [page]);
  useEffect(() => {
    if (!native) return;
    let alive = true,
      unlisten: (() => void) | undefined,
      unclose: (() => void) | undefined;
    listen<Progress | { type: "log"; message: string } | { type: "artifact"; value: Artifact }>(
      "studio-event",
      (event) => {
        if (!alive) return;
        const payload = event.payload;
        if (payload.type === "progress") setProgress(payload);
        else if (payload.type === "artifact") {
          setArtifact(payload.value);
          setLastFolder(payload.value.localDir || "");
        }
        else setLogs((old) => [...old.slice(-59), payload.message]);
      },
    ).then((fn) => (alive ? (unlisten = fn) : fn()));
    listen<string>("studio-close-blocked", (event) => {
      if (alive) setToast(event.payload);
    }).then((fn) => (alive ? (unclose = fn) : fn()));
    bootstrapOnce()
      .then((value) => {
        if (!alive) return;
        setCfg(value.settings);
        setCredential(value.credential);
        setOwnKey(value.publicKey);
        setEnvironment(value.environment);
        setLocalLogin(value.localLoginAvailable);
        setDataDir(value.dataDir);
        setDefaultReceiveDir(value.defaultReceiveDir);
        setRecords(value.history);
        setRecovery(value.recovery);
        if (value.agentAPI) {
          setAgentAPI(value.agentAPI);
          setAPIPort(String(value.agentAPI.port));
        }
        setReady(true);
        setBusy("");
        if (value.deferredRecovery)
          setToast("其他窗口或智能体正在操作，已加载配置。请等待任务结束后检查中断恢复。");
        if (value.recovery.length)
          setToast("已检查上次中断的更新，请在发布前验证页查看恢复结果。");
        if (value.apiStartupError)
          setToast(`API 自动启动失败：${value.apiStartupError} 可在“魔塔连接 → 智能体 API”中查看状态并重试。`);
      })
      .catch((error) => {
        if (alive) {
          setBusy("");
          setToast(String(error));
        }
      });
    return () => {
      alive = false;
      unlisten?.();
      unclose?.();
    };
  }, []);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement as HTMLElement;
    dialog.current?.querySelector<HTMLElement>("button,input")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setModal(null);
      if (event.key === "Tab") {
        const controls = Array.from(
          dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled)",
          ) || [],
        );
        if (!controls.length) return;
        const first = controls[0],
          last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [modal, busy]);

  const picked = useMemo(
    () => result?.files.filter((file) => selected.has(file.path)) || [],
    [result, selected],
  );
  const payload = picked.filter((file) => file.kind !== "deleted"),
    deletions = picked.filter((file) => file.kind === "deleted"),
    rawSize = payload.reduce((n, file) => n + file.size, 0);
  const visible =
    result?.files.filter(
      (file) =>
        (filter === "all" || file.kind === filter) &&
        file.path.toLowerCase().includes(query.toLowerCase()),
    ) || [];
  const counts = {
    added: result?.files.filter((x) => x.kind === "added").length || 0,
    modified: result?.files.filter((x) => x.kind === "modified").length || 0,
    deleted: result?.files.filter((x) => x.kind === "deleted").length || 0,
  };
  const allVisible =
    visible.length > 0 && visible.every((file) => selected.has(file.path));
  function update<K extends keyof Settings>(field: K, value: Settings[K]) {
    setCfg((old) => ({ ...old, [field]: value }));
    if (["oldPath", "newPath", "exclude"].includes(field)) {
      setResult(null);
      setSelected(new Set());
    }
    if (
      [
        "oldPath",
        "newPath",
        "exclude",
        "version",
        "baseVersion",
        "notes",
        "outputDir",
      ].includes(field)
    )
      setArtifact(null);
    if (
      [
        "targetPath",
        "targetBaseVersion",
        "trustedPublicKey",
      ].includes(field)
    )
      setChain(null);
  }
  async function run<T>(
    name: string,
    args: unknown,
    label: string,
  ): Promise<T | undefined> {
    if (disabled) {
      if (!native) setToast("请打开Windows程序使用本机功能。");
      return;
    }
    setBusy(label);
    setProgress(null);
    setLogs([]);
    try {
      await outputSave.current;
      return await command<T>(name, args);
    } catch (error) {
      setToast(String(error).replace(/^Error:\s*/, ""));
      return undefined;
    } finally {
      setBusy("");
    }
  }
  function persistOutputDir(path: string) {
    if (!native || !ready || !path.trim()) return;
    outputSave.current = outputSave.current
      .then(() => command("save_settings", { outputDir: path }))
      .catch((error) => setToast(`输出目录保存失败：${String(error).replace(/^Error:\s*/, "")}，请重试。`));
  }
  async function pickDir(
    field: "oldPath" | "newPath" | "outputDir" | "targetPath",
  ) {
    if (disabled) return;
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title:
          "选择" +
          {
            oldPath: "旧版目录",
            newPath: "新版目录",
            outputDir: "输出目录",
            targetPath: "游戏副本",
          }[field],
        defaultPath: (field === "targetPath" ? receiveDir : cfg[field]) || undefined,
      });
      if (typeof path === "string") {
        update(field, path);
        if (field === "outputDir") persistOutputDir(path);
      }
    } catch (error) {
      setToast(String(error));
    }
  }
  async function pickFile(title: string) {
    return await open({ title, multiple: false, directory: false });
  }
  async function saveFile(title: string, name: string) {
    return await save({
      title,
      defaultPath: cfg.outputDir ? `${cfg.outputDir}\\${name}` : name,
      filters: [{ name: "JSON文件", extensions: ["json"] }],
    });
  }
  async function openDir(path: string) {
    try {
      await invoke("studio_open_dir", { path });
    } catch (error) {
      setToast(String(error));
    }
  }
  async function helpUrl(url: string) {
    try {
      if (native) await invoke("studio_open_help", { url });
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setToast(String(error));
    }
  }
  async function refreshHistory() {
    const value = await run<{
      items: HistoryRecord[];
      latestVersion: string;
      officialLatestVersion: string;
      signed: boolean;
      message: string;
    }>("history", { repoId: cfg.repoId }, "读取发布历史");
    if (value) {
      setRecords(value.items);
      setOfficialLatest(value.officialLatestVersion);
      setLatest(value.latestVersion);
      setSigned(value.signed);
      setHistoryMessage(value.message);
    }
  }
  async function navigate(next: Page) {
    if (busy) return;
    setPage(next);
    if ((next === "history" || next === "receive") && native && ready)
      await refreshHistory();
    if (next === "cloud" && native && ready) await refreshAPIStatus();
    if (next === "package" && native && ready) await refreshReleaseVersions();
  }
  async function refreshReleaseVersions() {
    setReleaseVersions(null);
    setReleaseVersionError("");
    const value = await run<ReleaseVersions>("release_versions", {}, "读取魔搭最新版本");
    if (!value) {
      setReleaseVersionError("读取上一版本失败，请检查网络后重试。");
      return;
    }
    const version = manualVersion.current && versionValid(cfg.version) && newer(cfg.version, value.previousVersion)
      ? cfg.version : value.nextVersion;
    if (cfg.baseVersion !== value.previousVersion || cfg.version !== version) setArtifact(null);
    setCfg((old) => ({ ...old, baseVersion: value.previousVersion, version }));
    setReleaseVersions(value);
  }
  async function refreshAPIStatus() {
    const value = await run<AgentAPIStatus>("api_status", {}, "读取智能体 API 状态");
    if (value) {
      setAgentAPI(value);
      setAPIPort(String(value.port));
    }
  }
  async function controlAPI(start: boolean) {
    const value = await run<AgentAPIStatus>(start ? "api_start" : "api_stop", {},
      start ? "启动智能体 API" : "停止智能体 API");
    if (value) {
      setAgentAPI(value);
      setAPIPort(String(value.port));
      setToast(value.running ? `智能体 API 已启动：${value.baseUrl}` : "智能体 API 已停止。");
    }
  }
  async function copyAgentToken() {
    const value = await run<{ token: string }>("api_token", {}, "读取 API 调用密钥");
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value.token);
      setToast("已复制 API 调用密钥，可配置到本机智能体。");
    } catch {
      setAgentToken(value.token);
      setToast("自动复制不可用，请从调用密钥框手动复制。");
    }
  }
  function toggle(path: string) {
    setSelected((old) => {
      const value = new Set(old);
      value.has(path) ? value.delete(path) : value.add(path);
      return value;
    });
    setArtifact(null);
    setAllowDelete(false);
  }
  async function compare() {
    const value = await run<ScanResult & { scanId: string }>(
      "scan",
      { oldPath: cfg.oldPath, newPath: cfg.newPath, exclude: cfg.exclude },
      "比对目录",
    );
    if (value) {
      setResult(value);
      setSelected(
        new Set(
          value.files.filter((x) => x.kind !== "deleted").map((x) => x.path),
        ),
      );
      setFilter("all");
      setQuery("");
      setArtifact(null);
      setAllowDelete(false);
      setToast(
        `比对完成100% · ${value.files.length}个差异，${value.unchanged}个文件不变。`,
      );
    }
  }
  async function packAndPublish() {
    if (!credential.configured || artifact?.status === "已发布") return;
    if (!artifact && (!result || !releaseVersions)) return;
    if (
      !artifact && (!versionValid(cfg.version) ||
      !newer(cfg.version, releaseVersions!.previousVersion))
    ) {
      setToast("新版本号必须高于自动读取的上一版本。");
      return;
    }
    setModal(null);
    const value = await run<Artifact>(
      "pack_and_publish",
      artifact?.artifactId ? { artifactId: artifact.artifactId, repoId: cfg.repoId } : {
        scanId: result!.scanId,
        selectedPaths: [...selected],
        baseVersion: releaseVersions!.previousVersion,
        autoBaseVersion: true,
        version: cfg.version,
        notes: cfg.notes,
        repoId: cfg.repoId,
        outputDir: cfg.outputDir,
        allowDelete,
      },
      artifact ? "重试发布已保存的更新包" : "打包并发布",
    );
    if (value) {
      setArtifact(value);
      setLastFolder(value.localDir || "");
      setToast(`版本${value.version}已打包并发布，更新包已保存到${value.localDir || cfg.outputDir}。`);
      await refreshHistory();
    }
  }
  async function checkConnection() {
    const value = await run<{
      latestVersion: string;
      message: string;
      environment: Environment;
      signed: boolean;
    }>(
      "connection",
      { repoId: cfg.repoId, gitPath: cfg.gitPath },
      "检查魔塔连接",
    );
    if (value) {
      setEnvironment(value.environment);
      setLatest(value.latestVersion);
      setSigned(value.signed);
      setConnectionMessage(value.message);
      setToast("仓库读取检查通过。");
    }
  }
  async function saveToken() {
    const value = await run<Credential>(
      "save_token",
      { token, kind: tokenKind },
      "保存本机凭据",
    );
    if (value) {
      setCredential(value);
      setToken("");
      setToast("已保存到Windows凭据管理器，不会写进配置或更新包。");
    }
  }
  async function importToken() {
    const path = await pickFile("导入API Key或Token文件");
    if (typeof path !== "string") return;
    const value = await run<Credential>(
      "import_token",
      { path },
      "导入密钥文件",
    );
    if (value) {
      setCredential(value);
      setToken("");
      setToast("密钥文件已导入并安全保存，该文件会自动从更新包排除。");
    }
  }
  async function useLocalToken() {
    const value = await run<Credential>(
      "use_local_token",
      {},
      "读取本机魔塔登录凭据",
    );
    if (value) {
      setCredential(value);
      setToken("");
      setToast("已导入本机Git Token，仅保存于Windows凭据管理器。");
    }
  }
  async function previewWithdrawal(version: string) {
    const plan = await run<Omit<NonNullable<typeof withdrawal>, "version">>(
      "preview_withdrawal",
      { version },
      "检查下架范围",
    );
    if (!plan) return;
    setWithdrawal({ ...plan, version });
    setConfirmed(false);
    setModal("withdraw");
  }

  async function withdraw() {
    if (!withdrawal || !confirmed || !credential.configured) return;
    const { version, revision, latest } = withdrawal;
    setModal(null);
    const result = await run("withdraw_official", { version, revision }, "下架正式更新");
    if (result) {
      setToast(`下架完成，正式最新版本为 ${latest}。`);
      await refreshHistory();
    }
  }

  async function downloadRecord(item: HistoryRecord) {
    const output = await open({
      directory: true,
      multiple: false,
      title: `保存${item.version}更新包和配套清单`,
      defaultPath: cfg.outputDir || undefined,
    });
    if (typeof output !== "string") return;
    const value = await run<{ path: string; outputDir: string }>(
      "download_update",
      { repoId: item.repoId, version: item.version, schemaVersion: item.schemaVersion ?? 2, outputDir: output },
      "下载历史更新包",
    );
    if (value) {
      setLastFolder(value.outputDir);
      setToast(
        "已保存 ZIP、配套清单和发布记录，ZIP 的 SHA-256 校验通过。",
      );
    }
  }
  async function exportRecord(item: HistoryRecord) {
    const path = await saveFile(
      "导出发布记录",
      `版本记录-${item.version}-V${item.schemaVersion ?? 2}.json`,
    );
    if (!path) return;
    const value = await run<{ path: string }>(
      "export_record",
      { repoId: item.repoId, version: item.version, schemaVersion: item.schemaVersion ?? 2, path },
      "导出发布记录",
    );
    if (value) setToast(`已导出：${value.path}`);
  }
  async function checkReceiver() {
    const value = await run<Chain>(
      "receiver_check",
      {
        repoId: cfg.repoId,
        targetPath: cfg.targetPath,
        baseVersion: cfg.targetBaseVersion,
      },
      "检查接收版本",
    );
    if (value) {
      setChain(value);
      setToast(
        value.releases.length
          ? `需要依次应用${value.releases.length}个版本。`
          : "本地已是最新版本。",
      );
    }
  }
  async function receive() {
    setModal(null);
    const value = await run<{
      version: string;
      appliedVersions: string[];
      noOp: boolean;
    }>(
      "receive",
      {
        repoId: cfg.repoId,
        targetPath: cfg.targetPath,
        baseVersion: cfg.targetBaseVersion,
      },
      "接收并更新本地",
    );
    if (value) {
      setReceiveResult(
        value.noOp
          ? "已是最新版本，文件未改动。"
          : `已更新至${value.version}，应用${value.appliedVersions.length}个版本。`,
      );
      update("targetBaseVersion", value.version);
      setChain(null);
      setToast("正式版本链、更新包与落地文件校验通过。");
    }
  }
  async function offline() {
    const path = await open({
      title: "选择ZIP（同目录需配套manifest）",
      multiple: false,
      filters: [{ name: "更新包", extensions: ["zip"] }],
    });
    if (typeof path !== "string") return;
    const value = await run<{ version: string }>(
      "offline_apply",
      {
        packagePath: path,
        targetPath: cfg.targetPath,
        baseVersion: cfg.targetBaseVersion,
      },
      "应用离线更新包",
    );
    if (value) {
      setReceiveResult(`离线更新完成：${value.version}`);
      update("targetBaseVersion", value.version);
      setToast("离线更新与文件校验通过。");
    }
  }
  async function recoverUpdates() {
    const value = await run<
      { target: string; status: string; message?: string }[]
    >(
      "recover",
      cfg.targetPath ? { targetPath: cfg.targetPath } : {},
      "恢复中断更新",
    );
    if (value) {
      setRecovery(value);
      setToast(
        value.length ? "恢复检查完成，请查看结果。" : "没有待恢复事务。",
      );
    }
  }
  const progressCard = busy && (
    <div className="scan-progress" aria-busy="true">
      <div className="scan-progress-heading">
        <span className="scan-progress-status">
          <span className="scan-breath-dot" />
          {progress?.stage || busy}
        </span>
        <strong className="scan-percentage">
          {Math.floor(progress?.percent || 0)}
          <span>%</span>
        </strong>
      </div>
      <div
        className="progress-track scan-progress-track"
        role="progressbar"
        aria-label="操作进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(progress?.percent || 0)}
      >
        <span style={{ width: `${progress?.percent || 0}%` }} />
      </div>
      <div className="scan-progress-detail">
        <span className="scan-file-count">
          {progress?.total
            ? progress.unit === "bytes"
              ? `${bytes(progress.done)} / ${bytes(progress.total)}`
              : `已处理 ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} 个文件`
            : "正在处理，请稍候…"}
        </span>
        <button
          className="text-button"
          onClick={() =>
            invoke("studio_cancel")
              .then(() => setToast("正在取消，等待安全收尾…"))
              .catch((e) => setToast(String(e)))
          }
          disabled={!native || progress?.canCancel === false}
        >
          {progress?.canCancel === false ? "正在确认发布" : "取消操作"}
        </button>
      </div>
      {progress?.path && <small title={progress.path}>{progress.path}</small>}
    </div>
  );

  return (
    <div className="studio-app">
      <aside className="sidebar">
        <div className="brand">
          <img src="/EE2X.ico" alt="EE2X" />
          <div>
            <strong>远航更新工坊</strong>
            <span>EE2X UPDATE STUDIO</span>
          </div>
        </div>
        <div className="workspace-label">
          发布工作台<span>01</span>
        </div>
        <nav aria-label="工作台导航">
          {menus.map((item) => (
            <button
              key={item.id}
              aria-label={item.title}
              className={`nav-item ${page === item.id ? "active" : ""}`}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => navigate(item.id)}
              disabled={!!busy}
            >
              <item.icon size={19} />
              <div>
                <strong>{item.title}</strong>
                <small>{item.sub}</small>
              </div>
              {page === item.id && <ChevronRight size={15} />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="source-status">
            <span className="status-dot" />
            <div>
              <strong>本机处理引擎</strong>
              <small>
                {native
                  ? ready
                    ? "已就绪 · 真实文件操作"
                    : "正在初始化"
                  : "请运行Windows程序"}
              </small>
            </div>
            <ShieldCheck size={17} />
          </div>
          <button className="help-button" onClick={() => setModal("help")}>
            <Info size={15} />
            使用与API配置
            <ChevronRight size={14} />
          </button>
          <div className="sidebar-version">
            <span>远航版更新工具</span>
            <span>v{packageInfo.version}</span>
          </div>
          <SelfUpdate ready={ready} blocked={disabled} promptBlocked={!!modal || !!busy}
            setBusy={setBusy} beforeInstall={async () => { await outputSave.current; }} />
        </div>
      </aside>
      <div className="workspace">
        <header className={`topbar ${page === "compare" ? "topbar-compare" : ""}`}>
          <div className="breadcrumb">
            工作台
            <ChevronRight size={13} />
            <span>{menus.find((x) => x.id === page)?.title}</span>
          </div>
          {page === "compare" && (
            <div className="workflow" aria-label="发布步骤" title="按内容哈希比对，文件保持原样">
              <span className="workflow-step current">
                <b>01</b>选择版本
              </span>
              <i />
              <span className={`workflow-step ${result ? "current" : ""}`}>
                <b>02</b>比对差异
              </span>
              <i />
              <span className="workflow-step">
                <b>03</b>打包与发布
              </span>
              <span className="workflow-note">
                按内容哈希比对 · 文件保持原样
              </span>
            </div>
          )}
          <div className="topbar-actions">
            {page === "package" && (
              <button
                className="text-button"
                onClick={() => navigate("compare")}
                disabled={!!busy}
              >
                <ArrowLeft size={14} />
                返回比对
              </button>
            )}
            <span className="demo-badge">
              {native ? "Windows 桌面程序" : "界面预览 · 本机操作请打开EXE"}
            </span>
            <button
              className="text-button"
              disabled={disabled}
              onClick={async () => {
                const value = await run<Settings>(
                  "save_settings",
                  cfg,
                  "保存配置",
                );
                if (value)
                  setToast("配置已保存，Token单独保存在Windows凭据管理器。");
              }}
            >
              <Save size={14} />
              保存配置
            </button>
            <button
              className="icon-button"
              aria-label="魔塔连接设置"
              onClick={() => navigate("cloud")}
              disabled={!!busy}
            >
              <Settings2 size={17} />
            </button>
          </div>
        </header>
        <main className="main-content" ref={main}>
          {!native && (
            <div className="preview-notice native-required">
              <Info size={17} />
              <span>
                此页面用于查看界面。真实目录、凭据、打包和发布请运行交付的Windows程序。
              </span>
            </div>
          )}
          {page === "compare" && (
            <>
              <section className="panel paths-panel">
                <div className="panel-title">
                  <div>
                    <FolderOpen size={18} />
                    <h2>版本目录</h2>
                  </div>
                  <span className="quiet-note">不使用文件时间代替内容校验</span>
                </div>
                <div className="path-grid">
                  {(["oldPath", "newPath"] as const).map((field, index) => (
                    <div
                      className={`path-card ${index ? "new" : "old"}`}
                      key={field}
                    >
                      <div className="path-card-top">
                        <span className="version-label">
                          {index ? "新版目录" : "旧版目录"}
                        </span>
                        <span className="path-role">
                          {index ? "待发布版本" : "比较基准"}
                        </span>
                      </div>
                      <div className="native-path-entry">
                        <Folder size={22} />
                        <input
                          aria-label={index ? "新版目录" : "旧版目录"}
                          value={cfg[field]}
                          onChange={(e) => update(field, e.target.value)}
                          placeholder="粘贴目录路径，或点击浏览"
                          disabled={disabled}
                        />
                        <button
                          className="secondary-button"
                          onClick={() => pickDir(field)}
                          disabled={disabled}
                        >
                          浏览
                          <ChevronRight size={13} />
                        </button>
                      </div>
                      <div className="path-meta">
                        <span className="status-dot" />
                        {result
                          ? `${(index ? result.newCount : result.oldCount).toLocaleString()} 个可比较文件`
                          : "选择已存在的本机文件夹"}
                      </div>
                    </div>
                  ))}
                  <span className="path-arrow">
                    <ArrowRight size={18} />
                  </span>
                </div>
                <div className="compare-toolbar">
                  <button
                    className="text-button"
                    onClick={() => setExcludesOpen(!excludesOpen)}
                    disabled={!!busy}
                  >
                    <Filter size={14} />
                    排除规则
                  </button>
                  <span className="compare-hint">密钥、存档和日志默认排除</span>
                  <button
                    className="primary-button scan-button"
                    onClick={compare}
                    disabled={disabled || !cfg.oldPath || !cfg.newPath}
                  >
                    <GitCompareArrows size={16} />
                    {result ? "重新比对" : "开始比对"}
                  </button>
                </div>
                {excludesOpen && (
                  <div className="exclude-editor">
                    <label htmlFor="excludes">跳过这些文件或目录</label>
                    <input
                      id="excludes"
                      value={cfg.exclude}
                      onChange={(e) => update("exclude", e.target.value)}
                      disabled={disabled}
                    />
                    <small>
                      逗号分隔，支持*。导入的密钥文件和敏感密钥类型始终自动排除。
                    </small>
                  </div>
                )}
                {busy && progressCard}
              </section>
              <div className="stats-grid">
                {(
                  [
                    { kind: "added", label: "新增文件", icon: FilePlus2 },
                    { kind: "modified", label: "修改文件", icon: FileDiff },
                    { kind: "deleted", label: "删除文件", icon: Trash2 },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.kind}
                    className={`stat-card ${item.kind} ${filter === item.kind ? "stat-active" : ""}`}
                    onClick={() =>
                      setFilter(filter === item.kind ? "all" : item.kind)
                    }
                    disabled={!result || !!busy}
                  >
                    <span className="stat-icon">
                      <item.icon size={20} />
                    </span>
                    <div>
                      <span>{item.label}</span>
                      <strong>
                        {result ? counts[item.kind] : "—"}
                        <small>个</small>
                      </strong>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                ))}
                <div className="stat-card unchanged">
                  <span className="stat-icon">
                    <CheckCheck size={20} />
                  </span>
                  <div>
                    <span>保持不变</span>
                    <strong>
                      {result ? result.unchanged.toLocaleString() : "—"}
                      <small>个</small>
                    </strong>
                  </div>
                </div>
              </div>
              <section className="panel diff-panel">
                <div className="panel-title">
                  <div>
                    <FileDiff size={18} />
                    <h2>差异文件</h2>
                    <span className="count-pill">
                      {result?.files.length || 0}
                    </span>
                  </div>
                  <span className="quiet-note">
                    {result
                      ? `已排除${result.excluded}项 · 删除默认不选`
                      : "等待比对结果"}
                  </span>
                </div>
                <div className="file-toolbar">
                  <div
                    className="filter-tabs"
                    role="group"
                    aria-label="差异类型"
                  >
                    {["all", "added", "modified", "deleted"].map((kind) => (
                      <button
                        key={kind}
                        aria-pressed={filter === kind}
                        className={filter === kind ? "active" : ""}
                        onClick={() => setFilter(kind)}
                      >
                        {kind === "all"
                          ? "全部"
                          : kindNames[kind as keyof typeof kindNames]}
                        <span>
                          {kind === "all"
                            ? result?.files.length || 0
                            : counts[kind as keyof typeof counts]}
                        </span>
                      </button>
                    ))}
                  </div>
                  <label className="search-field">
                    <Search size={15} />
                    <input
                      aria-label="搜索差异文件"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="搜索路径或文件名"
                    />
                    {query && (
                      <button
                        aria-label="清空搜索"
                        onClick={() => setQuery("")}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </label>
                </div>
                <div className="file-table-wrap">
                  <table className="file-table">
                    <thead>
                      <tr>
                        <th className="check-col">
                          <input
                            type="checkbox"
                            aria-label="全选当前筛选文件"
                            checked={allVisible}
                            disabled={!visible.length || !!busy}
                            onChange={() => {
                              setSelected((old) => {
                                const value = new Set(old);
                                visible.forEach((file) =>
                                  allVisible
                                    ? value.delete(file.path)
                                    : value.add(file.path),
                                );
                                return value;
                              });
                              setArtifact(null);
                              setAllowDelete(false);
                            }}
                          />
                        </th>
                        <th>文件路径</th>
                        <th>变化</th>
                        <th className="size-col">文件大小</th>
                        <th className="size-col">大小变化</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((file) => (
                        <tr
                          key={file.path}
                          className={selected.has(file.path) ? "checked" : ""}
                        >
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`选择 ${file.path}`}
                              checked={selected.has(file.path)}
                              onChange={() => toggle(file.path)}
                              disabled={!!busy}
                            />
                          </td>
                          <td>
                            <div className="file-path">
                              <FileCode2 size={16} />
                              <span title={file.path}>{file.path}</span>
                            </div>
                          </td>
                          <td>
                            <span className={`change-badge ${file.kind}`}>
                              <span />
                              {kindNames[file.kind]}
                            </span>
                          </td>
                          <td className="size-cell">
                            {bytes(
                              file.kind === "deleted"
                                ? file.oldSize
                                : file.size,
                            )}
                          </td>
                          <td className="size-cell">
                            {file.kind === "deleted"
                              ? `−${bytes(file.oldSize)}`
                              : file.size === file.oldSize
                                ? "内容变化"
                                : `${file.size > file.oldSize ? "+" : "−"}${bytes(Math.abs(file.size - file.oldSize))}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!visible.length && (
                    <div className="empty-state">
                      <FolderOpen size={28} />
                      <strong>
                        {result ? "没有匹配的差异" : "从两个目录开始"}
                      </strong>
                      <p>
                        {result
                          ? "调整搜索或筛选条件，或确认两个版本内容确实相同。"
                          : "选择旧版和新版目录，点击开始比对。"}
                      </p>
                    </div>
                  )}
                </div>
                <div className="file-table-footer">
                  <span>显示{visible.length}项</span>
                  <button
                    className="text-button"
                    disabled={!result || !!busy}
                    onClick={() => {
                      setSelected(
                        new Set(
                          result?.files
                            .filter((x) => x.kind !== "deleted")
                            .map((x) => x.path),
                        ),
                      );
                      setArtifact(null);
                      setAllowDelete(false);
                    }}
                  >
                    恢复默认选择
                  </button>
                </div>
              </section>
            </>
          )}
          {page === "package" && (
            <div className="package-layout">
              <div className="package-main">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <FileText size={18} />
                      <h2>版本与更新说明</h2>
                    </div>
                    <span className="quiet-note">stable · 正式游戏更新</span>
                  </div>
                  <div className="form-body">
                    <div className="form-grid">
                      <div className="readonly-field">
                        <span id="previous-version-label">上一版本</span>
                        <output aria-labelledby="previous-version-label" className="readonly-version">
                          {releaseVersions?.previousVersion || (busy === "读取魔搭最新版本" ? "正在读取魔搭最新版本…" : "等待从魔搭读取")}
                        </output>
                      </div>
                      <label>
                        新版本号
                        <input
                          value={releaseVersions ? cfg.version : ""}
                          onChange={(e) => { manualVersion.current = true; update("version", e.target.value); }}
                          placeholder="自动递增，也可手动填写"
                          disabled={disabled || !releaseVersions}
                        />
                      </label>
                    </div>
                    <div className="field-hint">
                      <Info size={14} />
                      {releaseVersionError || "上一版本自动从魔搭读取，新版本可自动递增或手动填写。"}
                      <button className="text-button" onClick={refreshReleaseVersions} disabled={disabled}>
                        <RefreshCw size={13} />刷新上一版本
                      </button>
                      {releaseVersions && (
                        <button
                          className="text-button"
                          onClick={() => {
                            manualVersion.current = false;
                            update("version", releaseVersions.nextVersion);
                          }}
                          disabled={disabled}
                        >
                          自动递增
                        </button>
                      )}
                    </div>
                    <label>
                      更新说明
                      <textarea
                        rows={5}
                        value={cfg.notes}
                        onChange={(e) => update("notes", e.target.value)}
                        placeholder="描述本次更新内容…"
                        disabled={disabled}
                      />
                    </label>
                    <label>
                      输出目录
                      <div className="native-input-group">
                        <input
                          value={cfg.outputDir}
                          onChange={(e) => update("outputDir", e.target.value)}
                          onBlur={(e) => persistOutputDir(e.target.value)}
                          placeholder="选择更新包输出目录"
                          disabled={disabled}
                        />
                        <button
                          className="secondary-button"
                          onClick={() => pickDir("outputDir")}
                          disabled={disabled}
                        >
                          <FolderOpen size={15} />
                          浏览
                        </button>
                      </div>
                    </label>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <FileArchive size={18} />
                      <h2>打包内容</h2>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => navigate("compare")}
                      disabled={!!busy}
                    >
                      调整选择
                      <ArrowRight size={14} />
                    </button>
                  </div>
                  <div className="package-summary-row">
                    <div>
                      <strong>{payload.length}</strong>
                      <span>更新文件</span>
                    </div>
                    <div>
                      <strong>{deletions.length}</strong>
                      <span>删除项</span>
                    </div>
                    <div>
                      <strong>{bytes(rawSize)}</strong>
                      <span>原始体积</span>
                    </div>
                  </div>
                  {deletions.length > 0 && (
                    <div className="delete-confirm">
                      <div className="deletion-warning">
                        <Trash2 size={16} />
                        所选更新将删除下列旧文件：
                      </div>
                      <ul>
                        {deletions.map((file) => (
                          <li key={file.path}>{file.path}</li>
                        ))}
                      </ul>
                      <label className="confirmation-check">
                        <input
                          type="checkbox"
                          checked={allowDelete}
                          onChange={(e) => setAllowDelete(e.target.checked)}
                          disabled={!!busy}
                        />
                        我已确认这些旧文件需要删除
                      </label>
                    </div>
                  )}
                  <div className="artifact-list">
                    <div>
                      <FileArchive size={19} />
                      <span>
                        <strong>game-update.zip</strong>
                        <small>只提取当前勾选的新增与修改文件</small>
                      </span>
                    </div>
                    <div>
                      <FileCheck2 size={19} />
                      <span>
                        <strong>manifest.json</strong>
                        <small>文件哈希、基准快照与删除项</small>
                      </span>
                    </div>
                    <div>
                      <FileCode2 size={19} />
                      <span>
                        <strong>release.json</strong>
                        <small>版本、更新说明与公开下载地址</small>
                      </span>
                    </div>
                  </div>
                </section>
                {busy && (
                  <section className="panel job-panel">
                    <div className="panel-title">
                      <div>
                        <LoaderCircle size={17} className="spin" />
                        <h2>{busy}</h2>
                      </div>
                    </div>
                    {progressCard}
                    <div className="job-logs">
                      {logs.map((line, index) => (
                        <div key={index}>
                          <Check size={13} />
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {artifact && (
                  <section className="panel">
                    <div className="panel-title">
                      <div>
                        <PackageCheck size={18} />
                        <h2>
                          {artifact.status === "已发布"
                            ? "发布已完成"
                            : "更新包已就绪"}
                        </h2>
                      </div>
                      <span className="success-badge">校验通过</span>
                    </div>
                    <div className="form-body">
                      <p className="native-path-note">{artifact.localDir}</p>
                      <div className="field-hint">
                        ZIP：{bytes(artifact.packageSize)} ·{" "}
                        {artifact.fileCount}个文件 · {artifact.deleteCount}
                        个删除项
                      </div>
                      <button
                        className="secondary-button"
                        onClick={() => openDir(artifact.localDir!)}
                        disabled={!!busy}
                      >
                        <FolderOpen size={15} />
                        打开更新包目录
                      </button>
                    </div>
                  </section>
                )}
              </div>
              <aside className="release-aside">
                <div className="panel release-overview">
                  <div className="release-version">
                    <Box size={27} />
                    <h2>{releaseVersions ? cfg.version || "待填写" : "待读取"}</h2>
                    <span>stable</span>
                  </div>
                  <dl>
                    <div>
                      <dt>上一版本</dt>
                      <dd>{releaseVersions?.previousVersion || "待读取"}</dd>
                    </div>
                    <div>
                      <dt>更新文件</dt>
                      <dd>{payload.length}个</dd>
                    </div>
                    <div>
                      <dt>删除项</dt>
                      <dd>{deletions.length}个</dd>
                    </div>
                    <div>
                      <dt>实际ZIP体积</dt>
                      <dd>
                        {artifact ? bytes(artifact.packageSize) : "打包后计算"}
                      </dd>
                    </div>
                  </dl>
                  <div className="overview-source">
                    <Cloud size={18} />
                    <div>
                      <span>发布仓库</span>
                      <strong>{cfg.repoId || "请先配置"}</strong>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="配置发布仓库"
                      onClick={() => navigate("cloud")}
                      disabled={!!busy}
                    >
                      <Settings2 size={15} />
                    </button>
                  </div>
                  <button
                    className="primary-button wide"
                    onClick={() => {
                      setConfirmed(false);
                      setModal("publish");
                    }}
                    disabled={
                      disabled ||
                      !credential.configured ||
                      artifact?.status === "已发布" ||
                      (!artifact && (!releaseVersions || !result || !picked.length || !cfg.notes.trim() || !cfg.outputDir.trim() ||
                        (!allowDelete && deletions.length > 0)))
                    }
                  >
                    <CloudUpload size={16} />
                    {artifact?.status === "已发布" ? "已发布" : artifact ? "重试发布" : "打包并发布"}
                  </button>
                  {!credential.configured && (
                    <button
                      className="text-button wide"
                      onClick={() => navigate("cloud")}
                    >
                      先配置Access Token
                    </button>
                  )}
                  <small className="overview-footnote">
                    <ShieldCheck size={13} />
                    更新包自动保存到输出目录，校验后发布
                  </small>
                </div>
                <div className="publishing-steps">
                  <strong>真实发布顺序</strong>
                  {[
                    "检查基准与版本冲突",
                    "上传包和清单",
                    "匿名完整下载与校验",
                    "切换正式五份索引",
                    "回读确认并归档",
                  ].map((text, index) => (
                    <div key={text}>
                      <span>{index + 1}</span>
                      <p>{text}</p>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          )}
          {page === "history" && (
            <>
              <div className="history-summary">
                <span>
                  <History size={17} />
                  {records.length}条记录
                </span>
                <span>
                  当前仓库<strong>{cfg.repoId || "全部本地记录"}</strong>
                </span>
                <button
                  className="text-button"
                  onClick={refreshHistory}
                  disabled={disabled}
                >
                  <RefreshCw size={14} />
                  刷新历史
                </button>
              </div>
              {historyMessage && (
                <div className="preview-notice native-notice">
                  <Info size={15} />
                  <span>{historyMessage}</span>
                </div>
              )}
              {officialLatest && (
                <div className="field-hint history-signature">
                  <Cloud size={14} />
                  正式游戏更新 · 最新 {officialLatest}
                </div>
              )}
              {busy && progressCard}
              <div className="history-list">
                {records.map((item) => (
                  <section
                    className="panel history-card"
                    key={`${item.repoId}/${item.schemaVersion ?? 2}/${item.version}/${item.schemaVersion === 1 ? item.releaseId : item.artifactId || "remote"}`}
                  >
                    <div className="history-icon">
                      <PackageCheck size={23} />
                    </div>
                    <div className="history-copy">
                      <div>
                        <h2>{item.version}</h2>
                        <span className="count-pill">{item.status}</span>
                        <span className="history-channel">stable · V{item.schemaVersion ?? 2}</span>
                      </div>
                      <p>{item.notes}</p>
                      <small>
                        {new Date(item.publishedAt).toLocaleString("zh-CN", {
                          hour12: false,
                        })}
                        {item.schemaVersion !== 1 && (
                          <>
                            <span>·</span>
                            {item.fileCount}个文件<span>·</span>
                            {bytes(item.packageSize)}
                          </>
                        )}
                      </small>
                      <small className="history-repo">{item.repoId}</small>
                    </div>
                    <div className="history-actions">
                      <button
                        className="secondary-button"
                        onClick={() => exportRecord(item)}
                        disabled={disabled}
                      >
                        <FileText size={15} />
                        导出记录
                      </button>
                      <button
                        className="secondary-button"
                        aria-label={`下载更新 ${item.version}`}
                        onClick={() => downloadRecord(item)}
                        disabled={disabled}
                      >
                        <Download size={15} />
                        下载更新
                      </button>
                      {item.schemaVersion === 1 && (
                        <button
                          className="secondary-button"
                          aria-label={`下架版本 ${item.version}`}
                          onClick={() => previewWithdrawal(item.version)}
                          disabled={disabled}
                        >
                          <Trash2 size={15} />
                          下架
                        </button>
                      )}
                      {item.schemaVersion !== 1 && item.localDir && (
                        <button
                          className="text-button"
                          onClick={() => openDir(item.localDir!)}
                          disabled={!!busy}
                        >
                          <FolderOpen size={14} />
                          本地目录
                        </button>
                      )}
                    </div>
                  </section>
                ))}
              </div>
              {!records.length && !busy && (
                <div className="panel empty-state">
                  <History size={28} />
                  <strong>{historyMessage ? "暂时无法读取发布历史" : "还没有发布记录"}</strong>
                  {historyMessage && <p>点击「刷新历史」重试。</p>}
                </div>
              )}
              <div className="history-note">
                <Info size={16} />
                <span>
                  下载会同时保存 ZIP、配套清单和发布记录，离线包无需配置签名公钥。
                </span>
              </div>
            </>
          )}
          {page === "receive" && (
            <div className="package-layout">
              <div className="package-main">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <HardDriveDownload size={18} />
                      <h2>游戏副本与版本</h2>
                    </div>
                    <span className="quiet-note">默认存放在工坊内</span>
                  </div>
                  <div className="form-body">
                    <label>
                      添加游戏副本
                      <div className="native-input-group">
                        <input
                          aria-label="添加游戏副本"
                          value={receiveDir}
                          title={receiveDir}
                          onChange={(e) => update("targetPath", e.target.value)}
                          placeholder="工坊启动时自动创建"
                          disabled={disabled}
                        />
                        <button
                          className="secondary-button"
                          onClick={() => pickDir("targetPath")}
                          disabled={disabled}
                        >
                          <FolderOpen size={15} />
                          浏览
                        </button>
                      </div>
                      <small>添加游戏旧版本的副本进行更新接收和验证，避免推送错误的版本导致大规模故障。</small>
                    </label>
                    <div className="base-version-field">
                      <label htmlFor="target-base-version">本地基准版本</label>
                      <select
                        id="target-base-version"
                        className="native-select"
                        value={baseVersions.includes(cfg.targetBaseVersion) ? cfg.targetBaseVersion : ""}
                        onChange={(e) => update("targetBaseVersion", e.target.value)}
                        disabled={disabled || !baseVersions.length}
                      >
                        <option value="" disabled>
                          {busy === "读取发布历史" ? "正在读取历史版本…" : baseVersions.length ? "选择历史版本" : "暂无历史版本"}
                        </option>
                        {baseVersions.map((version) => (
                          <option key={version} value={version}>{version}</option>
                        ))}
                      </select>
                      <small className="field-hint">
                        选择与游戏副本一致的已发布版本。正式更新按基准版本匹配版本链，并校验包及每个更新文件的哈希。
                      </small>
                    </div>
                    <div className="connection-actions">
                      <button
                        className="primary-button"
                        onClick={checkReceiver}
                        disabled={disabled || !receiveDir || !cfg.repoId}
                      >
                        <RefreshCw size={16} />
                        检查本地更新
                      </button>
                      <button
                        className="secondary-button"
                        onClick={offline}
                        disabled={disabled || !receiveDir}
                      >
                        <FileArchive size={16} />
                        应用离线ZIP
                      </button>
                      <button
                        className="secondary-button"
                        onClick={() => openDir(receiveDir)}
                        disabled={disabled || !receiveDir}
                      >
                        <FolderOpen size={16} />
                        打开目录
                      </button>
                    </div>
                    {chain && (
                      <div className="native-chain">
                        <strong>
                          {chain.currentVersion}
                          <ArrowRight size={14} />
                          {chain.latestVersion}
                        </strong>
                        <p>
                          {chain.releases.length
                            ? `依次应用：${chain.releases.map((r) => r.version).join(" → ")}`
                            : "本地已是最新版，无需改动。"}
                        </p>
                        <small>下载总量 {bytes(chain.packageBytes)}</small>
                      </div>
                    )}
                    {receiveResult && (
                      <div className="preview-notice">
                        <CheckCircle2 size={16} />
                        <span>{receiveResult}</span>
                      </div>
                    )}
                  </div>
                </section>
                {busy && (
                  <section className="panel job-panel">
                    <div className="panel-title">
                      <div>
                        <LoaderCircle className="spin" size={17} />
                        <h2>{busy}</h2>
                      </div>
                    </div>
                    {progressCard}
                    <div className="job-logs">
                      {logs.map((line, index) => (
                        <div key={index}>
                          <Check size={13} />
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <ShieldCheck size={18} />
                      <h2>中断恢复</h2>
                    </div>
                    <button
                      className="text-button"
                      onClick={recoverUpdates}
                      disabled={disabled}
                    >
                      检查并恢复
                    </button>
                  </div>
                  <div className="form-body">
                    <p className="native-secondary">
                      更新前备份被触及的文件；取消或异常时恢复原状态。程序重新启动时也会检查未完成事务。
                    </p>
                    {recovery.map((item, index) => (
                      <div className="preview-notice" key={index}>
                        <Info size={15} />
                        <span>
                          {item.target}
                          <br />
                          {item.status}
                          {item.message && `：${item.message}`}
                        </span>
                      </div>
                    ))}
                    {!recovery.length && (
                      <small className="quiet-note">
                        当前没有待处理的恢复结果。
                      </small>
                    )}
                  </div>
                </section>
              </div>
              <aside className="release-aside">
                <div className="panel release-overview">
                  <div className="release-version">
                    <ShieldCheck size={25} />
                    <h2>正式游戏更新验证</h2>
                  </div>
                  <dl>
                    <div>
                      <dt>仓库</dt>
                      <dd>{cfg.repoId || "未配置"}</dd>
                    </div>
                    <div>
                      <dt>校验方式</dt>
                      <dd>官方来源与 SHA-256</dd>
                    </div>
                  </dl>
                  <button
                    className="primary-button wide"
                    onClick={() => {
                      setConfirmed(false);
                      setModal("receive");
                    }}
                    disabled={disabled || !chain?.releases.length}
                  >
                    <HardDriveDownload size={17} />
                    接收并更新
                  </button>
                  <button
                    className="secondary-button wide"
                    onClick={() => navigate("cloud")}
                    disabled={!!busy}
                  >
                    <KeyRound size={16} />
                    查看魔搭连接
                  </button>
                  <small className="overview-footnote">
                    下载和应用均不需要发布Token
                  </small>
                </div>
                <div className="quiet-callout">
                  <Info size={21} />
                  <div>
                    <strong>先退出目标目录的游戏</strong>
                    <p>
                      程序会检测游戏进程与文件占用；不会强制关闭任何用户程序。
                    </p>
                  </div>
                </div>
              </aside>
            </div>
          )}
          {page === "cloud" && (
            <div className="connection-layout">
              <div className="package-main">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <FileCode2 size={18} />
                      <h2>智能体 API</h2>
                    </div>
                    <span className="count-pill">{agentAPI?.running ? "运行中" : "未启动"}</span>
                  </div>
                  <div className="form-body">
                    <p className="quiet-note">让本机智能体完成比对、打包、测试、发布、下架和接收，并查询任务进度。</p>
                    <div className="readonly-field">
                      <span id="api-port-label">API 固定端口（自动配置）</span>
                      <output className="readonly-version" aria-labelledby="api-port-label">{apiPort}</output>
                    </div>
                    <div className="public-key-display">{agentAPI?.baseUrl || `http://127.0.0.1:${apiPort || "1439"}`}</div>
                    {agentAPI?.activeJob && <small className="field-hint">正在执行任务：{agentAPI.activeJob}</small>}
                    <div className="connection-actions">
                      <button className="primary-button" onClick={() => controlAPI(!agentAPI?.running)} disabled={disabled}>
                        {agentAPI?.running ? "停止 API" : "启动 API"}
                      </button>
                      <button className="secondary-button" onClick={refreshAPIStatus} disabled={disabled}>
                        <RefreshCw size={15} />刷新状态
                      </button>
                      <button className="secondary-button" onClick={copyAgentToken} disabled={disabled}>
                        <KeyRound size={15} />复制调用密钥
                      </button>
                    </div>
                    <div className="connection-actions">
                      <button className="text-button" disabled={disabled} onClick={async () => {
                        if (agentToken) { setAgentToken(""); return; }
                        const value = await run<{ token: string }>("api_token", {}, "读取 API 调用密钥");
                        if (value) setAgentToken(value.token);
                      }}>{agentToken ? "隐藏调用密钥" : "显示调用密钥"}</button>
                      <button className="text-button" disabled={disabled || !!agentAPI?.running} onClick={async () => {
                        const value = await run<{ rotated: boolean }>("api_rotate_token", {}, "重置 API 调用密钥");
                        if (value) { setAgentToken(""); setToast("调用密钥已重置，请重新配置智能体。"); }
                      }}>重置调用密钥</button>
                      <button className="text-button" disabled={disabled} onClick={async () => {
                        try { await invoke("studio_open_api_docs"); } catch (error) { setToast(String(error)); }
                      }}>打开 API 文档<ExternalLink size={13} /></button>
                    </div>
                    {agentToken && <label>API 调用密钥<input aria-label="API 调用密钥" value={agentToken} readOnly autoComplete="off" spellCheck={false} /></label>}
                    <small className="field-hint">启动工坊时自动复用或启动 API，自动配置并记住可用固定端口，无需手动设置。使用 Authorization: Bearer 调用密钥；服务仅监听本机，关闭窗口后继续运行。此密钥与魔搭发布 Token 独立。</small>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <Cloud size={18} />
                      <h2>魔塔公开Dataset仓库</h2>
                    </div>
                    <span className="count-pill">发布与接收共用</span>
                  </div>
                  <div className="form-body">
                    <label>
                      仓库 ID
                      <input
                        aria-label="仓库ID"
                        value={FIXED_REPO_ID}
                        readOnly
                      />
                      <small>
                        远航版游戏更新专用仓库。
                      </small>
                    </label>
                    <div className="connection-actions">
                      <button
                        className="secondary-button"
                        onClick={() =>
                          helpUrl("https://www.modelscope.cn/datasets/" + FIXED_REPO_ID)
                        }
                      >
                        <ExternalLink size={14} />
                        打开数据集页面
                      </button>
                      <button
                        className="primary-button"
                        onClick={checkConnection}
                        disabled={
                          disabled || !cfg.repoId || !credential.configured
                        }
                      >
                        <Cloud size={16} />
                        检查仓库连接
                      </button>
                    </div>
                    {connectionMessage && (
                      <div className="preview-notice">
                        <CheckCircle2 size={16} />
                        <span>
                          {connectionMessage}
                          {latest && ` 云端latest：${latest}`}
                        </span>
                      </div>
                    )}
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <LockKeyhole size={18} />
                      <h2>API Key / Access Token</h2>
                    </div>
                    <span className="count-pill">
                      {credential.configured
                        ? `已保存${credential.kind === "gitToken" ? "Git Token" : "Access Token"}`
                        : "尚未配置"}
                    </span>
                  </div>
                  <div className="form-body">
                    <label>
                      Token类型
                      <select
                        className="native-select"
                        value={tokenKind}
                        onChange={(e) => setTokenKind(e.target.value)}
                        disabled={disabled}
                      >
                        <option value="accessToken">
                          Access Token（推荐，来自魔塔个人中心）
                        </option>
                        <option value="gitToken">
                          Git Token（已有Git登录凭据）
                        </option>
                      </select>
                    </label>
                    <label>
                      Token文本
                      <div className="token-field">
                        <LockKeyhole size={16} />
                        <input
                          aria-label="Token文本"
                          type={showToken ? "text" : "password"}
                          autoComplete="off"
                          spellCheck={false}
                          value={token}
                          onChange={(e) => setToken(e.target.value)}
                          placeholder="粘贴你的魔塔访问令牌"
                          disabled={disabled}
                        />
                        <button
                          aria-label={showToken ? "隐藏Token" : "显示Token"}
                          onClick={() => setShowToken(!showToken)}
                        >
                          <Eye size={16} />
                        </button>
                      </div>
                      <small>
                        Token保存到Windows凭据管理器，不写入普通配置、日志或更新包。
                      </small>
                    </label>
                    <div className="connection-actions">
                      <button
                        className="primary-button"
                        onClick={saveToken}
                        disabled={disabled || !token.trim()}
                      >
                        <Save size={16} />
                        保存本机凭据
                      </button>
                      <button
                        className="secondary-button"
                        onClick={importToken}
                        disabled={disabled}
                      >
                        <FolderOpen size={16} />
                        导入密钥文件
                      </button>
                      {localLogin && (
                        <button
                          className="secondary-button"
                          onClick={useLocalToken}
                          disabled={disabled}
                        >
                          使用本机魔塔登录
                        </button>
                      )}
                    </div>
                    {credential.configured && (
                      <button
                        className="text-button"
                        onClick={async () => {
                          const value = await run<Credential>(
                            "clear_token",
                            {},
                            "清除本工具凭据",
                          );
                          if (value) {
                            setCredential(value);
                            setToast("已清除本工具保存的发布Token。");
                          }
                        }}
                        disabled={disabled}
                      >
                        <Trash2 size={13} />
                        清除本工具保存的Token
                      </button>
                    )}
                    <details className="api-guide">
                      <summary>API文件如何填写与导入</summary>
                      <p>
                        可使用只含一行Token的TXT，或下面的JSON。填写Token后，点击“导入密钥文件”选择它。
                      </p>
                      <pre>
                        {
                          '{\n  "accessToken": "YOUR_MODELSCOPE_ACCESS_TOKEN"\n}'
                        }
                      </pre>
                      <p>
                        如果是已有Git
                        Token，把accessToken字段改成gitToken。密钥文件单独保管，不放进游戏目录。
                      </p>
                      <button
                        className="text-button"
                        onClick={() =>
                          helpUrl("https://www.modelscope.cn/my/myaccesstoken")
                        }
                      >
                        打开魔塔个人中心获取Token
                        <ExternalLink size={13} />
                      </button>
                    </details>
                  </div>
                </section>

              </div>
              <div className="connection-notes">
                <section className="panel connection-guide">
                  <div className="panel-title">
                    <div>
                      <Settings2 size={18} />
                      <h2>运行环境</h2>
                    </div>
                  </div>
                  <div className="form-body">
                    <div className="env-row">
                      <span>Git</span>
                      <strong>{environment.git ? "已找到" : "未找到"}</strong>
                    </div>
                    <div className="env-row">
                      <span>Git LFS</span>
                      <strong>
                        {environment.gitLfs ? "已找到" : "未找到"}
                      </strong>
                    </div>
                    <label>
                      Git程序路径（可选）
                      <input
                        value={cfg.gitPath}
                        onChange={(e) => update("gitPath", e.target.value)}
                        placeholder="留空则使用系统Git"
                        disabled={disabled}
                      />
                    </label>
                    {environment.message && (
                      <p className="native-secondary">{environment.message}</p>
                    )}
                    <button
                      className="secondary-button"
                      onClick={() =>
                        helpUrl("https://git-scm.com/download/win")
                      }
                    >
                      <ExternalLink size={14} />
                      安装Git for Windows
                    </button>
                    <small className="quiet-note">
                      Git安装时保留Git
                      LFS组件。比对、打包与发布前验证不要求安装Git。
                    </small>
                  </div>
                </section>
                <div className="quiet-callout">
                  <ShieldCheck size={22} />
                  <div>
                    <strong>只在发布端需要Token</strong>
                    <p>
                      玩家从正式魔搭来源下载并校验游戏更新，无需发布 Token 或配置公钥。
                    </p>
                  </div>
                </div>
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <FolderOpen size={17} />
                      <h2>本机配置</h2>
                    </div>
                  </div>
                  <div className="form-body">
                    <p className="native-path-note">
                      {dataDir || "运行Windows程序后创建"}
                    </p>
                    <button
                      className="secondary-button"
                      onClick={() => openDir(dataDir)}
                      disabled={disabled || !dataDir}
                    >
                      打开工作数据目录
                    </button>
                    <small className="quiet-note">
                      普通设置保存在settings.json；魔搭Token在Windows凭据管理器中。
                    </small>
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
        <footer className="bottom-bar">
          {page === "compare" ? (
            <>
              <div className="selection-summary">
                <span className="summary-check">
                  <Check size={15} />
                </span>
                <div>
                  <strong>
                    已选择 <b>{picked.length}</b> 个差异项
                  </strong>
                  <small>
                    {payload.length}个更新文件 ·{" "}
                    {deletions.length
                      ? `${deletions.length}个删除项`
                      : "不删除旧文件"}
                  </small>
                </div>
                <span className="bottom-divider" />
                <div>
                  <strong>{bytes(rawSize)}</strong>
                  <small>待打包原始体积</small>
                </div>
              </div>
              <button
                className="primary-button continue-button"
                disabled={!picked.length || !!busy}
                onClick={() => navigate("package")}
              >
                下一步：打包与发布
                <ArrowRight size={17} />
              </button>
            </>
          ) : (
            <>
              <span className="footer-notice">
                <ShieldCheck size={16} />
                {busy
                  ? `正在${busy}，请等待安全完成`
                  : "真实操作 · Token不随更新包分发"}
              </span>
              {lastFolder ? (
                <button
                  className="text-button"
                  onClick={() => openDir(lastFolder)}
                  disabled={!!busy}
                >
                  <FolderOpen size={15} />
                  打开最近输出目录
                </button>
              ) : (
                <button
                  className="text-button"
                  onClick={() => setModal("help")}
                >
                  配置与使用说明
                  <Info size={15} />
                </button>
              )}
            </>
          )}
        </footer>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Info size={17} />
          <span>{toast}</span>
          <button aria-label="关闭提示" onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setModal(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            ref={dialog}
          >
            <div className="modal-heading">
              <h2 id="modal-title">
                {modal === "publish"
                  ? artifact ? "确认重试发布" : "确认打包并发布"
                  : modal === "receive"
                    ? "确认更新本地目录"
                    : modal === "withdraw" ? "确认下架正式更新" : "配置与操作说明"}
              </h2>
              <button
                className="icon-button"
                aria-label="关闭弹窗"
                onClick={() => setModal(null)}
              >
                <X size={19} />
              </button>
            </div>
            {modal === "withdraw" && withdrawal ? (
              <>
                <dl className="confirm-details">
                  <div><dt>仓库</dt><dd>{cfg.repoId}</dd></div>
                  <div><dt>下架版本（{withdrawal.versions.length}）</dt><dd>{withdrawal.versions.join("、")}</dd></div>
                  <div><dt>下架后最新版本</dt><dd>{withdrawal.latest}</dd></div>
                </dl>
                <div className="preview-notice">
                  <Info size={15} />
                  <span>依赖所选版本的后续增量包会一起下架。云端包文件会保留，已升级玩家的本地游戏不会自动回退。</span>
                </div>
                {credential.configured ? (
                  <label className="confirmation-check">
                    <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                    我已核对全部下架版本与新的最新版本。
                  </label>
                ) : (
                  <button className="text-button" onClick={() => { setModal(null); void navigate("cloud"); }}>
                    配置有写权限的魔塔凭据
                  </button>
                )}
                <div className="modal-actions">
                  <button className="secondary-button" onClick={() => setModal(null)}>取消</button>
                  <button className="primary-button" disabled={!confirmed || disabled || !credential.configured} onClick={withdraw}>
                    <Trash2 size={16} />确认下架
                  </button>
                </div>
              </>
            ) : modal === "help" ? (
              <>
                <div className="help-steps">
                  <div>
                    <b>01</b>
                    <span>
                      <strong>配置仓库与API Key</strong>
                      <p>
                        创建公开Dataset，填写owner/name。粘贴Access
                        Token或导入TXT/JSON密钥文件。
                      </p>
                    </span>
                  </div>
                  <div>
                    <b>02</b>
                    <span>
                      <strong>比对并提取差异</strong>
                      <p>
                        选择两个版本目录，按内容校验后勾选文件；删除需单独确认。
                      </p>
                    </span>
                  </div>
                  <div>
                    <b>03</b>
                    <span>
                      <strong>真实打包与魔塔发布</strong>
                      <p>
                        填写递增版本号、说明和输出目录。公开包校验通过后才切换latest。
                      </p>
                    </span>
                  </div>
                  <div>
                    <b>04</b>
                    <span>
                      <strong>历史复用与发布前验证</strong>
                      <p>
                        历史可下载ZIP与配套清单；正式在线验证与启动器使用相同来源和版本链，无需导入公钥。
                      </p>
                    </span>
                  </div>
                </div>
                <div className="modal-actions">
                  <button
                    className="primary-button"
                    onClick={() => {
                      setModal(null);
                      navigate("cloud");
                    }}
                  >
                    打开魔塔连接
                    <ArrowRight size={15} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <dl className="confirm-details">
                  <div>
                    <dt>仓库</dt>
                    <dd>{cfg.repoId}</dd>
                  </div>
                  {modal === "publish" ? (
                    <>
                      <div>
                        <dt>版本</dt>
                        <dd>
                          {artifact?.baseVersion || releaseVersions?.previousVersion} → {artifact?.version || cfg.version}
                        </dd>
                      </div>
                      <div>
                        <dt>实际ZIP</dt>
                        <dd>{artifact ? bytes(artifact.packageSize) : "打包后计算"}</dd>
                      </div>
                      <div>
                        <dt>内容</dt>
                        <dd>
                          {artifact?.fileCount ?? payload.length}个文件 · {artifact?.deleteCount ?? deletions.length}
                          个删除项
                        </dd>
                      </div>
                      <div>
                        <dt>保存位置</dt>
                        <dd>{artifact?.localDir || cfg.outputDir}</dd>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <dt>接收目录</dt>
                        <dd>{receiveDir}</dd>
                      </div>
                      <div>
                        <dt>版本</dt>
                        <dd>
                          {chain?.currentVersion} → {chain?.latestVersion}
                        </dd>
                      </div>
                      <div>
                        <dt>依次应用</dt>
                        <dd>
                          {chain?.releases.map((x) => x.version).join(" → ")}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
                <label className="confirmation-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {modal === "publish"
                    ? "我已核对仓库、版本号、文件和删除项。"
                    : "我已核对接收目录和基准版本，并已退出游戏。"}
                </label>
                <div className="preview-notice">
                  <Info size={15} />
                  <span>
                    {modal === "publish"
                      ? "更新包会自动保存，校验后发布到正式游戏更新仓库。失败会保留本地包供重试。"
                      : "这是实际本地更新；会先验证正式版本链和文件，并记录可恢复事务。"}
                  </span>
                </div>
                <div className="modal-actions">
                  <button
                    className="secondary-button"
                    onClick={() => setModal(null)}
                  >
                    返回修改
                  </button>
                  <button
                    className="primary-button"
                    disabled={!confirmed || disabled}
                    onClick={modal === "publish" ? packAndPublish : receive}
                  >
                    {modal === "publish" ? (
                      <CloudUpload size={16} />
                    ) : (
                      <HardDriveDownload size={16} />
                    )}
                    确认{modal === "publish" ? artifact ? "重试发布" : "打包并发布" : "更新"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
