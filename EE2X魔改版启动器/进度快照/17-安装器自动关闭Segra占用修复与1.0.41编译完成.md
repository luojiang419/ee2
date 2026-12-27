# 17 - 安装器自动关闭 Segra 占用修复与 1.0.41 编译完成

已完成内容

1. 已定位安装时报错“无法打开要写入的文件”的根因
- 报错文件为：
  - `C:\Users\jiang\AppData\Local\EE2X魔改版启动器\resources\segra\Accessibility.dll`
- 已确认不是安装包缺文件，也不是 `.NET` 问题
- 实际根因是旧安装目录下的 `Segra.exe` 仍在运行：
  - `C:\Users\jiang\AppData\Local\EE2X魔改版启动器\resources\segra\Segra.exe`
- 该进程会占用 `resources/segra` 下的运行时 DLL，导致 NSIS 安装器升级覆盖时无法写入 `Accessibility.dll`

2. 已在安装器链路中补上自动关闭 `Segra.exe` 的处理
- 新增 NSIS 钩子文件：
  - [src-tauri/windows/installer-hooks.nsh](G:\ee2\EE2X魔改版启动器\src-tauri\windows\installer-hooks.nsh)
- 已实现：
  - `NSIS_HOOK_PREINSTALL`
  - `NSIS_HOOK_PREUNINSTALL`
- 两个钩子都会在安装/卸载前调用现有 `CheckIfAppIsRunning` 宏，主动检测并关闭 `Segra.exe`
- 这样即使启动器主进程没在运行，只剩下 `Segra` 常驻，也不会再卡在覆盖 `resources/segra/*.dll`

3. 已将安装器钩子接入 Tauri 配置
- 修改 [src-tauri/tauri.conf.json](G:\ee2\EE2X魔改版启动器\src-tauri\tauri.conf.json)
- 在 `bundle.windows.nsis` 下新增：
  - `installerHooks: "windows/installer-hooks.nsh"`
- 已确认生成的 `installer.nsi` 实际包含：
  - `!include "G:\ee2\EE2X魔改版启动器\src-tauri\windows\installer-hooks.nsh"`

4. 已完成阶段备份与新版本构建
- 阶段备份目录：
  - `backup/15-安装前自动关闭Segra进程修复前备份`
- 启动器版本已从 `1.0.40` 递增到 `1.0.41`
- 新版产物目录：
  - `dist/1.0.41-segra-recording`
- 已确认生成：
  - `dist/1.0.41-segra-recording/ee2x_mod_launcher.exe`
  - `dist/1.0.41-segra-recording/EE2X魔改版启动器_1.0.41_x64-setup.exe`

编译与验证

- 已完成 `npm run build:release`
- 构建链路中 `sync:segra` 与 `validate:segra` 通过
- 已确认版本号更新到：
  - [package.json](G:\ee2\EE2X魔改版启动器\package.json)
  - [src-tauri/Cargo.toml](G:\ee2\EE2X魔改版启动器\src-tauri\Cargo.toml)
- 已在“旧安装目录里的 `Segra.exe` 仍在运行”的真实环境下执行新版安装包升级验证
- 安装器退出码为 `0`
- 安装完成后已确认卸掉占用状态，`Segra` 进程不再残留
- 注册表安装版本已更新为：
  - `DisplayVersion = 1.0.41`
- Tauri 内置 updater 仍提示缺少 `TAURI_SIGNING_PRIVATE_KEY`
- 当前构建脚本仍会继续使用本地 Python `minisign` 补签，最终安装包已成功输出

当前修改到哪个模块

- NSIS 安装器钩子：
  - [src-tauri/windows/installer-hooks.nsh](G:\ee2\EE2X魔改版启动器\src-tauri\windows\installer-hooks.nsh)
- Tauri 打包配置：
  - [src-tauri/tauri.conf.json](G:\ee2\EE2X魔改版启动器\src-tauri\tauri.conf.json)

待办清单

- 用 `dist/1.0.41-segra-recording` 安装包在目标机器再做一次手工验收
- 重点确认：
  - 安装时不再出现 `Accessibility.dll` 写入失败
  - 已安装旧版且 `Segra.exe` 常驻时，也能顺利升级

下一步要做什么

- 如需继续安装验证，优先使用 `1.0.41` 安装包
- 如果用户当前还在 `1.0.40` 安装包界面，可先关闭该安装界面，再运行新包验证升级流程
