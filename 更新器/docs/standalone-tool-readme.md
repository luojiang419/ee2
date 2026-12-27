# EE2X Standalone Update Pack Tool

This installer is intended for distribution to other game developers.

- It includes `ee2x_publish_tool.exe`
- It includes `ee2x-bridge.exe`
- It includes the Flutter runtime files
- It includes `config/publish.example.json`
- It includes preset backends for `mod (3010)` and `yuanhang (3014)`

On first launch, the tool initializes a writable workspace under:

- `%LOCALAPPDATA%\EE2XUpdatePackTool\`

Generated bundles are stored under:

- `%LOCALAPPDATA%\EE2XUpdatePackTool\data\zip\`

Do not distribute only `ee2x_publish_tool.exe`. Distribute the installer or the whole `ee2x-flutter-publisher/` folder.
