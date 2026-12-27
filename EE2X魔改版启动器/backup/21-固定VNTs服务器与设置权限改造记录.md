# 21 - 固定VNTs服务器与设置权限改造记录

## 变更范围

本次将 VNTs 组网服务器改为启动器托管配置，修复升级后旧 `config.json` 覆盖新默认值的问题，并移除用户手动编辑入口。

## 涉及文件

- `src-tauri/src/lib.rs`：配置归一化时强制 `DEFAULT_NETWORK_SERVER`。
- `src/lib/tauri.ts`：预览 localStorage 读取/保存时强制新地址。
- `src/App.tsx`：组网服务器只读禁用展示。

## 发布版本

- `2.0.9`，已发布到更新后端 `3011`。
- 线上版本检查和安装包哈希验收通过。
