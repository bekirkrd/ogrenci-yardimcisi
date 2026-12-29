# Run under the same Windows account for backup and verification.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Docker,
  [Parameter(Mandatory)][string]$Source,
  [Parameter(Mandatory)][string]$Candidate,
  [Parameter(Mandatory)][string]$Rollback,
  [string]$ExistingBackup
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
if ($Source -notmatch '^[a-zA-Z0-9_-]+$') {throw 'Invalid source'}
foreach ($image in @($Candidate,$Rollback)) {
  if ($image -notmatch '^sha256:[0-9a-f]{64}$') { throw 'Use local image IDs' }
}
function Invoke-DbBinary([string]$Arguments, [byte[]]$Payload) {
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $Docker
  $p.StartInfo.Arguments = $Arguments
  $p.StartInfo.UseShellExecute = $false
  $p.StartInfo.CreateNoWindow = $true
  $p.StartInfo.RedirectStandardOutput = $true
  $p.StartInfo.RedirectStandardInput = $true
  $p.StartInfo.RedirectStandardError = $true
  $stream = New-Object IO.MemoryStream
  try {
    [void]$p.Start()
    $errors = $p.StandardError.ReadToEndAsync()
    $copy = $p.StandardOutput.BaseStream.CopyToAsync($stream)
    if ($Payload) { $p.StandardInput.BaseStream.Write($Payload,0,$Payload.Length) }
    $p.StandardInput.Close()
    if (!$p.WaitForExit(180000)) { $p.Kill(); throw 'Docker operation timed out' }
    $copy.Wait()
    if ($p.ExitCode -ne 0) {throw "Docker operation failed ($($p.ExitCode))"}
    return ,$stream.ToArray()
  } finally {
    $stream.Dispose()
    $p.Dispose()
  }
}
function Get-Checks([string]$Container) {
  $sql = @'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL timezone = 'UTC';
SET LOCAL statement_timeout = '30s';
SELECT pg_encoding_to_char(encoding),datcollate,datctype,datcollversion,datlocprovider FROM pg_database WHERE datname=current_database();
SELECT format('SELECT %L,count(*),md5(coalesce(string_agg(md5(row_to_json(x)::text),%L ORDER BY md5(row_to_json(x)::text)),%L)) FROM %I.%I x;',tablename,'','','public',tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT count(*) FROM pg_index WHERE NOT indisvalid;
SELECT count(*) FROM pg_constraint WHERE NOT convalidated;
SELECT count(*) FROM pg_largeobject_metadata;
SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;
COMMIT;
'@
  $bytes = Invoke-DbBinary "exec -i $Container psql -XAtq -v ON_ERROR_STOP=1 -U student -d student_helper" ([Text.Encoding]::UTF8.GetBytes($sql))
  $summary = [Text.Encoding]::UTF8.GetString($bytes).Trim()
  $lines = $summary -split "\r?\n"
  if ($lines.Length -lt 26 -or ($lines[-4..-1] -join '') -ne '0000') { throw 'Unexpected database state' }
  return $summary
}
$before = Get-Checks $Source
$root = Join-Path $env:LOCALAPPDATA 'ogrenci-yardimcisi\dev\backups'
[void][IO.Directory]::CreateDirectory($root)
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if (!$ExistingBackup) {
  $file = Join-Path $root ('faz13-'+[guid]::NewGuid().ToString('N')+'.dump.dpapi')
  $raw = Invoke-DbBinary "exec $Source pg_dump -Fc --lock-wait-timeout=5s -U student -d student_helper" $null
  try {
    if ([Text.Encoding]::ASCII.GetString($raw,0,5) -ne 'PGDMP') {throw 'Invalid archive'}
    $encrypted = [Security.Cryptography.ProtectedData]::Protect($raw,$null,$scope)
    [IO.File]::WriteAllBytes($file,$encrypted)
    Write-Output "Backup $([IO.Path]::GetFileName($file))"
  } finally { [Array]::Clear($raw,0,$raw.Length) }
} else {
  if ($ExistingBackup -notmatch '^faz13-[a-f0-9]{32}\.dump\.dpapi$') {throw 'Unexpected file name'}
  $file = Join-Path $root $ExistingBackup
}
$archive = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,$scope)
try {
  foreach ($image in @($Candidate,$Rollback)) {
    $id = & $Docker run -d --network none --log-driver none --read-only --tmpfs /var/lib/postgresql/data:rw,uid=999,gid=999,mode=0700,size=256m --tmpfs /var/run/postgresql:rw,uid=999,gid=999,mode=0770 --tmpfs /tmp:rw,mode=1777 -e POSTGRES_USER=student -e POSTGRES_DB=student_helper -e POSTGRES_PASSWORD_FILE=/proc/sys/kernel/random/uuid $image
    if ($LASTEXITCODE -or $id -notmatch '^[0-9a-f]{64}$') {throw 'Isolated launch failed'}
    try {
      $ready=$false
      for ($i=0;$i -lt 60;$i++) {
        Start-Sleep 1
        & $Docker exec $id pg_isready -h 127.0.0.1 -U student -d student_helper 2>$null | Out-Null
        if (!$LASTEXITCODE) { $ready=$true;break }
      }
      if (!$ready) {throw 'Isolated database not ready'}
      [void](Invoke-DbBinary "exec -i $id pg_restore --exit-on-error --single-transaction -U student -d student_helper" $archive)
      if ((Get-Checks $id) -cne $before) {throw 'Restore comparison failed'}
      Write-Output "Full restore and table comparison passed $image"
    } finally {& $Docker stop $id | Out-Null}
  }
  if ((Get-Checks $Source) -cne $before) {throw 'Source changed during verification'}
  Write-Output "Source unchanged, tables=$((($before -split '\n').Length)-5)"
} finally { [Array]::Clear($archive,0,$archive.Length) }

