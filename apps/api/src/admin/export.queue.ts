import Redis from 'ioredis';
import {
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type PrismaClient } from '@prisma/client';
import { type Job, Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { hashSecret } from '../auth/auth.crypto';
import { PrismaService } from '../prisma.service';
import { buildCsv } from './reports';

type Payload = { owner: string; session: string; expires: number };
const queueName = 'admin-course-csv';
const key = (id: string) => 'report:csv:' + id;
const failure = () => console.error('admin_report_queue_error');
function connection() {
  const url = process.env.REDIS_URL;
  if (!url) throw new ServiceUnavailableException('Rapor kuyruğu hazır değil.');
  return { url, connectTimeout: 3000 };
}
function reportCache() {
  const { url, connectTimeout } = connection();
  const client = new Redis(url, {
    connectTimeout,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });
  client.on('error', failure);
  return client;
}
@Injectable()
export class ReportQueue implements OnModuleDestroy {
  private cache?: Redis;
  private queue?: Queue<Payload>;
  constructor(private db: PrismaService) {}
  private get() {
    if (!this.queue) {
      this.queue = new Queue<Payload>(queueName, {
        connection: { ...connection(), maxRetriesPerRequest: 1 },
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 3000 },
          removeOnComplete: { age: 900, count: 200 },
          removeOnFail: { age: 86400, count: 500 },
        },
      });
      this.queue.on('error', failure);
    }
    return this.queue;
  }
  async request(owner: string, session: string) {
    if ((await this.get().count()) >= 100)
      throw new ServiceUnavailableException(
        'Rapor kuyruğu dolu. Daha sonra tekrar deneyin.',
      );
    const id = randomUUID();
    const expires = Date.now() + 900000;
    await this.db.auditLog.create({
      data: { actorId: owner, action: 'ADMIN_EXPORT_REQUEST:' + id },
    });
    await this.get().add(
      'courses',
      { owner, session: hashSecret(session), expires },
      { jobId: id },
    );
    return { id, expires };
  }
  async read(owner: string, session: string, id: string, download: boolean) {
    const q = this.get();
    const job = await q.getJob(id);
    if (
      !job ||
      job.data.owner !== owner ||
      job.data.session !== hashSecret(session) ||
      job.data.expires <= Date.now()
    )
      throw new NotFoundException();
    const state = await job.getState();
    if (!download) return { state };
    if (state !== 'completed') throw new NotFoundException();
    const client = (this.cache ??= reportCache());
    const csv = await client.get(key(id));
    if (!csv) throw new NotFoundException();
    await this.db.auditLog.create({
      data: { actorId: owner, action: 'ADMIN_EXPORT_DOWNLOAD:' + id },
    });
    return { csv };
  }
  async onModuleDestroy() {
    this.cache?.disconnect();
    await this.queue?.close();
  }
}
export function reportWorker(db: PrismaClient) {
  const cache = reportCache();
  const worker = new Worker<Payload>(
    queueName,
    async (job: Job<Payload>) => {
      try {
        if (!job.id || job.data.expires <= Date.now()) throw Error();
        const admin = await db.user.findFirst({
          where: {
            id: job.data.owner,
            role: 'ADMIN',
            status: 'ACTIVE',
            mfaEnabled: true,
            emailVerifiedAt: { not: null },
          },
          select: { id: true },
        });
        if (!admin) throw Error();
        const csv = await db.$transaction((tx) => buildCsv(tx), {
          isolationLevel: 'RepeatableRead',
          timeout: 90000,
        });
        const ttl = job.data.expires - Date.now();
        if (ttl <= 0) throw Error();
        await cache.set(key(job.id), csv, 'PX', ttl);
      } catch {
        throw Error('ADMIN_REPORT_FAILED');
      }
    },
    {
      connection: { ...connection(), maxRetriesPerRequest: null },
      concurrency: 1,
    },
  );
  worker.once('closed', () => cache.disconnect());
  worker.on('error', failure);
  worker.on('failed', () => console.error('admin_report_failed'));
  return worker;
}
