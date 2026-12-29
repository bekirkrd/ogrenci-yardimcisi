import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TicketState, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import type { MessageDto, PageDto, TicketDto } from './support.dto';

export type Actor = { id: string; role: UserRole };
export function scope(actor: Actor): Prisma.SupportTicketWhereInput {
  switch (actor.role) {
    case 'STUDENT':
      return { studentId: actor.id };
    case 'REPRESENTATIVE':
      return { agentId: actor.id };
    case 'ADMIN':
      return {};
    default:
      throw new ForbiddenException();
  }
}
const fields = {
  id: true,
  subject: true,
  category: true,
  status: true,
  priority: true,
  updatedAt: true,
  rating: true,
  agent: { select: { id: true, displayName: true } },
} satisfies Prisma.SupportTicketSelect;
const messageFields = {
  id: true,
  text: true,
  createdAt: true,
  readAt: true,
  sender: { select: { role: true } },
} satisfies Prisma.MessageSelect;
function page<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}
function missing(): never {
  throw new NotFoundException('Talep bulunamadı.');
}
function conflict(): never {
  throw new ConflictException('Talep durumu değişti. Yeniden kontrol et.');
}
const agentWhere = {
  role: 'REPRESENTATIVE',
  status: 'ACTIVE',
  emailVerifiedAt: { not: null },
  mfaEnabled: true,
} satisfies Prisma.UserWhereInput;
@Injectable()
export class SupportService {
  constructor(private db: PrismaService) {}

