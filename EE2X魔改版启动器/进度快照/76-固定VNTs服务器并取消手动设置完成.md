# 76 - 固定VNTs服务器并取消手动设置完成

## 需求与根因

用户升级后仍看到旧服务器，是因为旧版 `config.json` 会被保留，且设置页允许继续编辑 `networkServer`。仅修改默认值无法覆盖已有配置。

## 方案实现

- Rust `normalize_config` 每次读取或保存配置时强制写入 `129.204.32.182:1666`，旧配置自动迁移。
- 浏览器预览的 localStorage 读取和保存同样强制使用新地址。
- 设置页将“组网服务器”改为“组网服务器（固定）”禁用只读输入，并提示由启动器统一管理。
- 保留配置字段以兼容旧版 JSON，但不再提供用户编辑权限；后端归一化可防止绕过前端调用写入旧地址。
- 新增 Rust 回归测试 `normalize_config_forces_managed_network_server`。

## 代码前后对比

```diff
+ config.network_server = DEFAULT_NETWORK_SERVER.into();

- <span>组网服务器</span>
+ <span>组网服务器（固定）</span>
  <input
    value={config.networkServer}
-   onChange={...}
+   readOnly
+   disabled
  />
+ <small>服务器地址由启动器统一管理，用户无法修改。</small>
```

## 验证结果

- `cargo test normalize_config_forces_managed_network_server`：1 passed。
- `npm run build:frontend`：通过。
- `npm run build:release`：通过，版本 `2.0.8 -> 2.0.9`。
- `cargo fmt --check` 仍报告仓库原有未格式化片段，本次改动不涉及这些片段；Tauri release 编译正常。
- 旧地址在运行源码和安装脚本中无残留（快照/备份中的旧值仅为历史记录）。

## 发布与线上验收

- 已发布到 `http://115.231.35.105:3011`，线上版本 `2.0.9`。
- `2.0.8` 检查更新返回 `2.0.9`；`2.0.9` 返回 HTTP 204。
- 线上 EXE SHA-256：`39054e967aab54f2d57747a9709b14210937122a43a31302dd53aa0b6cdd1afd`。
- 线上 updater ZIP SHA-256：`1679d619d70a76edb2179c80d573b68eb2b21041577e96c6ca636624e2105fb8`。
- 线上签名与本地签名一致；三个制品均支持 HTTP 206 Range。
- 验收临时下载目录已清理。

## 产物

- `output/EE2X魔改版启动器_2.0.9_x64-setup.exe`
- `output/EE2X魔改版启动器_2.0.9_x64-setup.nsis.zip`
- `output/EE2X魔改版启动器_2.0.9_x64-setup.nsis.zip.sig`

## 当前状态

代码、构建、发布和线上验收全部完成。建议观察一台旧版客户端实际升级后，确认设置页显示固定的新服务器地址。
