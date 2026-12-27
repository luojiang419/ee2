# 游戏内大厅本机接口 v1

同一个启动器负责认证、网络、采集。游戏只接收账号概要，不接收用户 token。

管道名称为 `\\.\pipe\EE2X.Yuanhang.NativeLobby.v1.<SID>`，SID 使用调用者当前 TokenUser 的标准 `S-1-...` 字符串。管道只允许同 SID，拒绝远程连接；启动器核对真实客户端 PID、创建时间、游戏目录和受支持载荷 SHA-256。`launchNonce` 是随机附着请求标识，不是认证密钥。

每条请求建立一次连接，发送 UTF-8 JSON 加 LF，读取一行响应后关闭。请求上限16KiB，响应上限1MiB；读取5秒、业务处理60秒、写入5秒，最多8个并行连接。业务超时后查询 GetState 判断实际结果，不盲目重复注册。

```json
{"apiVersion":1,"requestId":"game-1","operation":"AttachGame","payload":{"gamePid":1234,"launchNonce":"至少16字符的随机字母数字或横线"}}
```

首次必须由实际游戏进程发送 AttachGame。后续仍核对客户端 PID 及创建时间，PID复用和非受信任路径无法继承权限。当前只支持已核对的远航 EE2X.exe 载荷 `bd8b09b37bf9d0ffd92dc1948aaf19c057ce28e338212444b141602f6ff00e1d`；新增构建必须经核验再维护白名单。

| operation | payload | 结果 |
| --- | --- | --- |
| AttachGame | gamePid、launchNonce | attached、gamePid、launchNonce；调度原有自动认证 |
| GetState | 可选 includeLobby:boolean，默认false | authenticated、user概要或null、network、lobby或null、revision、launcherVersion |
| Login | username、password，可选 rememberPassword、autoLogin，默认false | 委托原有 auth_login，返回当前状态 |
| Register | username、password，可选 rememberPassword | 委托原有 auth_register，返回当前状态；记住密码保存至系统凭据，默认不自动登录 |
| EnsureNetwork | 空对象 | 原有 ensure_network 的 network结果；并发串行、已联网直接复用 |
| DetachGame | 空对象 | detached；不退出账号、不停止网络 |

成功响应：

```json
{"apiVersion":1,"requestId":"game-1","success":true,"data":{"attached":true,"gamePid":1234,"launchNonce":"..."}}
```

失败响应含 `success:false,error:{code,message}`。不记录请求体或密码。游戏应清空提交后的密码输入；不缓存密码等待启动器安装。

GetState 的 network 由原有 NetworkSnapshot 序列化，包含 `connected,status,mode,virtualIp,adapterName`。`includeLobby:true` 时 lobby 直接复用 `lobby::fetch_lobby_rooms`，包含 `rooms,liveSessions,connected,localFresh,sampledAt,phase`，另外复用 `fetch_online_players` 返回 `players` 数组与 `playersAvailable`。房间/玩家请求失败不会使整个账号状态读取失败；玩家列表失败时 `playersAvailable:false`，不可把空数组误报为服务器确实无人。不可将无数据当作已入房或联网成功。游戏必须显式请求 EnsureNetwork，登录本身不等于已联网。

启动器完成登录/注册/显式退出后向前端广播 `auth-session-updated`（仅 revision 和账号概要），前端重读原有 bootstrap/profile。游戏通过 GetState 读取同一业务状态。当前轮询协议没有实现独立 Subscribe 推送连接。

隔离演示只在 `EE2X_YH_LAUNCHER_APPDATA_DIR_OVERRIDE` 已设置时接受 `EE2X_YH_NATIVE_GAME_ROOT` 覆盖受信任根目录，构建哈希检查不变。正式启动使用原配置 game_dir。

此接口不承担可信自动安装、原SDK房间协议转换、聊天、积分结算或生产部署的完整验收。

定向验证命令（启动器项目目录）：`powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-native-lobby-bridge.ps1`。脚本先编译测试，再复制测试宿主到 target 临时目录，并嵌入标准 Common-Controls v6 清单后运行；原项目直接运行 Rust 测试宿主会因缺少清单导致 TaskDialogIndirect 加载失败（0xc0000139），不能当成桥接业务断言失败。测试不注册或登录生产账号。

