// Only a new, disposable Redis on an automatically allocated loopback port.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const current = require('bullmq');
const Redis = require('ioredis');
const docker = (...args) =>
  execFileSync(process.env.DOCKER_BIN || 'docker', args, {
    encoding: 'utf8',
    timeout: 30000,
  }).trim();

// Only closed queues, unique names and fresh Redis instances created below.
async function transfer(name, from, to) {
  const source = new Redis(from, '127.0.0.1');
  const target = new Redis(to, '127.0.0.1');
  const pattern = 'bull:' + name + ':*';
  try {
    const keys = (await source.keys(pattern)).sort();
    assert(keys.length > 0);
    assert.equal((await target.keys(pattern)).length, 0);
    for (const k of keys) {
      const expires = await source.pexpiretime(k);
      assert(expires === -1 || expires > Date.now());
      const data = await source.dumpBuffer(k);
      assert(data);
      if (expires === -1) await target.restore(k, 0, data);
      else await target.restore(k, expires, data, 'ABSTTL');
      assert.equal(await target.pexpiretime(k), expires);
      assert.equal(await target.type(k), await source.type(k));
    }
    assert.deepEqual((await target.keys(pattern)).sort(), keys);
    console.log('Transferred', keys.length, 'isolated keys, expiry verified');
  } finally {
    source.disconnect();
    target.disconnect();
  }
}
async function trial(version, [port, candidate, rollback]) {
  const legacy = require(
    '../../../node_modules/.pnpm/bullmq@' + version + '/node_modules/bullmq',
  );
  const name = 'p13-' + randomUUID();
  const opts = { connection: { host: '127.0.0.1', port } };
  const handles = [];
  const track = (handle) => (handles.push(handle), handle);
  async function until(check) {
    for (let n = 0; n < 300; n++) {
      if (await check()) return;
      await sleep(100);
    }
    throw Error('Queue state timeout');
  }
  try {
    const old = track(new legacy.Queue(name, opts));
    const failed = await old.add('retry', { n: 1 }, { attempts: 1 });
    const first = track(
      new legacy.Worker(
        name,
        async () => {
          throw Error('synthetic');
        },
        opts,
      ),
    );
    await until(async () => (await failed.getState()) === 'failed');
    await first.close();
    handles.pop();
    const waiting = await old.add('waiting', { n: 2 });
    const delayed = await old.add('delayed', { n: 3 }, { delay: 10000 });
    const sentinel = 'bull:' + name + ':test-expiry';
    await (await old.client).set(sentinel, 'fixture', 'PX', 180000);
    await old.close();
    handles.pop();
    await transfer(name, port, candidate);
    const targetOpts = { connection: { host: '127.0.0.1', port: candidate } };
    const next = track(new current.Queue(name, targetOpts));
    const jobs = await Promise.all(
      [failed, waiting, delayed].map((j) => next.getJob(j.id)),
    );
    assert.deepEqual(await Promise.all(jobs.map((j) => j.getState())), [
      'failed',
      'waiting',
      'delayed',
    ]);
    await jobs[0].retry();
    const seen = [];
    track(
      new current.Worker(
        name,
        async (j) => {
          seen.push(j.data.n);
        },
        targetOpts,
      ),
    );
    await until(async () => (await next.getCompletedCount()) === 3);
    assert.deepEqual(seen.sort(), [1, 2, 3]);
    assert.equal(await next.getFailedCount(), 0);
    while (handles.length) await handles.pop().close();
    await transfer(name, candidate, rollback);
    const back = track(
      new legacy.Queue(name, {
        connection: { host: '127.0.0.1', port: rollback },
      }),
    );
    assert.equal(await back.getCompletedCount(), 3);
    for (const job of jobs) {
      const restored = await back.getJob(job.id);
      assert.deepEqual(restored.data, job.data);
      assert.equal(await restored.getState(), 'completed');
    }
    assert.equal(await (await back.client).get(sentinel), 'fixture');
    console.log(version, 'to 6: waiting, delayed, failed+retry PASS');
  } finally {
    for (const h of handles.reverse()) await h.close();
  }
}
async function main() {
  assert.equal(process.env.LOAD_FIXTURE, 'isolated');
  const ids = [];
  try {
    const ports = ['redis:7', 'local/student-redis:7.4.12-p13', 'redis:7'].map(
      (image) => {
        const id = docker(
          'run',
          '--pull=never',
          '--rm',
          '-d',
          '-p',
          '127.0.0.1::6379',
          image,
        );
        assert.match(id, /^[a-f0-9]{64}$/);
        ids.push(id);
        const match = /^127\.0\.0\.1:(\d+)$/.exec(docker('port', id, '6379'));
        assert(match);
        return Number(match[1]);
      },
    );
    for (const v of ['5.58.5', '5.81.6']) await trial(v, ports);
  } finally {
    for (const id of ids) docker('stop', id);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
