import { normalizeEmail, searchKey, useSearchView } from '../text-compat';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  Prisma,
  type TicketCategory,
  type TicketPriority,
} from '@prisma/client';
import argon2 from 'argon2';
import { PrismaService } from '../prisma.service';
import type { AdminPage, ChangeUser, UserSearch } from './admin.dto';
import { ADMIN_WINDOW } from './admin.guard';

const userFields = {
  id: true,
  displayName: true,
  email: true,
  status: true,
  role: true,
  mfaEnabled: true,
} satisfies Prisma.UserSelect;
export function masked(email: string) {
  return email.slice(0, 1) + '***@' + email.split('@').at(-1);
}
function display(user: Prisma.UserGetPayload<{ select: typeof userFields }>) {
  return { ...user, email: masked(user.email) };
}

@Injectable()
export class AdminService {
  constructor(private db: PrismaService) {}
  async verify(id: string, session: string, password: string) {
    const user = await this.db.user.findUnique({
      where: { id },
      select: { passwordHash: true },
    });
    if (
      !user?.passwordHash ||
      !(await argon2.verify(user.passwordHash, password))
    ) {
      await this.db.auditLog.create({
        data: { actorId: id, action: 'ADMIN_VERIFY_FAILED' },
      });
      throw new ForbiddenException('Doğrulama başarısız.');
    }
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      const result = await tx.authSession.updateMany({
        where: {
          id: session,
          userId: id,
          mfaVerifiedAt: { not: null },
          revokedAt: null,
          expiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
          user: {
            status: 'ACTIVE',
            role: 'ADMIN',
            mfaEnabled: true,
            passwordHash: user.passwordHash,
          },
        },
        data: { adminVerifiedAt: now },
      });
      if (!result.count) throw new ForbiddenException();
      await tx.auditLog.create({
        data: { actorId: id, action: 'ADMIN_VERIFIED' },
      });
    });
    return { expiresAt: now.getTime() + ADMIN_WINDOW };
  }

  async search(actorId: string, { term, cursor, limit }: UserSearch) {
    const prefix = term.replaceAll('_', '\\_');
    const [rows] = await this.db.$transaction([
      this.db.user.findMany({
        where: {
          id: cursor ? { gt: cursor } : undefined,
          OR: [
            { email: normalizeEmail(term) },
            useSearchView()
              ? {
                  compatSearch: {
                    is: { displayName: { startsWith: searchKey(prefix) } },
                  },
                }
              : { displayName: { startsWith: prefix, mode: 'insensitive' } },
          ],
        },
        select: userFields,
        take: limit + 1,
        orderBy: { id: 'asc' },
      }),
      this.db.auditLog.create({
        data: { actorId, action: 'ADMIN_USER_SEARCH' },
      }),
    ]);
    return {
      items: rows.slice(0, limit).map(display),
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }
  async change(actorId: string, id: string, input: ChangeUser) {
    if (actorId === id)
      throw new ForbiddenException('Kendi yetkini değiştiremezsin.');
    const { role, status, previousRole, previousStatus } = input;
    if (role === previousRole && status === previousStatus)
      throw new BadRequestException('Değişiklik seç.');
    return this.db.$transaction(async (tx) => {
      // Serialize administrators changing each other, in a deterministic order.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${actorId},${id}) ORDER BY id FOR UPDATE`;
      if (
        !(await tx.user.findFirst({
          where: {
            id: actorId,
            role: 'ADMIN',
            status: 'ACTIVE',
            mfaEnabled: true,
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      const target = await tx.user.findFirst({
        where: {
          id,
          role: previousRole,
          status: previousStatus,
          emailVerifiedAt: { not: null },
        },
        select: { mfaEnabled: true },
      });
      if (!target) throw new ConflictException('Hesabı yeniden kontrol et.');
      if (role === 'ADMIN' && previousRole !== 'ADMIN' && !target.mfaEnabled)
        throw new ConflictException(
          'Yönetici olmadan önce temsilci olarak MFA kurulumu gerekli.',
        );
      const result = await tx.user.update({
        where: { id },
        data: { status, role },
        select: userFields,
      });
      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (
        previousRole === 'REPRESENTATIVE' &&
        (status === 'SUSPENDED' || role !== 'REPRESENTATIVE')
      ) {
        await tx.supportTicket.updateMany({
          where: { agentId: id, status: 'OPEN' },
          data: { agentId: null },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId,
          action: [
            'ADMIN_USER',
            id,
            previousRole,
            role,
            previousStatus,
            status,
          ].join(':'),
        },
      });
      return display(result);
    });
  }
  async waiting({ cursor, limit }: AdminPage) {
    const rows = await this.db.$queryRaw<
      {
        id: string;
        createdAt: Date;
        category: TicketCategory;
        priority: TicketPriority;
      }[]
    >`
 SELECT id,"createdAt",category,priority FROM "SupportTicket"
 WHERE status='OPEN' AND "agentId" IS NULL
 ${cursor ? Prisma.sql`AND ("createdAt",id)>(SELECT "createdAt",id FROM "SupportTicket" WHERE id=${cursor})` : Prisma.empty}
 ORDER BY "createdAt",id LIMIT ${limit + 1}`;
    return {
      items: rows.slice(0, limit),
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }
  async assign(actorId: string, id: string, agentId: string) {
    return this.db.$transaction(async (tx) => {
      const agent = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "User" WHERE id=${agentId} AND role='REPRESENTATIVE' AND status='ACTIVE' AND "mfaEnabled" AND "emailVerifiedAt" IS NOT NULL FOR UPDATE`;
      if (!agent.length) throw new ConflictException('Temsilci uygun değil.');
      const result = await tx.supportTicket.updateMany({
        where: { id, status: 'OPEN', agentId: null },
        data: { agentId },
      });
      if (!result.count)
        throw new ConflictException('Talep artık kuyrukta değil.');
      await tx.auditLog.create({
        data: { actorId, action: 'ADMIN_ASSIGN:' + id + ':' + agentId },
      });
      return { id };
    });
  }
}
