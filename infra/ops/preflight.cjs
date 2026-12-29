const fs = require('node:fs');
const path = require('node:path');
const entries = {
  api: 'apps/api/dist/src/main.js',
  notifications: 'apps/api/dist/src/notifications/worker.js',
  reports: 'apps/api/dist/src/admin/worker.js',
  web: 'apps/web/.next/BUILD_ID',
};
function check(role, e) {
  const errors = new Set();
  const need = (k, ok) => {
    if (!ok) errors.add(k);
  };
  const requireKeys = (...keys) => keys.forEach((k) => need(k, e[k]?.trim()));
  function url(key, protocols) {
    try {
      const u = new URL(e[key]);
      need(
        key,
        protocols.includes(u.protocol) &&
          u.hostname &&
          !u.hash &&
          !/(^localhost$|\.invalid$|\.localhost$|^127\.|^\[::1\]$)/i.test(
            u.hostname,
          ),
      );
      return u;
    } catch {
      errors.add(key);
      return null;
    }
  }
  function origin(key) {
    const u = url(key, ['https:']);
    need(key, u && u.origin === e[key]);
  }
  need('role', Object.hasOwn(entries, role));
  need('NODE_ENV', e.NODE_ENV === 'production');
  need('OY_STAGE', ['staging', 'production'].includes(e.OY_STAGE));
  need(
    'test_flags',
    !Object.keys(e).some(
      (k) =>
        k.endsWith('_FIXTURE') ||
        [
          'ICU_COMPAT_SEARCH',
          'RUN_SERVICE_INTEGRATION_TESTS',
          'NODE_TLS_REJECT_UNAUTHORIZED',
        ].includes(k),
    ),
  );
  if (role === 'web') {
    origin('NEXT_PUBLIC_API_URL');
    origin('SUBMISSION_UPLOAD_ORIGIN');
    need(
      'web_secrets',
      ![
        'DATABASE_URL',
        'AUTH_ENCRYPTION_KEY',
        'S3_SECRET_ACCESS_KEY',
        'REDIS_URL',
        'SMTP_PASSWORD',
      ].some((k) => k in e),
    );
  } else {
    const pg = url('DATABASE_URL', ['postgresql:', 'postgres:']);
    need(
      'DATABASE_URL',
      pg?.username &&
        pg.password &&
        pg.pathname.length > 1 &&
        pg.searchParams.getAll('sslmode').join() === 'require' &&
        pg.searchParams.getAll('sslaccept').join() === 'strict',
    );
    const redis = url('REDIS_URL', ['rediss:']);
    need('REDIS_URL', redis?.password && !redis.search);
    if (role !== 'reports') {
      requireKeys('SMTP_HOST', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASSWORD');
      need(
        'SMTP_PORT',
        (e.SMTP_PORT === '465' && e.SMTP_SECURE === 'true') ||
          (e.SMTP_PORT === '587' && e.SMTP_SECURE === 'false'),
      );
      origin('APP_WEB_ORIGIN');
      need('APP_WEB_ORIGINS', e.APP_WEB_ORIGIN === e.APP_WEB_ORIGINS);
    }
    if (role === 'api') {
      need(
        'AUTH_ENCRYPTION_KEY',
        /^[a-f0-9]{64}$/i.test(e.AUTH_ENCRYPTION_KEY || ''),
      );
      requireKeys(
        'S3_REGION',
        'S3_BUCKET',
        'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY',
      );
      origin('S3_ENDPOINT');
      need(
        'CLAMAV_HOST',
        e.CLAMAV_HOST === '127.0.0.1' && e.CLAMAV_PORT === '3310',
      );
      need('API_LOCAL_PROXY', e.API_LOCAL_PROXY === '1' && e.PORT === '3001');
    }
  }
  return [...errors];
}
module.exports = { check, entries };
if (require.main === module) {
  const role = process.argv[2],
    errors = check(role, process.env);
  if (
    !errors.includes('role') &&
    !fs.existsSync(path.resolve(__dirname, '../..', entries[role]))
  )
    errors.push('artifact');
  if (errors.length) {
    console.error('configuration_rejected', errors.join(','));
    process.exitCode = 1;
  } else console.log('configuration_valid', role);
}
