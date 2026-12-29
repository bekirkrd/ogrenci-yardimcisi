import { PrismaClient } from '@prisma/client';
import { type Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import { Reminders } from './reminders';
import { AuthMailerService } from '../auth/auth.mailer.service';

export async function startNotifications(
  db: PrismaClient,
  url: string,
  mail: Pick<AuthMailerService, 'send'>,
  name = 'assignment-reminders',
) {
  const connection = { url, maxRetriesPerRequest: null };
  const options = {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: 86400, count: 10000 },
    removeOnFail: false,
  };
  const queue = new Queue(name, { connection, defaultJobOptions: options });
  const reminders = new Reminders(db, mail);
  const report = () => console.error('notification_queue_error');
  queue.on('error', report);
  const worker = new Worker(
    name,
    async (job: Job<{ id?: string }>) => {
      try {
        if (job.name === 'tick') {
          await reminders.schedule();
          let cursor: string | undefined;
          for (;;) {
            // Pending work remains in PostgreSQL for the next scheduled tick.
            if ((await queue.count()) >= 2000) break;
            const batch: { id: string }[] = await db.notification.findMany({
              where: { delivery: 'PENDING', id: { gt: cursor } },
              select: { id: true },
              orderBy: { id: 'asc' },
              take: 200,
            });
            if (!batch.length) break;
            await queue.addBulk(
              batch.map(({ id }) => ({
                name: 'deliver',
                data: { id },
                opts: { jobId: id },
              })),
            );
            cursor = batch[batch.length - 1].id;
          }
          return;
        }
        if (job.name === 'deliver' && job.data.id) {
          await reminders.deliver(
            job.data.id,
            job.attemptsMade + 1 >= options.attempts,
          );
        }
      } catch (error) {
        if (error instanceof Error && error.message === 'AMBIGUOUS_DELIVERY')
          throw new UnrecoverableError('SMTP_OUTCOME_UNKNOWN');
        throw new Error('NOTIFICATION_JOB_FAILED');
      }
    },
    { connection, concurrency: 4 },
  );
  worker.on('error', report);
  worker.on('failed', (job, error) => {
    const terminal =
      error instanceof UnrecoverableError ||
      (job?.attemptsMade ?? 0) >= options.attempts;
    console.error(
      terminal ? 'notification_dead_letter' : 'notification_retry',
      job?.attemptsMade,
    );
  });
  await queue.upsertJobScheduler(
    'scan',
    { every: 30000 },
    { name: 'tick', data: {}, opts: options },
  );
  return {
    queue,
    worker,
    async close() {
      await worker.close();
      await queue.close();
    },
  };
}
