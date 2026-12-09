# 远航更新工坊 · 智能体 API

接口版本：`1.0.0`。首选地址：`http://127.0.0.1:1439`，实际地址以服务返回的 `baseUrl` 为准。仅支持同一台 Windows 电脑上的智能体、脚本和命令行客户端；所有路径均指这台电脑的绝对路径。

此接口复用工坊正式引擎，支持目录比对、签名打包、更新包校验、隔离应用测试、发布、下架、历史、下载、本地接收、恢复、凭据与签名管理。服务无需用户安装 Python；文末的示例客户端需要 Python 3，直接用其他 HTTP 客户端则不需要。

## 1. 启动与接入

1. 启动工坊后，程序自动启动本机 API；首选端口 `1439`；若被其他程序占用或被系统保留，自动从1439～1538选取可用端口并保存，后续优先复用该固定端口。已有服务时直接复用，不中断运行中的智能体任务；无需手动设置端口。
2. 在「魔塔连接 → 智能体 API」点击「复制调用密钥」。无需手动点击启动。此密钥用于本机接口鉴权，与魔搭 Access Token 是两套独立凭据。
3. 为智能体配置 Base URL 和 `Authorization: Bearer <调用密钥>` 请求头。
4. 可导入随程序提供的 `resources/agent-api.openapi.json`。启动后的 `/v1/openapi.json` 使用实际端口生成文档。

调用密钥保存在当前工坊资料目录对应的 Windows 凭据管理器中。普通配置、任务记录及本文件均不包含真实密钥。重置密钥前先停止服务，重置后重新配置客户端。

服务独立运行，关闭工坊窗口不会停止 API 或中断智能体任务。通过界面「停止 API」或 `POST /v1/shutdown` 停止；有任务运行时会拒绝停止，先等待任务结束或请求取消。手动停止只影响本次运行，下次打开工坊会自动重新启动 API。端口配置由程序自动完成，API面板只读显示实际端口。自动分配范围全部不可用或其他启动故障会给出真实原因，不会默认误报为端口冲突。

便携版直接双击EXE与启动脚本均使用程序旁的 `data` 目录；显式 `EE2X_STUDIO_DATA_DIR` 仍可用于隔离测试。旧的系统用户目录资料不会删除或覆盖。

同一资料目录的并发启动会串行协调并复用同一个实例；状态文件丢失或过期时，以鉴权和资料身份核对已有服务。独立资料目录如有端口冲突会自动分配各自端口，不会错误连接其他用户配置或终止其他程序。

本机便携版前台诊断启动方式（另开终端，保持此进程运行；一般自动化使用下方后台无头模式）：

```powershell
Set-Location 'D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版'
& '.\resources\studio-engine.exe' --api-serve --data-dir "$PWD\data" --port 1439
```

查询服务状态、按需取出调用密钥（输出中含密钥，请勿粘贴到公开日志）：

```powershell
$info = & '.\resources\studio-engine.exe' --api-info --data-dir "$PWD\data" --show-token | ConvertFrom-Json
$env:EE2X_STUDIO_API_URL = $info.baseUrl
$env:EE2X_STUDIO_API_TOKEN = $info.token
```

非便携安装版应把 `--data-dir` 替换为工坊界面显示的实际工作数据目录。不要另建资料目录后误以为会自动复用原凭据；魔搭凭据与签名身份按资料目录隔离。

### 无头模式：智能体自动启动并工作

**无需启动工坊窗口，也无需用户手动开启 API。** 智能体可直接运行内置引擎，后台启动服务后通过 HTTP 完成全部27项操作。服务端无需安装 Python。请使用与工坊相同的 Windows 用户和 `data` 目录，复用已有魔搭凭据、签名身份、历史与任务记录。

内置引擎命令行：

