import 'dotenv/config';
import { PrismaService } from '../prisma.service';
import { AuthMailerService } from '../auth/auth.mailer.service';
import { startNotifications } from './queue';

async function main() {
  const url = process.env.REDIS_URL;
  if (!url || !process.env.DATABASE_URL)
    throw new Error('Missing configuration');
  const db = new PrismaService();
  await db.$connect();
  const runtime = await startNotifications(db, url, new AuthMailerService());
  const stop = async () => {
    await runtime.close();
    await db.$disconnect();
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}
void main().catch(() => {
  console.error('notification_worker_start_failed');
  process.exit(1);
});
