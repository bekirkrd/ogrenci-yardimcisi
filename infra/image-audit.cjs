// Read-only scan of deployed image layers and upstream alternatives.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const d = process.env.DOCKER_BIN || 'docker';
const scanner = 'aquasec/trivy:0.69.3';
const cache = process.env.P13_TRIVY_CACHE || 'phase13-scan-cache';
if (!/^phase13-scan-cache(?:-[0-9a-f]{12})?$/.test(cache)) {
  throw Error('Unexpected cache name');
}
const cacheMount = cache + ':/root/.cache/trivy';
const db = JSON.parse(
  execFileSync(
    d,
    [
      'run',
      '--rm',
      '--network',
      'none',
      '-v',
      cacheMount + ':ro',
      '--entrypoint',
      'cat',
      scanner,
      '/root/.cache/trivy/db/metadata.json',
    ],
    { encoding: 'utf8' },
  ),
);
if (!Number.isFinite(Date.parse(db.NextUpdate)))
  throw Error('Missing Trivy DB date');
const stale = Date.now() >= Date.parse(db.NextUpdate);
if (stale)
  console.warn(
    'Expired Trivy database. Diagnostic results only.',
    db.UpdatedAt,
  );
const flags = [
  '--skip-db-update',
  '--scanners',
  'vuln',
  '--severity',
  'MEDIUM,HIGH,CRITICAL',
  '--format',
  'json',
];
async function scan(image, local) {
  const localId = local
    ? execFileSync(d, ['image', 'inspect', '--format', '{{.Id}}', image], {
        encoding: 'utf8',
      }).trim()
    : undefined;
  const run = ['run', '--rm', '-v', cacheMount];
  const args = local
    ? [
        ...run,
        '--network',
        'none',
        '-i',
        '--entrypoint',
        'sh',
        scanner,
        '-c',
        'cat >/tmp/image.tar && trivy image ' +
          flags.join(' ') +
          ' --input /tmp/image.tar',
      ]
    : [...run, scanner, 'image', ...flags, '--image-src', 'remote', image];
  const child = spawn(d, args);
  let exported;
  let data = '';
  child.stdout.on('data', (b) => (data += b));
  child.stderr.resume();
  if (local) {
    const s = spawn(d, ['image', 'save', localId]);
    exported = new Promise((resolve) => s.on('close', resolve));
    s.stderr.resume();
    s.stdout.pipe(child.stdin);
    child.stdin.on('error', () => {});
  }
  await new Promise((resolve, reject) =>
    child.on('close', (code) =>
      code !== 0 ? reject(Error('scan failed ' + image)) : resolve(),
    ),
  );
  if (local && (await exported) !== 0) throw Error('Export failed ' + image);
  const report = JSON.parse(data);
  const rows = (report.Results || []).flatMap((r) =>
    (r.Vulnerabilities || []).map((v) => [
      v.Severity,
      v.VulnerabilityID,
      v.PkgName,
      v.InstalledVersion,
      v.FixedVersion || '',
      v.Status || '',
      r.Type,
    ]),
  );
  if (
    rows.some(([severity]) => severity === 'HIGH' || severity === 'CRITICAL')
  ) {
    process.exitCode = 1;
  }
  const digest = report.Metadata.RepoDigests?.[0] || report.Metadata.ImageID;
  if (!report.Results?.length) throw Error('empty scan ' + image);
  const name = image.replace(/[^\w.-]/g, '_');
  const folder = 'docs/image-audit/' + auditRun;
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(
    folder + '/' + name + '.json',
    JSON.stringify(
      {
        image,
        localId,
        scanner,
        dbUpdatedAt: db.UpdatedAt,
        dbNextUpdate: db.NextUpdate,
        staleAtScan: Date.now() >= Date.parse(db.NextUpdate),
        scannedAt: new Date().toISOString(),
        digest,
        columns: [
          'severity',
          'id',
          'package',
          'installed',
          'fix',
          'status',
          'type',
        ],
        rows,
      },
      null,
      0,
    ) + '\n',
  );
  console.log(
    image,
    rows.length,
    rows.filter((x) => x[0] === 'CRITICAL').length,
    rows.filter((x) => x[4]).length,
    digest,
  );
}
const auditRun = new Date().toISOString().replace(/[:.]/g, '-');
(async () => {
  const local = process.argv.length === 2 || process.argv[2] === '--local';
  const images =
    process.argv.length === 2
      ? [
          ...new Set(
            execFileSync(d, ['ps', '--format', '{{.Image}}'], {
              encoding: 'utf8',
            })
              .trim()
              .split(/\r?\n/),
          ),
        ]
      : process.argv.slice(local ? 3 : 2);
  for (const image of images) {
    if (
      !/^(redis|postgres|clamav\/clamav|chrislusf\/seaweedfs|axllent\/mailpit|local\/student-(postgres|redis|mailpit|clamav))[:@]/.test(
        image,
      )
    )
      throw Error('Unexpected image name. Supply explicit service images.');
    try {
      await scan(image, local);
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    }
  }
  if (Date.now() >= Date.parse(db.NextUpdate)) process.exitCode = 1;
})();
