param([string]$GameRoot)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
# 无游戏时不读取磁盘布局；查询失败不能当作游戏退出。
$processes = @(Get-CimInstance Win32_Process -Filter "Name = 'EE2X.exe'")
if ($processes.Count -eq 0) {
    @{ phase = 'offline'; reason = 'no_game_process' } | ConvertTo-Json -Compress
    exit 0
}
$scriptDirectory = [IO.Path]::GetDirectoryName($MyInvocation.MyCommand.Path)
$resourceDirectory = [IO.Path]::GetDirectoryName($scriptDirectory)
$compatibility = [IO.Path]::Combine($resourceDirectory, 'endgame', 'Get-GameExeCompatibility.ps1')
$identity = & $compatibility -GameRoot $GameRoot -IncludeCompatibleProcesses | ConvertFrom-Json
$compatible = @($identity.compatibleProcesses)
if ($compatible.Count -ne 1) {
    @{ phase = 'unknown'; reason = 'compatible_process_missing_or_ambiguous' } | ConvertTo-Json -Compress
    exit 0
}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public sealed class PresenceReader : IDisposable {
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool ReadProcessMemory(IntPtr handle, IntPtr address, byte[] buffer, UIntPtr size, out UIntPtr read);
    IntPtr handle;
    public PresenceReader(int pid) {
        handle = OpenProcess(0x410, false, pid);
        if (handle == IntPtr.Zero) throw new InvalidOperationException("OpenProcess: " + Marshal.GetLastWin32Error());
    }
    public uint U32(long address) {
        var bytes = new byte[4]; UIntPtr read;
        if (!ReadProcessMemory(handle, (IntPtr)address, bytes, (UIntPtr)4, out read) || read.ToUInt64() != 4)
            throw new InvalidOperationException("ReadProcessMemory: " + Marshal.GetLastWin32Error());
        return BitConverter.ToUInt32(bytes, 0);
    }
    public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle=IntPtr.Zero; } }
}
'@
$reader = [PresenceReader]::new([int]$compatible[0].processId)
try {
    $screen = $reader.U32(0xDD4BCC)
    $vtable = if ($screen) { $reader.U32($screen) } else { 0 }
    $phase = switch ($vtable) {
        0xBD6524 { 'menu' }
        0xBD7268 { 'singleplayer_setup' }
        0xBD5928 { 'lobby' }
        0xBD59D4 { 'room' }
        0xBD575C { 'room' }
        0xBE4724 { 'playing' }
        0xBE46F0 { 'endgame' }
        default { 'unknown' }
    }
    # 界面切换中不要提交混合快照。
    if ($reader.U32(0xDD4BCC) -ne $screen) { $phase = 'unknown' }
    @{ phase=$phase; processId=$compatible[0].processId; screenVtable=('0x{0:X8}' -f $vtable) } | ConvertTo-Json -Compress
} finally { $reader.Dispose() }
