# 远航更新工坊 0.1.2

可操作的Windows桌面程序。React 18 + Tauri 2原生宿主与内置独立处理引擎，保留纯深灰界面、紧凑操作区、比对微光呼吸和历史下载。

## 使用

安装器与完整便携包位于 `G:/EE2XYH/交付/远航更新工坊-0.1.0-20261115/`。便携包整包解压后运行「远航更新工坊.exe」，保留resources目录。用户无需安装Python；发布需要Git与Git LFS。

配置与操作详见[API配置与使用说明](docs/API配置与使用说明.md)。发布与接收固定使用正式游戏仓库 `jiangjiang419/ee2x-game-updates`。凭据支持直接输入、TXT/JSON/环境变量文件导入及已有本机 Git 凭据导入。Token 和签名私钥保存在 Windows 凭据管理器。正式发布与启动器沿用 `updates/stable` V1 契约，只需导入魔搭 Token；资源公开校验后在同一提交激活五份索引。已有 game-v2 历史保持原内容，所有更新签名验证均已移除；旧包签名字段忽略。

先比对旧新目录并勾选差异，进入打包页自动读取正式 V1 最新版本作为「上一版本」，新版本自动递增且可手动修改，再填写说明和输出目录，点击「打包并发布」，确认后自动保存更新包到输出目录并连续发布。连接、版本读取与发布历史只使用 `updates/stable`，每个正式版本只显示一次；不上传 V2、不读取旧 V2 索引或自动补发旧 V2 前置版本。可导出正式记录并下载 ZIP 与配套清单。本地接收默认使用工坊自动创建的 `data/received` 目录，正式在线验证只需正确基准版本，无需公钥；离线旧包也无需公钥或私钥。

工坊每次启动会自动启动智能体 API，首选端口1439，自动避让占用并记住可用固定端口；已有服务直接复用，端口无需手动配置。也支持不打开软件窗口，由智能体通过 `--api-start` 或示例客户端自动拉起后台服务。控制入口在「魔塔连接 → 智能体 API」。支持本机 Bearer HTTP 接口、异步任务/进度/取消、比对打包、包校验、隔离测试、发布和下架等功能。接入说明与完整参数见[智能体 API 文档](docs/智能体API文档.md)，工具可导入[OpenAPI 3.1](docs/agent-api.openapi.json)，参考[标准库 Python 客户端](scripts/agent-api-client.py)。调用密钥与魔搭 Token 独立。

## 开发与构建

工坊自身使用独立魔搭仓库 `jiangjiang419/ee2x-update-studio` 自动更新，启动自动检查和下载，侧栏可点击「检查工坊更新」。下载后可立即更新重启，或安排下次启动安装；用户data与凭据保留。自更新与游戏V1发布相互独立，不要求额外签名密钥。构建与发布见[自更新模块](../../modules/workshop-self-update/README.md)。

需要Node.js、Rust/MSVC、Python3.12构建环境。先执行 `npm ci` 与 `python -m pip install -r engine/requirements-build.txt`，再执行 `npm run build:desktop`。Python只用于构建独立引擎，终端用户不需要Python。Rust和NPM侧Tauri插件minor版本必须一致，本项目已锁定。

- `src/App.tsx`：正式界面，无模拟打包或模拟发布。
- `src/native.ts`：Tauri IPC与数据类型。
- `src-tauri/src/lib.rs`：引擎调度、真实进度、取消与窗口退出保护。
- `src-tauri/src/data_directory.rs`：便携版/安装版及隔离资料目录选择，保证直接双击与脚本共用资料。
- `engine/runtime.py`：凭据、签名、文件边界、网络与Git。
- `engine/publishing.py`：真实扫描、选包、签名、两阶段发布、历史和下载。
- `engine/official_publishing.py`：Token授权的正式 V1 包与五份索引。
- `engine/official_receiving.py`：按正式启动器契约验证 V1 来源、版本链和文件哈希，复用可恢复事务。
- `engine/receiving.py`：验签接收、快照核对和可恢复文件事务。
- `engine/worker.py`：受限JSON任务入口、API文件导入和签名身份管理。
- `engine/agent_api.py` / `agent_contract.py`：本机 API 服务、鉴权、持久任务与命令/OpenAPI契约。
- `engine/package_testing.py`：签名包校验及隔离副本更新测试。
- `engine/self_update.py` / `src/SelfUpdate.tsx`：工坊自身检查、下载、延期和独立进程替换重启。
- `scripts/build-engine.py` / `build-desktop.mjs`：独立引擎及桌面包构建。

## 验证

`python scripts/test-official-publishing.py` 运行正式兼容及既有引擎风险回归；`npm run build` 执行类型与前端构建。智能体 API 回归：`python scripts/test-agent-api.py`；OpenAPI 同步检查：`python scripts/export-agent-api-schema.py --check`。测试使用隔离数据与内存凭据，发布/下架远端操作使用替身，不写正式仓库。真实EXE和云端测试是带固定临时仓库与隔离目录的验收脚本，不要对已完成版本直接重跑或用于正式仓库。

[正式程序交付验收](docs/20261115-正式程序交付验收.md)记录18项风险回归、17项EXE真实检查、同构前端到真实引擎的0.0.10闭环，以及最终便携引擎2MiB发布与跨盘接收。原生窗口已启动且控件可读，但本机截图/点击自动化接口受限，没有冒称原生鼠标点击通过。

先前[0.0.1～0.0.6协议验证](docs/20261115-魔塔多版本往返验证.md)保留为阶段记录，其中尚未实现的签名和持久恢复已在本轮补齐，以正式交付验收为准。

正式启动器无需改协议即可收到正式包；历史页面只显示玩家可用的正式 V1。旧 V2 资源保持原样，不作为普通发布来源。唯一任务文档为 `开发任务/128-魔塔更新包工坊.md`。
