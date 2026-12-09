# 独立语音房间

采用自托管 LiveKit（Apache-2.0）与官方 `livekit-client` / `livekit-server-sdk`。账号服务只签发和撤销权限；音频通过独立的 WebRTC/SFU，UDP优先，ICE/TCP作为降级。没有引入自制音频编解码器或把音频塞进账号HTTP接口。

## 当前实现（rooms-v2，2026-11-08后端已部署）

- 浏览大厅不连接音频，不采集麦克风。主动创建/加入/接受邀请后才进入指定房间。随机房间UUID与单次成员凭据隔离，同名房间也不混音；账号同时仅在一个房间。游戏阶段、队伍和大厅状态不参与路由。
- 房间默认仅邀请加入，也可选择大厅公开加入或密码进入；容量16人，空房关闭。在线邀请须对方接受；队伍批量邀请只取近期、唯一、confirmed的同队在线账号，排除AI、观战、冲突和多局歧义。队伍未确认时仍可手动邀请在线玩家。房主可移出成员，房主离开时转交，邀请两分钟失效。
- 成员控制在账号后端；媒体继续使用自托管LiveKit SFU，不经账号HTTP转发。仅允许麦克风音轨和收听，禁止摄像头与数据发布。切房先关闭本机收发，撤销旧成员后才授予新成员；旧协议不再签发大厅/队伍自动频道凭据，迟到退出必须匹配成员凭据。
- 保留系统默认音频设备、WebRTC AEC/NS/AGC、单声道48kHz、Opus 24kbps编码预算、DTX及RED。默认按住T，也可实时、仅收听、全部静音；不播放自身麦克风，文本输入不触发T键。原生按键仅读取配置游戏目录中的可信游戏进程，不吞键。
- 每2秒续签，客户端6秒无新授权关闭收发，后台每秒巡检8秒租约。撤销失败不能续签或切房；SDK控制请求2秒超时，巡检不积压重复任务。后台重启不会从游戏状态重建成员；重新选择房间。
- JWT为10秒；当前固定SDK明确说明removeParticipant不等于永久撤销旧JWT，后台会继续清理已失效身份。这是清理机制，不能把它宣传成对恶意JWT重放的瞬时零窗口保证；要提升至服务端即时令牌吊销须单独验证兼容的LiveKit服务端/SDK升级。用户正常操作造成的状态误判已不再触发任何跨房路由。
- 界面沿用现有默认深色及时代主题变量，不引入新的状态色。大厅为不受首页缩放影响的透明顶层页面，房间列表、通话、成员和邀请为半透明磨砂玻璃模块；透出启动器当前真实背景，不复制或替换模型/图片/视频，不使用整页纯色底。返回后继续通话，原模型背景/更换背景/武备库保留。

复现：`node --test ../user-admin/tests/voice.test.cjs`。真实本机媒体：已有LiveKit dev监听127.0.0.1:7880，运行`node qa-rooms-server.cjs`于17884；启动主项目Vite于1421，再执行`python -X utf8 scripts/verify-voice-rooms.py`。测试使用合成音频、独立账号和真实99A模型，不连接生产数据库。结果在主项目`output/语音房间验收/`。

## 密码房间

加入方式为invite/public/password三种。创建password房间须传4至64字符password；服务器仅在内存保存随机盐+scrypt派生哈希，大厅快照不返回这些字段。加入该房间须提交password，邀请不绕过密码；每账号每房间五次错误后在30秒窗口内限制重试。成功进入后正常续签不再传密码；客户端不持久化密码。

错误密码不能踢掉当前房间：服务端先校验后切成员，客户端等待成功结果后关闭旧媒体，再连接新媒体。房间协议仍为rooms-v2，公开/邀请房间兼容；旧前端不会展示密码加入弹窗，需要配套客户端升级。本轮新模块已配套部署到线上；后续修改仍须重新验证和部署，不能只替换客户端。

## 部署约束

2026-11-08房间/密码后端已部署到生产，当前状态见本节与任务125最新记录。新客户端与账号后端必须配套升级，须同时携带`user-admin/voice.cjs`、`user-admin/voice-rooms.cjs`，并在server.js注册中传入`allQuery`。现有LiveKit媒体服务可复用，不能重新占用端口。原`deploy_team_voice.py`及verify/activate脚本是旧版首次上线的固定基线工具，不可直接用于本次房间升级；本轮使用新`deploy_voice_rooms.py`与`room_deployment_remote.py`、`room_deployment_integration.cjs`完成基线保护、隔离验证、源码/一致数据库备份与失败回滚。不要仅把新客户端覆盖正式安装，否则旧后端将拒绝房间请求。

## 最新生产验证（2026-11-08）

