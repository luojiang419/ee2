# 10 - Segra 非托管实例阻塞托管启动修复完成

时间：2026-06-17

## 问题现象

- 用户点击“打开游戏录像编辑”时，提示：
  - `正在打开游戏录像编辑...`
  - `Segra 录像引擎未进入 EE2X 托管模式。请先关闭正在运行的 Segra 后重试。`
- 错误详情中可见：
  - `Segra 状态: HTTP 400`

## 排查结果

- 已在本机复现：
  - 直接单独启动普通 `Segra.exe`
  - 再请求 `http://127.0.0.1:2222/api/launcher/status`
  - 会返回 `400 Bad Request`
- 根因确认：
  - 启动器此前只要发现系统中存在任意 `Segra.exe` 进程，就会等待其进入 EE2X 托管模式
  - 但“普通模式”启动的 `Segra.exe` 并不会提供可被 EE2X 托管接口接受的状态响应
  - 结果导致启动器误把普通 Segra 当成待接管实例，最终卡在 `HTTP 400`

## 已修复

- 在 `src-tauri/src/lib.rs` 中新增：
  - `managed_segra_process_exists()`
  - `stop_unmanaged_segra_processes()`
- `ensure_segra_engine_inner()` 逻辑已调整：
  - 若检测到 `Segra.exe` 且不是 `--ee2x-managed` 托管实例
  - 启动器会先自动关闭非托管 Segra
  - 清理完成后再继续拉起 EE2X 托管实例
- 若自动关闭失败，会返回更明确的提示：
  - `检测到非托管 Segra 正在运行，已尝试自动关闭但未成功。请先关闭正在运行的 Segra 后重试。`

## 当前修改到哪个模块

- 后端 Segra 托管启动模块：
  - `src-tauri/src/lib.rs`
- 版本配置模块：
  - `package.json`
  - `package-lock.json`
  - `src-tauri/tauri.conf.json`
  - `src-tauri/Cargo.toml`
  - `src-tauri/Cargo.lock`

## 本阶段备份

- `backup/8-Segra非托管实例阻塞托管启动修复前备份`

## 验证结果

- 本机复现验证：
  - 单独启动普通 `Segra.exe` 后，确实会出现 `HTTP 400`
  - 使用新清理策略后，可成功将该普通实例关闭：
    - `BEFORE_COUNT=1`
    - `AFTER_COUNT=0`
- `cargo check --manifest-path src-tauri/Cargo.toml`：通过
- `npm run build:single-installer`：通过

## 新版本

- 版本号：`1.0.33 -> 1.0.34`

## 新产物

- `dist/1.0.34-segra-recording/EE2X魔改版启动器_1.0.34_x64-setup.exe`
- `dist/1.0.34-segra-recording/ee2x_mod_launcher.exe`

## 待办清单（未完成）

- 等待用户安装 `1.0.34` 后确认：
  - 从启动器打开录像编辑是否恢复正常
  - 设置页中的自动录制状态是否可正常刷新

## 下一步要做什么

- 如果用户验证仍有问题，优先继续采集：
  - 是否有残留 `Segra.exe`
  - 2222 端口是否被其他进程占用
  - 启动器点击打开录像编辑时的最新报错内容
