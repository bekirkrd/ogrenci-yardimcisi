# Use only the digest printed by trivy-db-resume.ps1 after verification.
param([Parameter(Mandatory)][ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$Digest)
$ErrorActionPreference='Stop'
$sha=$Digest.Substring(7)
$file=Join-Path $env:LOCALAPPDATA "ogrenci-yardimcisi\trivy-downloads\$sha.tar.gz"
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $sha) { throw 'Unexpected database hash' }
$entries=@(tar.exe -tzf $file)
if ($LASTEXITCODE -ne 0 -or $entries.Count -ne 2 -or ($entries | Where-Object { $_ -notmatch '^(\./)?(metadata\.json|trivy\.db)$' })) { throw 'Unexpected database contents' }
$cache='phase13-scan-cache-'+$sha.Substring(0,12)
$scanner='aquasec/trivy:0.69.3'
docker run --rm --pull never --network none --mount "type=bind,source=$file,target=/tmp/db.tar.gz,readonly" -v "${cache}:/root/.cache/trivy" --entrypoint sh $scanner -ec 'mkdir -p /root/.cache/trivy/db && tar -xzf /tmp/db.tar.gz -C /root/.cache/trivy/db'
if ($LASTEXITCODE -ne 0) { throw 'Database staging failed' }
$meta=docker run --rm --network none -v "${cache}:/root/.cache/trivy:ro" --entrypoint cat $scanner /root/.cache/trivy/db/metadata.json | ConvertFrom-Json
if ($meta.Version -ne 2 -or [DateTimeOffset]$meta.NextUpdate -le [DateTimeOffset]::UtcNow) { throw 'Database expired or unsupported' }
Write-Output "DB updated $($meta.UpdatedAt), refresh $($meta.NextUpdate)"
$env:P13_TRIVY_CACHE=$cache
$images=@('local/student-postgres:16.16-p13-alpine-lab','local/student-postgres:16.16-p13r2',
  'local/student-redis:7.4.12-p13','local/student-clamav:1.4.7-p13','local/student-mailpit:v1.35.1-p13',
  'chrislusf/seaweedfs@sha256:99e4fa17c0e5e449e75faa67957a6216b4c342f9c5ab868474c25d5f028c3aef',
  'postgres:16','redis:7','clamav/clamav:1.4.7','chrislusf/seaweedfs:4.17','axllent/mailpit:v1.35.1')
node infra/image-audit.cjs --local @images
exit $LASTEXITCODE
