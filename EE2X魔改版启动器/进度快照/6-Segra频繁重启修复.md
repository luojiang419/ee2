# 6 - Segra 频繁重启修复

时间：2026-06-15

## 问题现象

启动器运行后，Segra 录像引擎会频繁被重新拉起，表现为 Segra 反复启动/重启。

## 根因判断

- `recording_content` 会调用 Segra 引擎确保逻辑。
- 首页录像相关标签页和自动录制状态会定时刷新录像内容。
- 旧逻辑在 Segra API 不可用时，没有先判断是否已经存在 `Segra.exe`，会直接再次启动一个 Segra。
- 多个录像入口同时调用时，没有互斥保护，存在并发启动多个 Segra 的风险。
- 如果 Segra 启动失败或很快退出，下一轮轮询会再次拉起，形成频繁重启。

## 已修复

- 新增 `SegraEngineState`：
  - 使用异步互斥锁保护 Segra 启动流程。
  - 同一时间只允许一个 `ensure_segra_engine_inner` 执行启动/等待逻辑。
- 调整 Segra 启动顺序：
  - 先尝试访问 `/api/launcher/status`。
  - 如果 API 不可用但系统中已有 `Segra.exe`，只等待它进入 EE2X 托管模式，不再启动新的 Segra。
  - 只有确认没有现存 `Segra.exe` 时才启动内置 Segra。
- 新增启动失败熔断：
  - 启动器拉起 Segra 后仍超时失败时，记录失败状态。
  - 之后 60 秒内暂停自动重试，避免轮询造成反复重启。
  - Segra 状态恢复正常后自动清除失败状态。
- 收窄前端轮询：
  - 需要录像内容时刷新内容。
  - 不需要内容时只刷新状态。
  - 避免一次定时刷新同时发起重复录像请求。

## 验证结果

- `cargo check --manifest-path src-tauri/Cargo.toml`：通过。
- `npm run build`：通过。
- `npm run build:single-installer`：通过。
- 新单安装包已输出到：
  - `dist/1.0.31-segra-recording/EE2X魔改版启动器_1.0.31_x64-setup.exe`
  - `dist/1.0.31-segra-recording/ee2x_mod_launcher.exe`
- release 目录内置 Segra 资源校验：
  - `Segra.exe` 存在。
  - `LICENSE.GPL2` 存在。
  - `EE2X_SEGRA_NOTICE.txt` 存在。
  - 文件数 `396`，大小 `168.54 MB`。

## 备份

修复前已备份关键文件到：

`backup/4-Segra频繁重启修复前备份`
