// This command may only target the two named, synthetic lab containers.
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const map = require('../src/glibc-2-41.json');
const d = process.env.DOCKER_BIN || 'docker';
const ref = 'p13r2-94cb-pg',
  target = 'p13lab-94cb-pg';
function sql(id, input) {
  if (![ref, target].includes(id) || process.env.ICU_FIXTURE !== 'isolated')
    throw Error('Isolated lab required');
  try {
    return execFileSync(
      d,
      [
        'exec',
        '-i',
        id,
        'psql',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-XAtq',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        encoding: 'utf8',
        input,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 120000,
      },
    ).trim();
  } catch (e) {
    throw Error(
      'Lab SQL failed: ' +
        (e.stderr?.match(/ERROR: [^\n]{1,120}/)?.[0] ?? e.status),
    );
  }
}
for (const [id, provider] of [
  [ref, 'c'],
  [target, 'i'],
]) {
  assert.equal(
    sql(
      id,
      'SELECT datlocprovider FROM pg_database WHERE datname=current_database()',
    ),
    provider,
  );
}
const functions = Object.entries(map)
  .map(([mode, [from, to]]) => {
    assert.match(mode, /^(lower|upper)$/);
    assert.equal(Array.from(from).length, Array.from(to).length);
    assert(!/['$\\]/.test(from + to));
    // Fast path includes Turkish and Latin-1. Use the full table for other ranges.
    const pairs = Array.from(from)
      .map((ch, i) => [ch, Array.from(to)[i]])
      .filter(([ch]) => ch.codePointAt(0) <= 383);
    const short = pairs.map((p) => p[0]).join(''),
      dest = pairs.map((p) => p[1]).join('');
    return `CREATE OR REPLACE FUNCTION public.p13_${mode}(text) RETURNS text
 LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN $1 COLLATE "C" !~ '[^[:ascii:]]' THEN ${mode}($1 COLLATE "C")
  WHEN $1 COLLATE "C" !~ '[^ -ſ]' THEN translate($1,'${short}','${dest}')
  ELSE translate($1,'${from}','${to}') END
 $fn$;`.replace('[^[:ascii:]]', '[^ -~]');
  })
  .join('\n');
const views = Object.entries({
  User: ['displayName'],
  Course: ['title', 'code', 'description'],
  Assignment: ['title', 'description'],
  Announcement: ['title', 'content'],
})
  .map(
    ([table, fields]) =>
      `CREATE OR REPLACE VIEW public."${table}SearchText" WITH(security_invoker=true) AS SELECT id,${fields.map((f) => 'public.p13_lower("' + f + '") COLLATE "C" AS "' + f + '"').join(',')} FROM public."${table}";`,
  )
  .join('\n');
function mapping(id, mode) {
  const fn = id === ref ? mode : 'public.p13_' + mode;
  return sql(
    id,
    `WITH blocks AS (SELECT n/4096 b,string_agg(chr(n),'' ORDER BY n) s FROM generate_series(1,1114111) n WHERE n NOT BETWEEN 55296 AND 57343 GROUP BY 1) SELECT md5(${fn}(s)) FROM blocks ORDER BY b`,
  );
}
if (process.argv.includes('--install'))
  sql(target, 'BEGIN;' + functions + views + 'COMMIT;');
for (const mode of ['lower', 'upper'])
  assert.equal(
    mapping(ref, mode) === mapping(target, mode),
    true,
    mode + ' scalar table',
  );
console.log('Unicode scalar map PASS');
const words = [
  'I',
  'İ',
  'ı',
  'i',
  'i\u0307',
  'IŞIK',
  'İŞİK',
  'ışık',
  'isik',
  'İzmir',
  'izmir',
  'İstanbul',
  'istanbul',
  'Istanbul',
  'ıstanbul',
  'Gül',
  'Gu\u0308l',
  'Öğrenci',
  'öğrenci',
  'Ç',
  'ç',
  'Ğ',
  'ğ',
  'Ş',
  'ş',
  'ß',
  'SS',
  'ẞ',
  'ΟΣ',
  'ος',
  'a',
  'A',
  'z',
  'Z',
  '_',
  '-',
  '1',
  '10',
  '2',
  'ü',
  'Ü',
  '👩‍💻',
  'ö',
  'e',
  'é',
  'e\u0301',
  'Æ',
  'AE',
];
const w =
  'WITH samples AS (SELECT * FROM unnest(ARRAY[' +
  words.map((s) => "'" + s + "'").join(',') +
  ']) WITH ORDINALITY AS t(x,n)) ';
const transform = (id, mode) =>
  sql(
    id,
    w +
      'SELECT ' +
      (id === ref ? '' : 'public.p13_') +
      mode +
      '(x) FROM samples ORDER BY n',
  );
for (const mode of ['lower', 'upper'])
  assert.equal(transform(ref, mode), transform(target, mode));
const ordered = (id) => sql(id, w + 'SELECT n FROM samples ORDER BY x,n');
const before = ordered(ref),
  after = ordered(target);
for (const seq of [before, after])
  console.log(
    seq
      .split(/\s+/)
      .map((i) => words[i - 1])
      .join(),
  );
const latin = (id) =>
  sql(id, 'SELECT n FROM generate_series(32,383) n ORDER BY chr(n),n');
const latinMatch = latin(ref) === latin(target);
// Test a narrow ICU rule without affecting the default collation or indexes.
const tailored = (query) =>
  sql(
    target,
    `BEGIN;
    CREATE COLLATION public.p13_probe (provider=icu,locale='en-US',rules=$rules$&'-'<'_'$rules$);
    ${query};
    ROLLBACK;`,
  );
console.log(
  'ICU rule sample match',
  tailored(
    w + 'SELECT n FROM samples ORDER BY x COLLATE public.p13_probe,n',
  ) === before,
);
console.log(
  'ICU rule Latin match',
  tailored(
    'SELECT n FROM generate_series(32,383) n ORDER BY chr(n) COLLATE public.p13_probe,n',
  ) === latin(ref),
);
const titles =
  "SELECT n FROM generate_series(32,383) n ORDER BY ('Ders' || chr(n) || 'İzmir')";
const referenceTitles = sql(ref, titles + ',n');
const titleMatch = referenceTitles === sql(target, titles + ',n');
console.log(
  'Embedded order exact',
  titleMatch,
  'ICU rule match',
  referenceTitles === tailored(titles + ' COLLATE public.p13_probe,n'),
);
console.log('Latin order exact', latinMatch);
console.log('order exact', before === after, 'entries', words.length);
for (const prefix of [true, false]) {
  const like = prefix ? "''" : "'%'";
  const pattern = "replace(b.x,'_','\\_')";
  const pairs = (id, expr) =>
    sql(
      id,
      w +
        'SELECT a.n,b.n FROM samples a CROSS JOIN samples b WHERE ' +
        expr +
        ' ORDER BY a.n,b.n',
    );
  const expected = pairs(ref, 'a.x ILIKE (' + like + '||' + pattern + "||'%')");
  const actual = pairs(
    target,
    'public.p13_lower(a.x) COLLATE "C" LIKE (' +
      like +
      '||public.p13_lower(' +
      pattern +
      ")||'%')",
  );
  assert.equal(actual, expected);
  console.log(prefix ? 'prefix' : 'contains', words.length ** 2, 'pairs PASS');
}
for (const id of [ref, target]) {
  const result = sql(
    id,
    `BEGIN;
 CREATE EXTENSION IF NOT EXISTS amcheck;
 SELECT count(*) FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid WHERE t.relnamespace='public'::regnamespace AND (NOT indisvalid OR NOT indisready);
 SELECT count(bt_index_check(i.indexrelid,true)) FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am a ON x.relam=a.oid WHERE a.amname='btree' AND t.relnamespace='public'::regnamespace;
 SELECT count(*) FROM pg_database WHERE datname=current_database() AND datcollversion IS DISTINCT FROM pg_database_collation_actual_version(oid);
 WITH addresses AS (SELECT id,email x FROM "User" UNION ALL SELECT id,"pendingEmail" FROM "User" WHERE "pendingEmail" IS NOT NULL)
 SELECT count(*) FROM (SELECT x FROM addresses GROUP BY x HAVING count(DISTINCT id)>1) collisions;
 SELECT count(*) FROM (SELECT code FROM "Course" GROUP BY code HAVING count(*)>1) c;
 ROLLBACK;`,
  )
    .split('\n')
    .map(Number);
  console.log(
    id,
    'invalid, checked, stale, email conflicts, code conflicts',
    result,
  );
  assert(result[1] > 0 && result.every((v, i) => i === 1 || v === 0));
}
if (before !== after || !latinMatch || !titleMatch) {
  console.log('Ordering mismatch, lab only');
  process.exitCode = 2;
}