| 命令 | 行为 |
| --- | --- |
| `--api-start --data-dir <绝对路径>` | 后台启动或复用服务，输出状态JSON后立即退出；不打开工坊窗口 |
| `--api-start ... --port 1440` | 兼容显式指定端口；一般省略，由程序自动分配并持久保存。显式端口冲突则报错，不自动改写调用方的明确指定 |
| `--api-start ... --show-token` | 同时把本机调用密钥返回给调用进程，供智能体在内存中配置客户端 |
| `--api-info --data-dir <绝对路径>` | 仅查询，不自动启动；可加 `--show-token` |
| `--api-stop --data-dir <绝对路径>` | 空闲时停止后台服务；任务运行中拒绝停止 |

启动、重复启动均不会重启已有健康服务或中断任务。失败返回非零退出码和 `{"error":{"code":"service_control_failed","message":"..."}}`，智能体应读取错误，不应盲目重试。`--show-token` 输出只在调用进程中捕获，不写入日志或公开对话。

PowerShell 无头启动并立即访问健康接口：

```powershell
$engine = 'D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\resources\studio-engine.exe'
$dataDir = 'D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\data'
$raw = & $engine --api-start --data-dir $dataDir --show-token
if ($LASTEXITCODE -ne 0) { throw 'API 启动失败，请检查引擎返回的错误。' }
$info = $raw | ConvertFrom-Json
$headers = @{ Authorization = "Bearer $($info.token)" }
Invoke-RestMethod "$($info.baseUrl)/v1/health" -Headers $headers
# 后续按本文的 /v1/jobs 协议执行任务，不需要打开GUI。
```

Python 客户端内置自动启动功能（仅客户端需要 Python 3，服务端仍是独立EXE）：

```python
# 按后文示例导入 resources/agent-api-client.py 为 client 模块。
api = client.WorkshopAPI.ensure_service(
    r"D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\resources\studio-engine.exe",
    r"D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\data",
)
# 自动后台拉起服务、捕获调用密钥到内存，并验证健康状态。
job = api.submit("bootstrap")
configuration = api.wait(job["id"])
job = api.submit("history")
history = api.wait(job["id"])
# 继续使用同一个 api 执行 scan/pack/test_update/publish 等命令。
```

也可给示例客户端设置两个环境变量，之后每次调用都会自动确保服务运行，无需提前复制 Token：

```powershell
$env:EE2X_STUDIO_ENGINE = 'D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\resources\studio-engine.exe'
$env:EE2X_STUDIO_DATA_DIR = 'D:\APP\EE2X-YUANHANG\本地资料\远航更新工坊-便携版\data'
python .\resources\agent-api-client.py health
python .\resources\agent-api-client.py bootstrap --wait
python .\resources\agent-api-client.py scan --args-file .\scan-args.json --wait
```

等效显式参数为 `--engine <引擎绝对路径> --data-dir <资料绝对路径>`，一般省略 `--port`，使用启动结果中的实际 `baseUrl`。使用环境变量或显式无头参数时，客户端从本机引擎取当前密钥；不依赖旧的 `EE2X_STUDIO_API_TOKEN`。未配置引擎路径时，仍按原来的 Base URL＋Token 模式连接。

首次使用全新资料目录时，先提交 `bootstrap` 检查 Git/Git LFS 与凭据状态，再按需 `import_token/import_signing`。无头模式与 GUI 共用相同的发布校验、下架 revision、互斥、幂等和恢复机制；不会因为后台运行而跳过校验。使用本机已有资料目录通常无需重复配置凭据。

## 2. HTTP 约定

