param(
    [string[]]$Needles = @('你准备好了吗？', '侦察兵马', '我来了'),
    [int]$MaxMatchesPerNeedle = 32
)

$ErrorActionPreference = 'Stop'
$probe = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'Read-EndgameScore.ps1'
$baseCommand = "& '$probe' -LiveSample"
$encodedBaseCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($baseCommand))
$sampleJson = ((& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedBaseCommand) -join [Environment]::NewLine)
$sample = $sampleJson | ConvertFrom-Json
if ($sample.phase -notin @('playing', 'playing_candidate')) { throw "Expected an active match, got $($sample.phase)" }

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public sealed class ReadOnlyTextFinder : IDisposable {
    [StructLayout(LayoutKind.Sequential)] private struct Region {
        public IntPtr BaseAddress, AllocationBase; public uint AllocationProtect; public UIntPtr RegionSize;
        public uint State, Protect, Type;
    }
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool ReadProcessMemory(IntPtr h, IntPtr a, byte[] b, UIntPtr n, out UIntPtr r);
    [DllImport("kernel32.dll", SetLastError=true)] static extern UIntPtr VirtualQueryEx(IntPtr h, IntPtr a, out Region r, UIntPtr n);
    private readonly IntPtr handle;
    public ReadOnlyTextFinder(int pid) { handle=OpenProcess(0x410,false,pid); if(handle==IntPtr.Zero) throw new InvalidOperationException("OpenProcess failed"); }
    static int IndexOf(byte[] data, int count, byte[] value, int start) {
        for(int i=start;i<=count-value.Length;i++) { int j=0; while(j<value.Length && data[i+j]==value[j]) j++; if(j==value.Length) return i; }
        return -1;
    }
    public byte[] Read(long address, int length) {
        var buffer=new byte[length]; UIntPtr read;
        if(!ReadProcessMemory(handle,(IntPtr)address,buffer,(UIntPtr)length,out read) || read.ToUInt64()!=(ulong)length) throw new InvalidOperationException("ReadProcessMemory failed");
        return buffer;
    }
    public long[] Find(byte[] value, int maximum) {
        var found=new List<long>(); var buffer=new byte[1024*1024+512]; var size=(UIntPtr)Marshal.SizeOf(typeof(Region)); Region region; long address=0;
        while(address<0x7fff0000 && VirtualQueryEx(handle,(IntPtr)address,out region,size)!=UIntPtr.Zero && found.Count<maximum) {
            long start=region.BaseAddress.ToInt64(), length=(long)region.RegionSize.ToUInt64(); uint protection=region.Protect&0xff;
            if(region.State==0x1000 && (region.Protect&0x100)==0 && (protection==2||protection==4||protection==0x20||protection==0x40)) {
                const int chunk=1024*1024; int overlap=Math.Max(0,value.Length-1);
                for(long offset=0;offset<length && found.Count<maximum;offset+=chunk) {
                    int wanted=(int)Math.Min((long)chunk+overlap,length-offset); UIntPtr read;
                    if(!ReadProcessMemory(handle,(IntPtr)(start+offset),buffer,(UIntPtr)wanted,out read)) continue;
                    int count=(int)read.ToUInt64(), at=0;
                    while(found.Count<maximum && (at=IndexOf(buffer,count,value,at))>=0) { found.Add(start+offset+at); at++; }
                }
            }
            if(length<=0) break; address=start+length;
        }
        return found.ToArray();
    }
    public void Dispose(){ if(handle!=IntPtr.Zero) CloseHandle(handle); }
}
'@

$finder = [ReadOnlyTextFinder]::new([int]$sample.processId)
try {
    $encodings = @(
        @{ name = 'utf8'; encode = { param($v) [Text.Encoding]::UTF8.GetBytes($v) } },
        @{ name = 'utf16le'; encode = { param($v) [Text.Encoding]::Unicode.GetBytes($v) } },
        @{ name = 'gb18030'; encode = { param($v) [Text.Encoding]::GetEncoding(54936).GetBytes($v) } }
    )
    $matches = foreach ($needle in $Needles) {
        foreach ($encoding in $encodings) {
            $hits = @($finder.Find((& $encoding.encode $needle), $MaxMatchesPerNeedle))
            [pscustomobject]@{ text = $needle; encoding = $encoding.name; hitCount = $hits.Count; addresses = @($hits | ForEach-Object { '0x{0:X}' -f $_ }); utf8Contexts = if ($encoding.name -eq 'utf8' -and $needle -eq '[*]') { @($hits | ForEach-Object { [Text.Encoding]::UTF8.GetString($finder.Read($_, 768)) }) } else { @() } }
        }
    }
    [pscustomobject]@{
        schemaVersion = 'live-chat-text-scan-1'
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        processId = $sample.processId
        gameTimeSeconds = $sample.durationSeconds
        phase = $sample.phase
        readOnly = $true
        matches = @($matches)
    } | ConvertTo-Json -Depth 5
} finally { $finder.Dispose() }
