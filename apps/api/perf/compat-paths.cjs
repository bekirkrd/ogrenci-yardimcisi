// Synthetic service test. Owns both DBs; no external database URL is accepted.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
assert.equal(process.env.ICU_FIXTURE, 'isolated');
process.env.NODE_ENV = 'test';
process.env.AUTH_ENCRYPTION_KEY = require('node:crypto')
  .randomBytes(32)
  .toString('hex');
process.env.APP_WEB_ORIGINS = 'http://localhost:3000';
process.env.P13_STAGE = 'isolated';
const root = path.resolve(__dirname, '..');
const { AcademicsService } = require('../dist/src/academics/academics.service');
const { AdminService } = require('../dist/src/admin/admin.service');
const { StudentService } = require('../dist/src/student/student.service');
const { AuthService } = require('../dist/src/auth/auth.service');
const { decryptSensitiveValue } = require('../dist/src/auth/auth.crypto');
const { normalizeEmail } = require('../dist/src/text-compat');
const ids = [];
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 120000,
    ...opts,
  }).trim();
const docker = (...args) => run(process.env.DOCKER_BIN || 'docker', args);
const sql = (id, input) => {
  assert(ids.includes(id));
  return run(
    process.env.DOCKER_BIN || 'docker',
    [
      'exec',
      '-i',
      id,
      'psql',
      '-XAtq',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'postgres',
    ],
    { input },
  );
};
async function start(icu) {
  const password = randomUUID();
  const id = run(
    process.env.DOCKER_BIN || 'docker',
    [
      'run',
      '--pull=never',
      '--rm',
      '-d',
      '--name',
      icu ? 'oy-p13-icu27' : 'oy-p13-ref27',
      '-p',
      '127.0.0.1::5432',
      '-e',
      'POSTGRES_PASSWORD',
      '-e',
      'POSTGRES_USER=postgres',
      '-e',
      'POSTGRES_DB=postgres',
      ...(icu
        ? [
            '-e',
            'POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=en-US --encoding=UTF8',
          ]
        : []),
      'local/student-postgres:16.16-p13' + (icu ? '-alpine-lab' : 'r2'),
    ],
    { env: { ...process.env, POSTGRES_PASSWORD: password } },
  );
  assert.match(id, /^[a-f0-9]{64}$/);
  ids.push(id);
  const addr = docker('port', id, '5432');
  assert.match(addr, /^127\.0\.0\.1:\d+$/);
  for (let n = 0; n < 60; n++) {
    try {
      docker('exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres');
      break;
    } catch {
      await sleep(1000);
    }
  }
  const url = 'postgresql://postgres:' + password + '@' + addr + '/postgres';
  run(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { env: { ...process.env, DATABASE_URL: url } },
  );
  assert.equal(
    sql(
      id,
      'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;',
    ),
    '11',
  );
  return { id, url };
}
// Lab only. Compute whole-string keys with the reference libc, never with
// hand-written approximations. Missing mappings must abort the write.
function nativeKeys(ref, titles) {
  assert(ids.includes(ref));
  const hex = titles.map((s) => {
    assert(s.length && !s.includes('\0') && Buffer.from(s).toString() === s);
    return Buffer.from(s).toString('hex');
  });
  const keys = run(process.env.DOCKER_BIN || 'docker', [
    'exec', '-i', ref, 'perl', '-MPOSIX', '-e',
    `POSIX::setlocale(POSIX::LC_ALL,q(en_US.utf8)) or die;
     while (<STDIN>) {chomp; my $s=pack(q(H*),$_); utf8::decode($s) or die;
       my $key=POSIX::strxfrm($s); utf8::encode($key) if utf8::is_utf8($key);
       print unpack(q(H*),$key), chr(10)}`,
  ], { input: hex.join('\n') + '\n' }).split(/\r?\n/);
  assert.equal(keys.length, hex.length);
  return keys.map((key) => {
    assert.match(key, /^(?:[a-f0-9]{2})+$/);
    return Buffer.from(key, 'hex');
  });
}
function install(id, ref) {
  assert.match(sql(ref, 'SELECT datcollate FROM pg_database WHERE datname=current_database();'), /^en_US\.utf-?8$/i);
  assert.match(docker('exec',ref,'getconf','GNU_LIBC_VERSION'), /^glibc 2\.41$/);
  let ddl = require('./compat-functions.cjs').replaceAll('pg_temp.', 'public.');
  ddl += `
    CREATE TABLE public.lab_keys (source bytea PRIMARY KEY, value bytea NOT NULL);
    CREATE FUNCTION public.lab_fill() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      SELECT value INTO STRICT NEW.sort_bytes FROM public.lab_keys
        WHERE source = convert_to(NEW.title,'UTF8');
      RETURN NEW;
    END $$;`;
  for (const [name, cols] of Object.entries({
    User: ['displayName'],
    Course: ['title', 'description', 'code'],
    Assignment: ['title', 'description'],
    Announcement: ['title', 'content'],
  })) {
    const table = '"' + name + '"';
    if (name !== 'User') {
      ddl +=
        'ALTER TABLE ' +
        table +
        ' ADD COLUMN sort_bytes bytea NOT NULL, ADD COLUMN sort_prefix bytea GENERATED ALWAYS AS (substring(sort_bytes from 1 for 512)) STORED, ADD COLUMN raw_bytes text COLLATE "C" GENERATED ALWAYS AS (title) STORED;\n';
      ddl += 'CREATE TRIGGER lab_key BEFORE INSERT OR UPDATE ON ' + table +
        ' FOR EACH ROW EXECUTE FUNCTION public.lab_fill();\n';
      ddl += 'CREATE INDEX ON ' + table + ' (sort_prefix);\n';
    }
    ddl +=
      'CREATE VIEW "' +
      name +
      'SearchText" WITH (security_invoker=true) AS SELECT id,' +
      cols
        .map((c) => 'public.fold_v2("' + c + '") COLLATE "C" AS "' + c + '"')
        .join(',') +
      ' FROM ' +
      table +
      ';\n';
  }
  sql(id, 'BEGIN;' + ddl + 'COMMIT;');
}
function clientForLab(url) {
  const tmp = fs.mkdtempSync(path.join(root, 'node_modules', '.icu-'));
  const schema = fs
    .readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8')
    .replace(
      'generator client {',
      'generator client {\n  output = "./generated"',
    )
    .replace(
      /model (Course|Assignment|Announcement) \{/g,
      '$&\n  sort_prefix Bytes @default(dbgenerated())\n  sort_bytes Bytes @default(dbgenerated())\n  raw_bytes String @default(dbgenerated())',
    );
  const file = path.join(tmp, 'schema.prisma');
  fs.writeFileSync(file, schema);
  run(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'generate', '--schema', file],
    {
      env: {
        ...process.env,
        DATABASE_URL: url,
        PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true',
      },
    },
  );
  // Use the application's exact Prisma runtime so instanceof checks for
  // P2002 and P2034 work across the two isolated client schemas.
  assert.equal(
    require('prisma/package.json').version,
    require('@prisma/client').Prisma.prismaVersion.client,
  );
  const entry = path.join(tmp, 'generated', 'index.js');
  fs.writeFileSync(
    entry,
    fs
      .readFileSync(entry, 'utf8')
      .replace(
        "require('./runtime/library.js')",
        "require('@prisma/client/runtime/library.js')",
      ),
  );
  const generated = require(entry);
  assert.equal(
    generated.Prisma.PrismaClientKnownRequestError,
    require('@prisma/client').Prisma.PrismaClientKnownRequestError,
  );
  return generated.PrismaClient;
}
function adapt(db, ref) {
  const known = new Set();
  async function prepare({ model, args, query }) {
    if (['Course','Assignment','Announcement'].includes(model)) {
      const rows = [args.data, args.create, args.update].flat().filter(Boolean);
      const titles = [...new Set(rows.map(r => r.title?.set ?? r.title)
        .filter(t => typeof t === 'string' && !known.has(t)))];
      if (titles.length) {
        // Only deterministic, version-pinned key material is cached. Row writes
        // still pass through the database trigger in the caller's transaction.
        const keys = nativeKeys(ref, titles);
        for (const [i,title] of titles.entries()) {
          const source = Buffer.from(title);
          await db.$executeRaw`INSERT INTO public.lab_keys VALUES (${source}, ${keys[i]}) ON CONFLICT DO NOTHING`;
          const [saved] = await db.$queryRaw`SELECT value FROM public.lab_keys WHERE source = ${source}`;
          assert(keys[i].equals(saved.value));
          known.add(title);
        }
      }
    }
    return query(args);
  }
  return db.$extends({
    query: {
      $allModels: {
        create: prepare, createMany: prepare, update: prepare,
        updateMany: prepare, upsert: prepare,
        findMany({ model, args, query }) {
          if (
            ['Course', 'Assignment', 'Announcement'].includes(model) &&
            args.orderBy?.[0]?.title
          ) {
            const [{ title }, ...rest] = args.orderBy;
            args.orderBy = [
              { sort_prefix: title },
              { sort_bytes: title },
              { raw_bytes: title },
              ...rest,
            ];
          }
          return query(args);
        },
      },
    },
  });
}
const words = [
  'Ders-A',
  'Ders_A',
  'I',
  'İ',
  'ı',
  'i',
  'Gül',
  'Gül',
  'İzmir',
  'Işık',
  'Şube',
  'Gülüş',
  'Gu\u0308l',
  'ß',
  'SS',
  '漢字', '汉字', '東京', 'العربية', 'हिन्दी', 'Книга', '📚 Ders',
];
async function exercise(db) {
  const svc = new AcademicsService(db),
    admin = new AdminService(db);
  const actor = '00000000-0000-4000-8000-000000000001',
    user = '00000000-0000-4000-8000-000000000002';
  for (const [id, role] of [
    [actor, 'ADMIN'],
    [user, 'STUDENT'],
  ]) {
    await db.user.create({
      data: { id, email: id + '@example.invalid', role, status: 'ACTIVE' },
    });
  }
  const other = await db.user.create({
    data: { email: 'other@example.invalid', status: 'ACTIVE' },
  });
  const auth = new AuthService(db),
    profile = new StudentService(db);
  const password = randomUUID();
  const email = 'ILK@example.invalid';
  await auth.register({ email, password });
  const account = await db.user.findUniqueOrThrow({
    where: { email: 'ilk@example.invalid' },
  });
  async function readFixtureMail() {
    const row = await db.emailOutbox.findFirstOrThrow({
      where: { userId: account.id },
      orderBy: { createdAt: 'desc' },
    });
    const { text } = JSON.parse(decryptSensitiveValue(row.payloadEncrypted));
    const match = /#token=([A-Za-z0-9_-]+)/.exec(text);
    assert(match);
    return { token: match[1] };
  }
  await auth.verifyEmail(await readFixtureMail());
  await profile.updateProfile(account.id, { displayName: 'İpek Işık' });
  assert.equal((await profile.getProfile(account.id)).displayName, 'İpek Işık');
  await auth.requestEmailChange(account.id, {
    password,
    email: 'YENI@example.invalid',
  });
  await auth.confirmEmailChange(await readFixtureMail());
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: account.id } })).email,
    'yeni@example.invalid',
  );
  console.log('PASS registration, verification, profile, address change');
  const courses = [],
    assignments = [],
    announcements = [];
  for (const [n, title] of words.entries()) {
    const id = '00000000-0000-4000-8000-' + String(n + 10).padStart(12, '0');
    await db.user.create({
      data: { id, email: 's' + n + '@example.invalid', displayName: title },
    });
    const c = await svc.createCourse(actor, {
      code: 'P' + n,
      title,
      description: 'Çığ',
    });
    courses.push(c.id);
    await svc.enroll(user, c.id);
    assignments.push(
      (
        await svc.createAssignment(actor, {
          courseId: courses[0],
          title,
          description: 'Çığ',
          status: 'PUBLISHED',
          publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
          dueAt:
            n === 0
              ? undefined
              : new Date(
                  Date.now() + (n <= 6 ? -1 : 1) * 86400000,
                ).toISOString(),
        })
      ).id,
    );
    announcements.push(
      (
        await svc.createAnnouncement(actor, {
          title,
          content: 'Çığ',
          audience: 'ALL_STUDENTS',
          status: 'PUBLISHED',
        })
      ).id,
    );
  }
  const panel = await profile.getDashboard(user);
  assert.equal(panel.assignments.upcomingCount, words.length - 6);
  assert.equal(panel.assignments.overdueCount, 6);
  assert.equal(panel.assignments.upcoming.length, 5);
  assert.equal(panel.assignments.overdue.length, 5);
  assert.equal(panel.courses.count, words.length);
  assert.equal(panel.courses.items.length, 5);
  assert.equal(panel.announcements.recent.length, 5);
  assert.equal(panel.calendar.items.length, 7);
  assert(
    panel.calendar.items.every((row) => row.dueAt && row.kind === 'ASSIGNMENT'),
  );
  const stranger = await profile.getDashboard(other.id);
  assert.equal(
    stranger.assignments.upcomingCount + stranger.assignments.overdueCount,
    0,
  );
  assert.equal(stranger.calendar.items.length, 0);
  console.log('PASS dashboard limits, calendar, counts, enrollment isolation');
  await assert.rejects(
    svc.createCourse(actor, { code: 'P1', title: 'Çift' }),
    (e) => e.status === 409,
  );
  await db.user.update({
    where: { id: user },
    data: {
      pendingEmail: normalizeEmail(' I@EXAMPLE.INVALID '),
      displayName: 'İpek',
    },
  });
  await assert.rejects(
    db.user.update({
      where: { id: other.id },
      data: { pendingEmail: 'i@example.invalid' },
    }),
    (e) => e.code === 'P2002',
  );
  await db.user.update({
    where: { id: user },
    data: { email: 'i@example.invalid', pendingEmail: null },
  });
  await assert.rejects(
    db.user.create({ data: { email: normalizeEmail('I@example.invalid') } }),
    (e) => e.code === 'P2002',
  );
  const result = {};
  async function pages(get, opts, field = 'title') {
    const seen = new Set(),
      rows = [];
    let cursor;
    let previous;
    do {
      const page = await get({ ...opts, limit: 3, cursor });
      for (const row of page.items) {
        assert(!seen.has(row.id), 'duplicate page row');
        if (field === 'title' && previous?.title === row.title) {
          assert(
            opts.direction === 'desc'
              ? previous.id > row.id
              : previous.id < row.id,
          );
        }
        previous = row;
        seen.add(row.id);
        rows.push(row[field]);
      }
      cursor = page.nextCursor;
      assert(seen.size < 50);
    } while (cursor);
    return rows;
  }
  const paths = {
    enrolled: (q) => svc.listEnrolledCourses(user, q),
    catalog: (q) => svc.listCourseCatalog(other.id, q),
    courses: (q) => svc.listAdminCourses(q),
    assignments: (q) => svc.listAdminAssignments(q),
    student: (q) => svc.listStudentAssignments(user, q),
    course: (q) => svc.listCourseAssignments(user, courses[0], q),
    notices: (q) => svc.listAdminAnnouncements(q),
    feed: (q) => svc.listAnnouncements(user, 'STUDENT', q),
  };
  const originals = await db.course.count();
  await db
    .$transaction(async (tx) => {
      await tx.course.create({ data: { code: 'ATOMIC', title: 'İşlem' } });
      throw Error('fixture rollback');
    })
    .catch((e) => assert.equal(e.message, 'fixture rollback'));
  assert.equal(await db.course.count(), originals);
  for (const phase of ['insert', 'update']) {
    if (phase === 'update') {
      const title = 'İlk Şube';
      await svc.updateCourse(actor, courses[0], {
        title,
        code: 'YENI',
        description: 'Özgün',
      });
      await svc.updateAssignment(actor, assignments[0], {
        title,
        description: 'Özgün',
      });
      await svc.updateAnnouncement(actor, announcements[0], {
        title,
        content: 'Özgün',
      });
    }
    for (const [label, get] of Object.entries(paths)) {
      for (const direction of ['asc', 'desc']) {
        const list = await pages(get, { sort: 'title', direction });
        assert.equal(list.length, words.length, label);
        result[phase + label + direction] = list;
      }
      for (const search of ['i', 'ı', 'Ş', 'çığ', 'özgün', 'YENI',
        '漢字', '汉字', '東京', 'العربية', 'हिन्दी', 'книга', '📚']) {
        result[phase + label + search] = await pages(get, {
          sort: 'title',
          direction: ['notices', 'feed'].includes(label) ? 'desc' : 'asc',
          search,
        });
      }
    }
  }
  for (const term of ['İ', 'ı', 'Gü', 'I@EXAMPLE.INVALID']) {
    const rows = await pages(
      (q) => admin.search(actor, q),
      { term },
      'displayName',
    );
    assert(rows.length);
    result['user' + term] = rows;
  }
  const candidate = process.env.ICU_COMPAT_SEARCH === '1';
  const extra = () =>
    svc.createCourse(actor, { code: 'UNMAPPED', title: '漢字' });
  if (candidate) {
    await assert.rejects(
      db.$executeRaw`UPDATE "Course" SET title = 'uncached-例'`,
      (e) => /P0002|query returned no rows/.test(e.message),
    );
    assert.equal(await db.course.count(), originals);
    assert.equal(await db.course.count({where:{title:'uncached-例'}}), 0);
    console.log('PASS unmapped update rolled back');
  }
  await extra();
  assert.equal(await db.course.count(), originals + 1);
  return result;
}
// Component timing only. Does not replace the HTTP/k6 acceptance scenario.
async function profileLogin() {
  process.env.DATABASE_URL = (await start(false)).url;
  const { PrismaService } = require('../dist/src/prisma.service');
  const db = new PrismaService();
  const auth = new AuthService(db);
  const verifier = require('../dist/src/auth/password-verify');
  const original = verifier.verifyPassword;
  const input = { email: 'profile@example.invalid', password: randomUUID() };
  const samples = {};
  const timed = (name, fn) => async (...args) => {
    const t = performance.now();
    const result = await fn(...args);
    (samples[name] ??= []).push(performance.now() - t);
    return result;
  };
  try {
    await auth.register(input);
    const user = await db.user.update({
      where: { email: input.email },
      data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    await auth.warmLoginLookup();
    verifier.verifyPassword = timed('argon', original);
    auth.loginLookup = timed('lookup', auth.loginLookup.bind(auth));
    db.recordLogin = timed('write', db.recordLogin.bind(db));
    const login = timed('service', auth.login.bind(auth));
    for (let round = 1; round <= 3; round++) {
      for (const name of Object.keys(samples)) samples[name] = [];
      for (let n = 0; n < 20; n++) await login(input, randomUUID());
      assert.equal(await db.authSession.count({where:{userId:user.id}}), round * 20);
      assert.equal(await db.auditLog.count({where:{actorId:user.id,action:'LOGIN_SUCCEEDED'}}), round * 20);
      const p95 = {};
      for (const name of ['lookup','argon','write','service']) {
        const a = samples[name].sort((a,b) => a-b);
        assert.equal(a.length, 20);
        p95[name] = +(a[18] + 0.05 * (a[19] - a[18])).toFixed(2);
      }
      console.log('Sequential component p95 ms', round, p95);
    }
  } finally {
    verifier.verifyPassword = original;
    await db.$disconnect();
  }
}
async function main() {
  if (process.argv.includes('--profile-login')) return profileLogin();
  const ref = await start(false),
    candidate = await start(true);
  console.log('PASS deploy twice');
  if (process.argv.includes('--also-sort'))
    console.log(run(process.execPath, ['perf/sort-keys.cjs']));
  install(candidate.id, ref.id);
  const Client = clientForLab(candidate.url);
  const baseline = new (require('@prisma/client').PrismaClient)({
    datasourceUrl: ref.url,
  });
  const db = new Client({ datasourceUrl: candidate.url });
  try {
    process.env.ICU_COMPAT_SEARCH = '0';
    const control = await exercise(baseline);
    process.env.ICU_COMPAT_SEARCH = '1';
    const adapted = adapt(db, ref.id);
    const actual = await exercise(adapted);
    for (const key of Object.keys(control))
      assert.deepEqual(actual[key], control[key], key);
    console.log('PASS service comparisons', Object.keys(control).length);
    const suffix = randomUUID();
    const titles = ['İ','ı','I','i','𐐀','👩‍💻','漢字','ا','é','e\u0301']
      .map(t => t + suffix);
    for (const conn of [baseline, adapted]) {
      await conn.course.createMany({data: titles.map((title,i) => ({code:'U'+i,title}))});
      await conn.course.updateMany({where:{code:'U0'},data:{title:{set:'ş'+suffix}}});
      await conn.course.upsert({where:{code:'U1'},create:{code:'U1',title:'甲'+suffix},
        update:{title:'甲'+suffix}});
    }
    const opts = {where:{title:{endsWith:suffix}},orderBy:[{title:'asc'}],select:{title:true}};
    const expected = await baseline.course.findMany(opts);
    assert.equal(expected.length,titles.length);
    assert.deepEqual(await adapted.course.findMany(opts),expected);
    console.log('PASS generated Unicode insert, batch update, upsert and sort', expected.length);
  } finally {
    await Promise.all([db.$disconnect(), baseline.$disconnect()]);
  }
}
main()
  .catch((e) => {
    console.error(
      e.code || e.name,
      e.stack
        ?.split('\n')
        .filter((l) => l.includes('at ') && l.includes('compat-paths.cjs'))
        .slice(0, 3),
    );
    console.error(
      String(e.stderr || e.message)
        .split('\n')
        .filter(
          (l) =>
            /ERROR:|Error:|Unknown |Invalid |argument |failed|Cannot |expected|missing/i.test(
              l,
            ) && !/:\/\/|password|token|@/i.test(l),
        )
        .slice(-3)
        .map((l) => l.slice(0, 140)),
    );
    process.exitCode = 1;
  })
  .finally(() => {
    for (const id of ids) docker('rm', '-f', id);
  });
