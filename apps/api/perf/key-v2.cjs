// Isolated compatibility experiment. Runtime uses data only, never libc or a subprocess.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, 'weights-v2.json');
const chars = [
  ...Array.from({ length: 352 }, (_, i) => String.fromCodePoint(i + 32)),
  ...new Set('ẞΟΣος👩‍💻😀\u0301\u0307\u0308'),
];
let weights;
function key(text) {
  return boundedKey(text, 160);
}
function boundedKey(text, limit) {
  if (!weights) {
    const data = fs.readFileSync(file);
    assert.equal(
      require('node:crypto').createHash('sha256').update(data).digest('hex'),
      'e09b9a70f967fc46d2a1da3646645c7d666c256468505e530894e0d74f23755f',
      'Unexpected sort table version',
    );
    weights = JSON.parse(data.toString('utf8'));
  }
  const levels = ['', '', '', ''];
  let count = 0,
    reverse = '';
  const points = Array.from(text, (ch) => ch.codePointAt(0));
  if (points.length > limit) throw Error('Outside verified length');
  for (let i = 0; i < points.length; i++) {
    const pair = weights[points[i] + ',' + points[i + 1]];
    const w = pair || weights[points[i]];
    if (pair) i++;
    count++;
    if (!w) throw Error('Outside verified alphabet');
    if (w[4]) reverse = w[1] + reverse;
    else {
      levels[1] += reverse + w[1];
      reverse = '';
    }
    for (const j of [0, 2, 3]) levels[j] += w[j];
  }
  levels[1] += reverse;
  return count ? levels.join('01') : '';
}
module.exports = key;
// Explicit laboratory path only. Never truncate an unsupported value.
module.exports.extendedLabKey = (text) => boundedKey(text, 512);
if (require.main === module) {
  assert.equal(process.env.ICU_FIXTURE, 'isolated');
  const run = (args, input) =>
    require('node:child_process')
      .execFileSync(
        process.env.DOCKER_BIN || 'docker',
        ['exec', '-i', 'p13r2-94cb-pg', ...args],
        {
          input,
          encoding: 'utf8',
          timeout: 90000,
          maxBuffer: 32 * 1024 * 1024,
        },
      )
      .trimEnd();
  assert.match(run(['ldd', '--version']), /GLIBC 2\.41/);
  function reference(strings) {
    const data =
      strings.map((s) => Buffer.from(s).toString('hex')).join('\n') + '\n';
    return run(
      [
        'perl',
        '-MPOSIX',
        '-e',
        `
 POSIX::setlocale(POSIX::LC_ALL,q(en_US.utf8)) or die;
 while (<STDIN>) { chomp; my $s=pack(q(H*),$_); utf8::decode($s) or die;
 my $k=POSIX::strxfrm($s); utf8::encode($k) if utf8::is_utf8($k);
 print unpack(q(H*),$k),chr(10) }`,
      ],
      data,
    ).split(/\r?\n/);
  }
  weights = {};
  function split(hex) {
    assert.match(hex, /^(?:[0-9a-f]{2})+$/);
    const w = Buffer.from(hex, 'hex').toString('latin1').split('\x01');
    assert(w.length >= 4);
    return [...w.slice(0, 3), w.slice(3).join('\x01')].map((s) =>
      Buffer.from(s, 'latin1').toString('hex'),
    );
  }
  reference(chars).forEach((hex, i) => {
    weights[chars[i].codePointAt(0)] = split(hex);
  });
  // Infer secondary direction from independent contexts, including zero weights.
  const probe = reference(chars.map((ch) => '0' + ch + '\u0301'));
  chars.forEach((ch, i) => {
    const w = weights[ch.codePointAt(0)];
    const secondary = Buffer.from(probe[i], 'hex')
      .toString('latin1')
      .split('\x01')[1];
    w.push(
      Buffer.from(secondary, 'latin1').toString('hex') === '06' + w[1] + '02',
    );
  });
  const pairs = chars.flatMap((a) => chars.map((b) => a + b));
  const expected = reference(pairs);
  assert.equal(expected.length, pairs.length);
  const contractions = pairs.filter((s, i) => key(s) !== expected[i]);
  assert(contractions.length <= 8, 'Unexpected expansion of contraction table');
  for (const value of contractions) {
    const k = Array.from(value, (c) => c.codePointAt(0)).join(',');
    const w = split(expected[pairs.indexOf(value)]);
    w.push(
      split(reference(['0' + value + '\u0301'])[0])[1] === '06' + w[1] + '02',
    );
    weights[k] = w;
  }
  const bad = pairs.filter((s, i) => key(s) !== expected[i]);
  console.log(
    'pairs',
    pairs.length,
    'mismatches',
    bad.length,
    bad.slice(0, 5).map((s) => Buffer.from(s).toString('hex')),
  );
  assert.equal(bad.length, 0);
  const titles = chars.flatMap((x) => [
    'İzmir' + x + 'Işık',
    '0' + x + '\u0308\u0301A',
    x.repeat(160),
    'a' + x + '0-\u0301',
  ]);
  for (const c of contractions)
    for (const x of chars) titles.push(c + x, x + c);
  const ref = reference(titles);
  const mismatch = titles.filter((s, i) => key(s) !== ref[i]);
  console.log('title cases', titles.length, 'mismatches', mismatch.length);
  assert.equal(mismatch.length, 0);
  assert.throws(() => key('\u0000'));
  assert.throws(() => key('a'.repeat(161)));
  if (fs.existsSync(file))
    assert.deepEqual(weights, JSON.parse(fs.readFileSync(file)));
  else fs.writeFileSync(file, JSON.stringify(weights) + '\n', { flag: 'wx' });
}
