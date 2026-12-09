export type ChangeKind = "added" | "modified" | "deleted";
export type DiffFile = {
  path: string;
  kind: ChangeKind;
  size: number;
  oldSize: number;
  sha256?: string;
};
export type ScanResult = {
  files: DiffFile[];
  unchanged: number;
  excluded: number;
  oldCount: number;
  newCount: number;
  demo: boolean;
};
export const DEFAULT_EXCLUDES =
  ".git, node_modules, target, .env, *.log, *.tmp, *.bak, *.sav, *.rpl";
export const kindNames: Record<ChangeKind, string> = {
  added: "新增",
  modified: "修改",
  deleted: "删除",
};
export const sampleResult: ScanResult = {
  demo: true,
  unchanged: 10789,
  excluded: 126,
  oldCount: 10800,
  newCount: 10802,
  files: [
    {
      path: "zips_ee2x/EE2X_db.zip",
      kind: "modified",
      size: 1598059,
      oldSize: 1596835,
    },
    {
      path: "UnofficialVersionConfig.txt",
      kind: "modified",
      size: 4872,
      oldSize: 4820,
    },
    { path: "EE2X.exe", kind: "modified", size: 16877568, oldSize: 16877568 },
    {
      path: "zips_ee2x/EE2X_textures.zip",
      kind: "modified",
      size: 6245800,
      oldSize: 6143220,
    },
    {
      path: "zips_ee2x/EE2X_models.zip",
      kind: "modified",
      size: 3270800,
      oldSize: 3048200,
    },
    {
      path: "Unofficial Patch Files/EE2XFixes.dll",
      kind: "modified",
      size: 241664,
      oldSize: 239616,
    },
    {
      path: "zips_ee2x/EE2X_ai.zip",
      kind: "modified",
      size: 486600,
      oldSize: 482400,
    },
    {
      path: "zips_ee2x/EE2X_language.zip",
      kind: "modified",
      size: 128400,
      oldSize: 127200,
    },
    {
      path: "textures/units/india/tejas_d.dds",
      kind: "added",
      size: 699192,
      oldSize: 0,
    },
    {
      path: "models/units/india/tejas.nif",
      kind: "added",
      size: 128640,
      oldSize: 0,
    },
    {
      path: "audio/units/india/tejas_select.wav",
      kind: "added",
      size: 46320,
      oldSize: 0,
    },
    {
      path: "maps/scenarios/航路争锋.scn",
      kind: "added",
      size: 274488,
      oldSize: 0,
    },
    { path: "docs/更新说明-8.61.7.txt", kind: "added", size: 1920, oldSize: 0 },
    {
      path: "textures/units/india/tejas_old.dds",
      kind: "deleted",
      size: 0,
      oldSize: 699192,
    },
    {
      path: "zips_ee2x/legacy_balance.zip",
      kind: "deleted",
      size: 0,
      oldSize: 95480,
    },
    { path: "docs/旧版临时说明.txt", kind: "deleted", size: 0, oldSize: 1260 },
  ],
};
export function bytes(value: number) {
  if (!value) return "0 B";
  const unit =
    value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : value >= 1024 ? 1 : 0;
  return `${(value / 1024 ** unit).toLocaleString("zh-CN", { maximumFractionDigits: unit ? 2 : 0 })} ${["B", "KiB", "MiB", "GiB"][unit]}`;
}
export function versionValid(v: string) {
  return /^\d+\.\d+\.\d+$/.test(v.trim());
}
export function newer(a: string, b: string) {
  const aa = a.split(".").map(Number),
    bb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (aa[i] !== bb[i]) return aa[i] > bb[i];
  }
  return false;
}
export function relativePath(file: File) {
  return (file.webkitRelativePath || file.name)
    .split("/")
    .slice(file.webkitRelativePath ? 1 : 0)
    .join("/");
}
function excluded(path: string, patterns: string[]) {
  return patterns.some((pattern) => {
    const regex = new RegExp(
      "^" +
        pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") +
        "$",
      "i",
    );
    return path.split("/").some((part) => regex.test(part)) || regex.test(path);
  });
}
async function digest(file: File) {
  if (file.size > 256 * 1024 * 1024)
    throw new Error(
      `浏览器演示单文件上限为 256 MiB：${file.name}。大文件将在桌面版中分块处理。`,
    );
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
export async function compareFiles(
  oldFiles: File[],
  newFiles: File[],
  excludes: string,
  progress: (done: number, total: number, path: string) => void,
  signal: AbortSignal,
): Promise<ScanResult> {
  const patterns = excludes
    .split(/[,，\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
  let ignored = 0;
  const index = (files: File[]) => {
    const map = new Map<string, { file: File; path: string }>();
    for (const file of files) {
      const path = relativePath(file);
      if (excluded(path, patterns)) {
        ignored++;
        continue;
      }
      const key = path.toLowerCase();
      if (map.has(key)) throw new Error(`存在大小写冲突路径：${path}`);
      map.set(key, { file, path });
    }
    return map;
  };
  const oldMap = index(oldFiles),
    newMap = index(newFiles),
    keys = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort();
  const files: DiffFile[] = [];
  let unchanged = 0,
    done = 0;
  progress(0, keys.length, "");
  for (const key of keys) {
    if (signal.aborted) throw new Error("已取消比对，原目录未修改。");
    const old = oldMap.get(key),
      next = newMap.get(key);
    const path = next?.path || old!.path;
    // 在读取大文件前先告知当前路径，让等待期间仍有明确状态。
    progress(done, keys.length, path);
    if (!next)
      files.push({ path, kind: "deleted", size: 0, oldSize: old!.file.size });
    else {
      const sha256 = await digest(next.file);
      if (!old)
        files.push({
          path,
          kind: "added",
          size: next.file.size,
          oldSize: 0,
          sha256,
        });
      else if (
        old.file.size !== next.file.size ||
        sha256 !== (await digest(old.file))
      )
        files.push({
          path,
          kind: "modified",
          size: next.file.size,
          oldSize: old.file.size,
          sha256,
        });
      else unchanged++;
    }
    progress(++done, keys.length, path);
    if (done % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return {
    files,
    unchanged,
    excluded: ignored,
    oldCount: oldMap.size,
    newCount: newMap.size,
    demo: false,
  };
}
export function downloadJson(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
