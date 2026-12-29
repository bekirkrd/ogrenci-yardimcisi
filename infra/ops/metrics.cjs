const http = require('node:http');
const dc = require('node:diagnostics_channel');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const limits = [0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5, Infinity];
function counters() {
  const results = { ok: 0, client: 0, error: 0 };
  const bins = { login: limits.map(() => 0), other: limits.map(() => 0) };
  function observe(login, code, seconds) {
    results[code >= 500 ? 'error' : code >= 400 ? 'client' : 'ok']++;
    const group = bins[login ? 'login' : 'other'];
    limits.forEach((n, i) => {
      if (seconds <= n) group[i]++;
    });
  }
  function render() {
    const lines = Object.entries(results).map(
      ([k, n]) => 'oy_requests_total{result="' + k + '"} ' + n,
    );
    for (const [op, values] of Object.entries(bins))
      values.forEach((n, i) =>
        lines.push(
          'oy_seconds_bucket{operation="' +
            op +
            '",le="' +
            (limits[i] === Infinity ? '+Inf' : limits[i]) +
            '"} ' +
            n,
        ),
      );
    return lines.join('\n') + '\n';
  }
  return { observe, render };
}
function queueLag(now, stamp, count) {
  if (!count) return 0;
  if (!Number.isFinite(Number(stamp)) || Number(stamp) <= 0)
    throw Error('queue_timestamp_missing');
  return Math.max(0, (now - Number(stamp)) / 1000);
}
async function collect(redis) {
  const lines = [];
  for (const endpoint of ['live', 'ready']) {
    const r = await fetch('http://127.0.0.1:3001/health/' + endpoint, {
      signal: AbortSignal.timeout(2500),
      redirect: 'error',
    }).catch(() => null);
    lines.push('oy_up{component="' + endpoint + '"} ' + Number(Boolean(r?.ok)));
    await r?.body?.cancel();
  }
  for (const q of ['assignment-reminders', 'admin-course-csv']) {
    const base = 'bull:' + q + ':';
    const [count, id, failed] = await Promise.all([
      redis.llen(base + 'wait'),
      redis.lindex(base + 'wait', -1),
      redis.zcard(base + 'failed'),
    ]);
    const stamp = id ? await redis.hget(base + id, 'timestamp') : null;
    const label = '{queue="' + q + '"} ';
    lines.push(
      'oy_waiting' + label + count,
      'oy_failed' + label + failed,
      'oy_wait_seconds' + label + queueLag(Date.now(), stamp, count),
    );
  }
  const disk = await fs.promises.statfs(process.cwd());
  lines.push(
    'oy_free_memory_ratio ' + os.freemem() / os.totalmem(),
    'oy_free_disk_ratio ' + disk.bavail / disk.blocks,
    'oy_probe_timestamp_seconds ' + Math.floor(Date.now() / 1000),
    'oy_up{component="queue_probe"} 1',
  );
  return lines.join('\n') + '\n';
}
function start() {
  const Redis = require(
    require.resolve('ioredis', {
      paths: [path.join(__dirname, '../../apps/api')],
    }),
  );
  const redis = new Redis(process.env.REDIS_URL, {
    connectTimeout: 2500,
    commandTimeout: 3000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  });
  redis.on('error', () => {});
  const events = counters(),
    requests = new WeakMap();
  let snapshot = 'oy_up{component="queue_probe"} 0\n',
    busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      snapshot = await collect(redis);
    } catch {
      snapshot = 'oy_up{component="queue_probe"} 0\n';
    } finally {
      busy = false;
    }
  }
  attach(events, requests, 3001);
  http
    .createServer((req, res) => {
      if (req.url !== '/metrics' || req.method !== 'GET') {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/plain; version=0.0.4',
        'Cache-Control': 'no-store',
      });
      res.end(events.render() + snapshot);
    })
    .listen(9464, '127.0.0.1')
    .unref();
  setInterval(tick, 30000).unref();
  redis.on('ready', tick);
  redis.on('close', () => {
    snapshot = 'oy_up{component="queue_probe"} 0\n';
  });
}
function attach(events, requests, port) {
  dc.subscribe('http.server.request.start', ({ request }) => {
    if (
      request.socket.localPort === port &&
      !request.url?.startsWith('/health/')
    )
      requests.set(request, performance.now());
  });
  dc.subscribe('http.server.response.finish', ({ request, response }) => {
    const begin = requests.get(request);
    if (begin !== undefined)
      events.observe(
        request.method === 'POST' &&
          /^\/auth\/login\/?(?:\?|$)/i.test(request.url),
        response.statusCode,
        (performance.now() - begin) / 1000,
      );
  });
}
module.exports = { counters, queueLag, start, attach };
