param(
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [int]$GamePid = 0
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $OutputPath){throw 'Refusing to overwrite evidence'}
$process = if($GamePid -gt 0) {
    Get-CimInstance Win32_Process -Filter "ProcessId=$GamePid" | Where-Object { $_.Name -ieq 'EE2X.exe' }
} else {
    Get-CimInstance Win32_Process | Where-Object { $_.Name -ieq 'EE2X.exe' -and $_.ExecutablePath -match 'Unofficial Patch Files' } |
        Sort-Object CreationDate -Descending | Select-Object -First 1
}
if(-not $process){throw 'Analyzed game process is not running'}
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public sealed class TerritoryVectorReader : IDisposable {
 [StructLayout(LayoutKind.Sequential)] struct Region { public IntPtr BaseAddress,AllocationBase; public uint AllocationProtect; public UIntPtr RegionSize; public uint State,Protect,Type; }
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint a,bool i,int p);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool ReadProcessMemory(IntPtr h,IntPtr a,byte[] b,UIntPtr n,out UIntPtr r);
 [DllImport("kernel32.dll",SetLastError=true)] static extern UIntPtr VirtualQueryEx(IntPtr h,IntPtr a,out Region r,UIntPtr n);
 IntPtr h; public TerritoryVectorReader(int p){h=OpenProcess(0x410,false,p);if(h==IntPtr.Zero)throw new InvalidOperationException("OpenProcess failed");}
 public byte[] Bytes(long a,int n){var b=new byte[n];UIntPtr r;if(!ReadProcessMemory(h,(IntPtr)a,b,(UIntPtr)n,out r)||r.ToUInt64()!=(ulong)n)throw new InvalidOperationException("ReadProcessMemory failed");return b;}
 public long[] VectorCandidates(){var outp=new List<long>();var buf=new byte[1024*1024];long a=0;var rs=(UIntPtr)Marshal.SizeOf(typeof(Region));Region reg;
  while(a<0x7fff0000&&VirtualQueryEx(h,(IntPtr)a,out reg,rs)!=UIntPtr.Zero){long start=reg.BaseAddress.ToInt64(),len=(long)reg.RegionSize.ToUInt64();uint p=reg.Protect&0xff;
   if(reg.State==0x1000&&(reg.Protect&0x100)==0&&(p==2||p==4||p==0x20||p==0x40)){for(long off=0;off<len;off+=buf.Length){int n=(int)Math.Min(buf.Length,len-off);UIntPtr got;if(!ReadProcessMemory(h,(IntPtr)(start+off),buf,(UIntPtr)n,out got))continue;int count=(int)got.ToUInt64();for(int i=0;i+12<=count;i+=4){uint begin=BitConverter.ToUInt32(buf,i),end=BitConverter.ToUInt32(buf,i+4),cap=BitConverter.ToUInt32(buf,i+8);if(begin>=0x1000000&&end>=begin&&end-begin==92&&cap>=end&&cap-end<=4096)outp.Add(start+off+i);}}}
   if(len<=0)break;a=start+len;
  } return outp.ToArray(); }
 public long[] SpanCandidates(int span){var outp=new List<long>();var buf=new byte[1024*1024];long a=0;var rs=(UIntPtr)Marshal.SizeOf(typeof(Region));Region reg;
  while(a<0x7fff0000&&VirtualQueryEx(h,(IntPtr)a,out reg,rs)!=UIntPtr.Zero){long start=reg.BaseAddress.ToInt64(),len=(long)reg.RegionSize.ToUInt64();uint p=reg.Protect&0xff;
   if(reg.State==0x1000&&(reg.Protect&0x100)==0&&(p==2||p==4||p==0x20||p==0x40)){for(long off=0;off<len;off+=buf.Length){int n=(int)Math.Min(buf.Length,len-off);UIntPtr got;if(!ReadProcessMemory(h,(IntPtr)(start+off),buf,(UIntPtr)n,out got))continue;int count=(int)got.ToUInt64();for(int i=0;i+12<=count;i+=4){uint begin=BitConverter.ToUInt32(buf,i),end=BitConverter.ToUInt32(buf,i+4),cap=BitConverter.ToUInt32(buf,i+8);if(begin>=0x1000000&&end>=begin&&end-begin==span&&cap>=end&&cap-end<=span*4)outp.Add(start+off+i);}}}
   if(len<=0)break;a=start+len;
  } return outp.ToArray(); }
 public long[] OwnerRuns(){var outp=new List<long>();var buf=new byte[1024*1024+96];long a=0;var rs=(UIntPtr)Marshal.SizeOf(typeof(Region));Region reg;
  while(a<0x7fff0000&&VirtualQueryEx(h,(IntPtr)a,out reg,rs)!=UIntPtr.Zero){long start=reg.BaseAddress.ToInt64(),len=(long)reg.RegionSize.ToUInt64();uint p=reg.Protect&0xff;
   if(reg.State==0x1000&&(reg.Protect&0x100)==0&&(p==2||p==4||p==0x20||p==0x40)){for(long off=0;off<len;off+=1024*1024){int n=(int)Math.Min((long)buf.Length,len-off);UIntPtr got;if(!ReadProcessMemory(h,(IntPtr)(start+off),buf,(UIntPtr)n,out got))continue;int count=(int)got.ToUInt64();for(int i=0;i+92<=count;i+=4){int one=0,two=0;bool ok=true;for(int j=0;j<23;j++){uint v=BitConverter.ToUInt32(buf,i+j*4);if(v==1)one++;else if(v==2)two++;else{ok=false;break;}}if(ok&&one>0&&two>0)outp.Add(start+off+i);}}}
   if(len<=0)break;a=start+len;
  } return outp.ToArray(); }
 public void Dispose(){if(h!=IntPtr.Zero){CloseHandle(h);h=IntPtr.Zero;}}
}
'@
$r=[TerritoryVectorReader]::new([int]$process.ProcessId)
try {
    $valid=@()
    foreach($address in $r.VectorCandidates()){
        try {
            $header=$r.Bytes($address,12);$begin=[BitConverter]::ToUInt32($header,0);$pointers=$r.Bytes($begin,92)
            $records=@();$score=0
            for($i=0;$i -lt 23;$i++){
                $pointer=[BitConverter]::ToUInt32($pointers,4*$i);if($pointer -lt 0x1000000){throw 'Invalid entry pointer'}
                $raw=$r.Bytes($pointer,12);$vtable=[BitConverter]::ToUInt32($raw,0);$owner=[BitConverter]::ToInt32($raw,4);$captures=[BitConverter]::ToUInt32($raw,8)
                if($vtable -lt 0x400000 -or $vtable -gt 0x2173000){throw 'Territory vtable range invalid'}
                if($owner -lt -1 -or $owner -gt 10 -or $captures -gt 10000){throw 'Territory field range invalid'}
                if($owner -in -1,0,1,2){$score++};$records += [ordered]@{index=$i;address=('0x{0:X}'-f $pointer);vtable=('0x{0:X}'-f $vtable);owner=$owner;captureCount=$captures}
            }
            if($score -eq 23 -and @($records.vtable|Select-Object -Unique).Count -eq 1 -and @($records|Where-Object {$_.owner -eq 1}).Count -gt 0 -and @($records|Where-Object {$_.captureCount -gt 0}).Count -gt 0){$valid += [ordered]@{vectorAddress=('0x{0:X}'-f $address);records=$records}}
        }catch{}
    }
    foreach($stride in 12,16,20,24,28,32,36,40,48,56,64,80,96,112,128,160,192,224,256){
        foreach($address in $r.SpanCandidates(23*$stride)){
            try {
                $header=$r.Bytes($address,12);$begin=[BitConverter]::ToUInt32($header,0);$records=@();$score=0
                for($i=0;$i -lt 23;$i++){
                    $raw=$r.Bytes(([long]$begin+$stride*$i),12);$vtable=[BitConverter]::ToUInt32($raw,0);$owner=[BitConverter]::ToInt32($raw,4);$captures=[BitConverter]::ToUInt32($raw,8)
                    if($vtable -lt 0x400000 -or $vtable -gt 0x2173000){throw 'Territory vtable range invalid'}
                    if($owner -lt -1 -or $owner -gt 10 -or $captures -gt 10000){throw 'Territory field range invalid'}
                    if($owner -in -1,0,1,2){$score++};$records += [ordered]@{index=$i;address=('0x{0:X}'-f ([long]$begin+$stride*$i));vtable=('0x{0:X}'-f $vtable);owner=$owner;captureCount=$captures}
                }
                if($score -eq 23 -and @($records.vtable|Select-Object -Unique).Count -eq 1 -and @($records|Where-Object {$_.owner -eq 1}).Count -gt 0 -and @($records|Where-Object {$_.captureCount -gt 0}).Count -gt 0){$valid += [ordered]@{vectorAddress=('0x{0:X}'-f $address);recordStride=$stride;records=$records}}
            }catch{}
        }
    }
    $ownerRuns=@($r.OwnerRuns()|ForEach-Object {
        try {$base=[long]$_;$owners=@(foreach($index in 0..22){[BitConverter]::ToUInt32($r.Bytes($base+4*$index,4),0)});[pscustomobject]@{address=('0x{0:X}'-f $base);owners=$owners;oneCount=@($owners|Where-Object {$_ -eq 1}).Count;twoCount=@($owners|Where-Object {$_ -eq 2}).Count;before=@([BitConverter]::ToUInt32($r.Bytes($base-16,16),0),[BitConverter]::ToUInt32($r.Bytes($base-16,16),4),[BitConverter]::ToUInt32($r.Bytes($base-16,16),8),[BitConverter]::ToUInt32($r.Bytes($base-16,16),12));after=@([BitConverter]::ToUInt32($r.Bytes($base+92,16),0),[BitConverter]::ToUInt32($r.Bytes($base+92,16),4),[BitConverter]::ToUInt32($r.Bytes($base+92,16),8),[BitConverter]::ToUInt32($r.Bytes($base+92,16),12))}}catch{}}
    )
    [ordered]@{schemaVersion='territory-vector-candidates-1';capturedAt=(Get-Date).ToUniversalTime().ToString('o');processId=$process.ProcessId;
        constraints='vector contains 23 pointers; every entry owner=Territory+0x4 and captureCount=Territory+0x8 within validated ranges';candidates=$valid;ownerDistributionCandidates=$ownerRuns}|
        ConvertTo-Json -Depth 6|Set-Content -LiteralPath $OutputPath -Encoding utf8
    [pscustomobject]@{candidateCount=$valid.Count;ownerDistributionCandidateCount=$ownerRuns.Count;ownerDistributionCandidates=$ownerRuns;candidates=$valid}|ConvertTo-Json -Depth 4
}finally{$r.Dispose()}
