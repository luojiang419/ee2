# 7 - Segra 脱离启动器自启动修复与重编译

时间：2026-06-17

## 问题现象

用户反馈即使没有运行启动器，`Segra.exe` 也会一直重启，关闭后又重新出现。

## 排查结果

- 系统中实际仍有一个旧版 `ee2x_mod_launcher.exe` 在运行，来源为安装目录：
  - `C:\Users\jiang\AppData\Local\EE2X魔改版启动器\ee2x_mod_launcher.exe`
- 同时存在两个 `Segra.exe --ee2x-managed` 进程。
- 用户启动文件夹存在历史遗留快捷方式：
  - `C:\Users\jiang\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\Segra.lnk`
  - 目标为旧 Segra 发布目录：
    `G:\data\app\ee2x-Launch\Segra-1.2.1-rc.1\dist\Segra-汉化最终版-20260513-172614\Segra.exe --from-startup`
- 未发现 Segra 相关计划任务或 Windows 服务。

## 已修复

- 启动器启动时清理历史 Segra 自启动入口：
  - 删除用户启动文件夹中目标为 `Segra.exe` 的 `Segra.lnk`。
  - 清理 HKCU Run 中名为 `Segra` 且指向 `Segra.exe` 的值。
- 启动器启动时停止历史 `Segra.exe --from-startup` 进程，避免旧版独立 Segra 抢占端口。
- 启动器真正退出时停止 `Segra.exe --ee2x-managed` 托管进程。
- 前端轮询逻辑调整：
  - 不再因为“启动游戏时自动录制”开关打开，就在启动器启动后主动拉起 Segra。
  - 只有进入录像相关标签或启动游戏时才会触发录像内容/引擎逻辑。

## 当前机器清理

- 已将历史 `Segra.lnk` 移动到：
  - `backup/5-Segra脱离启动器自启动修复前备份/Segra.lnk`
- 已停止当前残留的托管 Segra 进程和旧版启动器进程。
- 清理后验证：
  - 当前无 `Segra.exe` 进程。
  - 当前无 `ee2x_mod_launcher.exe` 进程。
  - 用户启动文件夹中不再存在 `Segra.lnk`。

## 验证结果

- `cargo check --manifest-path src-tauri/Cargo.toml`：通过。
- `npm run build`：通过。
- `npm run build:single-installer`：通过。
- 新产物已输出：
  - `dist/1.0.31-segra-recording/EE2X魔改版启动器_1.0.31_x64-setup.exe`
  - `dist/1.0.31-segra-recording/ee2x_mod_launcher.exe`

## 备份

修复前已备份关键文件到：

`backup/5-Segra脱离启动器自启动修复前备份`
