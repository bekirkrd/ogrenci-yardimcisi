const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check } = require('./preflight.cjs');
const { counters, queueLag } = require('./metrics.cjs');
test('real loopback request has no credentials, payload, or URL in metrics', async (t) => {
  const server = require('node:http').createServer((req, res) =>
    res.writeHead(503).end(),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = server.address().port,
    stats = counters();
  require('./metrics.cjs').attach(stats, new WeakMap(), port);
  const marker = crypto.randomUUID();
  await fetch('http://127.0.0.1:' + port + '/auth/login?test=' + marker, {
    method: 'POST',
    headers: { Cookie: 'test=' + marker },
    body: marker,
  });
  assert(!stats.render().includes(marker));
  assert.match(stats.render(), /result="error"} 1\n/);
  assert.match(stats.render(), /operation="login",le="\+Inf"} 1\n/);
});
const crypto = require('node:crypto');
const id = () => crypto.randomUUID();
const base = { NODE_ENV: 'production', OY_STAGE: 'staging' };
const api = {
  ...base,
  DATABASE_URL:
    'postgresql://app:' +
    id() +
    '@db.internal/oy?sslmode=require&sslaccept=strict',
  REDIS_URL: 'rediss://:' + id() + '@redis.internal',
  SMTP_HOST: 'mail.internal',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: id(),
  SMTP_PASSWORD: id(),
  SMTP_FROM: 'test@example.invalid',
  APP_WEB_ORIGIN: 'https://web.internal',
  APP_WEB_ORIGINS: 'https://web.internal',
  AUTH_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  S3_REGION: 'test',
  S3_BUCKET: 'test',
  S3_ACCESS_KEY_ID: id(),
  S3_SECRET_ACCESS_KEY: id(),
  S3_ENDPOINT: 'https://files.internal',
  CLAMAV_HOST: '127.0.0.1',
  CLAMAV_PORT: '3310',
  API_LOCAL_PROXY: '1',
  PORT: '3001',
};
test('API and isolated roles', () => {
  assert.deepEqual(check('api', api), []);
  assert.deepEqual(
    check('reports', {
      ...base,
      DATABASE_URL: api.DATABASE_URL,
      REDIS_URL: api.REDIS_URL,
    }),
    [],
  );
  assert.deepEqual(
    check('web', {
      ...base,
      NEXT_PUBLIC_API_URL: 'https://api.internal',
      SUBMISSION_UPLOAD_ORIGIN: api.S3_ENDPOINT,
    }),
    [],
  );
  assert(check('web', api).includes('web_secrets'));
  assert(
    check('notifications', { ...api, SMTP_PASSWORD: '' }).includes(
      'SMTP_PASSWORD',
    ),
  );
});
for (const [key, value] of Object.entries({
  NODE_ENV: 'test',
  OY_STAGE: 'demo',
  REDIS_URL: 'redis://redis.internal',
  DATABASE_URL: api.DATABASE_URL + '&sslaccept=accept_invalid_certs',
  APP_WEB_ORIGINS: '*',
  S3_ENDPOINT: 'http://files.internal',
  API_LOCAL_PROXY: '0',
  AUTH_ENCRYPTION_KEY: id(),
  CLAMAV_HOST: 'public',
  ICU_FIXTURE: 'isolated',
})) {
  test('reject ' + key + ' without disclosing values', () => {
    const errors = check('api', { ...api, [key]: value });
    assert.deepEqual(errors, [key === 'ICU_FIXTURE' ? 'test_flags' : key]);
  });
}
test('aggregate histogram and server failures', () => {
  const c = counters();
  c.observe(true, 200, 0.25);
  c.observe(true, 500, 0.4);
  c.observe(false, 403, 1);
  const output = c.render();
  assert.match(output, /operation="login",le="0.3"} 1\n/);
  assert.match(output, /operation="login",le="\+Inf"} 2\n/);
  assert.match(output, /result="error"} 1\n/);
});
test('empty and delayed queues or missing timestamps', () => {
  assert.equal(queueLag(5000, null, 0), 0);
  assert.equal(queueLag(5000, '1000', 1), 4);
  assert.throws(() => queueLag(5000, null, 1));
});
