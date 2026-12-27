param(
    [string]$GameRoot,
    [switch]$IncludeCompatibleProcesses
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Get-PeIdentity([string]$Path) {
    $stream = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    $reader = [System.IO.BinaryReader]::new($stream)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        if ($reader.ReadUInt16() -ne 0x5A4D) { throw "Not a PE file: $Path" }
        $stream.Position = 0x3C
        $peOffset = $reader.ReadUInt32()
        if ($peOffset -lt 0x40 -or $peOffset -gt $stream.Length - 256) { throw 'Invalid PE header offset' }
        $stream.Position = $peOffset
        if ($reader.ReadUInt32() -ne 0x4550) { throw 'Invalid PE signature' }
        $machine = $reader.ReadUInt16()
        $sectionCount = $reader.ReadUInt16()
        if ($sectionCount -lt 1 -or $sectionCount -gt 32) { throw 'Invalid PE section count' }
        $stream.Position = $peOffset + 20
        $optionalSize = $reader.ReadUInt16()
        $stream.Position = $peOffset + 24
        if ($reader.ReadUInt16() -ne 0x10B) { throw 'Expected 32-bit PE executable' }
        $stream.Position = $peOffset + 24 + 28
        $imageBase = $reader.ReadUInt32()
        $stream.Position = $peOffset + 24 + $optionalSize
        $anchors = $false
        $sections = @(for ($index = 0; $index -lt $sectionCount; $index++) {
            if ($stream.Position + 40 -gt $stream.Length) { throw 'Truncated PE section table' }
            $name = [System.Text.Encoding]::ASCII.GetString($reader.ReadBytes(8)).TrimEnd([char]0)
            $virtualSize = $reader.ReadUInt32()
            $virtualAddress = $reader.ReadUInt32()
            $rawSize = $reader.ReadUInt32()
            $rawOffset = $reader.ReadUInt32()
            $stream.Position += 16
            if ($rawSize -gt 67108864 -or [long]$rawOffset + $rawSize -gt $stream.Length) {
                throw "Invalid PE section bounds: $name"
            }
            if ($name -eq '.rdata' -and $virtualAddress -eq 0x7D0000) {
                $nextHeader = $stream.Position
                $stream.Position = $rawOffset
                $bytes = $reader.ReadBytes([int]$rawSize)
                $stream.Position = $nextHeader
                # Screen vtables read by the probes. Each must still start with a code address.
                $anchors = $true
                foreach ($address in @(0xBD6524, 0xBD7268, 0xBD5928, 0xBD59D4, 0xBD575C, 0xBE4724, 0xBE46F0)) {
                    $offset = $address - 0xBD0000
                    if ($offset + 4 -gt $bytes.Length) { $anchors = $false; break }
                    $method = [BitConverter]::ToUInt32($bytes, $offset)
                    if ($method -lt 0x401000 -or $method -ge 0xBD0000) { $anchors = $false; break }
                }
            }
            [ordered]@{
                name = $name
                virtualAddress = ('0x{0:X}' -f $virtualAddress)
                virtualSize = $virtualSize
                rawSize = $rawSize
            }
        })
        $stream.Position = 0
        $fileHash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '')
        [ordered]@{
            path = $Path
            fileVersion = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($Path).FileVersion
            bytes = $stream.Length
            sha256 = $fileHash
            machine = ('0x{0:X}' -f $machine)
            imageBase = ('0x{0:X}' -f $imageBase)
            screenVtables = $anchors
            sections = $sections
        }
    } finally {
        $sha.Dispose()
        $reader.Dispose()
    }
}

# Game updates routinely change code bytes, resources and generated sections, so no file or
# section hash is required here. Only the addresses the probes use must stay in place; every
# probe also checks the live object vtables and pointers before it reports anything.
function Test-ValidatedGameLayout($Identity) {
    if ($Identity.machine -ne '0x14C' -or $Identity.imageBase -ne '0x400000' -or -not $Identity.screenVtables) { return $false }
    $sections = @($Identity.sections)
    # name, virtual address, last RVA used by the probes in that section
    $required = @(@('.text', 0x1000, 0x3FE310), @('.rdata', 0x7D0000, 0x7FA64C), @('.data', 0x891000, 0x9D4BCC))
    if ($sections.Count -lt $required.Count) { return $false }
    for ($i = 0; $i -lt $required.Count; $i++) {
        $address = [Convert]::ToUInt32($sections[$i].virtualAddress, 16)
        if ($sections[$i].name -ne $required[$i][0] -or $address -ne $required[$i][1] -or
            [long]$address + $sections[$i].virtualSize -lt $required[$i][2] + 4) { return $false }
    }
    return $true
}

$paths = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$processes = @(Get-CimInstance Win32_Process -Filter "Name = 'EE2X.exe'" | ForEach-Object {
    [ordered]@{ processId = [int]$_.ProcessId; executablePath = $_.ExecutablePath }
})
$scopedProcesses = $processes
if ($GameRoot) {
    # 单机可并行运行多个安装目录；命令行未指定目录仍保留全部进程。
    $rootPrefix = ([IO.Path]::GetFullPath($GameRoot) -replace '^\\\\\?\\','').TrimEnd('\') + '\'
    $scopedProcesses = @($processes | Where-Object {
        $_.executablePath -and (([IO.Path]::GetFullPath($_.executablePath) -replace '^\\\\\?\\','').StartsWith(
            $rootPrefix, [StringComparison]::OrdinalIgnoreCase))
    })
}
foreach ($item in $scopedProcesses) {
    if ($item.executablePath) { [void]$paths.Add($item.executablePath) }
}
# Installed copies only matter while the game is not running.
if ($GameRoot -and (-not $IncludeCompatibleProcesses -or $scopedProcesses.Count -eq 0)) {
    foreach ($expectedPath in @(
        (Join-Path $GameRoot 'Unofficial Patch Files\EnabledUP15UnitsDX9\EE2X.exe'),
        (Join-Path $GameRoot 'Unofficial Patch Files\DisabledUP15UnitsDX9\EE2X.exe'),
        (Join-Path $GameRoot 'Unofficial Patch Files\EnabledUP15Units\EE2X.exe'),
        (Join-Path $GameRoot 'Unofficial Patch Files\DisabledUP15Units\EE2X.exe')
    )) {
        if (Test-Path -LiteralPath $expectedPath) { [void]$paths.Add($expectedPath) }
    }
}
# One unreadable candidate must not hide the running game.
$executables = @($paths | ForEach-Object { try { Get-PeIdentity $_ } catch { [Console]::Error.WriteLine("Skipped executable: $($_.Exception.Message)") } })
$compatibleProcesses = @()
if ($IncludeCompatibleProcesses) {
    $compatibleProcesses = @($scopedProcesses | ForEach-Object {
        $process = $_
        $exe = @($executables | Where-Object {
            $_.path -and $process.executablePath -and $_.path.Equals($process.executablePath, [StringComparison]::OrdinalIgnoreCase)
        })
        if ($exe.Count -eq 1 -and (Test-ValidatedGameLayout $exe[0])) {
            [ordered]@{
                processId = $process.processId
                executablePath = $process.executablePath
                executableHash = $exe[0].sha256
                validation = 'pe_section_addresses_and_screen_vtables'
            }
        }
    } | Where-Object { $_ })
}
[ordered]@{
    schemaVersion = 'game-exe-compatibility-1'
    capturedAt = (Get-Date).ToUniversalTime().ToString('o')
    processes = $processes
    executables = $executables
    compatibleProcesses = $compatibleProcesses
} | ConvertTo-Json -Depth 6
