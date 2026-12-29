// Independent test schemas on one disposable Postgres and three isolated Redis DBs.
const { execFileSync, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
assert.equal(process.env.LOAD_FIXTURE, 'isolated');
const root = path.resolve(__dirname, '..');
const env = {};
for (const [key, value] of Object.entries(process.env)) {
  if (
    /^(path|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|comspec|pathext|programfiles|number_of_processors|processor_architecture|os|docker_bin)$/i.test(
      key,
    )
  )
    env[key] = value;
}
const docker = (args, extra = {}) =>
  execFileSync(env.DOCKER_BIN || 'docker', args, {
    env: { ...env, ...extra },
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 60000,
  }).trim();
const ids = [];
const secret = () => randomBytes(32).toString('hex');
const pass = secret();
function start(image, port) {
  const pg = port === 5432;
  const id = docker(
    [
      'run',
      '--pull=never',
      '--rm',
      '-d',
      '-p',
      '127.0.0.1::' + port,
      ...(pg ? ['-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_USER=student'] : []),
      image,
    ],
    pg ? { POSTGRES_PASSWORD: pass } : {},
  );
  assert.match(id, /^[a-f0-9]{64}$/);
  ids.push(id);
  const endpoint = docker(['port', id, String(port)]);
  assert.match(endpoint, /^127\.0\.0\.1:\d+$/);
  return endpoint;
}
async function main() {
  const pg = start('local/student-postgres:16.16-p13r2', 5432);
  const redis = start('local/student-redis:7.4.12-p13', 6379);
  for (let n = 0; n < 60; n++) {
    try {
      docker([
        'exec',
        ids[0],
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'student',
      ]);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  let failures = 0;
  for (let n = 1; n <= 3; n++) {
    const name = 'fixture' + n;
    docker(['exec', ids[0], 'createdb', '-U', 'student', name]);
    const options = {
      cwd: root,
      env: {
        ...env,
        NODE_ENV: 'test',
        LOAD_FIXTURE: 'isolated',
        P13_SETTLE: '1',
        P13_STAGE: 'isolated',
        DATABASE_URL: 'postgresql://student:' + pass + '@' + pg + '/' + name,
        REDIS_URL: 'redis://' + redis + '/' + n,
        AUTH_ENCRYPTION_KEY: secret(),
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1',
        SMTP_FROM: 'load@example.invalid',
      },
      encoding: 'utf8',
      timeout: 240000,
    };
    const migrate = spawnSync(
      process.execPath,
      ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
      options,
    );
    assert.equal(migrate.status, 0, 'fixture migration');
    const trial = spawnSync(process.execPath, ['perf/load.cjs'], options);
    console.log('Trial', n, 'exit', trial.status);
    const output = (trial.stdout || '') + '\n' + (trial.stderr || '');
    // A thrown k6 request can end a VU early while iterations still reports 10.
    const requests = Number(/http_reqs\.+:\s*(\d+)/.exec(output)?.[1]);
    const complete = requests === 440;
    console.log('HTTP coverage', requests || 0, '/ 440');
    for (const match of output.matchAll(/\b(csrf|login|intent|dashboard|courses|assignments|submissions|message) status (\d+)\b/g)) {
      console.log('HTTP failure',match[1],match[2]);
    }
    if (!output.includes('name:login')) {
      console.log('Missing metric',trial.error?.code || trial.signal ||
        /\b(?:E[A-Z_]{3,}|MODULE_NOT_FOUND)\b/.exec(output)?.[0] || 'unknown');
    }
    for (const line of output.split(/\r?\n/)) {
      if (
        /PROFILE (preflight|lookup|cpu |lag|redis|argon|transaction|slowest)|http_req_failed\.|http_req_duration\.|name:(dashboard|login) \}|Fixture failed/.test(
          line,
        ) &&
        !/@|:\/\/|password|secret|token/i.test(line)
      )
        console.log(line);
    }
    if (trial.status !== 0 || !complete || !output.includes('name:login')) failures++;
  }
  process.exitCode = failures;
}
main()
  .catch((e) => {
    console.error('Lab failed', e.code || e.name);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const id of ids) docker(['rm', '-fv', id]);
  });
