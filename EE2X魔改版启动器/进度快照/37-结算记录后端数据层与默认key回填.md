# 37 - 结算记录后端数据层与默认 Key 回填

记录时间：2026-06-20

## 已完成内容

1. 已读取上一轮最新快照：
- `进度快照/36-录像默认保存路径改为D盘并编译1.0.58.md`

2. 已完成本阶段源码备份：
- 本地备份目录：`backup/1-结算记录内置管理改造前备份`

3. 已完成结算记录后端数据层首轮改造：
- 本地结算数据目录新增 `records` 子目录支持
- 新增结算记录 manifest 结构、历史列表结构、详情结构、保存载荷结构
- 新增 Tauri 命令：
  - `list_settlement_vision_records`
  - `get_settlement_vision_record`
  - `save_settlement_vision_record`
  - `delete_settlement_vision_record`

4. 已完成旧结算数据兼容扫描：
- 现有 manifest 记录可直接读取
- 旧 `csv` 裸文件可兜底扫描为 legacy 记录
- legacy 记录会按“同日期目录 + 最近截图修改时间”尝试匹配截图

5. 已完成视觉模型默认 Key 后端回填：
- 默认 Key 常量已集成到后端默认配置
- 旧配置 `settlementVisionApiKey` 为空时会自动回填默认 Key
- `load_config()` 检测到归一化变化时会自动写回配置文件

6. 已完成阶段验证：
- `cargo check`：通过

## 当前修改到哪个模块

- Tauri 后端主逻辑：
  - `src-tauri/src/lib.rs`

## 待办清单（未完成）

- 前端类型与 bridge：新增结算记录列表/详情/保存/删除封装与 mock 数据
- 设置页结算模块：把“打开数据目录”替换为“查看结算记录”
- 启动器内结算记录弹窗：历史列表、截图预览、CSV 表格编辑、CSV 原文编辑
- 识别流程接入新记录保存命令，并把提交结果回写 manifest
- 清理旧的打开目录前端入口与后端死代码
- 完整构建、版本递增发布、最终快照

## 下一步要做什么

- 从 `src/lib/types.ts` 与 `src/lib/tauri.ts` 开始，接上结算记录 CRUD bridge 和浏览器预览 mock

## 验证结果

- `cargo check`：通过
