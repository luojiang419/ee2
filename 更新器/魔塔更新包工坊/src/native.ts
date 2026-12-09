import { invoke, isTauri } from "@tauri-apps/api/core";
export const native = isTauri();
export type Settings = {
  repoId: string;
  oldPath: string;
  newPath: string;
  outputDir: string;
  exclude: string;
  baseVersion: string;
  version: string;
  notes: string;
  gitPath: string;
  targetPath: string;
  targetBaseVersion: string;
  trustedPublicKey: string;
};
export type Progress = {
  type: "progress";
  stage: string;
  percent: number;
  done: number;
  total: number;
  path: string;
  unit?: "files" | "bytes";
  canCancel?: boolean;
};
export type Artifact = {
  schemaVersion?: 2;
  artifactId?: string;
  version: string;
  baseVersion: string;
  repoId: string;
  localDir?: string;
  status: string;
  fileCount: number;
  deleteCount: number;
  packageSize: number;
  packageSha256: string;
  manifestSha256: string;
  packageUrl: string;
  manifestUrl: string;
  publishedAt: string;
  notes: string;
};
export type HistoryRecord = Artifact | {
  schemaVersion: 1;
  repoId: string;
  releaseId: string;
  version: string;
  publishedAt: string;
  notes: string;
  status: string;
};
export type Environment = {
  git: boolean;
  gitLfs: boolean;
  gitPath: string;
  gitVersion?: string;
  lfsVersion?: string;
  message?: string;
};
export type Credential = { configured: boolean; kind?: string };
export type AgentAPIStatus = {
  running: boolean;
  port: number;
  baseUrl: string;
  activeJob: string | null;
  docsPath: string;
};
export type Bootstrap = {
  agentAPI?: AgentAPIStatus;
  apiStartupError?: string;
  deferredRecovery?: boolean;
  settings: Settings;
  credential: Credential;
  publicKey: string;
  environment: Environment;
  history: Artifact[];
  recovery: { target: string; status: string; message?: string }[];
  dataDir: string;
  defaultReceiveDir: string;
  localLoginAvailable: boolean;
};
export const FIXED_REPO_ID = "wanglili157/ee2x-mod-updates";
export const emptySettings: Settings = {
  repoId: FIXED_REPO_ID,
  oldPath: "",
  newPath: "",
  outputDir: "",
  exclude:
    ".git, node_modules, target, .env, .env.*, *.log, *.tmp, *.bak, *.sav, *.rpl, Saves, Savegames, recordings, .ee2x-game-update-v2.json",
  baseVersion: "0.0.0",
  version: "0.0.1",
  notes: "",
  gitPath: "",
  targetPath: "",
  targetBaseVersion: "",
  trustedPublicKey: "",
};
export function command<T>(name: string, args: unknown = {}): Promise<T> {
  if (!native)
    return Promise.reject(new Error("请运行Windows程序使用本机功能。"));
  return invoke<T>("studio_run", { command: name, args });
}
let startup: Promise<Bootstrap> | undefined;
export function bootstrapOnce() {
  if (!startup) startup = command<Bootstrap>("bootstrap", { startAgentAPI: true });
  return startup;
}
