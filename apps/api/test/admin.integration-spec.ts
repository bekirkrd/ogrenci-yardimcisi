import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import argon2 from 'argon2';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { AdminService } from '../src/admin/admin.service';
import { AcademicsService } from '../src/academics/academics.service';
import { normalizeEmail } from '../src/text-compat';
import { PrismaService } from '../src/prisma.service';
import { encryptSensitiveValue, hashSecret } from '../src/auth/auth.crypto';
import { AuthService } from '../src/auth/auth.service';
import { reportWorker } from '../src/admin/export.queue';

const isolated =
  process.env.ADMIN_TEST_FIXTURE === 'isolated' ? describe : describe.skip;
isolated('admin privacy and reports', () => {
  let app: INestApplication, db: PrismaService, base: string;
  const origin = 'http://localhost:3000',
    password = randomUUID();
  type Account = { id: string; cookie: string; csrf: string; session: string };
  let admin: Account,
    student: Account,
    rep: Account,
    noMfa: Account,
    second: Account;
  async function fixture(role: UserRole, mfa = true) {
    const id = randomUUID(),
      csrf = randomUUID(),
      token = randomUUID(),
      session = randomUUID(),
      expires = new Date(Date.now() + 1800000);
    await db.user.create({
      data: {
        id,
        role,
        email: id + '@example.invalid',
        displayName: 'Tester ' + id.slice(0, 8),
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        mfaEnabled: role !== 'STUDENT',
        passwordHash: role === 'ADMIN' ? await argon2.hash(password) : null,
        sessions: {
          create: {
            id: session,
            tokenHash: hashSecret(token),
            csrfTokenHash: hashSecret(csrf),
            expiresAt: expires,
            absoluteExpiresAt: expires,
            mfaVerifiedAt: mfa ? new Date() : null,
          },
        },
      },
    });
    return {
      id,
      csrf,
      session,
      cookie: 'oy-session=' + token + '; oy-csrf=' + csrf,
    };
  }
  beforeAll(async () => {
    for (const key of ['DATABASE_URL', 'REDIS_URL']) {
      const url = new URL(process.env[key] ?? '');
      if (url.hostname !== '127.0.0.1' || Number(url.port) < 10240)
        throw Error('Isolated ports required');
    }
    process.env.APP_WEB_ORIGINS = origin;
    app = await NestFactory.create(AppModule, {
      logger: false,
      abortOnError: false,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    base = (await app.getUrl()) + '/admin/panel/';
    admin = await fixture('ADMIN');
    second = await fixture('ADMIN');
    student = await fixture('STUDENT');
    rep = await fixture('REPRESENTATIVE');
    noMfa = await fixture('ADMIN', false);
  }, 40000);
  afterAll(async () => {
    await app?.close();
  });
  function call(
    a: Account,
    path: string,
    body?: object,
    method = body ? 'POST' : 'GET',
  ) {
    return fetch(base + path, {
      method,
      headers: {
        Origin: origin,
        Cookie: a.cookie,
        'X-CSRF-Token': a.csrf,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  if (process.env.ICU_FIXTURE === 'isolated') {
    it('keeps Turkish name search separate from email identity and uniqueness', async () => {
      const tag = randomUUID().slice(0, 8);
      const names = ['I', 'İ', 'ı', 'i', 'i\u0307'].map((c) => tag + c + 'pek');
      const emails = ['I', 'İ', 'ı', 'other', 'last'].map((c) =>
        normalizeEmail(tag + c + '@example.invalid'),
      );
      for (const [i, displayName] of names.entries()) {
        await db.user.create({
          data: {
            displayName,
            email: emails[i],
            pendingEmail: 'new' + emails[i],
          },
        });
      }
      const search = (term: string) =>
        app.get(AdminService).search(admin.id, { term, limit: 20 });
      for (const c of ['I', 'İ', 'i', 'ı', 'i\u0307']) {
        const result = await search(tag + c + 'pek');
        expect(result.items.map((x) => x.displayName).sort()).toEqual(
          (c === 'ı'
            ? [names[2]]
            : c.length === 2
              ? [names[4]]
              : [names[0], names[1], names[3]]
          ).sort(),
        );
      }
      for (const [i, c] of ['I', 'İ', 'ı'].entries()) {
        const result = await search(tag + c + '@EXAMPLE.INVALID');
        expect(result.items.map((x) => x.displayName)).toEqual([names[i]]);
        expect(result.items[0].email).toContain('***');
      }
      const email = normalizeEmail(' ' + tag + 'i@example.invalid ');
      for (const data of [
        { email },
        { email: tag + 'extra@example.invalid', pendingEmail: 'new' + email },
      ]) {
        await expect(
          db.user.create({ data: { ...data, displayName: 'Duplicate' } }),
        ).rejects.toMatchObject({ code: 'P2002' });
      }
    });
    it('paginates Turkish title matches in both directions without loss', async () => {
      const tag = randomUUID().slice(0, 8);
      const titles = ['A', 'B', 'C', 'D', 'E'].map(
        (c) => c + ' ' + tag + 'İzmir',
      );
      await db.course.createMany({
        data: titles.map((title, i) => ({ title, code: tag + i })),
      });
      for (const direction of ['asc', 'desc'] as const) {
        const seen: string[] = [];
        let cursor: string | undefined;
        for (let i = 0; i < 3; i++) {
          const page = await app
            .get(AcademicsService)
            .listCourseCatalog(student.id, {
              limit: 2,
              search: tag + 'izmir',
              sort: 'title',
              direction,
              cursor,
            });
          seen.push(...page.items.map((x) => x.title));
          cursor = page.nextCursor ?? undefined;
          if (!cursor) break;
        }
        expect(cursor).toBeUndefined();
        expect(seen).toEqual(
          direction === 'asc' ? titles : [...titles].reverse(),
        );
      }
    });
  }
  async function unlock(a: Account) {
    expect((await call(a, 'confirm', { password })).status).toBe(201);
  }
  it('denies anonymous, non-admin, incomplete MFA, CSRF, missing and expired confirmation', async () => {
    expect((await call({ ...admin, cookie: '' }, 'access')).status).toBe(401);
    for (const actor of [student, rep, noMfa]) {
      expect((await call(actor, 'access')).status).toBe(403);
      expect((await call(actor, 'courses')).status).toBe(403);
      expect((await call(actor, 'exports', {})).status).toBe(403);
    }
    expect((await call(admin, 'overview')).status).toBe(403);
    expect(
      (await call({ ...admin, csrf: 'bad' }, 'confirm', { password })).status,
    ).toBe(403);
    expect(
      (await call(admin, 'confirm', { password: randomUUID() })).status,
    ).toBe(403);
    await unlock(admin);
    await db.authSession.update({
      where: { id: admin.session },
      data: { adminVerifiedAt: new Date(Date.now() - 301000) },
    });
    expect((await call(admin, 'overview')).status).toBe(403);
    await unlock(admin);
    expect((await call(admin, 'overview')).status).toBe(200);
    await call(admin, 'lock', {});
    expect((await call(admin, 'overview')).status).toBe(403);
  }, 15000);
  it('masks search, enforces role safeguards, revokes sessions and audits changes', async () => {
    await unlock(admin);
    const target = await fixture('STUDENT');
    const email = target.id + '@example.invalid';
    const r = await call(admin, 'users/search', { term: email });
    expect(r.status).toBe(201);
    expect(await r.text()).not.toContain(email);
    const literal = await call(admin, 'users/search', {
      term: "Tester' OR 'a'='a",
    });
    expect(literal.status).toBe(201);
    expect(await literal.json()).toEqual({ items: [], nextCursor: null });
    const body = {
      role: 'REPRESENTATIVE',
      previousRole: 'STUDENT',
      status: 'ACTIVE',
      previousStatus: 'ACTIVE',
    };
    expect((await call(admin, 'users/' + admin.id, body, 'PATCH')).status).toBe(
      403,
    );
    expect(
      (
        await call(
          admin,
          'users/' + target.id,
          { ...body, role: 'ADMIN' },
          'PATCH',
        )
      ).status,
    ).toBe(409);
    expect(
      (await call(admin, 'users/' + target.id, body, 'PATCH')).status,
    ).toBe(200);
    expect((await call(target, 'access')).status).toBe(401);
    expect(
      (await call(admin, 'users/' + target.id, body, 'PATCH')).status,
    ).toBe(409);
    expect(
      (
        await call(
          admin,
          'users/' + target.id,
          { ...body, previousRole: 'REPRESENTATIVE', status: 'SUSPENDED' },
          'PATCH',
        )
      ).status,
    ).toBe(200);
    expect(
      await db.auditLog.count({
        where: {
          actorId: admin.id,
          action: { startsWith: 'ADMIN_USER:' + target.id },
        },
      }),
    ).toBe(2);
    expect(
      await db.auditLog.count({ where: { action: { contains: email } } }),
    ).toBe(0);
  });
  it('atomically records one MFA login and refuses replay', async () => {
    const previous = process.env.AUTH_ENCRYPTION_KEY;
    process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    try {
      const actor = await fixture('ADMIN');
      const user = await db.user.update({
        where: { id: actor.id },
        data: {
          mfaSecretEncrypted: encryptSensitiveValue(
            'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
          ),
        },
      });
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
      const digest = createHmac('sha1', '12345678901234567890')
        .update(counter)
        .digest();
      const mfaCode = String(
        (digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, '0');
      const login = () =>
        app
          .get(AuthService)
          .login({ email: user.email, password, mfaCode }, randomUUID());
      const result = await login();
      await expect(login()).rejects.toMatchObject({ status: 401 });
      const session = await db.authSession.findUniqueOrThrow({
        where: { tokenHash: hashSecret(result.credentials.sessionToken) },
      });
      expect(session.mfaVerifiedAt).not.toBeNull();
      expect(
        await db.auditLog.count({
          where: { actorId: user.id, action: 'LOGIN_SUCCEEDED' },
        }),
      ).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.AUTH_ENCRYPTION_KEY;
      else process.env.AUTH_ENCRYPTION_KEY = previous;
    }
  }, 15000);

  it('creates neither a session nor a success audit for a stale account', async () => {
    const actor = await fixture('STUDENT');
    const written = await db.recordLogin({
      userId: actor.id,
      updatedAt: new Date(0),
      tokenHash: hashSecret(randomUUID()),
      csrfTokenHash: hashSecret(randomUUID()),
      expiresAt: new Date(Date.now() + 60000),
      absoluteExpiresAt: new Date(Date.now() + 60000),
      mfaVerifiedAt: null,
    });
    expect(written).toBe(0);
    expect(await db.authSession.count({ where: { userId: actor.id } })).toBe(1);
    expect(
      await db.auditLog.count({
        where: { actorId: actor.id, action: 'LOGIN_SUCCEEDED' },
      }),
    ).toBe(0);
  });

  it('protects ticket privacy and handles competing assignments', async () => {
    const t = await db.supportTicket.create({
      data: {
        studentId: student.id,
        category: 'OTHER',
        subject: 'secret subject',
      },
    });
    let cursor: string | null = null;
    let found = false;
    do {
      const list = await call(
        admin,
        'waiting?limit=100' + (cursor ? '&cursor=' + cursor : ''),
      );
      expect(list.status).toBe(200);
      const data = await list.text();
      expect(data).not.toContain(t.subject);
      expect(data).not.toContain(student.id);
      const page = JSON.parse(data) as {
        items: { id: string }[];
        nextCursor: string | null;
      };
      found = page.items.some((item) => item.id === t.id);
      if (page.nextCursor) expect(page.nextCursor).not.toBe(cursor);
      cursor = page.nextCursor;
    } while (!found && cursor);
    expect(found).toBe(true);
    const assign = () =>
      call(admin, 'waiting/' + t.id, { agentId: rep.id }, 'PATCH');
    expect(
      (await Promise.all([assign(), assign()])).map((r) => r.status).sort(),
    ).toEqual([200, 409]);
  });
  it('computes course totals using first READY version, excluding drafts, without PII', async () => {
    const code = randomUUID().slice(0, 12);
    const course = await db.course.create({
      data: { code, title: 'confidential title' },
    });
    const now = Date.now();
    const task = await db.assignment.create({
      data: {
        courseId: course.id,
        title: 'confidential assignment',
        status: 'PUBLISHED',
        publishedAt: new Date(now - 90000),
        dueAt: new Date(now - 30000),
      },
    });
    await db.assignment.create({
      data: { courseId: course.id, title: 'draft' },
    });
    for (let i = 0; i < 5; i++) {
      const actor = await fixture('STUDENT');
      await db.courseEnrollment.create({
        data: { courseId: course.id, userId: actor.id },
      });
      if (i < 3)
        await db.assignmentSubmission.create({
          data: {
            assignmentId: task.id,
            studentId: actor.id,
            content: 'private text',
            versions: {
              create: [
                {
                  version: 1,
                  status: i === 2 ? 'REJECTED' : 'READY',
                  submittedAt: new Date(now - (i === 0 ? 60000 : 10000)),
                },
                ...(i === 0 ? [{ version: 2, status: 'READY' as const }] : []),
              ],
            },
          },
        });
    }
    const report: { items: { code: string }[] } = { items: [] };
    let cursor: string | null = null;
    do {
      const r = await call(
        admin,
        'courses?limit=100' + (cursor ? '&cursor=' + cursor : ''),
      );
      expect(r.status).toBe(200);
      expect(r.headers.get('cache-control')).toContain('no-store');
      const page = (await r.json()) as {
        items: { code: string }[];
        nextCursor: string | null;
      };
      report.items.push(...page.items);
      if (page.nextCursor) expect(page.nextCursor).not.toBe(cursor);
      cursor = page.nextCursor;
    } while (cursor && !report.items.some((item) => item.code === code));
    expect(report.items.find((item) => item.code === code)).toMatchObject({
      expected: 5,
      assignments: 1,
      submitted: 2,
      late: 1,
      overdue: 3,
      rate: 40,
    });
    expect(JSON.stringify(report)).not.toMatch(
      /studentId|email|confidential|private text|ownerId/,
    );
    expect((await call(admin, 'courses?limit=101')).status).toBe(400);
  });
  it('measures first replies without sending ticket or message details', async () => {
    for (let i = 0; i < 5; i++) {
      await db.supportTicket.create({
        data: {
          studentId: student.id,
          agentId: rep.id,
          category: 'ACADEMIC',
          subject: 'hidden request',
          createdAt: new Date(Date.now() - 120000),
          messages: {
            create: {
              senderId: rep.id,
              clientId: randomUUID(),
              text: 'hidden response',
            },
          },
        },
      });
    }
    const summary = await call(admin, 'overview');
    expect(summary.status).toBe(200);
    const data = (await summary.json()) as { firstReplyMinutes: number };
    expect(data.firstReplyMinutes).not.toBeNull();
    expect(JSON.stringify(data)).not.toMatch(
      /hidden|studentId|agentId|email|ratingComment/,
    );
  });
  it('queues CSV, blocks other admins and limits, audits, and escapes downloads', async () => {
    await unlock(second);
    const special = '=1+' + Date.now();
    await db.course.create({ data: { code: special, title: 'secret title' } });
    const worker = reportWorker(db);
    try {
      const job = (await (await call(admin, 'exports', {})).json()) as {
        id: string;
      };
      const url = 'exports/' + job.id;
      expect((await call(second, url)).status).toBe(404);
      for (let i = 0; i < 50; i++) {
        const { state } = (await (await call(admin, url)).json()) as {
          state: string;
        };
        if (state === 'completed') break;
        if (state === 'failed') throw Error('worker failed');
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect((await call(second, url + '/download', {})).status).toBe(404);
      const csv = await call(admin, url + '/download', {});
      expect(csv.status).toBe(201);
      const result = (await csv.json()) as { csv: string };
      expect(result.csv).toContain("'" + special);
      expect(result.csv).not.toMatch(
        /secret title|example.invalid|studentId|private text/,
      );
      for (let i = 0; i < 2; i++)
        expect((await call(admin, url + '/download', {})).status).toBe(201);
      expect((await call(admin, url + '/download', {})).status).toBe(429);
      expect(
        await db.auditLog.count({
          where: {
            actorId: admin.id,
            action: 'ADMIN_EXPORT_DOWNLOAD:' + job.id,
          },
        }),
      ).toBe(3);
    } finally {
      await worker.close();
    }
  }, 25000);
});
