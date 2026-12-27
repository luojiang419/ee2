// 背景修复隔离界面验收入口，不参与正式构建。
process.env.EE2X_BACKGROUND_QA='1';
await import('./browser-qa.mjs');
