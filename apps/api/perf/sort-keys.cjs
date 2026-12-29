// R2 is an offline comparison oracle only. The candidate builds keys from local weights.
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
assert.equal(process.env.ICU_FIXTURE, 'isolated');
const isolatedPair = process.env.P13_STAGE === 'isolated';
const ref = isolatedPair ? 'oy-p13-ref27' : 'p13r2-94cb-pg',
  lab = isolatedPair ? 'oy-p13-icu27' : 'p13lab-94cb-pg';
function run(id, args, input) {
  return execFileSync(
    process.env.DOCKER_BIN || 'docker',
    ['exec', '-i', id, ...args],
    { input, encoding: 'utf8', timeout: 45000, maxBuffer: 8388608 },
  ).trimEnd();
}
function query(id, input) {
  return run(
    id,
    [
      'psql',
      '-XAtq',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    input,
  );
}
assert.equal(
  query(
    ref,
    "SELECT datlocprovider::text||':'||datcollversion FROM pg_database WHERE datname=current_database()",
  ),
  'c:2.41',
);
assert.equal(
  query(
    lab,
    'SELECT datlocprovider FROM pg_database WHERE datname=current_database()',
  ),
  'i',
);
const values = [
  '',
  'I',
  'İ',
  'ı',
  'i',
  'i\u0307',
  'IŞIK',
  'İŞİK',
  'ışık',
  'izmir',
  'İzmir',
  'İstanbul',
  'istanbul',
  'Ç',
  'ç',
  'ğ',
  'Ğ',
  'Ş',
  'ş',
  'Ö',
  'ö',
  'ü',
  'Ü',
  'ß',
  'ẞ',
  'SS',
  'Æ',
  'AE',
  'ΟΣ',
  'ος',
  'A',
  'a',
  'A',
  'Gu\u0308l',
  'Gül',
  '👩‍💻',
  '😀',
  'é',
  'e\u0301',
  '1',
  '10',
  '2',
];
for (let n = 32; n <= 383; n++) {
  const c = String.fromCodePoint(n);
  values.push(
    c,
    'Ders' + c + 'İzmir',
    c + '-Şube',
    'I' + c + 'ı',
    c.repeat(120),
  );
}
values.push(
  'Ders-A',
  'Ders_A',
  'İ'.repeat(161),
  'Ş'.repeat(512),
  'İ'.repeat(510) + 'ı',
  'İ'.repeat(510) + 'i',
  'İ'.repeat(510) + 'İ',
);
const hex = values.map((s) => Buffer.from(s).toString('hex'));
const key = require('./key-v2.cjs');
assert.throws(() => key('a'.repeat(161)));
assert.throws(() => key.extendedLabKey('a'.repeat(513)));
assert.throws(() => key.extendedLabKey('漢'));
const keys = values.map(key.extendedLabKey);
const referenceKeys = run(
  ref,
  [
    'perl',
    '-MPOSIX',
    '-e',
    `
 POSIX::setlocale(POSIX::LC_ALL,q(en_US.utf8)) or die;
 while (<STDIN>) {chomp; my $s=pack(q(H*),$_); utf8::decode($s) or die;
 my $key=POSIX::strxfrm($s); utf8::encode($key) if utf8::is_utf8($key);
 print unpack(q(H*),$key), chr(10)}
`,
  ],
  hex.join('\n') + '\n',
).split(/\r?\n/);
assert.equal(keys.length, hex.length);
assert(
  keys.every((s, i) => s === referenceKeys[i]),
  'v2 reference mismatch',
);
const data = hex
  .map((x, i) => {
    assert.match(keys[i], /^(?:[a-f0-9]{2})*$/);
    return [i, x, keys[i]].join('\t');
  })
  .join('\n');
const setup = `BEGIN;
CREATE TEMP TABLE input(id int, raw text, k text);
COPY input FROM STDIN;
${data}
\\.
CREATE TEMP TABLE titles AS SELECT id,convert_from(decode(raw,'hex'),'UTF8') COLLATE "default" AS title,decode(k,'hex') AS key_v1,decode(raw,'hex') AS original FROM input;
CREATE UNIQUE INDEX sort_v1 ON titles(id);
`;
const expected = query(
  ref,
  setup + 'SELECT id FROM titles ORDER BY title,id;ROLLBACK;',
);
// Exercise stored keys for inserts and updates without touching application tables.
const generated =
  require('./compat-functions.cjs') +
  `ALTER TABLE titles ADD COLUMN generated_key bytea GENERATED ALWAYS AS (pg_temp.sort_v2(title)) STORED,
 ADD COLUMN search_text text COLLATE "C" GENERATED ALWAYS AS (pg_temp.fold_v2(title)) STORED;
UPDATE titles SET title='I' WHERE id=0;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM titles WHERE id=0 AND search_text='i' AND generated_key=pg_temp.sort_v2('I'))
 THEN RAISE EXCEPTION 'stale update'; END IF;
END $$;
UPDATE titles SET title='' WHERE id=0;
DO $$ BEGIN
 IF EXISTS (SELECT FROM titles WHERE generated_key IS DISTINCT FROM key_v1)
 THEN RAISE EXCEPTION 'generated key mismatch'; END IF;
END $$;
ALTER TABLE titles DROP COLUMN key_v1;
ALTER TABLE titles RENAME COLUMN generated_key TO key_v1;
CREATE INDEX generated_order ON titles((substring(key_v1 from 1 for 512)));
CREATE INDEX generated_search ON titles(search_text);
DO $$ BEGIN
 BEGIN
   INSERT INTO titles(id,title) VALUES(-1,'漢');
   RAISE EXCEPTION 'unsupported scalar accepted' USING ERRCODE='22000';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'outside verified alphabet' THEN RAISE; END IF;
 END;
 BEGIN
   UPDATE titles SET title=repeat('a',513) WHERE id=0;
   RAISE EXCEPTION 'oversize accepted' USING ERRCODE='22000';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'outside verified length' THEN RAISE; END IF;
 END;
END $$;
`;
const folds =
  "SELECT id,encode(convert_to(lower(title),'UTF8'),'hex') FROM titles ORDER BY id;ROLLBACK;";
assert.equal(
  query(lab, setup + generated + folds.replace('lower(title)', 'search_text')),
  query(ref, setup + folds),
  'generated search mismatch',
);
console.log('PASS generated search and update');
const probes = `
SELECT count(distinct title),count(distinct lower(title)),
 count(*) filter(where lower(title||'@example.invalid')='i@example.invalid')
 FROM titles;
SELECT id FROM titles WHERE title ILIKE 'i%' ORDER BY id;
SELECT id FROM titles WHERE title ILIKE '%Ş%' ORDER BY id;
ROLLBACK;`;
assert.equal(
  query(
    lab,
    setup +
      generated +
      probes
        .replace('lower(title)', 'search_text')
        .replace('lower(title||', 'pg_temp.fold_v2(title||')
        .replaceAll('title ILIKE', 'search_text LIKE')
        .replace('%Ş%', '%ş%'),
  ),
  query(ref, setup + probes),
);
console.log('PASS distinct, synthetic email fold, prefix and substring');
const unique = `
CREATE TEMP TABLE address (email text COLLATE "C" UNIQUE);
INSERT INTO address SELECT lower(title || '@example.invalid') FROM titles
 WHERE length(title)<=80 ON CONFLICT DO NOTHING;
SELECT encode(convert_to(email,'UTF8'),'hex') FROM address ORDER BY email;
ROLLBACK;`;
assert.equal(
  query(lab, setup + generated + unique.replace('lower(', 'pg_temp.fold_v2(')),
  query(ref, setup + unique),
);
console.log('PASS unique synthetic email set and invalid write rejection');
const actual = query(
  lab,
  setup +
    generated +
    `
 WITH RECURSIVE pages AS (
 (SELECT * FROM titles ORDER BY substring(key_v1 from 1 for 512),key_v1,original,id LIMIT 1)
 UNION ALL
 SELECT t.* FROM pages p CROSS JOIN LATERAL (
 SELECT * FROM titles WHERE (substring(key_v1 from 1 for 512),key_v1,original,id)>
 (substring(p.key_v1 from 1 for 512),p.key_v1,p.original,p.id)
 ORDER BY substring(key_v1 from 1 for 512),key_v1,original,id LIMIT 1) t
 )
 SELECT id FROM pages ORDER BY key_v1,original,id;
 WITH RECURSIVE backwards AS (
 (SELECT * FROM titles ORDER BY substring(key_v1 from 1 for 512) DESC,key_v1 DESC,original DESC,id DESC LIMIT 1)
 UNION ALL
 SELECT t.* FROM backwards p CROSS JOIN LATERAL (
 SELECT * FROM titles WHERE (substring(key_v1 from 1 for 512),key_v1,original,id)<
 (substring(p.key_v1 from 1 for 512),p.key_v1,p.original,p.id)
 ORDER BY substring(key_v1 from 1 for 512) DESC,key_v1 DESC,original DESC,id DESC LIMIT 1) t
 )
 SELECT id FROM backwards ORDER BY key_v1 DESC,original DESC,id DESC;
 ROLLBACK;`,
);
const ids = expected.split('\n');
assert.equal(ids.length, values.length);
const forwardAndBack = [...ids, ...ids.slice().reverse()].join('\n');
if (forwardAndBack !== actual) {
  const a = forwardAndBack.split('\n'),
    b = actual.split('\n');
  const pos = a.findIndex((x, i) => x !== b[i]);
  console.log(
    a.length,
    b.length,
    pos,
    [...a.slice(pos, pos + 3), ...b.slice(pos, pos + 3)].map((i) => [
      i,
      hex[i]?.slice(0, 16),
      keys[i]?.slice(0, 32),
    ]),
  );
}
assert(forwardAndBack === actual, 'cursor order mismatch');
console.log(
  'PASS sort-v2',
  values.length,
  'max key bytes',
  Math.max(...keys.map((k) => k.length / 2)),
);
