param([Parameter(Mandatory)][string]$PreparedPath, [switch]$PrepareOnly, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$envId = 'magicj-web-d5g9yvowj6862f7a2'
$functionName = 'refreshScores'
$repo = Split-Path $PSScriptRoot -Parent
function Api([string]$Action) {
  $body = @{FunctionName=$functionName;Namespace=$envId} | ConvertTo-Json -Compress
  for ($attempt = 0; $attempt -lt 12; $attempt++) {
    $raw = (& cloudbase api scf $Action --body $body -e $envId -r ap-shanghai --json 2>&1) -join "`n"
    if ($LASTEXITCODE -eq 0) { return ($raw.Substring($raw.IndexOf('{')) | ConvertFrom-Json).data }
    if ($Action -eq 'GetFunctionAddress' -and $raw -match 'Updating' -and $attempt -lt 11) {
      Write-Host 'Waiting for the cloud function update to finish...'
      Start-Sleep -Seconds 5
      continue
    }
    $detail = try { ($raw.Substring($raw.IndexOf('{')) | ConvertFrom-Json).error.message } catch { '' }
    throw "$Action failed: $detail"
  }
}
function Fingerprint([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
function CanonicalConfiguration($data) {
  return [ordered]@{Runtime=$data.Runtime;Handler=$data.Handler;Timeout=$data.Timeout;MemorySize=$data.MemorySize;
    Type=$data.Type;Triggers=@($data.Triggers | Sort-Object TriggerName | ForEach-Object {
      [ordered]@{TriggerName=$_.TriggerName;Type=$_.Type;TriggerDesc=$_.TriggerDesc;Enable=$_.Enable;Qualifier=$_.Qualifier}
    })} | ConvertTo-Json -Depth 12 -Compress
}
function Configuration {
  return CanonicalConfiguration (Api 'GetFunction')
}
if ($PrepareOnly) {
  if (Test-Path -LiteralPath $PreparedPath) { throw 'Use a new preparation directory' }
  New-Item -ItemType Directory -Path $PreparedPath | Out-Null
  $address = Api 'GetFunctionAddress'
  $archive = Join-Path $PreparedPath 'before.zip'
  Invoke-WebRequest -Uri $address.Url -OutFile $archive
  $code = Join-Path $PreparedPath 'code'
  Expand-Archive -LiteralPath $archive -DestinationPath $code
  foreach ($name in @('index.js','core.js','snooker.js','package.json')) {
    if (-not (Test-Path -LiteralPath (Join-Path $code $name))) { throw "Unexpected live function layout: $name" }
  }
  $protected = @{}
  foreach ($name in @('index.js','core.js','package.json','package-lock.json')) {
    $protected[$name] = Fingerprint (Join-Path $code $name)
  }
  Copy-Item -LiteralPath (Join-Path $repo 'scripts/snooker-cloud-sync.cjs') -Destination (Join-Path $code 'snooker.js')
  Copy-Item -LiteralPath (Join-Path $repo 'scripts/snooker-draw.cjs') -Destination (Join-Path $code 'snooker-draw.cjs')
  & node --check (Join-Path $code 'snooker.js')
  if ($LASTEXITCODE -ne 0) { throw 'Collector syntax failed' }
  & node --check (Join-Path $code 'snooker-draw.cjs')
  if ($LASTEXITCODE -ne 0) { throw 'Draw model syntax failed' }
  @{CodeSha256=$address.CodeSha256;Configuration=(Configuration);Protected=$protected;
    Collector=(Fingerprint (Join-Path $code 'snooker.js'));Draw=(Fingerprint (Join-Path $code 'snooker-draw.cjs'))} |
    ConvertTo-Json -Depth 16 | Set-Content -LiteralPath (Join-Path $PreparedPath 'prepared.json') -Encoding utf8
  Write-Host "Collector code package prepared: $PreparedPath"
  return
}
$prepared = Get-Content -LiteralPath (Join-Path $PreparedPath 'prepared.json') -Raw | ConvertFrom-Json
$current = Api 'GetFunctionAddress'
if ($current.CodeSha256 -ne $prepared.CodeSha256) { throw 'Live function changed after preparation; prepare again' }
$preparedConfiguration = CanonicalConfiguration ($prepared.Configuration | ConvertFrom-Json)
if ((Configuration) -ne $preparedConfiguration) { throw 'Live function configuration changed after preparation' }
if ((Fingerprint (Join-Path $repo 'scripts/snooker-cloud-sync.cjs')) -ne $prepared.Collector -or
    (Fingerprint (Join-Path $repo 'scripts/snooker-draw.cjs')) -ne $prepared.Draw) { throw 'Prepared collector does not match committed source' }
if ($CheckOnly) { Write-Host 'Prepared collector source, live fingerprint and timer configuration verified.'; return }
$code = Join-Path $PreparedPath 'code'
$uploadOutput = (& cloudbase fn code update $functionName --dir $code -e $envId -r ap-shanghai --json 2>&1) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'Collector code update failed' }
Write-Host 'Collector upload accepted; waiting for active code.'
for ($attempt = 0; $attempt -lt 6; $attempt++) {
  $after = Api 'GetFunctionAddress'
  if ($after.CodeSha256 -ne $prepared.CodeSha256) { break }
  Start-Sleep -Seconds 5
}
if ($after.CodeSha256 -eq $prepared.CodeSha256) { throw 'Cloud code fingerprint has not changed after upload' }
Invoke-WebRequest -Uri $after.Url -OutFile (Join-Path $PreparedPath 'after.zip')
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $PreparedPath 'after.zip'))
try {
  foreach ($entryName in @('index.js','core.js','package.json','package-lock.json','snooker.js','snooker-draw.cjs')) {
    $entry = $zip.GetEntry($entryName)
    if (-not $entry) { throw "Deployed file missing: $entryName" }
    $stream = $entry.Open()
    try { $sha = [Security.Cryptography.SHA256]::Create(); $actual = [Convert]::ToHexString($sha.ComputeHash($stream)) }
    finally { $stream.Dispose() }
    $expected = if ($entryName -eq 'snooker.js') { $prepared.Collector } elseif ($entryName -eq 'snooker-draw.cjs') { $prepared.Draw } else { $prepared.Protected.$entryName }
    if ($actual -ne $expected) { throw "Deployed file differs: $entryName" }
  }
} finally { $zip.Dispose() }
if ((Configuration) -ne $preparedConfiguration) { throw 'Function settings or timers changed during deployment' }
@{CodeSha256=$after.CodeSha256;VerifiedAt=[DateTime]::UtcNow.ToString('o');Files=6;ConfigurationPreserved=$true} |
  ConvertTo-Json | Set-Content -LiteralPath (Join-Path $PreparedPath 'verified.json') -Encoding utf8
Write-Host 'Collector code verified; existing entry point, dependencies, configuration and timers preserved.'
