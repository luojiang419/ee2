# 进度快照

## 已完成内容
- 已完成阶段源码备份：
  - 启动器：`backup/1-集成Segra前源码备份`
  - Segra：`Segra/backup/1-EE2X托管集成前源码备份`
- 已在 Segra 后端新增 `LauncherBridgeService`，支持 EE2X 启动器托管模式、token、游戏 exe、录像目录、自动录制开关和录制快捷键。
- 已扩展 Segra `ContentServer`，新增启动器本地控制接口：
  - `GET /api/launcher/status`
  - `GET /api/launcher/content`
  - `PATCH /api/launcher/settings`
  - `POST /api/launcher/recording/start`
  - `POST /api/launcher/recording/stop`
- 已让 Segra 托管模式只识别启动器传入的 EE2X 绝对路径，不再泛录其他游戏。
- 已实现托管模式下录像保存盘使用率达到 90% 时阻止/停止录制。
- 已强制托管模式 `airplaneMode=true`，隐藏账号和上传相关入口。
- 已修正 Segra 项目文件，排除 `backup/**`，避免源码备份参与编译。
- Segra `dotnet build -c Release` 已通过。

## 当前修改到哪个模块
- Segra 后端托管桥接模块
- Segra 本地 HTTP 内容/控制服务
- Segra 游戏检测与磁盘保护模块
- Segra 项目构建配置

## 待办清单（未完成）
- 发布定制 Segra 运行时到 `G:\data\app\Segra-gamerecode\dist\<新版本>`。
- 将定制 Segra 运行时纳入启动器资源。
- 实现启动器后端 Segra 进程管理、API 调用和启动游戏联动。
- 实现启动器前端录像标签页、播放、设置项和编辑按钮。
- 完成启动器构建与最终版本输出。

## 下一步要做什么
- 发布定制 Segra 运行时，并继续实现启动器后端集成。
