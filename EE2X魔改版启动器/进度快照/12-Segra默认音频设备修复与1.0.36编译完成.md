已完成内容

1. 修复 Segra 音频设备策略
- 在 [src-tauri/src/lib.rs](G:\ee2\EE2X魔改版启动器\src-tauri\src\lib.rs) 新增 `force_segra_default_audio_devices` 等辅助逻辑。
- 启动器在每次准备 Segra、以及每次同步 Segra 设置前，都会先把 `C:\Users\jiang\AppData\Roaming\Segra\settings.json` 中的：
  - `inputDevices`
  - `outputDevices`
  统一重写为系统默认设备：
  - `id = "default"`
  - `name = "Default Device"`
- 不再保留旧耳机/麦克风的硬件设备 ID，避免 Windows 重新枚举后出现“音频设备不可用”。

2. 修复策略验证
- 2026-06-17 本地先做了等价手工验证：
  - 先把 Segra 配置中的音频设备改成纯 `default`
  - 冷启动 managed Segra
  - 确认日志中不再出现 `Saved input/output device ... not found in available devices`
- 随后做了启动器链路验证：
  - 先故意把旧设备 ID 写回 `settings.json`
  - 启动 `1.0.36` 新版启动器
  - 触发录像链路后，`settings.json` 被自动改写回纯 `default`
  - `Segra.exe` 被成功拉起
  - 本轮日志未再出现旧设备 ID 不存在的告警

3. 编译与产物
- 新增阶段备份：`backup/11-Segra默认音频设备策略修复前备份`
- 版本号已从 `1.0.35` 递增到 `1.0.36`
- 已完成 `cargo check`
- 已完成单安装包构建
- 新版本产物目录：`dist/1.0.36-segra-recording`

当前修改到哪个模块

- Segra 托管启动与设置同步：[src-tauri/src/lib.rs](G:\ee2\EE2X魔改版启动器\src-tauri\src\lib.rs)
- 构建产物版本号：
  - [package.json](G:\ee2\EE2X魔改版启动器\package.json)
  - [package-lock.json](G:\ee2\EE2X魔改版启动器\package-lock.json)
  - [src-tauri/Cargo.toml](G:\ee2\EE2X魔改版启动器\src-tauri\Cargo.toml)
  - [src-tauri/tauri.conf.json](G:\ee2\EE2X魔改版启动器\src-tauri\tauri.conf.json)

待办清单

- 让用户安装/替换 `1.0.36` 版本后，在真实日常使用环境下回归一次“首页打开游戏录像编辑”
- 若仍有个别机器提示音频异常，优先采集该机当前 `Segra/settings.json` 与最新 `logs.log`

下一步要做什么

- 交付 `dist/1.0.36-segra-recording` 给用户验证
- 如果用户反馈正常，本阶段可收尾
- 如果用户反馈仍有边缘场景，再补做更强的前台窗口自动化回归与日志化
