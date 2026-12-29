import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { hashSecret } from '../src/auth/auth.crypto';
import { PrismaService } from '../src/prisma.service';

const isolated =
  process.env.FEEDBACK_TEST_FIXTURE === 'isolated' ? describe : describe.skip;
isolated('feedback privacy and moderation', () => {
  let app: INestApplication, db: PrismaService, base: string;
  const origin = 'http://localhost:3000';
  type Account = { id: string; cookie: string; csrf: string };
  let owner: Account,
    other: Account,
    admin: Account,
    rep: Account,
    noMfa: Account;
  async function account(role: UserRole = 'STUDENT', mfa = true) {
    const id = randomUUID(),
      csrf = randomUUID(),
      token = randomUUID(),
      end = new Date(Date.now() + 600000);
    await db.user.create({
      data: {
        id,
        role,
        displayName: 'Fixture ' + id.slice(0, 8),
        email: id + '@example.invalid',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        mfaEnabled: role !== 'STUDENT',
        sessions: {
          create: {
            tokenHash: hashSecret(token),
            csrfTokenHash: hashSecret(csrf),
            expiresAt: end,
            absoluteExpiresAt: end,
            mfaVerifiedAt: mfa ? new Date() : null,
          },
        },
      },
    });
    return { id, csrf, cookie: 'oy-session=' + token + '; oy-csrf=' + csrf };
  }
  beforeAll(async () => {
    for (const key of ['DATABASE_URL', 'REDIS_URL']) {
      const url = new URL(process.env[key] ?? '');
      if (url.hostname !== '127.0.0.1' || Number(url.port) < 10240)
        throw Error('Isolated test ports required');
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
    base = (await app.getUrl()) + '/feedback';
    [owner, other, admin, rep, noMfa] = await Promise.all([
      account(),
      account(),
      account('ADMIN'),
      account('REPRESENTATIVE'),
      account('ADMIN', false),
    ]);
  }, 30000);
  afterAll(async () => {
    await app?.close();
  });
  function call(
    a: Account,
    path = '',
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
  const payload = () => ({
    kind: 'COMPLAINT',
    category: 'EDUCATION',
    text: 'synthetic ' + randomUUID(),
  });
  async function create(a: Account, shareName = false) {
    const r = await call(a, '', { ...payload(), shareName });
    expect(r.status).toBe(201);
    return '/' + ((await r.json()) as { id: string }).id;
  }
  const review = (path: string, status: string, previousStatus = 'NEW') =>
    call(
      admin,
      path + '/review',
      {
        status,
        previousStatus,
        category: 'EDUCATION',
        previousCategory: 'EDUCATION',
      },
      'PATCH',
    );
  it('separates ownership and admin-only notes, hides identity and audit content', async () => {
    const path = await create(owner);
    const note = 'private ' + randomUUID();
    expect((await call(admin, path + '/notes', { text: note })).status).toBe(
      201,
    );
    expect(await (await call(admin, path + '/notes')).text()).toContain(note);
    for (const a of [owner, other, rep]) {
      expect((await call(a, path + '/notes')).status).toBe(403);
      expect((await call(a, path + '/notes', { text: note })).status).toBe(403);
    }
    for (const a of [owner, admin]) {
      const r = await call(a, path);
      expect(r.headers.get('cache-control')).toContain('no-store');
      const result = await r.text();
      expect(result).not.toContain('notes');
      expect(result).not.toContain(note);
      expect(result).not.toContain(owner.id);
      expect(result).not.toContain('Fixture');
      expect(result).not.toContain('email');
    }
    const list = await (await call(owner)).text();
    expect(list).not.toContain('synthetic');
    expect(list).not.toContain(note);
    expect(
      await db.auditLog.count({ where: { action: { contains: note } } }),
    ).toBe(0);
  });
  it('rejects IDOR, staff without MFA, extra fields, CSRF and invalid HTML', async () => {
    const path = await create(owner);
    expect((await call({ ...owner, cookie: '' })).status).toBe(401);
    expect(
      (await call({ ...owner, csrf: 'invalid' }, '', payload())).status,
    ).toBe(403);
    expect((await call(rep, path)).status).toBe(403);
    expect((await call(noMfa, path)).status).toBe(403);
    expect((await call(other, path)).status).toBe(404);
    expect((await call(other, '?cursor=' + path.slice(1))).status).toBe(404);
    expect((await call(owner, path + '/review', {}, 'PATCH')).status).toBe(403);
    expect((await call(admin, '', payload())).status).toBe(403);
    expect(
      (await call(owner, '', { ...payload(), ownerId: other.id })).status,
    ).toBe(400);
    expect(
      (await call(owner, '', { ...payload(), text: '<img src=x>' })).status,
    ).toBe(400);
  });
  it('enforces review, stale writes and one rating even under concurrency', async () => {
    const path = await create(owner);
    const rate = (a: Account) =>
      call(a, path + '/rating', { rating: 4, comment: 'useful' });
    expect((await rate(owner)).status).toBe(409);
    expect((await review(path, 'RESOLVED')).status).toBe(400);
    expect((await review(path, 'REVIEWING')).status).toBe(200);
    expect((await review(path, 'REVIEWING')).status).toBe(409);
    expect((await review(path, 'RESOLVED', 'REVIEWING')).status).toBe(200);
    expect((await rate(other)).status).toBe(404);
    expect((await rate(admin)).status).toBe(403);
    const responses = await Promise.all([rate(owner), rate(owner)]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await (await call(owner, path)).json()).toMatchObject({
      rating: 4,
      ratingComment: 'useful',
    });
  });
  it('shares only the chosen display name, changes category and moderates rejection', async () => {
    const path = await create(other, true);
    const result = (await (await call(admin, path)).json()) as {
      publicName: string;
    };
    expect(result.publicName).toBe('Fixture ' + other.id.slice(0, 8));
    expect((await review(path, 'REVIEWING')).status).toBe(200);
    expect(
      (
        await call(
          admin,
          path + '/review',
          {
            previousStatus: 'REVIEWING',
            previousCategory: 'EDUCATION',
            category: 'OTHER',
            status: 'REJECTED',
          },
          'PATCH',
        )
      ).status,
    ).toBe(200);
    expect(await (await call(other, path)).json()).toMatchObject({
      category: 'OTHER',
      status: 'REJECTED',
    });
    expect((await call(other, path + '/rating', { rating: 1 })).status).toBe(
      409,
    );
  });
  it('limits concurrent duplicate submissions and paginates by owner', async () => {
    const actor = await account(),
      body = payload();
    const results = await Promise.all([
      call(actor, '', body),
      call(actor, '', body),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 429]);
    for (const kind of ['WISH', 'SUGGESTION', 'WISH'])
      expect((await call(actor, '', { ...payload(), kind })).status).toBe(201);
    expect((await call(actor, '', payload())).status).toBe(429);
    const first = (await (await call(actor, '?limit=2')).json()) as {
      nextCursor: string;
      items: { id: string }[];
    };
    const last = (await (
      await call(actor, '?limit=2&cursor=' + first.nextCursor)
    ).json()) as { items: { id: string }[] };
    expect(new Set([...first.items, ...last.items].map((i) => i.id)).size).toBe(
      4,
    );
  });
});
