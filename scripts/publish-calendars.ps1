param([switch]$UpdateCollector, [string]$CollectorPackage)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$publisher = Join-Path $env:USERPROFILE '.codex/skills/publish-mywebsite/scripts/publish-mywebsite.ps1'
if (-not (Test-Path -LiteralPath $publisher)) { throw 'MyWebsite guarded publisher is unavailable' }
Push-Location $repo
try {
  & node --test tests/calendar-updates.mjs tests/snooker-uk-draw.mjs tests/snooker-bracket-walkover.mjs tests/snooker-draw.test.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar update regression failed' }
  & node --test tests/snooker-live-sync.test.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar collector regression failed' }
  & node scripts/prepare-calendar-release.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar data/version preparation failed' }
  & node tests/snooker-calendar-coverage.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar fixture coverage failed' }
  & "$PSScriptRoot/configure-calendar-cache.ps1"
  $collectorChanges = & git status --porcelain -- scripts/snooker-cloud-sync.cjs scripts/snooker-draw.cjs
  if ($collectorChanges -and -not $UpdateCollector) { throw 'Collector changed; use -UpdateCollector to publish its cloud code too' }
  if ($UpdateCollector) {
    $cloudPackage = $CollectorPackage
    if (-not $cloudPackage) {
      $cloudPackage = Join-Path ([IO.Path]::GetTempPath()) ('magicj-snooker-sync-' + [Guid]::NewGuid().ToString('N'))
      & "$PSScriptRoot/publish-snooker-sync.ps1" -PreparedPath $cloudPackage -PrepareOnly
    }
    & "$PSScriptRoot/publish-snooker-sync.ps1" -PreparedPath $cloudPackage -CheckOnly
  }
  $stage = @('package.json','public/calendar-updates.js','public/calendar-version.json',
    'public/snooker-calendar/index.html','public/snooker-calendar/live-updates.js','public/snooker-calendar/live-scores.js',
    'public/snooker-calendar/cloud-live-scores.js','public/snooker-calendar/score-cache.js','public/snooker-calendar/draw-model.js','public/snooker-calendar/schedule-live-view.js','public/super-calendar/daily-board.html',
    'scripts/prepare-calendar-release.mjs','scripts/configure-calendar-cache.ps1','scripts/publish-calendars.ps1','tests/calendar-updates.mjs',
    'tests/snooker-uk-draw.mjs','tests/snooker-bracket-walkover.mjs','tests/snooker-draw.test.mjs','tests/snooker-live-sync.test.mjs',
    'scripts/snooker-draw.cjs','scripts/snooker-cloud-sync.cjs','scripts/sync-snooker-scores.mjs','scripts/publish-snooker-sync.ps1','tests/snooker-calendar-coverage.mjs')
  $static = @('calendar-updates.js','calendar-version.json','snooker-calendar/index.html','snooker-calendar/live-updates.js',
    'snooker-calendar/live-scores.js','snooker-calendar/cloud-live-scores.js','snooker-calendar/score-cache.js','snooker-calendar/draw-model.js','snooker-calendar/schedule-live-view.js','super-calendar/daily-board.html')
  & $publisher -RepoPath $repo -StagePaths $stage -StaticPaths $static -VerifyUrl 'https://www.magicj.cn/officialwebsite/snooker-calendar/index.html'
  if ($LASTEXITCODE -ne 0) { throw 'Calendar publication failed' }
  if ($UpdateCollector) { & "$PSScriptRoot/publish-snooker-sync.ps1" -PreparedPath $cloudPackage }
} finally { Pop-Location }