- 所有接口均要求 `Authorization: Bearer ...`，包括健康检查和文档。
- POST 使用 `Content-Type: application/json`、UTF-8 编码，最大请求体 `16 MiB`，不支持 chunked 请求。
- 只监听 `127.0.0.1`，拒绝网页 Origin/CORS 请求，不接受公网或局域网访问。
- 仓库固定为 `wanglili157/ee2x-mod-updates`，请求参数不填写 `repoId`。
- 一个资料目录同时只执行一个操作。API 与图形界面共用跨进程锁，不会并发修改同一套工坊数据。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /v1/health` | 健康状态、API 版本、固定仓库、当前任务 ID |
| `GET /v1/commands` | 完整命令、必填参数、类型及是否写远端 |
| `GET /v1/openapi.json` | 可导入工具的 OpenAPI 3.1 文档 |
| `POST /v1/jobs` | 提交异步命令，返回 HTTP 202 和任务对象 |
| `GET /v1/jobs` | 最近 100 个任务的摘要 |
| `GET /v1/jobs/{id}?after=0` | 任务状态、结果、错误及增量事件 |
| `POST /v1/jobs/{id}/cancel` | 请求安全取消，返回 HTTP 202 |
| `POST /v1/shutdown` | 空闲时停止服务 |

任务提交格式：

```json
{
  "command": "scan",
  "args": {
    "oldPath": "D:\\GameCopies\\8.62.2",
    "newPath": "D:\\GameCopies\\8.62.3"
  }
}
```

任务响应示例（`id` 为32位十六进制字符串）：

```json
{
  "id": "0123456789abcdef0123456789abcdef",
  "command": "scan",
  "status": "succeeded",
  "createdAt": "2026-11-26T06:00:00Z",
  "finishedAt": "2026-11-26T06:00:01Z",
  "result": {"scanId": "abcdef0123456789abcdef0123456789ab", "files": []},
  "error": null,
  "events": [],
  "lastEventSeq": 3,
  "cancelRequested": false
}
```

收到 HTTP 202 表示任务已受理，**不表示发布或测试已经成功**。轮询任务直到进入终态，再读取 `result` 或 `error`。

| status | 含义 |
| --- | --- |
| `running` | 执行中 |
| `succeeded` | 完成，结果在 `result` |
| `failed` | 失败，错误在 `error` |
| `cancelled` | 已取消并完成安全收尾 |
| `interrupted` | 服务异常中断后的历史任务；不会自动重放 |

事件具有递增 `seq`、UTC 时间 `at` 和 `type`。`log` 含 `message`；`progress` 含 `stage/percent/done/total/path/unit/canCancel`。单任务仅保留最近200条事件；使用返回的 `lastEventSeq` 作为下一次 `after`。如客户端轮询过慢，可能跳过较早事件，但最终结果仍保留。

任务记录持久化到 `data/agent-api/jobs/`，不保存请求参数、Authorization 或 Token；结果可在重启后继续查询。摘要仅显示最近100条，已知 ID 的旧任务仍可读取。测试目录、更新产物和旧任务记录不自动删除。

### 幂等、取消与故障处理

发布 `publish`、打包并发布 `pack_and_publish` 与下架 `withdraw_official` 必须提供 `Idempotency-Key` 请求头。其他命令也支持。格式为1～128位字母、数字或 `._:-`。

- 同一幂等键、相同命令及参数：返回原任务，重启后仍有效。
- 同一幂等键、不同参数：HTTP 409，不创建新任务。
- 网络超时后用原键查询或重试。不要立即换键重复发布。
- 已失败或被取消的任务用同一键仍返回原结果。查明原因、确认远端状态后，才用新键重新操作。
- 服务中断或“已推送但回读未确认”时，先查询 `history` 和公开索引；不能把超时当作从未发布。
- 重置 API 密钥后，旧幂等键不能继续用于提交；先按旧任务 ID 和发布历史核对结果。
- 取消是请求。进入最终提交后，引擎会继续收尾，任务可能最终 `succeeded`；以终态为准。

## 3. 命令与参数

以下命令均通过 `POST /v1/jobs` 调用。参数写在 `args` 中，未列出的参数会被拒绝。`*` 表示必填；无参数时可省略 `args` 或传 `{}`。

### 配置、环境与历史

| command | args | 返回重点 |
| --- | --- | --- |
| `bootstrap` | 无 | `settings`、`credential.configured`、`publicKey`、`environment`、`dataDir`、`defaultReceiveDir`、恢复记录 |
| `save_settings` | 可选字符串：`oldPath/newPath/outputDir/exclude/baseVersion/version/notes/gitPath/targetPath/targetBaseVersion/trustedPublicKey` | 保存后的配置 |
| `connection` | 无 | 仓库可读性、Git/Git LFS 状态、正式 V1 `latestVersion` |
| `self_update_check` | `startup`（可选bool） | 检查工坊独立更新源；返回版本、说明、status与installOnStartup |
| `self_update_download` | 无 | 下载工坊便携更新ZIP，保存pending；不发布游戏更新 |
| `self_update_defer` | 无 | 将已下载的工坊更新安排到下次桌面启动安装 |
| `history` | 无 | 正式 V1 `items`、`officialLatestVersion`、`message`；旧 `latestVersion` 字段为空 |
| `release_versions` | 无 | 实时读取 `previousVersion`、建议的 `nextVersion`、版本来源 `source` |

`history.message` 非空表示有来源读取失败，可能只返回部分历史；自动化应检查该字段，不能仅凭 `items` 数量判断完整性。`connection` 只读检查成功并不证明 Token 有写权限，写权限在实际发布时验证。

### 比对、打包与测试

| command | args | 返回重点 |
| --- | --- | --- |
| `scan` | `oldPath*`、`newPath*`；可选 `exclude`（逗号分隔排除项） | `scanId`、差异 `files`（path/kind/size/sha256）、不变/排除计数 |
| `pack` | `scanId*`、`selectedPaths*`（非空字符串数组）、`notes*`、`outputDir*`；可选 `baseVersion/version/autoBaseVersion/allowDelete` | `artifactId`、版本、`localDir`、包/清单 SHA-256 |
| `verify_package` | `artifactId` 或 `packagePath`，必须且仅一个 | `passed`、版本、基准、包哈希、文件/删除数 |
| `test_update` | `basePath*`，以及 `artifactId` 或 `packagePath` 二选一；可选 `baseVersion` | `passed`、更新后版本、`target`、`testDirectory`、`report.json` |

`scan` 不会自动勾选文件。先检查差异，再显式传递 `selectedPaths`；删除默认关闭，包含删除项时必须传 `allowDelete: true`。版本号必须是三段数字，新版本高于上一版本。省略 `baseVersion` 或传 `autoBaseVersion: true` 时，打包会实时读取魔搭上一版本；省略 `version` 时自动递增末段。传了 `baseVersion` 且启用自动读取时，云端值变化会拒绝打包，需重新读取。为兼容既有离线任务，显式传 `baseVersion` 且不启用自动读取的调用仍可独立打包。界面始终启用自动读取并显示只读的「上一版本」。输出目录不能位于旧版或新版目录内部，已有版本产物不会覆盖。

`verify_package` 校验 V2 签名、ZIP 和逐文件哈希；`test_update` 会将整个 `basePath` 复制到 `data/api-tests/<随机ID>/game`，调用真实事务更新引擎并核对结果快照，保留报告与现场。测试需要额外磁盘空间，不启动游戏、不修改原始基准目录。测试成功表示更新应用链路通过，不代表游戏玩法已验收。

`packagePath` 必须指向本机 V2 ZIP，同目录有 `包名.manifest.json` 或 `manifest.json`。所有包均不检查数字签名，旧signature字段会忽略。正式 V1 包可下载并核对哈希，不能直接用独立V2离线测试命令应用；正式在线接收使用V1。

### 发布与下架

| command | args | 返回重点 |
| --- | --- | --- |
| `pack_and_publish` | 与 `pack` 相同的参数；重试时仅传 `artifactId` | 自动保存并校验本地包后立即发布；失败保留包，事件返回artifact记录供重试 |
| `publish` | `artifactId*` | Token授权正式 V1 发布；匿名回读全部资源及五份索引后确认 |
| `repair_publication` | `version*` | 已有 V2 的正式兼容补发；需要幂等键 |
| `preview_withdrawal` | `version*` | 将下架的 `versions`、保留的最新版本 `latest`、当前索引 `revision` |
| `withdraw_official` | `version*`、`revision*`（取自最新预览） | 实际下架范围、保留版本、`previousCommit` |

`publish` 和 `pack_and_publish` 只写正式 V1 包及五份索引，不上传或读取旧 V2，不自动补发旧 V2 前置版本；`connection`、`release_versions`、`history` 只读取正式 V1。历史每个正式版本显示一次，下载和导出默认采用 V1。`withdraw_official` 只下架正式 V1。旧的显式迁移命令 `repair_publication` 保留 API 兼容，但不参与普通发布或界面流程。

正式下架会移除指定版本及其后续依赖版本，不能只删除链中间一项，且至少保留一个可用版本。先调用预览，再传回同一 `revision`；索引发生变化会拒绝执行。下架仅调整公开索引，不删除远端大文件、不强制回滚玩家已有文件。

`pack_and_publish` 在一个任务和同一操作锁内完成本地保存、校验及发布。发布失败或打包后取消时，错误中包含保存位置和 artifactId，任务事件也包含 `type: artifact` 的记录。核对发布历史后，可用新幂等键及 `{ "artifactId": "已有ID" }` 重试，不再生成同名目录。缺少发布凭据或打包失败时不会尝试发布。GUI保留一次开始前的确认，之后连续完成打包和发布。

### 下载、接收与恢复

| command | args | 说明 |
| --- | --- | --- |
| `download_update` | `version*`、`outputDir*`；可选 `schemaVersion`（整数1或2，默认1） | 正式 V1 记录传1；下载ZIP和配套记录并核对哈希 |
| `export_record` | `version*`、`path*`；可选 `schemaVersion`（整数1或2，默认1） | 导出公开记录到尚不存在的文件 |
| `receiver_check` | 可选 `targetPath`、`baseVersion` | 读取正式 V1 版本链，无需公钥；首次接收没有状态文件时需准确基准号 |
| `receive` | 可选 `targetPath`、`baseVersion` | 真正更新目标目录；先检查目标、退出游戏 |
| `offline_apply` | `packagePath*`；可选 `targetPath`、`baseVersion` | 真正应用本地 V2 ZIP |
| `recover` | 可选 `targetPath` | 恢复指定目录或全部已记录中断事务 |

未指定 `targetPath` 时使用工坊已配置接收目录，否则使用 `data/received`。`receive/offline_apply/recover` 会实际改动接收目录；如需先试验，使用 `test_update`。已有版本状态优先于请求中的 `baseVersion`。数据、存档及未列入更新的文件沿用既有保护规则。

### 凭据和签名管理

| command | args | 说明 |
| --- | --- | --- |
| `save_token` | `token*`；可选 `kind`（accessToken/gitToken，默认accessToken）、`username` | 保存魔搭发布凭据，仅返回配置状态 |
| `import_token` | `path*` | 从本机TXT/JSON/环境变量文件导入魔搭凭据 |
| `use_local_token` | 无 | 使用当前用户已有魔搭 Git Token |
| `clear_token` | 无 | 清除工坊魔搭凭据，不清除 API 调用密钥 |
| `export_public` | `path*` | 导出更新公钥到新文件 |
| `import_public` | `path*` | 从本机文件导入接收信任公钥 |
| `backup_signing` | `path*` | 备份签名私钥到本机新文件，不通过HTTP返回私钥 |
| `import_signing` | `path*` | 从本机备份导入发布签名私钥，更新接收信任公钥 |

同一个 API 调用密钥具有上述命令的完整权限，只提供给获准控制该工坊的智能体。HTTP 不提供任意 shell 执行、文件内容读取或调用密钥查询接口。界面与本机 `--api-info --show-token` 可读取调用密钥。

## 4. 完整调用示例

### PowerShell：检查状态并读取发布历史

```powershell
# 先把“复制调用密钥”得到的值放入本终端环境变量。
$env:EE2X_STUDIO_API_TOKEN = '替换为本机调用密钥'
$baseUrl = 'http://127.0.0.1:1439'
$headers = @{ Authorization = "Bearer $env:EE2X_STUDIO_API_TOKEN" }
Invoke-RestMethod "$baseUrl/v1/health" -Headers $headers

