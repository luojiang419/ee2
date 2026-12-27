param(
    [Parameter(Mandatory=$true)][string]$GameRoot,
    [int]$GamePid = 0
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$scriptDirectory = [System.IO.Path]::GetDirectoryName($MyInvocation.MyCommand.Path)
if ([string]::IsNullOrWhiteSpace($scriptDirectory)) { throw 'Unable to resolve candidate probe script directory' }
$compatibilityScript = [System.IO.Path]::Combine($scriptDirectory, 'Get-GameExeCompatibility.ps1')
$identity = & $compatibilityScript -GameRoot $GameRoot -IncludeCompatibleProcesses | ConvertFrom-Json
$process = @($identity.compatibleProcesses)
if ($GamePid -gt 0) {
    $process = @($process | Where-Object { $_.processId -eq $GamePid })
    if ($process.Count -eq 0) {
        $childPids = @(Get-CimInstance Win32_Process -Filter "Name = 'EE2X.exe'" |
            Where-Object { $_.ParentProcessId -eq $GamePid } |
            Select-Object -ExpandProperty ProcessId)
        $process = @($identity.compatibleProcesses | Where-Object { $childPids -contains $_.processId })
    }
}
if ($process.Count -ne 1) { throw 'Expected the bound game process with a validated game layout' }
$exe = @($identity.executables | Where-Object { $_.path.Equals($process[0].executablePath, [StringComparison]::OrdinalIgnoreCase) })
if ($exe.Count -ne 1) { throw 'Running patch executable identity is ambiguous' }

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public sealed class CandidateMemoryReader : IDisposable {
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr handle, IntPtr address, byte[] buffer, UIntPtr size, out UIntPtr read);
    private IntPtr handle;
    public CandidateMemoryReader(int pid) {
        handle = OpenProcess(0x410, false, pid);
        if (handle == IntPtr.Zero) throw new InvalidOperationException("OpenProcess failed: " + Marshal.GetLastWin32Error());
    }
    public byte[] Bytes(long address, int length) {
        var bytes = new byte[length];
        UIntPtr read;
        if (!ReadProcessMemory(handle, (IntPtr)address, bytes, (UIntPtr)length, out read) || read.ToUInt64() != (ulong)length)
            throw new InvalidOperationException("ReadProcessMemory failed at 0x" + address.ToString("X"));
        return bytes;
    }
    public uint U32(long address) { return BitConverter.ToUInt32(Bytes(address, 4), 0); }
    public string Utf8Z(long address, int maxBytes) {
        var bytes = Bytes(address, maxBytes);
        int end = Array.IndexOf(bytes, (byte)0);
        if (end <= 0) throw new InvalidOperationException("Empty or unterminated name");
        return new UTF8Encoding(false, true).GetString(bytes, 0, end);
    }
    public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
}
'@

$reader = [CandidateMemoryReader]::new([int]$process[0].processId)
try {
    $captures = @(for ($pass = 0; $pass -lt 2; $pass++) {
        $screen = $reader.U32(0xDD4BCC)
        $screenVtable = if ($screen) { $reader.U32($screen) } else { 0 }
        if ($screenVtable -notin @(0xBE4724, 0xBE46F0)) { throw 'Game is not in an active or endgame screen' }
        $controller = $reader.U32(0xD005D4)
        if (-not $controller -or $reader.U32($controller) -ne 0xBE2EE4 -or
            $reader.U32(0xBE2EE4 + 0x14) -ne 0x7FE310) {
            throw 'Local controller structure or method differs'
        }
        $slot = $reader.U32($controller + 8)
        if ($slot -lt 1 -or $slot -gt 10) { throw 'Candidate slot outside player range' }
        $game = $reader.U32(0xD8F31C)
        $array = $reader.U32($game + 0x18)
        $player = $reader.U32($array + 4 * $slot)
        if (-not $player -or $player -ne $reader.U32(0xD8EC38) -or
            $reader.U32($player + 0x44) -ne $slot) {
            throw 'Candidate player pointers or ID disagree'
        }
        $namePointer = $reader.U32($player + 0x18)
        if (-not $namePointer) { throw 'Candidate player name missing' }
        $name = $reader.Utf8Z($namePointer, 128)
        if ($name.Length -gt 64) { throw 'Candidate player name too long' }
        [pscustomobject]@{ slot = [int]$slot; player = ('0x{0:X}' -f $player); name = $name; screen = ('0x{0:X}' -f $screenVtable) }
    })
    if ($captures[0].slot -ne $captures[1].slot -or $captures[0].player -ne $captures[1].player -or
        $captures[0].name -ne $captures[1].name -or $captures[0].screen -ne $captures[1].screen) {
        throw 'Candidate changed during capture'
    }
    [ordered]@{
        schemaVersion = 'compatible-local-candidate-1'
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        processId = [int]$process[0].processId
        executablePath = $process[0].executablePath
        executableHash = $exe[0].sha256
        candidateSlot = $captures[0].slot
        candidateGameName = $captures[0].name
        screenVtable = $captures[0].screen
        validation = 'code_sections_match_runtime_structures_double_read_cross_client_unverified'
    } | ConvertTo-Json -Depth 3
} finally {
    $reader.Dispose()
}
