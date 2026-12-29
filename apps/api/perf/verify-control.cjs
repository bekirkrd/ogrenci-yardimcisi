// No HTTP, database, Redis or real accounts. Same parameters as load.cjs.
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const argon = require('argon2');
const { verifyPassword } = require('../dist/src/auth/password-verify');
const { PASSWORD_HASH_OPTIONS } = require('../dist/src/auth/auth.service');
const assert = require('node:assert/strict');
function cpu() {
  const times = os.cpus().map((c) => c.times);
  return {
    idle: times.reduce((sum, t) => sum + t.idle, 0),
    total: times.flatMap(Object.values).reduce((a, b) => a + b, 0),
  };
}
async function main() {
  assert.equal(process.env.LOAD_FIXTURE, 'isolated');
  const password = randomUUID();
  const hash = await argon.hash(password, PASSWORD_HASH_OPTIONS);
  assert(hash.startsWith('$argon2id$v=19$m=65536,t=3,p=1$'));
  const rows = [];
  for (let i = 0; i < 48; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const start = cpu();
    const usage = process.cpuUsage();
    const t = performance.now();
    assert(await verifyPassword(hash, password));
    const elapsed = performance.now() - t;
    const { user, system } = process.cpuUsage(usage);
    const end = cpu();
    const total = end.total - start.total;
    if (total <= 0) continue;
    const busy = 100 * (1 - (end.idle - start.idle) / total);
    rows.push({ elapsed, busy, cpuMs: (user + system) / 1000 });
  }
  rows.sort((a, b) => a.busy - b.busy);
  for (const [name, subset] of [
    ['lowest', rows.slice(0, 12)],
    ['highest', rows.slice(-12)],
  ]) {
    const mean = (key) =>
      Math.round(subset.reduce((s, r) => s + r[key], 0) / subset.length);
    console.log(
      name,
      'mean host %, elapsed ms, process CPU ms',
      mean('busy'),
      mean('elapsed'),
      mean('cpuMs'),
    );
  }
  console.log(
    'samples',
    rows.length,
    'slowest',
    rows.sort((a, b) => b.elapsed - a.elapsed)[0],
  );
}
main().catch(() => {
  console.error('Control failed');
  process.exitCode = 1;
});
