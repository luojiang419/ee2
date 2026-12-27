# 03 - 发布脚本命名与 Accessibility 运行时资源校验

## 现象

执行 `npm run build-release` 会得到 npm 的 `Missing script: "build-release"` 提示。

## 原因与正确命令

`package.json` 中的脚本名是 `build:release`，冒号是脚本名称的一部分。正确命令为：

```powershell
npm run build:release
```

第一次错误命令没有修改文件，也没有启动构建。

## 运行时资源注意事项

Segra 的 `Segra.deps.json` 可能声明 `Accessibility, Version=4.0.0.0`，该程序集属于 `Microsoft.WindowsDesktop.App.Runtime.win-x64`，不会因为 Windows 已安装 .NET 就自动出现在应用资源目录。发布前必须确认：

```powershell
Test-Path .\src-tauri\resources\segra\Accessibility.dll
npm run validate:segra
```

现在同步脚本和校验脚本都将 `Accessibility.dll` 视为必需文件；缺失时会在构建前失败，而不会把缺陷带进安装包。
