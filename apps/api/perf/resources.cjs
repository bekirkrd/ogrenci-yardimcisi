// Called only after load.cjs has checked the isolated endpoints.
const { PrismaClient } = require('@prisma/client');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

module.exports = async function resources(verify) {
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set('connection_limit', '1');
  const db = new PrismaClient({ datasourceUrl: url.href });
  const stats = {};
  const add = (key, n) => (stats[key] ??= []).push(n);
  async function probe(phase) {
    const start = performance.now();
    const [r] = await db.$queryRaw`
      SELECT count(*) FILTER (WHERE wait_event_type='Lock')::int AS locks,
        count(*) FILTER (WHERE wait_event_type='IO')::int AS io,
        extract(epoch from clock_timestamp()-statement_timestamp())::float8*1000 AS ms
      FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()`;
    add(phase + 'RoundTripMs', performance.now() - start);
    add(phase + 'ServerProbeMs', r.ms);
    add(phase + 'LockWaiters', r.locks);
    add(phase + 'IoWaiters', r.io);
  }
  await db.$connect();
  await db.$queryRaw`SELECT 1`;
  async function control(phase) {
    for (let i = 0; i < 6; i++) {
      await probe(phase);
      const t = performance.now();
      await verify();
      add(phase + 'ArgonMs', performance.now() - t);
    }
  }
  await control('before');
  const proc = spawn(
    process.env.DOCKER_BIN || 'docker',
    [
      'stats',
      '--format',
      '{{.Name}} {{.CPUPerc}} {{.MemUsage}}',
      'p13lab-94cb-pg',
      'p13r2-94cb-redis',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const m = line.match(/(pg|redis) ([\d.]+)% ([\d.]+)([KMG]iB)/i);
    if (m) {
      add(m[1] + 'CpuPct', Number(m[2]));
      add(
        m[1] + 'MiB',
        Number(m[3]) * { KiB: 1 / 1024, MiB: 1, GiB: 1024 }[m[4]],
      );
    }
  });
  let busy = false,
    pending = Promise.resolve(),
    last = performance.now(),
    cpu = process.cpuUsage();
  const timer = setInterval(() => {
    const next = process.cpuUsage(),
      now = performance.now();
    add(
      'nodeCorePct',
      (next.user + next.system - cpu.user - cpu.system) / (10 * (now - last)),
    );
    cpu = next;
    last = now;
    add('nodeRSSMiB', process.memoryUsage.rss() / 1048576);
    add('hostFreeMiB', os.freemem() / 1048576);
    if (busy) return;
    busy = true;
    pending = probe('load')
      .catch(() => add('probeFailures', 1))
      .finally(() => {
        busy = false;
      });
  }, 250);
  return async () => {
    clearInterval(timer);
    proc.kill();
    await pending;
    await control('after');
    await db.$disconnect();
    console.log(
      'RESOURCE host',
      os.cpus().length,
      Math.round(os.totalmem() / 1048576),
    );
    for (const [key, a] of Object.entries(stats)) {
      a.sort((a, b) => a - b);
      console.log(
        'RESOURCE',
        key,
        a.length,
        ...[0, 0.5, 0.95, 1].map((p) =>
          a[Math.ceil(p * (a.length - 1))].toFixed(2),
        ),
      );
    }
    if (stats.probeFailures || !stats.pgCpuPct || !stats.redisCpuPct)
      throw Error('Incomplete measurements');
  };
};
