// 历史调用兼容：所有日常构建统一到主项目。
console.warn('独立模型候选构建已停用，转到统一主项目 build:local。');
await import('./build-local.mjs');
