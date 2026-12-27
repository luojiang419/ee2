param(
    [Parameter(Mandatory = $true)][string]$ProfileRoot,
    [Parameter(Mandatory = $true)][string]$InstallRoot
)
$ErrorActionPreference = 'Stop'
$profileDirectories = @(
    [IO.Path]::Combine($ProfileRoot, 'com.ee2x.modlauncher'),
    [IO.Path]::Combine($ProfileRoot, 'com.ee2x.modlauncher.modelpreview'),
    [IO.Path]::Combine($ProfileRoot, 'com.ee2x.modlauncher.modelcandidate.modelpreview'),
    [IO.Path]::Combine($InstallRoot, 'isolated-profile')
)
$roots = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
foreach ($directory in $profileDirectories) {
    $state = [IO.Path]::Combine($directory, 'graphics-setup-v1.json')
    if ([IO.File]::Exists($state)) {
        foreach ($root in (ConvertFrom-Json ([IO.File]::ReadAllText($state)))) {
            [void]$roots.Add([string]$root)
        }
    }
}
foreach ($root in $roots) {
    $path = [IO.Path]::Combine($root, 'UnofficialVersionConfig.txt')
    if (-not [IO.File]::Exists($path)) { continue }
    $bytes = [IO.File]::ReadAllBytes($path)
    # 以字节一一对应的编码改写ASCII配置值，保留BOM、ANSI和非目标内容。
    $encoding = [Text.Encoding]::GetEncoding(28591)
    $text = $encoding.GetString($bytes)
    $pattern = '(?im)(\A\xEF\xBB\xBF|^)([ \t]*DirectXWrapperMode[ \t]*=[ \t]*)2(?=[ \t]*\r?$)'
    $updated = [regex]::Replace($text, $pattern, '${1}${2}1')
    if ($updated -eq $text) { continue }
    $backup = $path + '.before-launcher-2.1.21.bak'
    if (-not [IO.File]::Exists($backup)) { [IO.File]::Copy($path, $backup) }
    $temporary = $path + '.repair-launcher-2.1.21.tmp'
    [IO.File]::WriteAllBytes($temporary, $encoding.GetBytes($updated))
    [IO.File]::Replace($temporary, $path, [NullString]::Value)
}
