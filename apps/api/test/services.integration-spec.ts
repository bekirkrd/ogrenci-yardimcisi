import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { AuthMailerService } from '../src/auth/auth.mailer.service';
import { RedisService } from '../src/redis.service';

const REQUIRED_ENV = ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SMTP_FROM'];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]?.trim());

if (process.env.RUN_SERVICE_INTEGRATION_TESTS !== '1') {
  throw new Error(
    'Set RUN_SERVICE_INTEGRATION_TESTS=1 to run against explicitly configured integration services.',
  );
}

if (missingEnv.length > 0) {
  throw new Error(
    `Missing integration settings: ${missingEnv.join(', ')}. Values are not displayed.`,
  );
}

if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)) {
  throw new Error('SMTP_USER and SMTP_PASSWORD must be configured together.');
}

const prisma = new PrismaClient();
const redis = new RedisService();
const mailer = new AuthMailerService();

afterAll(async () => {
  await prisma.$disconnect();
  redis.onModuleDestroy();
});

describe('real PostgreSQL, Redis, and SMTP integration', () => {
  it('connects to PostgreSQL and confirms auth and academic migrations and tables', async () => {
    let migrationRows: Array<{
      migration_name: string;
      finished_at: Date | null;
      rolled_back_at: Date | null;
    }>;
    let tables: Array<{ table_name: string }>;

    try {
      migrationRows = await prisma.$queryRaw<
        Array<{
          migration_name: string;
          finished_at: Date | null;
          rolled_back_at: Date | null;
        }>
      >`
        SELECT migration_name, finished_at, rolled_back_at
        FROM "_prisma_migrations"
        WHERE migration_name IN (
          '20261220151500_auth_access',
          '20261220170000_student_profile_dashboard',
          '20261220175200_courses_announcements',
          '20261220190000_course_assignments',
          '20261220191000_assignment_submissions',
          '20261220202000_assignment_submission_files'
        )
      `;
      tables = await prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = current_schema()
          AND table_name = ANY(ARRAY[
            'User', 'AuthSession', 'AuthToken', 'AuditLog', 'EmailOutbox',
            'NotificationPreference', 'StudentTodo', 'Course',
            'CourseEnrollment', 'Announcement', 'AnnouncementRead',
            'Assignment', 'AssignmentSubmission',
            'AssignmentSubmissionVersion', 'AssignmentSubmissionFile'
          ])
      `;
    } catch (error: unknown) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      throw new Error(
        `PostgreSQL integration check failed (${errorName}); connection details are suppressed.`,
      );
    }

    expect(
      new Set(migrationRows.map(({ migration_name }) => migration_name)),
    ).toEqual(
      new Set([
        '20261220151500_auth_access',
        '20261220170000_student_profile_dashboard',
        '20261220175200_courses_announcements',
        '20261220190000_course_assignments',
        '20261220191000_assignment_submissions',
        '20261220202000_assignment_submission_files',
      ]),
    );
    expect(
      migrationRows.every(
        ({ finished_at, rolled_back_at }) =>
          finished_at instanceof Date && rolled_back_at === null,
      ),
    ).toBe(true);
    expect(new Set(tables.map(({ table_name }) => table_name))).toEqual(
      new Set([
        'User',
        'AuthSession',
        'AuthToken',
        'AuditLog',
        'EmailOutbox',
        'NotificationPreference',
        'StudentTodo',
        'Course',
        'CourseEnrollment',
        'Announcement',
        'AnnouncementRead',
        'Assignment',
        'AssignmentSubmission',
        'AssignmentSubmissionVersion',
        'AssignmentSubmissionFile',
      ]),
    );
  });

  it('checks Redis availability and an expiring isolated counter', async () => {
    if (!(await redis.isReady())) {
      throw new Error(
        'Redis integration check failed: service is unavailable.',
      );
    }

    const key = `integration-check:${randomUUID()}`;
    let first: number;
    let second: number;
    try {
      first = await redis.incrementFixedWindow(key, 60);
      second = await redis.incrementFixedWindow(key, 60);
    } catch (error: unknown) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      throw new Error(
        `Redis integration check failed (${errorName}); connection details are suppressed.`,
      );
    }

    expect(first).toBe(1);
    expect(second).toBe(2);
  });

  it('enforces both login budgets without charging accounts blocked at the IP', async () => {
    const ip = randomUUID();
    const account = randomUUID();
    for (let i = 0; i < 30; i++)
      expect(await redis.allowLogin(ip, randomUUID())).toBe(true);
    expect(await redis.allowLogin(ip, account)).toBe(false);
    for (let i = 0; i < 8; i++)
      expect(await redis.allowLogin(randomUUID(), account)).toBe(true);
    expect(await redis.allowLogin(randomUUID(), account)).toBe(false);
  });

  it('verifies SMTP connectivity and credentials without sending email', async () => {
    await expect(mailer.verifyConnection()).resolves.toBeUndefined();
  });
});
