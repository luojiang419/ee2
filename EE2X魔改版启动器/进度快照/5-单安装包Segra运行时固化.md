# 5 - 单安装包 Segra 运行时固化

时间：2026-06-15

## 本阶段目标

将 Segra 定制运行时固定为启动器安装包内置资源，不再按独立 Segra 安装包分发。安装后由启动器从自身资源目录解析并启动 `resources\segra\Segra.exe`。

## 已完成

- 新增 `scripts/sync-segra-runtime.mjs`：
  - 默认从 `G:\data\app\Segra-gamerecode\dist` 选择最新语义版本发布目录。
  - 同步完整运行时到 `src-tauri/resources/segra`。
  - 拒绝源码目录特征，避免把完整源码塞进安装目录。
  - 自动保留 `LICENSE.GPL2` 和 `EE2X_SEGRA_NOTICE.txt`。
- 新增 `scripts/validate-segra-runtime.mjs`：
  - 校验 `Segra.exe`、`Segra.dll`、`Segra.deps.json`、`Segra.runtimeconfig.json`、`ObsKit.NET.dll`、`wwwroot/index.html`、许可证和源码说明。
  - 校验目录不是空目录或源码目录。
- 新增 `scripts/build-single-installer.mjs`：
  - 构建前自动同步并校验 Segra 运行时。
  - 使用临时 Tauri 配置关闭 updater artifacts。
  - 只生成启动器 NSIS 安装包，并同步到 `dist/<版本>-segra-recording`。
- 更新 `package.json`：
  - 新增 `sync:segra`、`validate:segra`、`build:single-installer`。
  - `npm run build` 构建前会先执行 Segra 运行时校验。
- 更新 `src-tauri/tauri.conf.json`：
  - `bundle.resources` 包含 `resources/segra/**/*`，确保运行时、许可证和说明文件一起打入安装包。
- 更新 `scripts/build-release.mjs`：
  - 正式 release 流程也会同步并校验 Segra 运行时。
  - 继续保留 updater artifact 生成与签名流程。

## 验证结果

- `npm run sync:segra`：通过，已同步 `G:\data\app\Segra-gamerecode\dist\1.0.2`。
- `npm run validate:segra`：通过，`files=396`，`size=168.54 MB`。
- `npm run build`：通过。
- `npm run build:single-installer`：通过。
- Tauri release 资源目录验证：
  - `src-tauri/target/release/resources/segra/Segra.exe` 存在。
  - `src-tauri/target/release/resources/segra/wwwroot/index.html` 存在。
  - `src-tauri/target/release/resources/segra/LICENSE.GPL2` 存在。
  - `src-tauri/target/release/resources/segra/EE2X_SEGRA_NOTICE.txt` 存在。
  - release 资源目录同样为 `396` 个文件，`168.54 MB`。
- 单安装包输出目录：
  - `dist/1.0.31-segra-recording/EE2X魔改版启动器_1.0.31_x64-setup.exe`
  - `dist/1.0.31-segra-recording/ee2x_mod_launcher.exe`

## 备注

- 普通单安装包构建使用 `npm run build:single-installer`，不需要 `TAURI_SIGNING_PRIVATE_KEY`。
- 正式生成 updater artifacts 的 release 流程仍需要 Tauri updater 私钥。
- 本阶段未执行真实安装器安装/卸载测试，避免改动当前系统安装状态。
