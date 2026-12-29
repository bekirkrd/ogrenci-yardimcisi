import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { type Socket, io } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { hashSecret } from '../src/auth/auth.crypto';
import { PrismaService } from '../src/prisma.service';

const testSuite =
  process.env.SUPPORT_TEST_FIXTURE === 'isolated' ? describe : describe.skip;
testSuite('support REST and websocket', () => {
  let app: INestApplication, db: PrismaService, base: string;
  const origin = 'http://localhost:3000';
  const sockets: Socket[] = [];
  type Actor = { id: string; cookie: string; csrf: string; session: string };
  let student: Actor,
    other: Actor,
    admin: Actor,
    rep: Actor,
    next: Actor,
    noMfa: Actor;
  async function fixture(role: UserRole, verified = true) {
    const id = randomUUID(),
      token = randomUUID(),
      csrf = randomUUID(),
      session = randomUUID();
    const end = new Date(Date.now() + 600000);
    await db.user.create({
      data: {
        id,
        email: id + '@example.invalid',
        status: 'ACTIVE',
        role,
        emailVerifiedAt: new Date(),
        mfaEnabled: role !== 'STUDENT',
        sessions: {
          create: {
            id: session,
            tokenHash: hashSecret(token),
            csrfTokenHash: hashSecret(csrf),
            expiresAt: end,
            absoluteExpiresAt: end,
            mfaVerifiedAt: verified ? new Date() : null,
          },
        },
      },
    });
    return {
      id,
      cookie: 'oy-session=' + token + '; oy-csrf=' + csrf,
      csrf,
      session,
    };
  }
  beforeAll(async () => {
    for (const key of ['DATABASE_URL', 'REDIS_URL']) {
      const url = new URL(process.env[key] ?? '');
      if (url.hostname !== '127.0.0.1' || Number(url.port) < 10240)
        throw Error('Isolated database required');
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
    base = await app.getUrl();
    db = app.get(PrismaService);
    [student, other, admin, rep, next, noMfa] = await Promise.all([
      fixture('STUDENT'),
      fixture('STUDENT'),
      fixture('ADMIN'),
      fixture('REPRESENTATIVE'),
      fixture('REPRESENTATIVE'),
      fixture('ADMIN', false),
    ]);
  }, 30000);
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
  });
  function call(
    a: Actor,
    path = '',
    body?: object,
    method = body ? 'POST' : 'GET',
  ) {
    return fetch(base + '/support/tickets' + path, {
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
  function connect(a: Actor, ticket: string, source = origin) {
    return new Promise<Socket>((resolve, reject) => {
      const socket = io(base, {
        path: '/support-live',
        transports: ['websocket'],
        auth: { ticket },
        extraHeaders: { Origin: source, Cookie: a.cookie },
        reconnection: false,
        timeout: 3000,
      });
      sockets.push(socket);
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', () => {
        socket.close();
        reject(Error('denied'));
      });
    });
  }
  async function create(a: Actor) {
    const input = {
      subject: 'Question',
      text: 'Private',
      clientId: randomUUID(),
      category: 'TECHNICAL',
      priority: 'HIGH',
    };
    const result = await call(a, '', input);
    expect(result.status).toBe(201);
    const { id } = (await result.json()) as { id: string };
    expect(
      ((await (await call(a, '', input)).json()) as { id: string }).id,
    ).toBe(id);
    return id;
  }
  const message = (text: string) => ({ clientId: randomUUID(), text });
  it('rejects anonymous, MFA, CSRF, IDOR, HTML, oversized and role escalation attempts', async () => {
    const id = await create(student);
    const path = '/' + id + '/messages';
    expect((await call({ ...student, cookie: '' })).status).toBe(401);
    expect((await call(noMfa)).status).toBe(403);
    expect(
      (await call({ ...student, csrf: 'bad' }, path, message('hello'))).status,
    ).toBe(403);
    for (const a of [other, rep]) {
      expect((await call(a, path)).status).toBe(404);
      expect((await call(a, path, message('attack'))).status).toBe(404);
      await expect(connect(a, id)).rejects.toThrow('denied');
    }
    await expect(
      connect(student, id, 'https://invalid.example'),
    ).rejects.toThrow('denied');
    await expect(connect(noMfa, id)).rejects.toThrow('denied');
    expect(
      (await call(student, '/' + id + '/agent', { agentId: rep.id }, 'PATCH'))
        .status,
    ).toBe(403);
    for (const bad of ['<img src=x>', 'x'.repeat(2001)])
      expect((await call(student, path, message(bad))).status).toBe(400);
    const foreign = await db.message.findFirstOrThrow({
      where: { ticketId: id },
    });
    const own = await create(other);
    expect(
      (
        await call(
          other,
          '/' + own + '/messages/' + foreign.id + '/read',
          {},
          'PATCH',
        )
      ).status,
    ).toBe(404);
    expect(
      (await call(other, '/' + own + '/messages?cursor=' + foreign.id)).status,
    ).toBe(404);
  });
  it('delivers after assignment, replays safely, recovers history and revokes a live room', async () => {
    const id = await create(student);
    const path = '/' + id + '/messages';
    const assign = (agentId: string) =>
      call(admin, '/' + id + '/agent', { agentId }, 'PATCH');
    expect((await assign(rep.id)).status).toBe(200);
    const active = await connect(rep, id);
    const event = new Promise<void>((resolve) =>
      active.once('changed', () => resolve()),
    );
    const body = message('question');
    const sent = await Promise.all([
      call(student, path, body),
      call(student, path, body),
    ]);
    expect(sent.map((r) => r.status)).toEqual([201, 201]);
    await event;
    expect(await db.message.count({ where: { ticketId: id } })).toBe(2);
    expect((await call(student, path, message('question'))).status).toBe(429);
    const first = await db.message.findFirstOrThrow({
      where: { ticketId: id, text: 'question' },
    });
    expect(
      (await call(rep, path + '/' + first.id + '/read', {}, 'PATCH')).status,
    ).toBe(200);
    expect(
      (await db.message.findUniqueOrThrow({ where: { id: first.id } })).readAt,
    ).not.toBeNull();
    active.disconnect();
    await call(student, path, message('offline'));
    const restored = await connect(rep, id);
    const history = (await (await call(rep, path + '?limit=2')).json()) as {
      items: { text: string }[];
      nextCursor: string;
    };
    expect(history.items[0].text).toBe('offline');
    expect(history.nextCursor).toBeTruthy();
    const disconnected = new Promise<void>((resolve) =>
      restored.once('disconnect', () => resolve()),
    );
    expect((await assign(next.id)).status).toBe(200);
    await disconnected;
    expect((await call(rep, path)).status).toBe(404);
    await expect(connect(rep, id)).rejects.toThrow('denied');
    expect((await call(next, path)).status).toBe(200);
    expect((await call(next, path, message('answer'))).status).toBe(201);
  }, 15000);
  it('limits message bursts and refuses client-selected rooms', async () => {
    const actor = await fixture('STUDENT');
    const id = await create(actor);
    const socket = await connect(actor, id);
    const disconnected = new Promise<void>((resolve) =>
      socket.once('disconnect', () => resolve()),
    );
    socket.emit('join', randomUUID());
    await disconnected;
    const route = '/' + id + '/messages';
    for (let i = 0; i < 30; i++) {
      expect((await call(actor, route, message('line ' + i))).status).toBe(201);
    }
    expect((await call(actor, route, message('limited'))).status).toBe(429);
    const first = (await (await call(actor, route)).json()) as {
      items: { id: string }[];
      nextCursor: string;
    };
    const second = (await (
      await call(actor, route + '?cursor=' + first.nextCursor)
    ).json()) as { items: { id: string }[] };
    expect(first.items).toHaveLength(20);
    expect(
      new Set([...first.items, ...second.items].map((m) => m.id)).size,
    ).toBe(31);
  }, 30000);
  it('closes, rates, reopens and enforces account limits', async () => {
    const actor = await fixture('STUDENT');
    const root = '/' + (await create(actor));
    const rating = () => call(actor, root + '/rating', { rating: 5 }, 'PATCH');
    expect((await rating()).status).toBe(409);
    expect(
      (await call(actor, root + '/state', { status: 'CLOSED' }, 'PATCH'))
        .status,
    ).toBe(200);
    expect(
      (await call(actor, root + '/messages', message('late'))).status,
    ).toBe(409);
    expect((await rating()).status).toBe(200);
    expect(
      (await call(actor, root + '/state', { status: 'OPEN' }, 'PATCH')).status,
    ).toBe(200);
    for (let i = 0; i < 3; i++)
      expect((await call(actor, '', {})).status).toBe(400);
    const payload = {
      subject: 'Extra',
      category: 'OTHER',
      priority: 'LOW',
      ...message('ok'),
    };
    for (let i = 0; i < 3; i++)
      expect(
        (await call(actor, '', { ...payload, clientId: randomUUID() })).status,
      ).toBe(201);
    expect((await call(actor, '', payload)).status).toBe(429);
    await db.authSession.update({
      where: { id: actor.session },
      data: { revokedAt: new Date() },
    });
    await expect(connect(actor, root.slice(1))).rejects.toThrow('denied');
  }, 15000);
});
