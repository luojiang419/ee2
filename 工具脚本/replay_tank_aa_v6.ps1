param([switch]$Control)
$ErrorActionPreference='Stop'
# 从固定基线导出到全新目录，不覆盖已有试验或游戏。
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$base='2a1d3c46eb517576daee7c24bb13783fec84c238'
$name=if($Control){'control'}else{'v6'}
$dir=Join-Path $root ('.local/validation/tank-aa-replay/'+$name+'-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
Push-Location $dir
try {
git -C $root -c core.autocrlf=false archive --format=zip --output="$dir/base.zip" "$($base):game-metadata" EE2X_db
if($LASTEXITCODE){throw 'Missing baseline'}
Expand-Archive base.zip -DestinationPath .
$src="$dir/EE2X_db"
New-Item -ItemType Directory -Path "$src/Graphics/Fx" -Force | Out-Null
$enc=[Text.UTF8Encoding]::new($false)
function Read-BaseLines($rel){[IO.File]::ReadAllText("$src/$rel").Split("`n")}
function Write-TrialLines($rel,$lines){[IO.File]::WriteAllText("$pwd/EE2X_db/$rel",($lines -join "`n"),$enc)}
$f='Units/Chinese_army_lujun.ddf'
$l=Read-BaseLines $f
if($l[265] -notmatch 'Attack ' -or $l[1205] -notmatch 'fkjqAmmo'){throw 'line mismatch'}
$l[342]=$l[342].Replace("speed = 1.8","speed = 8.0")
if(!$Control){
$l[265]+="`n      Produce { NoRallyFlag = 1 }`n      AreaEffect { effects = [ TankAAEmitter14 ] }"
$l+=@"
$(($l[1174..1217] -join "`n").Replace("UnitType AntiAir_Fkl03","UnitType TankAAGun14").Replace("HitPoints = 3400","HitPoints = 12000").Replace("Garrisonable { garrisonTypes = [ Fortress  NavalTransport  AirTransport ] }","AreaEffect { effects = [ TankAAExpiry14 ] }").Replace('SizeX = 1.0','SizeX = 0.15').Replace('SizeY = 0.8','SizeY = 0.15'))
UnitModel TankAAGun14
{
    parent = AntiAir_Fkl03
    ChildNames = [ Muzzle_Fkl03 ]
    ForceScale = 0.01
}
"@.Replace("`r","")
}
Write-TrialLines $f $l
$f='AreaEffects/dbareaeffects_unittype.ddf'
$l=Read-BaseLines $f
if(!$Control){$l+=@"
DbAreaEffectInfo TankAAExpiry14
{
    selectionType = None
    effects = [
        EffectCauseDamageOverTime { range = Unit; player = Self; DamageAmount = 1000; NoDamageSource = true }
    ]
}
DbAreaEffectInfo TankAAEmitter14
{
    effects = [
        EffectSpawn {
            range = Unit
            player = Self
            delay = 12
            minCount = 1
            maxCount = 1
            unitTypes = [ "TankAAGun14" ]
            showImmigrationMsg = false
            restrictToPopCap = false
        }
    ]
}
"@.Replace("`r","")}
Write-TrialLines $f $l
$f='TechTree/epoch14_upgrades.ddf'
$l=Read-BaseLines $f
if($l[126] -notmatch 'AdvanceEpoch14'){throw 'epoch'}
$l[126]+="`n        T99AUpgradeEpoch14`n        AH64UpgradeEpoch14`n        American_M1A2UpgradeEpoch14"
Write-TrialLines $f $l
$f='TechTree/upgrade_unittypes.csv'
$l=Read-BaseLines $f
foreach($i in 863,887,1624){
$r=$l[$i].Split(',')
if($r[1] -notin 'T99A','AH64','American_M1A2'){throw 'wrong row'}
$r[4]='500000'
if($i -ne 863){$r[6]='1';$r[7]='9'}
$l[$i]=$r -join ','
}
Write-TrialLines $f $l
$f='QuickStart/DbQuickStart.csv'
$l=@(Read-BaseLines $f | Where-Object {$_.StartsWith('//')})
foreach($u in 'T99A','AH64','American_M1A2'){$l+="$u,$u,,"+(',[1 1 1]'*12)}
Write-TrialLines $f $l
Compress-Archive -Path EE2X_db -DestinationPath "$name.zip"
@"
import sys, zipfile
with zipfile.ZipFile('base.zip') as base, zipfile.ZipFile(sys.argv[1]+'.zip') as test:
    files = {n for n in base.namelist() if not n.endswith('/')}
    assert files == {n for n in test.namelist() if not n.endswith('/')}
    changed = {n for n in files if test.read(n)!=base.read(n)}
    expected = {'Units/Chinese_army_lujun.ddf','QuickStart/DbQuickStart.csv',
                'TechTree/epoch14_upgrades.ddf','TechTree/upgrade_unittypes.csv'}
    if sys.argv[1]=='v6':
        expected.add('AreaEffects/dbareaeffects_unittype.ddf')
    assert changed == {'EE2X_db/'+f for f in expected}, changed
    for n in changed:
        data = test.read(n)
        assert b'\r' not in data and data.count(b'{')-data.count(b'}')==base.read(n).count(b'{')-base.read(n).count(b'}'), n
    unit = test.read('EE2X_db/Units/Chinese_army_lujun.ddf')
    assert unit.count(b'UnitType TankAAGun14') == int(sys.argv[1]=='v6')
    print(len(files), 'files checked')
"@ | python - $name
if($LASTEXITCODE){throw 'verification failed'}
Get-Item "$name.zip" | Select-Object -ExpandProperty FullName
} finally {
    Pop-Location
}
