# 14 - Segra 自包含运行时修复与 1.0.38 编译完成

已完成内容

1. 已定位并修复 Segra 误提示安装 .NET 的根因
- 确认旧版启动器内置的 [src-tauri/resources/segra](G:\ee2\EE2X魔改版启动器\src-tauri\resources\segra) 实际是 `net10.0` 框架依赖发布。
- 旧版 `Segra.runtimeconfig.json` 使用 `frameworks`，且缺少：
  - `hostfxr.dll`
  - `hostpolicy.dll`
  - `coreclr.dll`
  - `System.Private.CoreLib.dll`
- 这会导致目标机器必须自己具备匹配的 `.NET 10` 运行时，否则 `Segra.exe` 会弹出安装 .NET 提示。

2. 已补强启动器打包前的 Segra 运行时校验
- 在 [scripts/sync-segra-runtime.mjs](G:\ee2\EE2X魔改版启动器\scripts\sync-segra-runtime.mjs) 新增自包含发布校验：
  - 若 `Segra.runtimeconfig.json` 仍包含 `frameworks`，立即失败。
  - 要求 `Segra.runtimeconfig.json` 必须包含 `includedFrameworks`。
  - 要求源目录必须包含自包含关键文件：
    - `hostfxr.dll`
    - `hostpolicy.dll`
    - `coreclr.dll`
    - `System.Private.CoreLib.dll`
- 校验发生在覆盖 `src-tauri/resources/segra` 之前，已验证坏产物不会清空现有资源目录。

3. 已补强本地运行时验证脚本
- 在 [scripts/validate-segra-runtime.mjs](G:\ee2\EE2X魔改版启动器\scripts\validate-segra-runtime.mjs) 增加同样的自包含校验。
- 新增 `--dir` 支持，可直接校验外部 Segra 发布目录。
- 仅在校验启动器内置资源目录时强制要求：
  - `LICENSE.GPL2`
  - `EE2X_SEGRA_NOTICE.txt`

4. 已重新发布自包含 Segra 运行时并集成到启动器
- 新发布目录：`G:\data\app\Segra-gamerecode\dist\1.0.4`
- 新版 `Segra.runtimeconfig.json` 已改为 `includedFrameworks`
- 已确认 `1.0.4` 包含完整自包含运行时文件
- 已执行 `npm run sync:segra`，同步到启动器资源目录成功

5. 已完成阶段备份与新版本构建
- 启动器阶段备份目录：`backup/13-Segra自包含运行时修复前备份`
- Segra 源码阶段备份目录：`G:\data\app\Segra-gamerecode\Segra\backup\3-Segra自包含发布修复前源码备份`
- 启动器版本已从 `1.0.37` 递增到 `1.0.38`
- 新版启动器产物目录：`dist/1.0.38-segra-recording`
- 已确认生成：
  - `dist/1.0.38-segra-recording/ee2x_mod_launcher.exe`
  - `dist/1.0.38-segra-recording/EE2X魔改版启动器_1.0.38_x64-setup.exe`

编译与验证

- 已验证坏产物 `G:\data\app\Segra-gamerecode\dist\1.0.3` 会被新校验明确拦截：
  - `Segra 运行时是框架依赖发布，不允许打入启动器`
- 已验证 `sync-segra-runtime.mjs --source 1.0.3` 失败时不会覆盖现有 `src-tauri/resources/segra`
- 已验证新产物 `G:\data\app\Segra-gamerecode\dist\1.0.4` 通过自包含校验：
  - `files=394`
  - `size=168.53 MB`
- 已验证启动器内置资源目录通过校验：
  - `files=396`
  - `size=168.54 MB`
- 已完成 `cargo check --manifest-path src-tauri/Cargo.toml`
- 已完成 `npm run build:release`
- Tauri 内置 updater 签名仍会提示未注入私钥，但构建脚本已继续使用本地 Python `minisign` 补签，最终产物已成功输出

当前修改到哪个模块

- 启动器 Segra 运行时同步脚本：
  - [scripts/sync-segra-runtime.mjs](G:\ee2\EE2X魔改版启动器\scripts\sync-segra-runtime.mjs)
- 启动器 Segra 运行时验证脚本：
  - [scripts/validate-segra-runtime.mjs](G:\ee2\EE2X魔改版启动器\scripts\validate-segra-runtime.mjs)
- 启动器内置 Segra 资源：
  - [src-tauri/resources/segra](G:\ee2\EE2X魔改版启动器\src-tauri\resources\segra)

待办清单

- 在目标用户机器上安装 `dist/1.0.38-segra-recording`，确认拉起 `Segra.exe` 时不再提示安装 `.NET`
- 若后续还要长期维护 Segra 发布链路，可再考虑把 `self-contained` 检查抽成公共脚本或加入 CI

下一步要做什么

- 先交付 `dist/1.0.38-segra-recording` 给用户安装验证
- 重点观察：
  - 启动器首次拉起 Segra 是否直接成功
  - 是否完全消失 `.NET` 安装提示
  - 录像托管功能是否保持正常
