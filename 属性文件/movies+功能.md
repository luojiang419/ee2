# movies — 基础版过场动画

## 基本信息
- **路径**: `Empire Earth II\movies\`
- **类型**: 预渲染过场动画
- **修改优先级**: 🟢 低（纯视觉，不影响平衡）
- **文件数量**: 35个 .bik 文件
- **修改方式**: 替换 .bik 文件（Bink Video格式）

## 文件分类

### 开场/Logo动画
| 文件名 | 大小 | 说明 |
|:-------|:-----|:-----|
| `SierraLogo.bik` | - | 雪乐山Logo |
| `VUGlogo.bik` | - | Vivendi Universal Logo |
| `Nvidia.bik` | - | Nvidia显卡推广 |
| `Intel.bik` | - | Intel处理器推广 |
| `fe_loop.bik` | 30 MB | 主菜单循环动画 |
| `md_intro.bik` | 约 71 MB | 文明版航母与空战开场 |

### 制作人员
| 文件名 | 大小 |
|:-------|:-----|
| `EE2_credits.bik` | 67 MB |
| `EE2_E3_VUG.bik` | 2 KB |

### 静态帧
| 文件名 | 说明 |
|:-------|:-----|
| `still_frame.bik` | 静态占位帧 |

### 美国战役过场 (8关)
`us_1_intro.bik` ~ `us_8_intro.bik` + `us_8_outro.bik`

### 德国战役过场 (8关)
`ger_1_intro.bik` ~ `ger_8_intro.bik`

### 韩国战役过场 (8关)
`kor_1_intro.bik` ~ `kor_8_intro.bik`

### 转折点过场
| 文件名 | 大小 | 说明 |
|:-------|:-----|:-----|
| `tp_normandy.bik` | 29 MB | 诺曼底 |
| `tp_three_kingdoms.bik` | 22 MB | 三国 |

## 修改用途
- 替换过场动画
- 自定义主菜单背景
- 需要注意的是 Bink Video (.bik) 格式需要专用编码工具

## 关联文件
- 资料片过场: `movies_ee2x\`
- 游戏音乐: `music\`

## 文明版 3.0 航母开场

42 秒，前 37.5 秒为实拍剪辑，最后 4.5 秒显示版本片名。音乐采用原创《甲板警报》，不使用来源视频音轨。片源均为 DVIDS 标注 PUBLIC DOMAIN 的 1920×1080 版本，按[素材使用说明](https://www.dvidshub.net/about/copyright)保留出处。本作独立剪辑，未获美国国防部或相关人员背书。演习与实际行动画面混剪，不表示同一次行动。

- [环太平洋 2024 舰队编队演习 · DOD_110460031](https://www.dvidshub.net/video/931426/multinational-ships-sail-formation-during-rimpac-2024-wide-4k)
- [卡尔·文森号飞行甲板作业 · DOD_112220695](https://www.dvidshub.net/video/1033427/flight-operations-onboard-uss-carl-vinson)
- [格雷夫利号、卡尼号与艾森豪威尔号发射行动 · DOD_110110477](https://www.dvidshub.net/video/912076/video-launches-uss-gravely-uss-carney-and-uss-dwight-d-eisenhower-supporting-strikes-iranian-backed-houthi-targets)
- [中央司令部行动中的航母起飞 · DOD_110868112](https://www.dvidshub.net/video/955566/centcom-forces-launch-large-scale-operation-against-iran-backed-houthis-yemen)
- [艾森豪威尔号红海夜间起飞 · DOD_110141909](https://www.dvidshub.net/video/913689/ike-conducts-flight-operations-red-sea)
- [环太平洋 2022 退役靶舰实弹演习 · DOD_109138144](https://www.dvidshub.net/video/852549/rimpac-2022-sinkex-direct-hits)
- [美军 Combat Archer U.K. 第一周双机机动 · DOD_110919234](https://www.dvidshub.net/video/958411/combat-archer-uk-b-roll-footage-week-1)
- [Combat Archer U.K. 第二周座舱视角与实弹发射 · DOD_110934864](https://www.dvidshub.net/video/959336/combat-archer-uk-b-roll-footage-week-2)
- [MAG-12 演习飞行员和编队镜头 · DOD_109244086](https://www.dvidshub.net/video/858977/mag-12-aim-9x-missile-shoot-exercise-b-roll)
- [BRIGHT STAR 25 模拟空中交战 · DOD_111269832](https://www.dvidshub.net/video/975726/bright-star-25-usaf-cockpit-simulated-air-air-encounter)

空战段约在第 15～28 秒，座舱和发射来自训练及实弹演习。

使用原版签名 RAD Video Tools 2026.12 编码为 1280×720、24 fps、Bink 1、立体声。游戏开场由 myconfig_EE2X.cfg 的 s_skipIntro 和 UnofficialVersionConfig.txt 的 SkipGameIntroVideos 控制，两者均设为 0。movies_ee2x/SierraLogo_EE2X.bik 与 movies/EE2_E3_VUG.bik 改为 0.5 秒黑场，避免旧片头和宣传片重复播放。主菜单循环、战役影片和主菜单音乐不变。还原时将备份 272、273 的对应视频解压至游戏目录，并按需恢复两个开关，避免覆盖后来调整的其他设置。