## 真实排行榜、战报与房间字段

`GetState.payload.includeLobby=true` 同时读取以下独立数据源。只有 GET；不转发生产账号 token。服务 origin 沿用原启动器配置，未增加第二份账号或战报业务实现。

| 返回数据 | 既有来源 | 缓存与限制 |
| --- | --- | --- |
| `rankings` | `battle_report_base_url(config.matchmakingUrl)` 下的 `/api/admin/users`；段位中文名读取 `/api/tiers` | 成功30秒；全量账号来源按战力降序，返回前100并保留全量 `rankingsTotal` |
| `battleReports` | 直接复用 `fetch_battle_reports`：同 origin `/api/admin/history`、`/api/admin/reports`，以及 `userServerUrl` 下 `/api/live-match/sessions` | 成功10秒；matches/tierChanges/reports 按可解析的真实日期新到旧各保留50条，liveSessions最多50条 |
| `players` | 原 `fetch_online_players` 的 `/api/user/online/list` | 成功5秒；仅在线玩家，不能当作全量排行榜 |
| `lobby` | 原 `lobby::fetch_lobby_rooms` 的远端快照及本机采集 | 成功3秒；没有远端连接及新鲜本机快照时 `lobbyAvailable:false` |

排行榜每条仅包含 `position,userId,username,avatar,rankTier,rankTierName,rankPoints,combatPower,wins,losses`。`rankTier` 保留原ID；`rankTierName` 仅使用 `/api/tiers` 的真实名称映射，缺少映射时为null，不将字母当作中文段位名。全量接口中的IP、token、密码和管理备注不进入游戏响应。`rankingsScope="all_users"`、`rankingsSortBy="combatPower"`、`rankingsLimit=100` 明确来源及排序，与网页按段位分栏的呈现方式区分。`rankingsTiersAvailable` 单独标记段位表是否取得。

`battleReports` 保留 `matches,tierChanges,reports,liveSessions` 原有字段，并增加：

```json
{"totals":{"matches":null,"tierChanges":null,"reports":null,"liveSessions":null},"limitPerSection":50,"sortOrder":"newest_first_known_dates","unknownDateCounts":{"matches":0,"tierChanges":0,"reports":0}}
```

以上为结构示例；totals 在真实成功读取时填入裁剪前条数。没有可解析日期的记录排在已知日期之后并保留原相对顺序，不制造日期或消息。原聚合函数会容错吞掉播报/live子源错误，因此 `battleReportsAvailable` 只表示原聚合读取成功，`battleReportsAnnouncementsAvailable:null` 表示独立播报子源健康未知。空 `reports` 不能宣称上游肯定没有播报；可以展示真实 matches/tierChanges，不生成虚构服务器消息。

`rankings/battleReports/players/lobby` 分别具有对应的 `Available/Message/Stale/UpdatedAt` 状态字段。刷新失败可保留上一份数据，但 `Available:false,Stale:true` 且更新时间不变；首次失败无旧数据。失败退避最长5秒，按来源和必要的账号代次分隔缓存；并发请求共用刷新锁，2秒轮询不会造成同源重复刷新。`includeLobby:false` 不触发这些读取。

房间保留真实 `id/name/details/members/role/updatedAt/stale`，补齐 `gameType,mapType,mapWidth,mapHeight,epochStart,epochEnd` 及 `memberCount,humanCount,computerCount,observerCount,playerCount`。只有详细且成员分类完整的快照才能给出战斗玩家数量；仅发现房间名不能推算人数或容量。纪元必须为1到15的有序成对范围，地图尺寸必须同时有效。当前源未采集容量、密码和游戏网络延迟，因此 `maxPlayers/passwordProtected/pingMs` 为null；界面显示“—”，不把HTTP读取耗时当作游戏ping。

隔离fixture使用 `matchmakingUrl=http://127.0.0.1:19086/matchmaking` 与本机 `userServerUrl`，代理上述公开GET即可；无需把认证token发往生产。
