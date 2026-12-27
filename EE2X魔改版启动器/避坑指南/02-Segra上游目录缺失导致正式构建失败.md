# Segra 上游目录缺失导致正式构建失败

## 问题现象

执行 `npm run build:release` 时，在版本递增前失败：

```text
Error: ENOENT: no such file or directory, scandir
'G:\data\app\Segra-gamerecode\dist'
```

## 原因

`scripts/sync-segra-runtime.mjs` 默认依赖固定的 Segra 上游发布目录。该目录所在的 `G:\data` 已不存在，但启动器工程内的 `src-tauri/resources/segra` 仍是完整、自包含且可验证的运行时。

## 修复

同步脚本现在区分两种情况：

1. 显式传入 `--source` 或 `EE2X_SEGRA_DIST`：继续严格使用并验证指定目录，错误路径会正常失败。
2. 没有显式源且默认上游目录不存在：对工程内置运行时执行完整结构和自包含校验，通过后直接复用，不删除或自我复制。

## 验证

```powershell
npm run sync:segra
npm run validate:segra
npm run build:release
```

结果：

- 同步阶段正确提示复用内置运行时。
- 395 个文件、168.52 MB 校验通过。
- `2.0.4` Release 和 NSIS 构建成功。

## 后续注意

- 若需要打入新的 Segra 版本，应显式设置 `EE2X_SEGRA_DIST` 指向新的自包含发布目录。
- 不要把 `EE2X_SEGRA_DIST` 指向 `src-tauri/resources/segra` 自身，旧同步流程会先删除目标目录。
- 内置运行时复用只适用于上游目录缺失且当前内置资源校验通过的情况。