$body = @{ command = 'history'; args = @{} } | ConvertTo-Json -Compress
$job = Invoke-RestMethod "$baseUrl/v1/jobs" -Method Post -Headers $headers `
  -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
do {
  Start-Sleep -Seconds 1
  $state = Invoke-RestMethod "$baseUrl/v1/jobs/$($job.id)" -Headers $headers
} while ($state.status -eq 'running')
if ($state.status -ne 'succeeded') { throw ($state.error | ConvertTo-Json -Compress) }
$state.result
```

### Python：比对 → 打包 → 校验 → 隔离测试

将随程序提供的 `resources/agent-api-client.py` 作为模块导入；不要把真实 Token 写入脚本。

```python
import importlib.util
import uuid

spec = importlib.util.spec_from_file_location("workshop_client", "resources/agent-api-client.py")
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
api = client.WorkshopAPI()  # 从 EE2X_STUDIO_API_TOKEN 读取本机调用密钥

def run(command, args=None, key=None):
    job = api.submit(command, args, key=key or uuid.uuid4().hex)
    print("job:", job["id"], flush=True)
    return api.wait(job["id"])

diff = run("scan", {"oldPath": r"D:\GameCopies\old", "newPath": r"D:\GameCopies\new"})
# 此处按需要审阅差异；示例只选择新增和修改，不选择删除。
selected = [item["path"] for item in diff["files"] if item["kind"] != "deleted"]
artifact = run("pack", {
    "scanId": diff["scanId"], "selectedPaths": selected,
    "autoBaseVersion": True,  # 自动从魔搭读取上一版本，新版本默认递增
    # 可选 "version": "8.62.5"，手动指定更高的新版本
    "notes": "本次更新说明", "outputDir": r"D:\WorkshopPackages",
})
print(run("verify_package", {"artifactId": artifact["artifactId"]}))
print(run("test_update", {"artifactId": artifact["artifactId"], "basePath": r"D:\GameCopies\old"}))
# 上述流程到此只做本地打包测试，不会发布。
```

