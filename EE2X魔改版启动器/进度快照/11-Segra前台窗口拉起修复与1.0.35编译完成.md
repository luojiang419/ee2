已完成内容

1. 修复 Segra 托管接口地址
- 启动器与前端录像内容地址统一改为 `http://localhost:2222`，避免 `127.0.0.1` 命中 Segra 的 Host 校验后返回 HTTP 400。

2. 定位并修复 Segra 前台窗口无法拉起的问题
- 通过反查 `Segra.dll` 的字符串，确认 Segra 单实例前台唤起不是走 HTTP，而是走命名管道。
- 确认命名管道名为 `Segra_SingleInstance`，唤起消息为 `SHOW_WINDOW`。
- 在 [src-tauri/src/lib.rs](G:\ee2\EE2X魔改版启动器\src-tauri\src\lib.rs) 中新增：
  - `segra_main_window_exists`
  - `wait_for_segra_main_window`
  - `request_segra_show_window`
- `open_recording_editor` 已改为：
  - 先确保托管 Segra 就绪
  - 优先向 `Segra_SingleInstance` 发送 `SHOW_WINDOW`
  - 等待前台窗口出现
  - 如果命名管道路径失败，再回退为可见方式启动 `Segra.exe`
  - 若两条路径都失败，返回明确错误

3. 验证结果
- 2026-06-17 本地烟雾测试已确认：
  - 使用与启动器一致的 `CreateNoWindow` 方式启动 managed Segra
  - `http://localhost:2222/api/launcher/status` 返回 200，`managedMode=true`
  - 发送 `SHOW_WINDOW` 后，`MainWindowHandle` 成功变为非零
  - 实测句柄示例：`2624882`
- 同时确认：
  - 仅使用 `WindowStyle Hidden` 的手工启动方式不能代表启动器真实行为，不作为最终验收依据

4. 版本与构建
- 新增阶段备份：`backup/10-Segra前台窗口命名管道唤起修复前备份`
- 版本号已从 `1.0.34` 递增到 `1.0.35`
- 已完成 `cargo check`
- 已完成单安装包构建
- 新版本产物目录：`dist/1.0.35-segra-recording`

当前修改到哪个模块

- 后端 Segra 托管与前台窗口唤起链路：[src-tauri/src/lib.rs](G:\ee2\EE2X魔改版启动器\src-tauri\src\lib.rs)
- 前端录像内容地址解析：[src/lib/tauri.ts](G:\ee2\EE2X魔改版启动器\src\lib\tauri.ts)

待办清单

- 让用户安装/替换 `1.0.35` 构建产物后，做一次真实桌面点击“游戏录像编辑”的回归验证
- 如果用户机器上仍异常，优先补抓当次 `Segra.exe` 启动方式、命名管道是否存在、以及 `MainWindowHandle` 状态

下一步要做什么

- 交付 `dist/1.0.35-segra-recording` 给用户验证
- 若用户反馈正常，则本阶段可收尾
- 若用户反馈仍偶发失败，再继续补做“管道发送成功但窗口未出现”场景的日志化与二次重试策略
