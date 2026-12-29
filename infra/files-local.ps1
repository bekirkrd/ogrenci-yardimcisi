# Dot-source in a dedicated local development shell. No output of credentials.
$ErrorActionPreference = 'Stop'
$filesDir = Join-Path $env:LOCALAPPDATA 'ogrenci-yardimcisi/dev/files-08'
$configPath = Join-Path $filesDir 'storage.json'
$bucketName = 'assignment-submissions'
if (!(Test-Path -LiteralPath $filesDir)) {
    New-Item -ItemType Directory -Path $filesDir | Out-Null
    $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    icacls.exe $filesDir /inheritance:r /grant:r "*${userSid}:(OI)(CI)F" | Out-Null
    if ($LASTEXITCODE) { throw 'Cannot restrict storage config permissions' }
    function New-StorageRandomHex([int]$length) {
        $bytes = New-Object byte[] $length
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
    $config = @{ identities = @(
        @{name='bootstrap'; actions=@('Admin','Read','Write','List'); credentials=@(@{accessKey=(New-StorageRandomHex 10); secretKey=(New-StorageRandomHex 32)})},
        @{name='submissions'; actions=@("Read:$bucketName","Write:$bucketName"); credentials=@(@{accessKey=(New-StorageRandomHex 10); secretKey=(New-StorageRandomHex 32)})}
    )}
    [IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 8 -Compress), [Text.UTF8Encoding]::new($false))
    Remove-Variable config
}
if (!(Test-Path -LiteralPath $configPath -PathType Leaf)) { throw 'Missing storage configuration' }
try {
    $storageIdentity = ([IO.File]::ReadAllText($configPath) | ConvertFrom-Json).identities |
        Where-Object name -eq 'submissions'
} catch { throw 'Invalid storage configuration' }
if (!$storageIdentity.credentials[0].secretKey -or !$storageIdentity.credentials[0].accessKey) {
    throw 'Missing storage credentials'
}
$env:SUBMISSION_S3_CONFIG = $configPath
$env:SUBMISSION_UPLOAD_ORIGIN = 'http://127.0.0.1:9000'
$env:S3_ENDPOINT = $env:SUBMISSION_UPLOAD_ORIGIN
$env:S3_REGION = 'us-east-1'
$env:S3_FORCE_PATH_STYLE = 'true'
$env:S3_BUCKET = $bucketName
$env:S3_ACCESS_KEY_ID = $storageIdentity.credentials[0].accessKey
$env:S3_SECRET_ACCESS_KEY = $storageIdentity.credentials[0].secretKey
Remove-Variable storageIdentity
$env:CLAMAV_HOST = '127.0.0.1'
$env:CLAMAV_PORT = '3310'