需要发布 V2 时，复用该 artifactId，并保存固定幂等键：

```python
# 仅在用户已授权发布时执行；网络重试使用原 key。
publish_key = "publish-game-v2-8.62.3-first"
job = api.submit("publish", {"artifactId": artifact["artifactId"]}, key=publish_key)
print(api.wait(job["id"]))
```

### Python：正式 V1 下架

```python
plan = run("preview_withdrawal", {"version": "8.62.3"})
print("下架范围:", plan["versions"], "保留最新版:", plan["latest"])
# 仅在用户授权的下架范围与 plan 一致时执行。
result = run("withdraw_official", {"version": "8.62.3", "revision": plan["revision"]},
             key="withdraw-official-from-8.62.3-first")
print(result)
```

### 示例客户端命令行

```powershell
python .\resources\agent-api-client.py health
python .\resources\agent-api-client.py history --wait
python .\resources\agent-api-client.py scan --args-file .\scan-args.json --wait
python .\resources\agent-api-client.py status --job-id 0123456789abcdef0123456789abcdef
python .\resources\agent-api-client.py cancel --job-id 0123456789abcdef0123456789abcdef
```

CLI 会先输出 jobId 和幂等键。`--wait` 等待最多1小时，等待超时不会取消任务。长时间任务可另用 `status` 查询；需要重试提交时传 `--key` 原幂等键。

