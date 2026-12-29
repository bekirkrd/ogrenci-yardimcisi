import { Prisma, PrismaClient } from '@prisma/client';
import {
  AuthMailerService,
  EmailDeliveryError,
} from '../auth/auth.mailer.service';

export const offsets = [10080, 4320, 1440, 60];
export function reminderTime(due: Date, minutes: number) {
  return new Date(due.getTime() - minutes * 60000);
}

// The current assignment is the schedule. Never copy future due dates to Redis.
const audience = Prisma.sql`
  JOIN "Course" c ON c.id=a."courseId" AND c.active
  JOIN "CourseEnrollment" e ON e."courseId"=c.id AND e.status='ACTIVE'
  JOIN "User" u ON u.id=e."userId" AND u.status='ACTIVE' AND u.role='STUDENT'
  LEFT JOIN "NotificationPreference" p ON p."userId"=u.id`;
const unfinished = Prisma.sql`
  NOT EXISTS (SELECT 1 FROM "AssignmentSubmission" s
  JOIN "AssignmentSubmissionVersion" v ON v."submissionId"=s.id
  WHERE s."assignmentId"=a.id AND s."studentId"=u.id AND v.status='READY')`;

export class Reminders {
  constructor(
    private db: PrismaClient,
    private mail: Pick<AuthMailerService, 'send'>,
  ) {}

  async schedule(now = new Date()) {
    // Allow one hour of recovery after an outage, never after the deadline.
    for (const minutes of offsets) {
      const end = reminderTime(now, -minutes);
      const start = new Date(end.getTime() - 3600000);
      let count: number;
      do {
        count = await this.db.$executeRaw`
        INSERT INTO "Notification" (id,"userId","assignmentId","dueAt",minutes,"inApp",delivery)
        SELECT gen_random_uuid()::text,u.id,a.id,a."dueAt",${minutes}::int,coalesce(p."inAppReminders",true),
          CASE WHEN p."emailAssignmentReminders" AND u."emailVerifiedAt" IS NOT NULL THEN 'PENDING' ELSE 'NONE' END::"NotificationDelivery"
        FROM "Assignment" a ${audience}
        WHERE a.status='PUBLISHED' AND a."publishedAt"<=${now}
          AND a."dueAt" > ${start} AND a."dueAt" <= ${end} AND a."dueAt" > ${now}
          AND (p."userId" IS NULL OR ${minutes}::int=ANY(p."reminderMinutes"))
          AND (coalesce(p."inAppReminders",true) OR (p."emailAssignmentReminders" AND u."emailVerifiedAt" IS NOT NULL))
          AND ${unfinished}
          AND NOT EXISTS (SELECT 1 FROM "Notification" n WHERE n."userId"=u.id AND n."assignmentId"=a.id
            AND n."dueAt"=a."dueAt" AND n.minutes=${minutes}::int)
        LIMIT 500 ON CONFLICT DO NOTHING`;
      } while (count === 500);
    }
    await this.db.notification.updateMany({
      where: {
        delivery: 'SENDING',
        claimedAt: { lt: new Date(now.getTime() - 300000) },
      },
      data: { delivery: 'FAILED' },
    });
  }

  async deliver(id: string, finalAttempt: boolean) {
    const [recipient] = await this.db.$queryRaw<{ email: string }[]>`
      UPDATE "Notification" n SET delivery='SENDING',"claimedAt"=now() AT TIME ZONE 'UTC'
      FROM "Assignment" a ${audience}
      WHERE n.id=${id} AND n.delivery='PENDING' AND a.id=n."assignmentId" AND u.id=n."userId"
        AND n."dueAt"=a."dueAt" AND a."dueAt" > (now() AT TIME ZONE 'UTC')
        AND a.status='PUBLISHED' AND a."publishedAt" <= (now() AT TIME ZONE 'UTC')
        AND p."emailAssignmentReminders" AND n.minutes=ANY(p."reminderMinutes")
        AND u."emailVerifiedAt" IS NOT NULL AND ${unfinished}
      RETURNING u.email`;
    if (!recipient) {
      await this.db.notification.updateMany({
        where: { id, delivery: 'PENDING' },
        data: { delivery: 'CANCELLED' },
      });
      return;
    }
    const text =
      'Bir ödevinin son teslim tarihi yaklaşıyor. Ayrıntıları görmek için Öğrenci Yardımcısı hesabına giriş yap.';
    try {
      await this.mail.send({
        to: recipient.email,
        subject: 'Ödev hatırlatması',
        text,
        html: '<p>' + text + '</p>',
        messageId: '<' + id + '@notifications.invalid>',
      });
    } catch (error) {
      const unknown =
        error instanceof EmailDeliveryError &&
        error.code === 'SMTP_OUTCOME_UNKNOWN';
      await this.db.notification.update({
        where: { id },
        data: { delivery: finalAttempt || unknown ? 'FAILED' : 'PENDING' },
      });
      throw new Error(unknown ? 'AMBIGUOUS_DELIVERY' : 'DELIVERY_FAILED');
    }
    await this.db.notification.update({
      where: { id },
      data: { delivery: 'SENT', sentAt: new Date() },
    });
  }
}
