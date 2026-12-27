# 073 - 修复Segra Accessibility程序集缺失

生成时间：2026-08-22 16:16:11

## 已完成内容

补入 net10.0.9 的 Accessibility.dll，并让同步/校验脚本将其作为 WindowsDesktop 运行时必需文件；validate、sync、前端构建及 Segra 直接启动诊断通过。

## 当前模块

Segra运行时打包校验

## 当前 Git 状态

```text
M scripts/sync-segra-runtime.mjs
 M scripts/validate-segra-runtime.mjs
?? src-tauri/resources/segra/Accessibility.dll
```

## 代码前后对比 / Diff

```diff
diff --git a/scripts/sync-segra-runtime.mjs b/scripts/sync-segra-runtime.mjs
index c8c3733..1121fb3 100644
--- a/scripts/sync-segra-runtime.mjs
+++ b/scripts/sync-segra-runtime.mjs
@@ -11,6 +11,12 @@ const selfContainedRuntimeFiles = [
   "coreclr.dll",
   "System.Private.CoreLib.dll"
 ];
+// Segra 使用 Windows 桌面程序集；该文件未包含时，启动时会在加载
+// System.Windows.Forms 依赖阶段抛出“Could not load file or assembly
+// 'Accessibility, Version=4.0.0.0'”的未处理异常。
+const requiredWindowsDesktopRuntimeFiles = [
+  "Accessibility.dll"
+];
 
 function parseArgs() {
   const args = process.argv.slice(2);
@@ -107,6 +113,7 @@ function assertRuntimeSource(sourceDir) {
     "Segra.dll",
     "Segra.deps.json",
     "Segra.runtimeconfig.json",
+    ...requiredWindowsDesktopRuntimeFiles,
     path.join("wwwroot", "index.html")
   ];
   const missing = required.filter((relative) => !fs.existsSync(path.join(sourceDir, relative)));
diff --git a/scripts/validate-segra-runtime.mjs b/scripts/validate-segra-runtime.mjs
index 4d25ce4..c7002d6 100644
--- a/scripts/validate-segra-runtime.mjs
+++ b/scripts/validate-segra-runtime.mjs
@@ -9,6 +9,11 @@ const selfContainedRuntimeFiles = [
   "coreclr.dll",
   "System.Private.CoreLib.dll"
 ];
+// WindowsDesktop.App 运行时程序集必须随自包含 Segra 一起打包。
+// 缺少 Accessibility.dll 会导致启动器安装后直接弹出 .NET 未处理异常。
+const requiredWindowsDesktopRuntimeFiles = [
+  "Accessibility.dll"
+];
 
 function parseArgs() {
   const args = process.argv.slice(2);
@@ -96,6 +101,7 @@ function main() {
     "Segra.deps.json",
     "Segra.runtimeconfig.json",
     "ObsKit.NET.dll",
+    ...requiredWindowsDesktopRuntimeFiles,
     path.join("wwwroot", "index.html")
   ];
   if (requireComplianceFiles) {
```

## 验证结果

未填写

## 待办清单

递增版本并构建正式安装包，确认安装包资源包含 Accessibility.dll。

## 下一步

运行 npm run bump:version，然后执行 release 构建与制品校验。

## 避坑记录

无
