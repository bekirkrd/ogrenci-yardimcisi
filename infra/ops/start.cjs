// No automatic migrations. Keep Node as the service's main process for SIGTERM.
const path = require('node:path');
const { check, entries } = require('./preflight.cjs');
const role = process.argv[2];
if (check(role, process.env).length) throw Error('configuration_rejected');
if (role === 'web') {
  process.chdir(path.resolve(__dirname, '../../apps/web'));
  const next = require.resolve('next/dist/bin/next', {
    paths: [process.cwd()],
  });
  process.argv = [
    process.execPath,
    next,
    'start',
    '-H',
    '127.0.0.1',
    '-p',
    '3000',
  ];
  require(next);
} else {
  if (role === 'api') require('./metrics.cjs').start();
  process.chdir(path.resolve(__dirname, '../../apps/api'));
  require(path.resolve(__dirname, '../..', entries[role]));
}
