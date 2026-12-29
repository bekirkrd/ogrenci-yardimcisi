// Only synthetic records and disposable loopback services. No production endpoints.
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const Redis = require('ioredis');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');
const storage = require('./storage14.cjs');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const docker = (...args) =>
  execFileSync(process.env.DOCKER_BIN || 'docker', args, {
    encoding: 'utf8',
    timeout: 60000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const containers = new Set();
function start(image, ports, args = []) {
  const id = docker(
    'run',
    '--pull=never',
    '-d',
    ...ports.flatMap((p) => ['-p', '127.0.0.1::' + p]),
    ...args,
    image,
  );
  containers.add(id);
  return id;
}
function port(id, p) {
  const address = docker('port', id, String(p));
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  return Number(address.split(':')[1]);
}
async function redis() {
  const clients = [];
  try {
    for (const image of [
      'redis:7',
      'local/student-redis:7.4.12-p13',
      'redis:7',
    ]) {
      const id = start(image, [6379]);
      const client = new Redis(port(id, 6379), '127.0.0.1', {
        maxRetriesPerRequest: 5,
      });
      clients.push(client);
      client.on('error', () => {});
      assert.equal(await client.ping(), 'PONG');
    }
    const key = randomUUID(),
      value = randomBytes(64);
    await clients[0].set(key, value, 'PX', 120000);
    for (let i = 1; i < 3; i++) {
      const src = clients[i - 1],
        dest = clients[i];
      const dump = await src.dumpBuffer(key),
        ttl = await src.pttl(key);
      assert(ttl > 0);
      await dest.restore(key, ttl, dump);
      assert.deepEqual(await dest.getBuffer(key), value);
      assert((await dest.pttl(key)) > 0 && (await dest.pttl(key)) <= ttl);
    }
    console.log('Redis binary + TTL forward/reverse PASS');
  } finally {
    clients.forEach((c) => c.disconnect());
  }
}
async function mail() {
  const subject = randomUUID(),
    text = 'Sentetik I İ ı i ' + randomUUID();
  for (let i = 0; i < 3; i++) {
    const image =
      i === 1 ? 'local/student-mailpit:v1.35.1-p13' : 'axllent/mailpit:v1.35.1';
    const id = start(image, [1025, 8025], ['-e', 'MP_DATABASE=/tmp/mail.db']);
    if (i > 0) {
      docker('stop', id);
      docker('cp', backup, id + ':/tmp/mail.db');
      docker('start', id);
    }
    const api = 'http://127.0.0.1:' + port(id, 8025) + '/api/v1/';
    for (let j = 0; j < 30; j++) {
      if ((await fetch(api + 'messages').catch(() => null))?.ok) break;
      await wait(500);
    }
    if (!i)
      await require('nodemailer')
        .createTransport({
          host: '127.0.0.1',
          port: port(id, 1025),
          secure: false,
        })
        .sendMail({
          from: 'lab@example.invalid',
          to: 'test@example.invalid',
          subject,
          text,
        });
    const list = await (await fetch(api + 'messages')).json();
    const item = list.messages.find((m) => m.Subject === subject);
    assert(item);
    const message = await (await fetch(api + 'message/' + item.ID)).json();
    assert.equal(message.Text.trim(), text);
    docker('stop', id);
    if (i < 2) docker('cp', id + ':/tmp/mail.db', backup);
  }
  console.log('Mailpit SMTP + SQLite restore PASS');
}
async function objects() {
  const Key = randomUUID(),
    expected = randomBytes(187687);
  let copy = expected;
  for (let i = 0; i < 3; i++) {
    process.env.S3_BUCKET = 'lab-' + randomUUID();
    await storage.start(true, i !== 1);
    const client = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
      region: 'us-east-1',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
      },
    });
    try {
      const args = { Bucket: process.env.S3_BUCKET, Key };
      await client.send(
        new PutObjectCommand({
          ...args,
          Body: copy,
          ContentType: 'application/octet-stream',
        }),
      );
      const result = await client.send(new GetObjectCommand(args));
      copy = Buffer.from(await result.Body.transformToByteArray());
      assert.deepEqual(copy, expected);
      assert.equal(result.ContentType, 'application/octet-stream');
      assert.equal(
        (await fetch(process.env.S3_ENDPOINT + '/' + args.Bucket + '/' + Key))
          .status,
        403,
      );
    } finally {
      client.destroy();
      storage.stop();
    }
  }
  console.log('SeaweedFS object restore + private access PASS');
}
assert.equal(process.env.RECOVERY_FIXTURE, 'isolated');
assert.equal(process.env.LOAD_FIXTURE, 'isolated');
const backup = require('node:path').join(
  require('node:os').tmpdir(),
  randomUUID() + '.db',
);
(async () => {
  for (const test of [redis, mail, objects]) {
    try {
      await test();
    } catch (e) {
      console.log(
        test.name,
        'FAIL',
        e.name,
        e.code,
        e.stack.split('\n').find((x) => x.includes('recovery-lab.cjs')),
      );
      process.exitCode = 1;
    } finally {
      storage.stop();
      for (const id of containers) docker('rm', '-fv', id);
      containers.clear();
    }
  }
})();
