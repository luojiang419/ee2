# 2-Segra资源发布与启动器后端集成

## 时间
2026-06-15

## 已完成
- 已确认 Segra 定制版发布到 `G:\data\app\Segra-gamerecode\dist\1.0.2`。
- 已复制 Segra 定制运行时到启动器资源目录 `src-tauri\resources\segra`，并在 `src-tauri\tauri.conf.json` 中加入打包资源。
- 已扩展启动器 `AppConfig`：
  - `recordingSaveDir`
  - `recordingAutoRecord`
  - `recordingHotkeyKeys`
- 已新增启动器后端 Segra 托管控制逻辑：
  - 生成并保存本地控制 token。
  - 隐藏启动资源内的 `Segra.exe`。
  - 同步 EE2X 游戏路径、录像保存目录、缓存目录、自动录制开关和快捷键。
  - 通过 `127.0.0.1:2222/api/launcher/*` 调用 Segra 控制接口。
- 已新增 Tauri commands：
  - `recording_status`
  - `recording_content`
  - `save_recording_config`
  - `open_recording_editor`
- 已改造 `start_game`：开启自动录制时，启动 EE2X 前确保 Segra 托管引擎就绪，并在游戏进程启动后短轮询触发开始录制。

## 验证
- `cargo fmt` 通过。
- `cargo check` 通过。

## 下一步
- 前端首页左侧改为 `在线玩家 / 精彩锦集 / 自动录制` 标签页。
- 接入 Segra 本地内容列表，支持视频播放和全屏。
- 设置页加入录像保存地址、启动游戏自动录制开关、录制快捷键。
- 右侧按钮区加入“游戏录像编辑”。
