param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$envId = 'magicj-web-d5g9yvowj6862f7a2'
$domain = 'www.magicj.cn'
$paths = @('/officialwebsite/snooker-calendar/index.html', '/officialwebsite/super-calendar/daily-board.html', '/officialwebsite/calendar-version.json', '/officialwebsite/snooker-calendar/live-scores.js')
$routes = @($paths | ForEach-Object {
  @{
    Path = $_
    UpstreamResourceType = 'STATIC_STORE'
    UpstreamResourceName = 'staticstore'
    EnableSafeDomain = $true
    EnableAuth = $false
    EnablePathTransmission = $true
    Extension = @{ HeadersHandler = @{ ResponseHeadersToAdd = @(@{ Key = 'Cache-Control'; Value = 'no-store, no-cache, max-age=0, must-revalidate'; Action = 'OVERWRITE_IF_EXISTS_OR_ADD' }) } }
  }
})
function Invoke-Api([string]$Action, $Body) {
  $json = ConvertTo-Json -InputObject $Body -Depth 30 -Compress
  $raw = (& cloudbase api tcb $Action --body $json --json 2>$null) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw "$Action failed: $raw" }
  $start = $raw.IndexOf('{')
  if ($start -lt 0) { throw "$Action returned no JSON" }
  $result = $raw.Substring($start) | ConvertFrom-Json
  if ($result.error) { throw "$Action failed" }
  return $result.data
}
if ($Apply) {
  $current = Invoke-Api 'DescribeHTTPServiceRoute' @{ EnvId = $envId }
  $existing = @($current.Domains | Where-Object Domain -eq $domain)[0]
  $updates = @($routes | Where-Object { $existing.Routes.Path -contains $_.Path })
  $creates = @($routes | Where-Object { $existing.Routes.Path -notcontains $_.Path })
  if ($updates.Count) { $null = Invoke-Api 'ModifyHTTPServiceRoute' @{ EnvId = $envId; Domain = @{ Domain = $domain; Routes = $updates } } }
  if ($creates.Count) {
    $createBody = @{ EnvId = $envId; Domain = @{ Domain = $domain; Routes = $creates } }
    $validation = Invoke-Api 'VerifyHTTPServiceRoute' $createBody
    if ($validation.Passed -ne $true) { throw 'Calendar cache route validation failed' }
    $null = Invoke-Api 'CreateHTTPServiceRoute' $createBody
  }
}
$current = Invoke-Api 'DescribeHTTPServiceRoute' @{ EnvId = $envId }
$selected = @($current.Domains | Where-Object Domain -eq $domain)[0].Routes | Where-Object Path -in $paths
if (@($selected).Count -ne $paths.Count) { throw 'Calendar cache routes are incomplete' }
foreach ($route in $selected) {
  if (-not $route.EnablePathTransmission) { throw "Calendar path transmission is disabled: $($route.Path)" }
  $header = $route.Extension.HeadersHandler.ResponseHeadersToAdd | Where-Object Key -eq 'Cache-Control'
  if ($header.Value -ne 'no-store, no-cache, max-age=0, must-revalidate') { throw "Cache-Control is incorrect: $($route.Path)" }
}
$selected | Select-Object Path, Extension | ConvertTo-Json -Depth 8
