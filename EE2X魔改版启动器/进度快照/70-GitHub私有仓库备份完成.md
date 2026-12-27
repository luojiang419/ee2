# 进度快照 70 - GitHub 私有仓库备份完成

## 已完成内容

- 确认当前工程原先不是 Git 仓库。
- 确认 GitHub CLI 已登录账号 `luojiang419`。
- 确认账号下没有现成的 EE2X 启动器仓库，避免重复创建。
- 将不适合进入源码仓库的发布产物目录加入 `.gitignore`。
- 初始化本地 `main` 分支并创建根提交。
- 创建私有仓库 `luojiang419/EE2X-mod-launcher`。
- 将源码、运行资源、文档、进度快照和小型备份记录推送到远端。
- 本地 `main` 已设置为跟踪 `origin/main`。

## 当前修改到哪个模块

当前完成模块：

- GitHub 源码安全备份模块。

涉及文件：

- `.gitignore`
- `.git/` 本地版本库元数据
- `进度快照/70-GitHub私有仓库备份完成.md`

## 具体修改的代码前后对比

```diff
 node_modules/
 dist/
 src-tauri/target/
+output/
+staging/
 *.log
```

原因：

- `output/` 约 4.14 GiB，主要是历史安装包和更新 ZIP，不属于源码。
- `staging/` 约 3.19 GiB，含单个 2 GiB 的 `game_data.7z.001`，超过 GitHub 单文件限制。
- `node_modules/`、`dist/`、`src-tauri/target/` 继续保持原有忽略规则。

## 验证命令和结果

本地根提交：

```text
b62662f feat: 精简在线玩家布局并记录输入法冲突分析
```

初次提交统计：

- 518 个文件。
- 暂存源文件总量约 174.44 MiB。
- 最大单文件约 23.73 MiB，未超过 GitHub 100 MiB 限制。

远端结果：

```text
仓库：https://github.com/luojiang419/EE2X-mod-launcher
可见性：private
分支：main
跟踪：origin/main
推送：成功
```

## 待办清单（未完成）

- 本轮没有必须完成的 GitHub 备份待办。
- 源码中存在现有硬编码默认 API key 和发布默认密码；仓库已设为私有，但后续仍建议将凭据改为部署时注入并进行轮换。
- `output/` 和 `staging/` 不在 GitHub 源码备份范围内，需要继续由现有发布服务器或其他制品存储承担备份。

## 下一步要做什么

- 后续每个模块完成后在本地创建提交并推送 `main`，或按发布策略建立功能分支。
- 若继续开发输入法保护功能，先确认快捷键拦截与游戏内中文聊天策略，再从第 69 号快照中的设计方向开始。

## 已知避坑与恢复说明

- 不要移除 `output/` 或 `staging/` 的忽略规则后直接执行 `git add --all`，否则会因超大文件导致推送失败并显著膨胀仓库历史。
- 若以后确实要备份大型安装包和游戏分卷，应使用 GitHub Releases、对象存储或支持大文件的制品仓库，不应提交到普通 Git 历史。
