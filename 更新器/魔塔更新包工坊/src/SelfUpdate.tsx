import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, RefreshCw } from "lucide-react";
import { command, native } from "./native";
import packageInfo from "../package.json";

// 适配启动器 checkLauncherInstallerUpdate → download → install 的状态与交互。
type Update = {
  status: "current" | "available" | "ready";
  version: string;
  currentVersion: string;
  notes: string;
  installOnStartup: boolean;
};
type Props = {
  ready: boolean;
  blocked: boolean;
  promptBlocked: boolean;
  setBusy: (message: string) => void;
  beforeInstall: () => Promise<void>;
};

export default function SelfUpdate(props: Props) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [message, setMessage] = useState("");
  const [prompt, setPrompt] = useState(false);
  const started = useRef(false);

  async function install() {
    props.setBusy("正在安装工坊更新");
    try {
      await props.beforeInstall();
      await invoke("studio_install_update");
    } catch (error) {
      setMessage(String(error));
      props.setBusy("");
    }
  }

  async function check(startup: boolean) {
    props.setBusy("检查工坊更新");
    setMessage("正在检查工坊更新…");
    try {
      let value = await command<Update>("self_update_check", { startup });
      if (value.status === "available") {
        props.setBusy("下载工坊更新");
        setMessage(`正在下载 ${value.version}…`);
        value = await command<Update>("self_update_download");
      }
      setUpdate(value);
      if (value.installOnStartup) {
        await install();
        return;
      }
      setMessage(value.status === "ready" ? `${value.version} 已下载完成` : "当前已是最新版本");
      setPrompt(value.status === "ready");
    } catch (error) {
      setMessage(`更新检查失败：${String(error)}`);
    } finally {
      props.setBusy("");
    }
  }

  useEffect(() => {
    if (!native || !props.ready || props.blocked || started.current) return;
    started.current = true;
    void check(true);
  }, [props.ready, props.blocked]);

  async function defer() {
    try {
      await command("self_update_defer");
      setPrompt(false);
      setMessage("下次启动时更新");
    } catch (error) {
      setMessage(String(error));
    }
  }

  return <>
    <button className="help-button" disabled={!native || props.blocked}
      onClick={() => void check(false)} title={message || "启动时自动检查工坊更新"}>
      <RefreshCw size={15} />检查工坊更新<span className="self-update-version">v{packageInfo.version}</span>
    </button>
    {message && <small className="self-update-message" title={message}>{message}</small>}
    {prompt && update && !props.promptBlocked && <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label="工坊更新已下载完成">
        <div className="modal-heading"><h2>工坊更新已下载完成</h2></div>
        <p>新版本 {update.version} 已准备好。可以现在更新并重启，也可以安排到下次启动时更新。</p>
        <div className="self-update-notes">{update.notes}</div>
        <div className="modal-actions">
          <button className="secondary-button" onClick={() => void defer()}>下次启动更新</button>
          <button className="primary-button" onClick={() => void install()}><Download size={16} />立即更新</button>
        </div>
      </div>
    </div>}
  </>;
}
