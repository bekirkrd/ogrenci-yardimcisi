// No database URLs or existing database names accepted. Fresh synthetic databases only.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
assert.equal(process.env.ICU_FIXTURE, 'isolated');
const ref = 'p13r2-94cb-pg',
  lab = 'p13lab-94cb-pg';
const prefix = 'p15_' + randomBytes(8).toString('hex');
const start = Date.now();
function run(id, args, input) {
  assert([ref, lab].includes(id));
  return execFileSync(
    process.env.DOCKER_BIN || 'docker',
    ['exec', '-i', id, ...args],
    {
      input,
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
}
function sql(id, db, q) {
  return run(
    id,
    ['psql', '-XAtq', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-d', db],
    q,
  )
    .toString()
    .trim();
}
function fresh(id, suffix) {
  const db = prefix + suffix;
  run(id, ['createdb', '-U', 'postgres', '--template=template0', db]);
  const query = (q) => sql(id, db, q);
  assert.equal(
    query(
      'select datlocprovider from pg_database where datname=current_database()',
    ),
    id === ref ? 'c' : 'i',
  );
  assert.equal(
    query("select count(*) from pg_tables where schemaname='public'"),
    '0',
  );
  return { id, db, query };
}
function fingerprint({ query }) {
  const rows = query(`BEGIN READ ONLY;
  SET LOCAL timezone='UTC';
  SELECT format('SELECT %L,count(*),md5(coalesce(string_agg(r, %L ORDER BY r COLLATE "C"),%L)) FROM (SELECT md5(row_to_json(t)::text) AS r FROM public.%I t) h;',tablename,'','',''||tablename)
    FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE "C"
  \\gexec
  SELECT count(*) FROM pg_constraint WHERE NOT convalidated;
  SELECT count(*) FROM pg_index WHERE NOT indisvalid OR NOT indisready;
  SELECT count(*) FROM pg_database WHERE datname=current_database() AND datcollversion IS DISTINCT FROM pg_database_collation_actual_version(oid);
  COMMIT;`).split(/\r?\n/);
  assert.deepEqual(rows.splice(-3), ['0', '0', '0']);
  assert(rows.length >= 20);
  const indexes = query(`BEGIN;
  CREATE EXTENSION IF NOT EXISTS amcheck;
  SELECT count(bt_index_check(i.indexrelid,true)) FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid JOIN pg_am a ON x.relam=a.oid WHERE a.amname='btree' AND t.relnamespace='public'::regnamespace;
  ROLLBACK;`);
  assert(Number(indexes) > 0);
  return { rows, indexes };
}
function transfer(from, to) {
  const archive = run(from.id, ['pg_dump', '-Fc', '-U', 'postgres', from.db]);
  try {
    assert.equal(archive.subarray(0, 5).toString(), 'PGDMP');
    run(
      to.id,
      [
        'pg_restore',
        '--single-transaction',
        '--exit-on-error',
        '--no-owner',
        '--no-privileges',
        '-U',
        'postgres',
        '-d',
        to.db,
      ],
      archive,
    );
  } finally {
    archive.fill(0);
  }
  const a = fingerprint(from),
    b = fingerprint(to);
  assert(JSON.stringify(a) === JSON.stringify(b), 'logical restore mismatch');
  console.log('PASS', to.db, 'tables', a.rows.length, 'indexes', a.indexes);
}
try {
  const source = fresh(ref, '_source');
  const dir = path.join(__dirname, '../prisma/migrations');
  const files = fs
    .readdirSync(dir)
    .filter((d) => /^\d+_/.test(d))
    .sort();
  assert(files.length > 0);
  for (const d of files) {
    source.query(fs.readFileSync(path.join(dir, d, 'migration.sql'), 'utf8'));
  }
  console.log('schema SQL files', files.length);
  source.query(`BEGIN;
  INSERT INTO "User"(id,email,"pendingEmail","displayName","updatedAt") VALUES
  ('u1','i@example.invalid','alt@example.invalid','İpek',now()),('u2','ı@example.invalid',NULL,'Işık',now());
  INSERT INTO "Course"(id,code,title,"updatedAt") VALUES ('c1','F15','İzmir_Şube',now());
  INSERT INTO "Assignment"(id,"courseId",title,"updatedAt") VALUES ('a1','c1','İzmir-Şube',now());
  COMMIT;`);
  const initial = fingerprint(source);
  const candidate = fresh(lab, '_icu');
  transfer(source, candidate);
  candidate.query(
    `INSERT INTO "Course"(id,code,title,"updatedAt") VALUES ('c2','F16','Öğrenci',now());`,
  );
  const reverse = fresh(ref, '_reverse');
  transfer(candidate, reverse);
  assert.equal(
    reverse.query(
      `SELECT count(*) FROM "Course" WHERE id='c2' AND title='Öğrenci'`,
    ),
    '1',
  );
  assert(JSON.stringify(initial) === JSON.stringify(fingerprint(source)));
  console.log(
    'PASS new write recovered, source unchanged, elapsed ms',
    Date.now() - start,
  );
} catch (e) {
  console.error(
    'STOP',
    prefix,
    e.code || e.status,
    (e.stderr?.toString().match(/ERROR: [^\n]{1,110}/) || [])[0] ||
      'validation failed',
  );
  process.exitCode = 1;
}