  async agents({ cursor, limit }: PageDto) {
    return page(
      await this.db.user.findMany({
        where: { ...agentWhere, id: { gt: cursor } },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: { id: true, displayName: true },
      }),
      limit,
    );
  }
  async list(who: Actor, { cursor, limit }: PageDto) {
    const where = scope(who);
    if (
      cursor &&
      !(await this.db.supportTicket.findFirst({
        where: { ...where, id: cursor },
        select: { id: true },
      }))
    )
      missing();
    const rows = await this.db.supportTicket.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: fields,
    });
    return { ...page(rows, limit), role: who.role };
  }

  async check(who: Actor, id: string) {
    const row = await this.db.supportTicket.findFirst({
      where: { id, ...scope(who) },
      select: { id: true },
    });
    if (!row) missing();
  }
  async history(who: Actor, id: string, { cursor, limit }: PageDto) {
    const ticket = await this.db.supportTicket.findFirst({
      where: {
        id,
        ...scope(who),
        ...(cursor ? { messages: { some: { id: cursor } } } : {}),
      },
      select: {
        ...fields,
        messages: {
          where: { ticketId: id, ticket: scope(who) },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: messageFields,
        },
      },
    });
    if (!ticket) missing();
    const { messages, ...info } = ticket;
    return { ticket: info, ...page(messages, limit) };
  }

  async create(who: Actor, input: TicketDto) {
    if (who.role !== 'STUDENT') throw new ForbiddenException();
    const { subject, category, priority, text, clientId } = input;
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${who.id} FOR UPDATE`;
      const existing = await tx.message.findUnique({
        where: { senderId_clientId: { senderId: who.id, clientId } },
        select: {
          text: true,
          ticket: { select: { ...fields, studentId: true } },
        },
      });
      if (existing) {
        const { studentId, ...ticket } = existing.ticket;
        if (
          studentId !== who.id ||
          ticket.subject !== subject ||
          ticket.category !== category ||
          ticket.priority !== priority ||
          existing.text !== text
        )
          conflict();
        return ticket;
      }
      const ticket = await tx.supportTicket.create({
        data: {
          studentId: who.id,
          subject,
          category,
          priority,
          messages: { create: { senderId: who.id, text, clientId } },
        },
        select: fields,
      });
      await this.audit(tx, who, ticket.id, 'OPEN');
      return ticket;
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    who: Actor,
    id: string,
    action: string,
  ) {
    return tx.auditLog.create({
      data: { actorId: who.id, action: 'SUPPORT_' + action + ':' + id },
    });
  }

  private locked<T>(
    who: Actor,
    id: string,
    fn: (tx: Prisma.TransactionClient, status: TicketState) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const owner =
        who.role === 'STUDENT'
          ? Prisma.sql`AND "studentId"=${who.id}`
          : who.role === 'REPRESENTATIVE'
            ? Prisma.sql`AND "agentId"=${who.id}`
            : Prisma.empty;
      const [row] = await tx.$queryRaw<
        { status: TicketState }[]
      >`SELECT status FROM "SupportTicket" WHERE id=${id} ${owner} FOR UPDATE`;
      if (!row) missing();
      return fn(tx, row.status);
    });
  }
  send(who: Actor, id: string, { text, clientId }: MessageDto) {
    if (who.role === 'ADMIN') throw new ForbiddenException();
    return this.locked(who, id, async (tx, status) => {
      const existing = await tx.message.findUnique({
        where: { senderId_clientId: { senderId: who.id, clientId } },
        select: { ...messageFields, ticketId: true },
      });
      if (existing) {
        if (existing.ticketId !== id || existing.text !== text) conflict();
        return {
          id: existing.id,
          text: existing.text,
          createdAt: existing.createdAt,
          readAt: existing.readAt,
          sender: existing.sender,
        };
      }
      if (status !== 'OPEN') conflict();
      const prior = await tx.message.findFirst({
        where: {
          ticketId: id,
          senderId: who.id,
          text,
          createdAt: { gte: new Date(Date.now() - 15000) },
        },
        select: { id: true },
      });
      if (prior)
        throw new HttpException(
          'Aynı mesajı tekrar göndermeden önce bekle.',
          429,
        );
      await tx.supportTicket.update({
        where: { id },
        data: { updatedAt: new Date() },
      });
      return tx.message.create({
        data: { ticketId: id, senderId: who.id, text, clientId },
        select: messageFields,
      });
    });
  }
  read(who: Actor, id: string, messageId: string) {
    if (who.role === 'ADMIN') throw new ForbiddenException();
    return this.locked(who, id, async (tx) => {
      const senderRole = who.role === 'STUDENT' ? 'REPRESENTATIVE' : 'STUDENT';
      const target = await tx.message.findFirst({
        where: { id: messageId, ticketId: id, sender: { role: senderRole } },
        select: { createdAt: true },
      });
      if (!target) missing();
      return tx.message.updateMany({
        where: {
          ticketId: id,
          sender: { role: senderRole },
          readAt: null,
          OR: [
            { createdAt: { lt: target.createdAt } },
            { createdAt: target.createdAt, id: { lte: messageId } },
          ],
        },
        data: { readAt: new Date() },
      });
    });
  }
  assign(who: Actor, id: string, agentId: string) {
    if (who.role !== 'ADMIN') throw new ForbiddenException();
    return this.locked(who, id, async (tx, status) => {
      if (status !== 'OPEN') conflict();
      if (
        !(await tx.user.findFirst({
          where: { ...agentWhere, id: agentId },
          select: { id: true },
        }))
      )
        missing();
      await this.audit(tx, who, id, 'ASSIGN:' + agentId);
      return tx.supportTicket.update({
        where: { id },
        data: { agentId },
        select: fields,
      });
    });
  }
  state(who: Actor, id: string, status: TicketState) {
    return this.locked(who, id, async (tx, current) => {
      if (current === status) conflict();
      await this.audit(tx, who, id, status);
      return tx.supportTicket.update({
        where: { id },
        data: { status, rating: null },
        select: fields,
      });
    });
  }
  rate(who: Actor, id: string, rating: number) {
    if (who.role !== 'STUDENT') throw new ForbiddenException();
    return this.locked(who, id, async (tx, status) => {
      if (status !== 'CLOSED') conflict();
      await this.audit(tx, who, id, 'RATE');
      return tx.supportTicket.update({
        where: { id },
        data: { rating },
        select: fields,
      });
    });
  }
}