## 5. 错误与排查

HTTP 错误格式：

```json
{"error": {"code": "busy", "message": "已有 API 任务运行中，请等待完成或取消后再提交。"}}
```

| HTTP | code 常见值 | 处理方式 |
| --- | --- | --- |
| 400 | invalid_json / invalid_content_type / idempotency_key_required / invalid_cursor | 修正JSON、Content-Type、幂等键或游标 |
| 401 | unauthorized | 从当前资料目录重新复制调用密钥 |
| 403 | forbidden_origin | 使用同机脚本，勿从网页跨域调用 |
| 404 | not_found | 核对URL和任务ID |
| 409 | busy / idempotency_conflict | 等待任务、核对原请求；勿自动换键重放 |
| 413 | body_too_large | 缩减请求到16MiB以内 |
| 422 | invalid_arguments | 查询 commands/OpenAPI，核对必填项与类型 |
| 500 | internal_error | 检查服务状态与本机磁盘，不盲目重复远端操作 |

任务自身失败仍通过 `GET /v1/jobs/{id}` 返回 HTTP 200，并以 `status: failed`、`error.code: command_failed` 表示。GUI 占用同一资料目录、基准/哈希不符、网络错误和远端 revision 变化均可能导致任务失败，必须检查任务终态。

端口占用：正常启动自动避让并保存实际端口，重开后优先沿用；无需手动更换。自动化应读取 `--api-start/--api-info` 的 `baseUrl`，或使用 `WorkshopAPI.ensure_service()`，不要写死首选1439。程序不会杀死其他服务。异常断电：重启API后原任务标记 interrupted，先读历史或执行 recover，不自动继续发布。更新应用失败的恢复继续沿用工坊原事务机制。

