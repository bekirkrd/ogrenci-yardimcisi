import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma.service';
import {
  AuthMailerService,
  EmailDeliveryError,
} from '../src/auth/auth.mailer.service';
import { NotificationService } from '../src/notifications/notification.service';
import { Reminders } from '../src/notifications/reminders';
import { startNotifications } from '../src/notifications/queue';

const isolated =
  process.env.NOTIFICATION_TEST_FIXTURE === 'isolated'
    ? describe
    : describe.skip;
isolated('isolated notification workflow', () => {
  const db = new PrismaService();
  const mail = new AuthMailerService();
  const reminders = new Reminders(db, mail);
  const center = new NotificationService(db);
  const now = new Date();
  const userId = randomUUID(),
    other = randomUUID(),
    courseId = randomUUID(),
    assignmentId = randomUUID();
  const queueName = 'test-' + randomUUID();
  beforeAll(async () => {
    for (const key of ['DATABASE_URL', 'REDIS_URL', 'MAIL_TEST']) {
      const url = new URL(process.env[key] ?? '');
      if (url.hostname !== '127.0.0.1' || Number(url.port) < 10240)
        throw Error('Isolated ports required');
    }
    if (
      process.env.SMTP_HOST !== '127.0.0.1' ||
      Number(process.env.SMTP_PORT) < 10240
    )
      throw Error('Test SMTP required');
    await db.course.create({
      data: { id: courseId, code: courseId.slice(0, 15), title: 'Fixture' },
    });
    for (const id of [userId, other]) {
      await db.user.create({
        data: {
          id,
          email: id + '@example.invalid',
          status: 'ACTIVE',
          emailVerifiedAt: id === userId ? now : null,
          courseEnrollments: { create: { courseId } },
          notificationPreference: {
            create: { emailAssignmentReminders: true, reminderMinutes: [60] },
          },
        },
      });
    }
    await db.assignment.create({
      data: {
        id: assignmentId,
        title: 'private-synthetic-title',
        courseId,
        status: 'PUBLISHED',
        publishedAt: new Date(+now - 60000),
        dueAt: new Date(+now + 3600000),
      },
    });
  });
  afterAll(async () => {
    await db.$disconnect();
  });
  it('suppresses early and duplicate reminders, scopes read state and skips unverified email', async () => {
    await reminders.schedule(new Date(+now - 1));
    expect((await center.list(userId)).items).toHaveLength(0);
    await Promise.all([reminders.schedule(now), reminders.schedule(now)]);
    const { items } = await center.list(userId);
    expect(items).toHaveLength(1);
    expect(
      await db.notification.count({
        where: { userId: other, delivery: 'PENDING' },
      }),
    ).toBe(0);
    await expect(center.read(other, items[0].id)).rejects.toMatchObject({
      status: 404,
    });
    const first = await center.read(userId, items[0].id);
    expect(await center.read(userId, items[0].id)).toEqual(first);
  });
  it('invalidates old jobs on change and respects opt-out', async () => {
    const old = await db.notification.findFirstOrThrow({ where: { userId } });
    await db.assignment.update({
      where: { id: assignmentId },
      data: { dueAt: new Date(+now + 3590000) },
    });
    await reminders.deliver(old.id, false);
    expect((await center.list(userId)).items).toHaveLength(0);
    expect(
      (await db.notification.findUniqueOrThrow({ where: { id: old.id } }))
        .delivery,
    ).toBe('CANCELLED');
    await db.notificationPreference.update({
      where: { userId: other },
      data: { reminderMinutes: [] },
    });
    await reminders.schedule(now);
    expect((await center.list(other)).items).toHaveLength(0);
    expect((await center.list(userId)).items).toHaveLength(1);
  });
  it('runs the scheduler and retries through BullMQ to local Mailpit once', async () => {
    const smtp = jest.fn(
      async (message: Parameters<AuthMailerService['send']>[0]) => {
        if (
          message.to === userId + '@example.invalid' &&
          smtp.mock.calls.length === 1
        )
          throw Error('temporary');
        await mail.send(message);
      },
    );
    const runtime = await startNotifications(
      db,
      process.env.REDIS_URL!,
      { send: smtp },
      queueName,
    );
    try {
      await runtime.queue.add('tick', {});
      const until = Date.now() + 24000;
      while (
        Date.now() < until &&
        !(await db.notification.count({ where: { userId, delivery: 'SENT' } }))
      )
        await new Promise((resolve) => setTimeout(resolve, 250));
      expect(
        await db.notification.count({ where: { userId, delivery: 'SENT' } }),
      ).toBe(1);
      expect(smtp).toHaveBeenCalledTimes(2);
      expect(smtp.mock.calls[1][0].text).not.toContain(
        'private-synthetic-title',
      );
      const sent = await db.notification.findFirstOrThrow({
        where: { userId, delivery: 'SENT' },
      });
      await reminders.deliver(sent.id, false);
      const result = await fetch(
        process.env.MAIL_TEST +
          '/api/v1/search?query=to:' +
          userId +
          '%40example.invalid',
      );
      expect(result.ok).toBe(true);
      const body = (await result.json()) as {
        messages: { To: { Address: string }[] }[];
      };
      const matching = body.messages.filter((message) =>
        message.To.some(
          ({ Address }) => Address === userId + '@example.invalid',
        ),
      );
      expect(matching).toHaveLength(1);
    } finally {
      await runtime.close();
    }
  }, 35000);
  it('retains an ambiguous SMTP result for inspection without sending again', async () => {
    await db.assignment.update({
      where: { id: assignmentId },
      data: { dueAt: new Date(+now + 3580000) },
    });
    await reminders.schedule(now);
    const pending = await db.notification.findFirstOrThrow({
      where: { userId, delivery: 'PENDING' },
    });
    const send = jest
      .fn()
      .mockRejectedValue(new EmailDeliveryError('SMTP_OUTCOME_UNKNOWN'));
    const runtime = await startNotifications(
      db,
      process.env.REDIS_URL!,
      { send },
      queueName + '-failure',
    );
    try {
      await runtime.queue.add(
        'deliver',
        { id: pending.id },
        { jobId: pending.id },
      );
      const until = Date.now() + 8000;
      while (Date.now() < until && !(await runtime.queue.getFailedCount())) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(await runtime.queue.getFailedCount()).toBe(1);
      expect(
        (await db.notification.findUniqueOrThrow({ where: { id: pending.id } }))
          .delivery,
      ).toBe('FAILED');
      await new Reminders(db, { send }).deliver(pending.id, false);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.close();
    }
  }, 15000);
  it('rechecks channel preferences and enrollment before delivery and on read', async () => {
    await db.assignment.update({
      where: { id: assignmentId },
      data: { dueAt: new Date(+now + 3570000) },
    });
    await reminders.schedule(now);
    const pending = await db.notification.findFirstOrThrow({
      where: { userId, delivery: 'PENDING' },
    });
    await db.notificationPreference.update({
      where: { userId },
      data: { emailAssignmentReminders: false },
    });
    const send = jest.fn();
    await new Reminders(db, { send }).deliver(pending.id, false);
    expect(send).not.toHaveBeenCalled();
    await db.courseEnrollment.update({
      where: { userId_courseId: { userId, courseId } },
      data: { status: 'DROPPED' },
    });
    expect((await center.list(userId)).items).toHaveLength(0);
    await expect(center.read(userId, pending.id)).rejects.toMatchObject({
      status: 404,
    });
  });
});
