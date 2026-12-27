# 17 - Segra Accessibility 程序集缺失修复记录

## 问题

已安装启动器启动 Segra 时弹出 .NET 未处理异常：

```text
Could not load file or assembly 'Accessibility, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35'. 系统找不到指定的文件。
```

根因是 `src-tauri/resources/segra/Segra.deps.json` 声明了 `Accessibility.dll`，但实际运行时资源目录和安装包资源中缺少该文件。`Accessibility.dll` 属于 `Microsoft.WindowsDesktop.App.Runtime.win-x64/10.0.9`，不是系统组件，必须随 Segra 自包含运行时一起发布。

## 修改前后

### `src-tauri/resources/segra`

```diff
- Accessibility.dll 不存在
+ Accessibility.dll（20,816 字节，SHA-256: 79C8466D82324E8F599EFBC039E9CBE833B2A21E6246DD4C2290A4FE84445412）
```

文件来源：本机 NuGet 缓存中的
`microsoft.windowsdesktop.app.runtime.win-x64/10.0.9/runtimes/win-x64/lib/net10.0/Accessibility.dll`。

### `scripts/sync-segra-runtime.mjs`

```diff
 const selfContainedRuntimeFiles = [...];
+const requiredWindowsDesktopRuntimeFiles = ["Accessibility.dll"];
 
 const required = [
   "Segra.exe",
   "Segra.dll",
   "Segra.deps.json",
   "Segra.runtimeconfig.json",
+  ...requiredWindowsDesktopRuntimeFiles,
   path.join("wwwroot", "index.html")
 ];
```

### `scripts/validate-segra-runtime.mjs`

```diff
 const selfContainedRuntimeFiles = [...];
+const requiredWindowsDesktopRuntimeFiles = ["Accessibility.dll"];
 
 const required = [
   "Segra.exe",
   "Segra.dll",
   "Segra.deps.json",
   "Segra.runtimeconfig.json",
   "ObsKit.NET.dll",
+  ...requiredWindowsDesktopRuntimeFiles,
   path.join("wwwroot", "index.html")
 ];
```

## 验证

- `npm run validate:segra` 通过，资源文件数 396，大小约 168.54 MB。
- `npm run sync:segra` 在上游目录不存在时正确复用内置运行时，并通过新增文件校验。
- `npm run build:frontend` 通过。
- 直接使用 `Segra.exe --ee2-managed` 启动 5 秒成功，未再出现 Accessibility 程序集加载异常。

## 回滚

删除新增 `src-tauri/resources/segra/Accessibility.dll`，并移除两个脚本中的 `requiredWindowsDesktopRuntimeFiles` 及其展开项即可回滚；不建议回滚，因为会重新生成用户截图中的启动崩溃。
