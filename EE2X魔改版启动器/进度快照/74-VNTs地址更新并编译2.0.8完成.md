# 74 - VNTs地址更新并编译 2.0.8 完成

## 已完成内容

- VNTs 组网服务器地址已从 `81.71.49.16:1666` 更新为 `129.204.32.182:1666`。
- 修改位置：`src-tauri/src/lib.rs`、`src/lib/tauri.ts`、`installer/write-config.ps1`。
- 其他用户、更新、匹配、结算和视觉模型服务器地址保持不变。
- 版本号由项目发布脚本自动递增：`2.0.7 -> 2.0.8`。

## 验证结果

- `npm run build:frontend`：通过（包含 Segra 运行时校验和 TypeScript 检查）。
- `npm run build:release`：通过，Rust release 编译和 NSIS 打包完成。
- 旧地址全文搜索：源码和安装脚本无残留；快照/备份文档中的旧值仅作为变更记录保留。
- updater 签名：Tauri 内置签名提示未设置环境变量私钥，脚本已使用 `C:\Users\jiang\.tauri\ee2x-updater.key` 通过 Python minisign 补签，`.sig` 已生成。

## 安装包产物

- [EE2X魔改版启动器_2.0.8_x64-setup.exe](G:\ee2\EE2X魔改版启动器\output\EE2X魔改版启动器_2.0.8_x64-setup.exe)（56283186 字节）
- [EE2X魔改版启动器_2.0.8_x64-setup.nsis.zip](G:\ee2\EE2X魔改版启动器\output\EE2X魔改版启动器_2.0.8_x64-setup.nsis.zip)（56283368 字节）
- [EE2X魔改版启动器_2.0.8_x64-setup.nsis.zip.sig](G:\ee2\EE2X魔改版启动器\output\EE2X魔改版启动器_2.0.8_x64-setup.nsis.zip.sig)（282 字节）
- 单安装包副本：`G:\ee2\EE2X魔改版启动器\dist\2.0.8-segra-recording\`

SHA-256：

- EXE：`3F9C4553C2A2676BA2361DAF641A58E92DF98778803F995D150FCE40957EB3F3`
- ZIP：`D362784A1BA9E9E9314253A1688DF3AF48522C2A23197966A5DCCAEC0057CF61`
- SIG：`D1615CB40B4797DD0C1E92AE9313D935201E5D3A2C8B923FB80E708354F203A0`

## 待办清单

- [x] 已提交并推送到 GitHub（commit `b3e7037`）。
- [ ] 如需上线更新服务器，需用户另行确认发布目标；本次未执行线上发布。

## 下一步

Git 提交与 `origin/main` 推送已完成，保留 `output/` 中的安装包供下载。