仅修改server.js的allQuery注册与voice.cjs/voice-rooms.cjs，重启原账号服务；媒体服务和代理/端口保持。备份`/opt/ee2x/backup/voice-rooms-20261108-131405`。18项服务器单元、18项隔离数据库/SDK集成、10项真实账号公网接口、11项公网合成音检查通过；默认UDP及强制TURN均收发成功，验收房间已清理。三服务active，501用户，数据库quick_check=ok。

当前本机候选已支持新房间/密码协议，旧自动选台客户端需升级到房间版；本轮未发布正式客户端更新包及自动更新索引。公网合成音不代表真实异机声学衰减或弱网容量验收，详见任务125。生产基线与数据库副本不进入Git或交付包。

## 旧版生产部署记录（2026-11-07，非本次实时复核）

服务器 `115.231.35.105`，LiveKit 1.13.11，独立systemd服务。使用新增端口：9444/TCP（TLS信令与HTTPS授权）、7881/TCP（ICE TCP）、7882/UDP（ICE UDP）、3478/UDP（TURN）。7880/TCP只供本机控制和代理，防火墙拒绝外部访问。现有80、443、8443、3001、3002的监听归原服务所有，不改其监听配置，不停止或接管；443即使间歇性释放也禁止使用。账号授权复用原账号进程，未新开进程争抢3001/3002。

客户端原生层固定访问 `https://115.231.35.105:9444/api/voice/session`；内置专用公开根，仅接受正确证书链和IP。WSS通过随机端口 `127.0.0.1:0` 与256位随机路径的本机信令代理连接固定远端，媒体仍由WebRTC直接加密传输。不会忽略证书错误、修改Windows根证书或设置全局浏览器绕过。证书私钥与API secret只在服务器。更换根证书/IP须更新客户端；叶证书可由每日续期任务在原根下续签，无需客户端更新。

服务单元为 `ee2x-voice`、`ee2x-voice-proxy`、`ee2x-voice-ports`、`ee2x-voice-cert-renew.timer`。专用nginx配置位于 `/opt/ee2x/voice/proxy/nginx.conf`，系统nginx/OpenResty原配置不改。证书检查每天03:17（上海时区），剩余不足30天重签一年期叶证书并仅reload专用代理。授权后端通过 `/etc/systemd/system/ee2x-user-admin.service.d/team-voice.conf` 加载 `/etc/ee2x-voice.env`（600）。生产强制 `X-EE2X-Voice-Transport: pinned-v1`；旧客户端返回426并提示更新。

公网实测默认UDP和强制TURN/UDP均收发成功。合成连续音下含RED的RTP负载约51kbps（约6.4KB/s），不含全部线路协议开销；24kbps是Opus编码预算。所选ICE连接往返26–41ms，不等于端到端声学时延。大厅上限64，不将此上限当作已经压测的容量。仅允许443出站的网络仍需未来域名/公共CA及独立空闲TURN/TLS端口方案，不能挪用已有443。

## 部署与回滚

`deploy_team_voice.py` 是本次专用部署入口，生产地址和基线SHA明确。设置 `EE2X_WORKSPACE_ROOT` 指向含本机私有 `DOC/服务器.md` 的工作区。依次使用 `media`、`stage`、`verify`、`activate`；并非对任意服务器的一键安装器。media阶段需预先放置已校验的LiveKit二进制、专用PKI和固定SDK依赖；端口已占用时立即停止，绝不自动结束监听进程。当前生产已经运行，不要重复media阶段。

stage只在下载的实际生产基线上添加授权注册和导出原listLiveSessions，不用本地脱敏整文件覆盖生产。verify使用一致数据库副本、系统分配loopback端口及媒体控制替身，不写正式账号数据、不触碰正式语音房间。activate再次核对生产基线与通过验收的候选摘要，保存源码、drop-in和一致数据库备份，再更新三个源码文件并重启原账号服务；健康检查失败自动回滚源码和drop-in，绝不把旧数据库回灌覆盖新业务数据。

本次生产恢复点 `/opt/ee2x/backup/team-voice-1794027171`，包含 `manifest.json`。手工回退时依清单恢复原server.js和identity-routes.js，移除原本不存在的voice.cjs与专用drop-in，然后daemon-reload并重启原账号服务。数据库备份只作灾难恢复资料，不随源码回退自动还原。独立语音服务的停止/卸载只针对上述专用单元，不能改动其他nginx/OpenResty或账号端口。

当前专用根公开摘要为 `290244e0f0c24e697cd957518556647a5b86f6c91aaa3d34b0971692cf2e9730`。公开DER可提交；私钥、环境文件、数据库副本和生产私有基线不得入库。现有compose与公共域名配置仅作通用参考，不能直接替代这次原生专用信任的固定端点部署。

