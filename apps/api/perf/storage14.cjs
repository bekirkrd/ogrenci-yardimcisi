const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { S3Client, CreateBucketCommand } = require('@aws-sdk/client-s3');
const docker = (args, input) =>
  execFileSync(process.env.DOCKER_BIN || 'docker', args, {
    input,
    encoding: 'utf8',
    timeout: 30000,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
let id;
exports.stop = () => {
  if (id) docker(['stop', id]);
  id = undefined;
};
exports.start = async (loadTest = false, source = false) => {
  assert.equal(
    loadTest ? process.env.LOAD_FIXTURE : process.env.BROWSER_FIXTURE,
    'isolated',
  );
  if (source) assert.equal(process.env.RECOVERY_FIXTURE, 'isolated');
  const image = source
    ? 'chrislusf/seaweedfs:4.17'
    : 'chrislusf/seaweedfs@sha256:99e4fa17c0e5e449e75faa67957a6216b4c342f9c5ab868474c25d5f028c3aef';
  const stage = loadTest && process.env.P13_STAGE === 'isolated';
  const av = stage ? 'oy-p13-stage27x' : 'p14-av-94cb';
  const avPort = stage ? '49179' : '43143';
  assert.equal(docker(['port', av, '3310']), '127.0.0.1:' + avPort);
  const version = docker([
    'exec',
    av,
    'sh',
    '-c',
    'echo VERSION | nc -w 3 127.0.0.1 3310',
  ]);
  assert(
    version.startsWith('ClamAV ') &&
      version === docker(['exec', av, 'freshclam', '--version']),
  );
  const port = loadTest ? 45342 : 43142;
  const endpoint = 'http://127.0.0.1:' + port;
  const credentials = {
    accessKeyId: randomUUID().replaceAll('-', '').slice(0, 20),
    secretAccessKey: randomUUID(),
  };
  Object.assign(process.env, {
    S3_ENDPOINT: endpoint,
    S3_ACCESS_KEY_ID: credentials.accessKeyId,
    S3_SECRET_ACCESS_KEY: credentials.secretAccessKey,
    S3_REGION: 'us-east-1',
    CLAMAV_HOST: '127.0.0.1',
    CLAMAV_PORT: avPort,
  });
  id = docker([
    'run',
    '--rm',
    '--pull=never',
    '-d',
    '--memory',
    '512m',
    '-p',
    '127.0.0.1:' + port + ':8333',
    '--entrypoint',
    'sh',
    image,
    '-c',
    'until test -f /dev/shm/ready; do sleep 1; done; exec weed server -dir=/data -ip=127.0.0.1 -ip.bind=0.0.0.0 -volume.max=12 -s3 -s3.iam=false -s3.config=/dev/shm/config -s3.allowedOrigins=http://127.0.0.1:43140',
  ]);
  docker(
    [
      'exec',
      '-i',
      id,
      'sh',
      '-c',
      'umask 077; cat >/dev/shm/config && touch /dev/shm/ready',
    ],
    JSON.stringify({
      identities: [
        {
          name: 'fixture',
          credentials: [
            {
              accessKey: credentials.accessKeyId,
              secretKey: credentials.secretAccessKey,
            },
          ],
          actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
        },
      ],
    }),
  );
  for (let retry = 0; retry < 45; retry++) {
    await new Promise((r) => setTimeout(r, 1000));
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(2000),
    }).catch(() => null);
    if (!res || res.status >= 500) continue;
    assert.equal(res.status, 403);
    const s3 = new S3Client({
      endpoint,
      region: 'us-east-1',
      credentials,
      forcePathStyle: true,
    });
    try {
      await s3.send(new CreateBucketCommand({ Bucket: process.env.S3_BUCKET }));
    } finally {
      s3.destroy();
    }
    console.log('scanner version and private bucket PASS');
    return;
  }
  throw Error('Fixture unavailable');
};
