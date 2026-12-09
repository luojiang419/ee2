# 远航版工具链说明

本目录是从原 `更新器/` 工程中筛选出的远航版开发必需子集。

## 应优先使用的内容

- Python 工具链源码：
  - `更新器套件/src/ee2x_update_suite/`
- Flutter 发布端源码：
  - `Flutter发布端/flutter_publish_tool/`
- 远航版推送配置模板：
  - `更新器套件/config/publish.yuanhang.example.json`
- 协议说明：
  - `更新器套件/docs/发布协议.md`

## 注意

- `更新器套件/README.md` 是从原工程原样拷贝的历史说明，内部仍有旧的 `3010` 文案。
- 远航版实际使用时：
  - 游戏更新推送地址：`3014`
  - 安装包更新地址：`3015`
- 因此远航版开发时，应以：
  - 项目根目录 `README.md`
  - `publish.yuanhang.example.json`
  - `03-更新后端/` 下的实际源码
  为准。


## UP1.7 LAN免勾选补丁

`lan_no_confirm_patch.py prepare-up17 --source-root <正式8.62.4游戏原件目录> --output-root <新候选目录>`生成游戏8.62.6的三个候选文件，只接受已核验SHA256，修改1.7两个运行变体及新生成源，不覆盖安装目录，也不再次修改旧DX9/UP1.6 CRC表。后续在启动器源码中使用`scripts/publish-up17-lan-game-update.py prepare/stage/activate`完成魔搭独立游戏增量发布，沿用既有历史。
