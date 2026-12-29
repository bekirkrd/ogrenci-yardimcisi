import 'dotenv/config';
import { PrismaService } from '../prisma.service';
import { reportWorker } from './export.queue';
async function main() {
  if (!process.env.REDIS_URL || !process.env.DATABASE_URL) throw Error();
  const db = new PrismaService();
  await db.$connect();
  const worker = reportWorker(db);
  const stop = async () => {
    await worker.close();
    await db.$disconnect();
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}
void main().catch(() => {
  console.error('admin_report_start_failed');
  process.exit(1);
});