## 正式启动器兼容发布（2026-11-26 修复）

`pack_and_publish` / `publish` 只需 Token，生成正式 V1 游戏包及 `updates/stable` 五份索引；所有包匿名校验后在一个 Git 提交激活正式索引，回读通过才成功。旧 V2 索引和包保持原样，本地 V2 包仅用于独立离线校验。仍使用工坊导入的 Token，不要求 CLI 或 SDK 另行登录。

以前仅有 V2 的版本可调用 `repair_publication`，args 为 `{"version":"8.62.7"}`，必须提供新的 `Idempotency-Key`。只从固定 HTTPS/Git 正式游戏仓库取回已发布版本、校验其内容哈希并补发 V1，不改签 V2 或自动导入信任公钥；不需要原私钥，继续发布新正式版本也不需要旧私钥。基准不等于正式最新版本、同版不同内容、并发提交或公开回读失败均停止激活。


## 仅导入 Token 的正式工作流

`connection`、`release_versions`、`pack_and_publish`、`publish` 不要求旧 V2 签名身份与本机相同；继续使用固定官方 HTTPS/Git 来源、Token写权限、同版不可覆写、并发版本检查和匿名SHA-256回读。旧V2领先正式版本时，发布新包会先补齐已公开前置链；旧索引不改签。

`receiver_check` / `receive` 与正式启动器相同，读取 V1 catalog及manifest，无需导入公钥。全部版本先下载并校验，再通过原文件事务应用；中断/错误恢复和用户文件保护保留。V1旧包没有完整基准快照，验证边界是基准版本、包和更新项哈希，不宣称校验全部游戏内容。`verify_package` / `test_update` / `offline_apply` 仍是独立离线V2高级能力，均不做数字签名验证。


## 无签名校验版本（20261126-no-signature）

用户明确要求移除所有更新签名验证：连接、版本读取、历史、正式发布、V2发布、补发、在线接收、离线应用、verify_package/test_update均不比较公钥或验证签名。旧签名字段只作为历史数据保留。界面不再提供公钥/私钥配置。导入魔搭Token文本后即可使用，bootstrap返回engineBuild=20261126-no-signature、signatureVerification=false；窗口标题为Token直发·无签名校验。旧密钥导入导出API仅为兼容保留，不参与任何更新流程。
