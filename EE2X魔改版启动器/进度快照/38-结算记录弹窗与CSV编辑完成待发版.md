# 38 - 结算记录弹窗与 CSV 编辑完成待发版

记录时间：2026-06-20

## 已完成内容

1. 已在前端接入结算记录 CRUD bridge：
- `listSettlementVisionRecords`
- `getSettlementVisionRecord`
- `saveSettlementVisionRecord`
- `deleteSettlementVisionRecord`

2. 已完成浏览器预览 mock：
- 浏览器预览模式内置 2 条结算记录
- 支持列表、详情、保存、删除的本地 mock 流程

3. 已完成设置页“游戏结算”改造：
- `打开数据目录` 已改为 `查看结算记录`
- 新增 `编辑当前记录` 入口
- 截图识别完成后会自动保存为结算记录，而不是只归档 CSV

4. 已完成启动器内结算记录弹窗：
- 左侧历史记录列表
- 右侧截图预览与识别摘要
- `表格编辑 / CSV 原文` 双标签
- 支持保存修改、恢复默认 CSV、重新提交、删除记录

5. 已完成 CSV 编辑器：
- 支持固定结算格式 CSV 解析
- 表格编辑会重建 raw CSV
- raw CSV 合法时会同步回表格
- raw CSV 非法时会显示错误并禁用保存/重提

6. 已完成提交流程联动：
- 主卡片快速提交仍保留
- 历史记录重提会先保存当前草稿 CSV，再提交服务器
- 提交结果会回写到本地 manifest 的 `lastSubmit`

7. 已完成默认 Key 前端回填：
- 默认 Key 已写入前端默认配置
- 保存设置时若 Key 为空会自动恢复默认 Key
- 截图识别执行时若当前输入为空，也会回退默认 Key

8. 已完成阶段验证：
- `npm run build`：通过
- `cargo check`：通过

## 当前修改到哪个模块

- 前端主界面：
  - `src/App.tsx`
- 前端 bridge：
  - `src/lib/tauri.ts`
- 前端类型：
  - `src/lib/types.ts`
- 前端样式：
  - `src/styles.css`
- Tauri 后端：
  - `src-tauri/src/lib.rs`

## 待办清单（未完成）

- 执行 `npm run build:release`
- 确认版本号自动递增与产物输出目录
- 写最终发布快照

## 下一步要做什么

- 进入自动发版流程，递增到下一个版本并输出到 `dist`

## 验证结果

- `npm run build`：通过
- `cargo check`：通过
