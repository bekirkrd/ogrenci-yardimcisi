// Run only against a dedicated local fixture. Feed synthetic credentials via stdin.
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { AppModule } = require('../dist/src/app.module');
const { PrismaService } = require('../dist/src/prisma.service');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const argon = require('argon2');
const fs = require('node:fs');
const apps = [];
const login = new (require('node:async_hooks').AsyncLocalStorage)();
const samples = [];
const os = require('node:os');
let activeLogins = 0;
function cpu() {
  return os.cpus().reduce(
    (acc, core) => {
      acc.idle += core.times.idle;
      acc.total += Object.values(core.times).reduce((a, b) => a + b, 0);
      return acc;
    },
    { idle: 0, total: 0 },
  );
}
// Observe a quiet start before k6, never skip a slow sample once it starts.
async function settle() {
  const { setTimeout: wait } = require('node:timers/promises');
  let before = cpu(),
    quiet = 0,
    used = 100;
  for (let seconds = 1; seconds <= 60; seconds++) {
    await wait(1000);
    const next = cpu();
    used =
      100 *
      (1 - (next.idle - before.idle) / Math.max(1, next.total - before.total));
    before = next;
    quiet = used < 30 ? quiet + 1 : 0;
    if (quiet >= 4 || seconds === 60) {
      console.log('PROFILE preflight', {
        seconds,
        quiet,
        cpu: Math.round(used),
      });
      return;
    }
  }
}
function measure(obj, method, key) {
  const original = obj[method];
  obj[method] = function (...args) {
    const row = login.getStore();
    if (!row) return original.apply(this, args);
    const start = performance.now();
    return original.apply(this, args).finally(() => {
      row[key] += performance.now() - start;
    });
  };
}
function report() {
  if (!samples.length) return;
  for (const key of Object.keys(samples[0])) {
    const values = samples.map((row) => row[key]).sort((a, b) => a - b);
    const mid = (values.length - 1) / 2;
    console.log(
      'PROFILE',
      key,
      'median',
      ((values[Math.floor(mid)] + values[Math.ceil(mid)]) / 2).toFixed(1),
      'max',
      values.at(-1).toFixed(1),
    );
  }
  console.log(
    'PROFILE slowest',
    JSON.stringify(samples.sort((a, b) => b.total - a.total)[0], (k, v) =>
      typeof v === 'number' ? Math.round(v) : v,
    ),
  );
  console.log(
    'PROFILE samples',
    samples
      .map((r) =>
        [r.index, r.argon, r.redis, r.transaction, r.total, r.cpu, r.lag]
          .map(Math.round)
          .join('/'),
      )
      .join(' '),
  );
}
async function run() {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.LOAD_FIXTURE !== 'isolated'
  )
    throw Error();
  for (const name of ['DATABASE_URL', 'REDIS_URL']) {
    const u = new URL(process.env[name]);
    if (u.hostname !== '127.0.0.1' || Number(u.port) < 10240) throw Error();
  }
  process.env.APP_WEB_ORIGINS = 'http://localhost:3000';
  Object.assign(process.env, {
    S3_ENDPOINT: 'http://127.0.0.1:1',
    S3_BUCKET: 'synthetic-only',
    S3_ACCESS_KEY_ID: randomUUID(),
    S3_SECRET_ACCESS_KEY: randomUUID(),
    S3_FORCE_PATH_STYLE: 'true',
  });
  await require('./storage14.cjs').start(true);
  const hosts = [];
  const verifier = require('../dist/src/auth/password-verify');
  // Only this isolated test process can select the pre-change implementation.
  if (process.argv.includes('--baseline'))
    verifier.verifyPassword = argon.verify;
  measure(verifier, 'verifyPassword', 'argon');
  for (let i = 0; i < 2; i++) {
    const app = await NestFactory.create(AppModule, {
      logger: false,
      abortOnError: false,
    });
    apps.push(app);
    const { RedisService } = require('../dist/src/redis.service');
    measure(app.get(RedisService), 'allowLogin', 'redis');
    measure(app.get(PrismaService), 'recordLogin', 'transaction');
    app.use('/auth/login', (_req, res, next) => {
      const start = performance.now();
      const initial = cpu();
      const nodeStart = process.cpuUsage();
      let last = start;
      const row = {
        lookup: 0,
        redis: 0,
        argon: 0,
        transaction: 0,
        total: 0,
        index: samples.length,
        concurrent: ++activeLogins,
        cpu: 0,
        lag: 0,
        freeMB: os.freemem() / 1048576,
      };
      const tick = setInterval(() => {
        const now = performance.now();
        row.lag = Math.max(row.lag, now - last - 20);
        last = now;
      }, 20);
      res.once('finish', () => {
        clearInterval(tick);
        activeLogins--;
        row.total = performance.now() - start;
        const used = process.cpuUsage(nodeStart);
        row.nodeCpuMs = (used.user + used.system) / 1000;
        const end = cpu();
        row.cpu =
          100 *
          (1 -
            (end.idle - initial.idle) / Math.max(1, end.total - initial.total));
        row.nodeHostPct =
          (100 * row.nodeCpuMs) / (os.cpus().length * row.total);
        samples.push(row);
      });
      login.run(row, next);
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    const { HealthService } = require('../dist/src/health.service');
    const readiness = await app.get(HealthService).ready();
    if (readiness.status !== 'ok') throw Error('Unhealthy test services');
    const { AuthService } = require('../dist/src/auth/auth.service');
    measure(app.get(AuthService), 'loginLookup', 'lookup');
    await app.get(AuthService).warmLoginLookup();
    await app.listen(0, '127.0.0.1');
    hosts.push(
      'http://host.docker.internal:' + app.getHttpServer().address().port,
    );
  }
  const db = apps[0].get(PrismaService);
  const course = await db.course.create({
    data: { code: randomUUID().slice(0, 16), title: 'Synthetic' },
  });
  const assignment = await db.assignment.create({
    data: {
      courseId: course.id,
      title: 'Synthetic',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
  });
  const users = [];
  const password = randomUUID(),
    passwordHash = await argon.hash(
      password,
      require('../dist/src/auth/auth.service').PASSWORD_HASH_OPTIONS,
    );
  for (let i = 0; i < 10; i++) {
    const email = randomUUID() + '@example.invalid';
    const user = await db.user.create({
      data: {
        email,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        displayName: 'Synthetic',
      },
    });
    await db.courseEnrollment.create({
      data: { courseId: course.id, userId: user.id },
    });
    const ticket = await db.supportTicket.create({
      data: { studentId: user.id, subject: 'Synthetic', category: 'OTHER' },
    });
    users.push({ email, ticket: ticket.id, clientId: randomUUID() });
  }
  const input =
    'const fixture=' +
    JSON.stringify({ hosts, password, users, id: assignment.id }) +
    ';\n' +
    fs.readFileSync(__dirname + '/normal.js', 'utf8');
  const finishProbe = process.argv.includes('--diagnose')
    ? await require('./resources.cjs')(async () => {
        if (!(await verifier.verifyPassword(passwordHash, password)))
          throw Error('Verification failed');
      })
    : null;
  if (process.env.P13_SETTLE === '1') await settle();
  const child = spawn(
    process.env.DOCKER_BIN || 'docker',
    [
      'run',
      '-i',
      '--log-driver=none',
      '--rm',
      ...(process.env.P13_SETTLE === '1' ? ['-e', 'GOMAXPROCS=2'] : []),
      'grafana/k6:1.3.0',
      'run',
      '--quiet',
      '--no-usage-report',
      '-',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  child.stdin.end(input);
  try {
    process.exitCode = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => resolve(code ?? 1));
    });
    report();
  } finally {
    if (finishProbe) await finishProbe();
  }
}
run()
  .catch((e) => {
    console.error('Fixture failed', e.name, e.code);
    process.exitCode = 1;
  })
  .finally(() => Promise.all(apps.map((a) => a.close())))
  .finally(() => require('./storage14.cjs').stop());
