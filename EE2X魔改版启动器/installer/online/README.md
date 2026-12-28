# EE2X 魔改版在线安装器

基于远航版安装器 1.0.2 的下载、选址及交互流程适配。参考版本为 ee2x-engine-modernization 仓库 feat/user-service 分支的 7d72048c。维护和发布仅使用魔改版仓库。

## Windows x64 构建

在当前目录使用 Rust MSVC、Windows SDK、PowerShell 7、Python 3.12 和项目的 7-Zip 运行文件。首次构建需要下载微软 WebView2 引导程序，脚本校验微软签名。运行 `pwsh -File ./build.ps1` 可重建在线安装器，无需发布凭据。

从 1.0.6 起，每次启动从魔塔读取 `online/latest.json`。安装器用内置公钥验证 Ed25519 签名，并限定同一仓库下的整包文件名。索引不可用时可点击“重新获取”，不会静默回退旧包。每次运行锁定一个版本，重启后重新读取。暂存文件按版本和哈希分开，安装前校验完整 SHA-256。旧版 1.0.5 需手动换到新版一次。离线完整安装包继续读取内置数据。

### 换包步骤

1. 在启动器根目录运行 `npm run build:local`。检查游戏根目录为魔改版，游戏数据库已同步，清除不应分发的个人文件。制作整包时不要启动游戏或修改游戏文件。
2. 回到本目录运行 `python -X utf8 pack.py`。可用 `--launcher` 指定含文件校验.json 的单版启动器构建目录。脚本校验 3 个插件包和启动器文件，将游戏与启动器分开存入 ZIP64，输出到启动器的 output/online。存档、截图、录像、账号配置和日志不参与打包。
3. 安装 `modelscope-hub==0.7.3` 、requests 及 py-minisign。获得发布授权后运行 `python -X utf8 publish.py --upload`。脚本只读本机凭据，目标固定为 wanglili157/ee2x-mod-updates 的 online 子目录。去掉 --upload 可对已有整包重新进行公网验证。ZIP、哈希、远端大小和尾部续传均通过后，保留离线构建所需的 release.rs。带 --upload 时，从游戏首页读取版本，使用本机更新签名密钥签署索引，最后上传 online/latest.json 并匿名回读。仅换整包无需重编在线安装器。请保留仍有下载中的旧包，不同时修改其他渠道。
4. 仅修改安装器程序时才需运行 `pwsh -File ./build.ps1`。在 src-tauri 运行 `cargo test --release --locked`。需要回归公网续传时，把 EE2X_VERIFIED_PACKAGE 指向对应整包，再执行 `cargo test --release --locked resume_from_public_source -- --ignored --nocapture`。isolated_install 会写正式配置及桌面快捷方式，只用于一次性虚拟机。
5. 提交源码和 release.rs。不要提交认证文件、游戏整包、下载暂存、调试数据或 WebView2 引导程序。在线版本文字由索引提供，离线完整包仍需核对 ui/index.html 的内置版本文字。

## 安装

默认位置 D:\GAME\MG，游戏在其下的 Empire Earth II，断点文件在同级 EE2X-Mod-OnlineSetup。选择 D:\GAME 时也会自动补 MG。下载时可以暂停并在同一位置继续。发现原安装时可返回选址或打开已有启动器。覆盖前请退出游戏和托盘启动器，备份自定义改动。

本程序校验完整包后使用内置 7-Zip 解压，保留用户已有配置中的无关字段。独立安装启动器至 %LOCALAPPDATA%\EE2X魔改版启动器，创建桌面快捷方式，不执行旧版卸载器。魔改版和远航版的根目录分别登记，更新状态独立。日志在 %LOCALAPPDATA%\EE2X-Mod-OnlineSetup\install.log。覆盖安装替换同名文件，失败可从原路径重试，不提供整个游戏目录的事务回滚。

## 游戏图形设置

完整包与在线安装器共用 UP1.7.0.15 整包。pack.py 仅在分发副本内设置 DirectXWrapperMode=1、EnableDirectX9Support=1、UseD3D9On12InDirectX9=0。发布和安装时均会检查 DX9 默认设置。不会安装显卡驱动。运行 cargo test --release --locked staged_install -- --ignored 可在独立临时目录验证整包解压、配置及数据库。

### 自动补齐 DX9

在线安装器联网验证索引后优先使用 EXE 同目录下同名完整 ZIP 的暂存副本，否则从魔塔下载。已存在断点时继续下载。两种方式均在校验整包 SHA-256 后解压，保留用户原 ZIP。单独解压 ZIP 不会自动执行安装。

安装器检查 SysWOW64 下的 d3dx9_31.dll、d3dx9_43.dll 和 D3DCompiler_43.dll。缺项时只取整包 DX9SupportForUP15 内的 8 个离线安装文件，逐一核验微软签名，再通过系统授权运行 DXSETUP /silent 并复检。取消授权会停止安装并保留整包供重试。系统自带的 d3d9.dll 缺失时需修复 Windows。不会从第三方 DLL 站下载文件。

## 单文件完整安装包

在已配置 MSVC 的 PowerShell 7 中运行 `pwsh -File ./build-full.ps1`。脚本复用与 release.rs 匹配的 ZIP64，在项目内 .local/validation/mod-online 中生成 7z，并核对全部文件名、大小、CRC 和压缩流。首次构建下载微软签名的 WebView2 x64 离线运行库，可用 -WebView 指定本机文件。通过 full 特性编译，使用 64 位偏移读取内置文件，生成小于 4 GiB 的单文件 EXE。执行成品加 --verify-bundle 可以独立验证两个内置文件的 SHA-256，不会安装。仅单文件版使用内置 7z，在线版继续使用魔塔 ZIP64。

启动器使用 %LOCALAPPDATA%\EE2X魔改版启动器，配置使用 %APPDATA%\com.ee2x.modlauncher。游戏安装至 D:\GAME\MG\Empire Earth II。拒绝远航版目录、下级目录和目录联接。不要在开发机直接覆盖安装，以免将开发版路径改为发行目录。
