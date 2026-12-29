# Download only the official Trivy v2 database. No Docker volume is changed here.
$ErrorActionPreference = 'Stop'
$registry = 'https://ghcr.io/v2/aquasecurity/trivy-db'
function Get-TrivyReadHeader {
    $grant = Invoke-RestMethod -Uri 'https://ghcr.io/token?scope=repository:aquasecurity/trivy-db:pull&service=ghcr.io' -TimeoutSec 60
    if (-not $grant.token) { throw 'Anonymous read grant unavailable' }
    return "Bearer $($grant.token)"
}
$header = Get-TrivyReadHeader
$manifest = Invoke-RestMethod -Uri "$registry/manifests/2" -Headers @{ Authorization=$header; Accept='application/vnd.oci.image.manifest.v1+json' } -TimeoutSec 60
if ($manifest.layers.Count -ne 1) { throw 'Unexpected OCI layer count' }
$digest = $manifest.layers[0].digest
$length = [long]$manifest.layers[0].size
if ($digest -notmatch '^sha256:[a-f0-9]{64}$' -or $length -lt 1 -or $length -gt 1GB) { throw 'Invalid OCI manifest' }
$root = Join-Path $env:LOCALAPPDATA 'ogrenci-yardimcisi\trivy-downloads'
[void][IO.Directory]::CreateDirectory($root)
$file = Join-Path $root ($digest.Substring(7) + '.tar.gz')
$stalls = 0
while ($true) {
    $start = if (Test-Path -LiteralPath $file) { (Get-Item -LiteralPath $file).Length } else { 0 }
    if ($start -ge $length) { break }
    Write-Output "Trivy DB bytes $start / $length"
    # Authorization is passed through stdin. Curl does not forward it to a different origin.
    "Authorization: $header" | curl.exe -q --proto '=https' --proto-redir '=https' --silent --fail --location --connect-timeout 30 --max-time 240 --continue-at - --header '@-' --output $file "$registry/blobs/$digest"
    $status = $LASTEXITCODE
    if ($status -eq 0) { break }
    $end = if (Test-Path -LiteralPath $file) { (Get-Item -LiteralPath $file).Length } else { 0 }
    if ($end -le $start) { $stalls++ } else { $stalls=0 }
    if ($stalls -ge 3 -or $status -eq 33) { throw "Cannot resume Trivy download (curl $status)" }
    $header = Get-TrivyReadHeader
}
if ((Get-Item -LiteralPath $file).Length -ne $length -or ('sha256:' + (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()) -ne $digest) {
    throw 'Unverified Trivy DB archive'
}
Write-Output "Verified $digest"