## 复现验证

后端：`npm test`。主后端已有回归位于 `../user-admin/tests/`。本机全套测试中sqlite-async/sqlite-writer需要项目原有sqlite3二进制依赖；语音模块不会替换SQLite实现。

本机媒体实传：启动LiveKit 1.13.11 `--dev --bind 0.0.0.0 --node-ip <媒体可达地址>`；执行 `node qa-server.cjs`；启动分支启动器Vite于127.0.0.1:1421；在启动器源码目录执行 `python scripts/verify-voice.py`。Windows访问WSL时用WSL网卡地址宣告媒体候选（可由`wsl hostname -I`取得），不能把信令的localhost转发地址误当作UDP媒体地址。合成账号、麦克风和媒体数据只用于本机。生产不要使用devkey/secret，也不要把qa-server暴露到公网。

完整界面：`python scripts/verify-voice-ui.py` 使用最新完整App及已有真实99A模型，IPC/状态为明确的替身，音频仍经过真实SFU。保持背景、武备库、显示/声音/快捷键等界面，不用缺背景的截图代表正式界面。

Windows原生：`cargo check --manifest-path src-tauri/Cargo.toml --locked --offline`；复用 `scripts/test-hotkey-store.ps1 -Filter voice::tests::only_configured -OutputDirectory output/语音原生验收`。额外的ignored测试 `voice::tests::native_webview_microphone_probe` 只在显式设置新输出路径 `EE2X_VOICE_NATIVE_PROBE` 时运行，创建独立WebView2窗口，立即关闭采集并仅写能力信息，不录音，不写正式用户配置。

真实游戏按键测试为 `voice::tests::native_game_input_probe`，需要`EE2X_VOICE_GAME_ROOT`和新的`EE2X_VOICE_GAME_INPUT_REPORT`。原生双端测试宿主为`voice::tests::native_runtime_voice_probe`，需要新的`EE2X_VOICE_NATIVE_RUNTIME`输出路径，并由`scripts/verify-native-voice-loop.py`协调本机对端。该宿主只在cfg(test)存在；`EE2X_VOICE_NATIVE_PHASE_FIXTURE=menu`明确将场景设为测试夹具，不能据此声称真实联网队伍身份已验证。真实场景/按键与权限分组分别有独立证据。

独立EXE通过项目Tauri CLI `build --no-bundle -- --locked --offline` 构建，以嵌入前端并使用正式custom-protocol；bare cargo release不能替代该交付检查。原生实际麦克风/扬声器与后台传输已验证；当前设备未采纳AEC关闭对照约束，因此不提供声学衰减分贝或零回声保证。

已验证与未验证范围统一见 `开发任务/123-游戏队伍语音交流.md`。本次公网合成音实传已通过；真实异机声学、回声衰减和弱网容量验收仍未完成，不将RTT或单机双浏览器测试冒充双机声学结论。

## 开源资料

- LiveKit服务：https://github.com/livekit/livekit
- JS客户端：https://github.com/livekit/client-sdk-js
- 服务端权限：https://docs.livekit.io/frontends/reference/tokens-grants/
- 音频参数：https://docs.livekit.io/transport/media/advanced/
- 比较方案Mumble（BSD-3-Clause）：https://github.com/mumble-voip/mumble

选择LiveKit的原因是直接复用Tauri已有WebView2音频引擎、SFU、ICE、Opus和AEC；Mumble同样成熟，但需要嵌入另一套原生客户端与授权适配；直接WebRTC mesh会让上行随队友数增加，并需自建房间、重连与权限层。

公网复现：先启动Vite于127.0.0.1:1423（strictPort，冲突即退出），显式ignored测试 `voice_signal::tests::expose_native_proxy_for_public_test` 通过新的 `EE2X_VOICE_SIGNAL_PROBE` 文件暴露180秒本机代理。设置 `EE2X_WORKSPACE_ROOT` 与同一probe路径，再执行启动器 `scripts/verify-voice-public.py`。脚本只在隔离QA房间使用300秒合成凭据，测试默认ICE和强制TURN、远端能量、Opus与关闭发送；凭据仅内存，结束删除QA房间，不录音。该脚本不会自动读取正式账号登录资料。

默认启动与面板生命周期验收：`scripts/verify-voice-controls.py` 复用前述显式原生测试代理与Vite1423，在完整App/真实99A背景下验证19项交互及实际公网RTP；账号与场景为隔离桥，所有测试凭据仅内存，合成发言只进入独立QA房间。`scripts/verify-audio-settings.py` 在生产前端产物上继续覆盖72项声音、导入、试听、歌单、保存和布局；游戏原生语音配置位于声音页折叠区，实际队伍语音开关与模式不依赖游戏配置保存。
