import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

const visible = (userId: string) => Prisma.sql`
  FROM "Notification" n
  JOIN "Assignment" a ON a.id=n."assignmentId" AND a."dueAt"=n."dueAt"
  JOIN "Course" c ON c.id=a."courseId" AND c.active
  JOIN "CourseEnrollment" e ON e."courseId"=c.id AND e."userId"=n."userId" AND e.status='ACTIVE'
  WHERE n."userId"=${userId} AND n."inApp" AND a.status='PUBLISHED'
    AND a."publishedAt" <= (now() AT TIME ZONE 'UTC')`;

type Item = {
  id: string;
  assignmentId: string;
  title: string;
  dueAt: Date;
  minutes: number;
  readAt: Date | null;
  createdAt: Date;
};

@Injectable()
export class NotificationService {
  constructor(private readonly db: PrismaService) {}

  async list(userId: string, cursor?: string, limit = 20) {
    const rows = await this.db.$queryRaw<Item[]>`
      SELECT n.id,n."assignmentId",a.title,n."dueAt",n.minutes,n."readAt",n."createdAt"
      ${visible(userId)}
      ${cursor ? Prisma.sql`AND (n."createdAt",n.id)<(SELECT "createdAt",id FROM "Notification" WHERE id=${cursor} AND "userId"=${userId} AND "inApp")` : Prisma.empty}
      ORDER BY n."createdAt" DESC,n.id DESC LIMIT ${limit + 1}`;
    return {
      items: rows.slice(0, limit),
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }

  async read(userId: string, id: string) {
    const [row] = await this.db.$queryRaw<{ readAt: Date }[]>`
      UPDATE "Notification" SET "readAt"=COALESCE("readAt",now() AT TIME ZONE 'UTC')
      WHERE id IN (SELECT n.id ${visible(userId)} AND n.id=${id}) RETURNING "readAt"`;
    if (!row) throw new NotFoundException('Bildirim bulunamadı.');
    return row;
  }
}
