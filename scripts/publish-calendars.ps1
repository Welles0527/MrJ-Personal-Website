$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$publisher = Join-Path $env:USERPROFILE '.codex/skills/publish-mywebsite/scripts/publish-mywebsite.ps1'
if (-not (Test-Path -LiteralPath $publisher)) { throw 'MyWebsite guarded publisher is unavailable' }
Push-Location $repo
try {
  & node --test tests/calendar-updates.mjs tests/snooker-uk-draw.mjs tests/snooker-bracket-walkover.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar update regression failed' }
  & node scripts/prepare-calendar-release.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Calendar data/version preparation failed' }
  & "$PSScriptRoot/configure-calendar-cache.ps1"
  $stage = @('package.json','public/calendar-updates.js','public/calendar-version.json',
    'public/snooker-calendar/index.html','public/snooker-calendar/live-updates.js','public/snooker-calendar/live-scores.js',
    'public/snooker-calendar/cloud-live-scores.js','public/snooker-calendar/score-cache.js','public/snooker-calendar/schedule-live-view.js','public/super-calendar/daily-board.html',
    'scripts/prepare-calendar-release.mjs','scripts/configure-calendar-cache.ps1','scripts/publish-calendars.ps1','tests/calendar-updates.mjs',
    'tests/snooker-uk-draw.mjs','tests/snooker-bracket-walkover.mjs')
  $static = @('calendar-updates.js','calendar-version.json','snooker-calendar/index.html','snooker-calendar/live-updates.js',
    'snooker-calendar/live-scores.js','snooker-calendar/cloud-live-scores.js','snooker-calendar/score-cache.js','snooker-calendar/schedule-live-view.js','super-calendar/daily-board.html')
  & $publisher -RepoPath $repo -StagePaths $stage -StaticPaths $static -VerifyUrl 'https://www.magicj.cn/officialwebsite/snooker-calendar/index.html'
  if ($LASTEXITCODE -ne 0) { throw 'Calendar publication failed' }
} finally { Pop-Location }
