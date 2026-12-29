import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type FeedbackStatus, Prisma, type UserRole } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import type {
  CreateFeedbackDto,
  FeedbackPageDto,
  FeedbackQueryDto,
  FeedbackRatingDto,
  FeedbackReviewDto,
} from './feedback.dto';

export type Viewer = { id: string; role: UserRole };
// Never include the owner relation or internal notes in a feedback response.
const summary = {
  id: true,
  kind: true,
  category: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  rating: true,
} satisfies Prisma.FeedbackSelect;
const detail = {
  ...summary,
  text: true,
  publicName: true,
  ratingComment: true,
  ratedAt: true,
} satisfies Prisma.FeedbackSelect;
const note = {
  id: true,
  text: true,
  createdAt: true,
} satisfies Prisma.FeedbackNoteSelect;
function student(actor: Viewer) {
  if (actor.role !== 'STUDENT') throw new ForbiddenException();
}
function admin(actor: Viewer) {
  if (actor.role !== 'ADMIN') throw new ForbiddenException();
}
function scope(actor: Viewer): Prisma.FeedbackWhereInput {
  if (actor.role === 'ADMIN') return {};
  student(actor);
  return { ownerId: actor.id };
}
function missing(): never {
  throw new NotFoundException('Geri bildirim bulunamadı.');
}
function page<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}
export function canTransition(from: FeedbackStatus, to: FeedbackStatus) {
  return (
    from === to ||
    (from === 'NEW' && to === 'REVIEWING') ||
    (from === 'REVIEWING' && (to === 'RESOLVED' || to === 'REJECTED'))
  );
}
@Injectable()
export class FeedbackService {
  constructor(private readonly db: PrismaService) {}

  async list(actor: Viewer, { cursor, status, limit }: FeedbackQueryDto) {
    const where = { ...scope(actor), status: status ?? undefined };
    if (
      cursor &&
      !(await this.db.feedback.findFirst({
        where: { ...where, id: cursor },
        select: { id: true },
      }))
    )
      missing();
    const items = await this.db.feedback.findMany({
      where,
      select: summary,
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { ...page(items, limit), role: actor.role };
  }
  async get(actor: Viewer, id: string) {
    const item = await this.db.feedback.findFirst({
      where: { id, ...scope(actor) },
      select: detail,
    });
    if (!item) missing();
    return item;
  }
  create(actor: Viewer, input: CreateFeedbackDto) {
    student(actor);
    return this.db.$transaction(async (tx) => {
      const [owner] = await tx.$queryRaw<
        { displayName: string | null }[]
      >`SELECT "displayName" FROM "User" WHERE id=${actor.id} FOR UPDATE`;
      if (!owner) missing();
      if (input.shareName && !owner.displayName?.trim())
        throw new BadRequestException(
          'Ad paylaşımı için önce profil adını belirle.',
        );
      const duplicate = await tx.feedback.findFirst({
        where: {
          ownerId: actor.id,
          createdAt: { gte: new Date(Date.now() - 300000) },
          text: input.text,
        },
        select: { id: true },
      });
      if (duplicate)
        throw new HttpException(
          'Bu metni kısa süre önce gönderdin. Kayıtlarını kontrol et.',
          429,
        );
      return tx.feedback.create({
        data: {
          ownerId: actor.id,
          kind: input.kind,
          category: input.category,
          text: input.text,
          publicName: input.shareName ? owner.displayName : null,
        },
        select: detail,
      });
    });
  }
  review(actor: Viewer, id: string, input: FeedbackReviewDto) {
    admin(actor);
    const { status, category, previousCategory, previousStatus } = input;
    if (!canTransition(previousStatus, status))
      throw new BadRequestException('Geçersiz durum değişikliği.');
    if (status === previousStatus && category === previousCategory)
      throw new BadRequestException('Değişiklik seç.');
    return this.db.$transaction(async (tx) => {
      const result = await tx.feedback.updateMany({
        where: { id, status: previousStatus, category: previousCategory },
        data: { status, category },
      });
      if (!result.count)
        throw new ConflictException('Kayıt değişti. Yeniden açıp kontrol et.');
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'FEEDBACK_REVIEW:' + id + ':' + status + ':' + category,
        },
      });
      return tx.feedback.findUniqueOrThrow({ where: { id }, select: detail });
    });
  }
  async notes(actor: Viewer, id: string, { cursor, limit }: FeedbackPageDto) {
    admin(actor);
    if (
      !(await this.db.feedback.findFirst({
        where: { id, ...(cursor ? { notes: { some: { id: cursor } } } : {}) },
        select: { id: true },
      }))
    )
      missing();
    return page(
      await this.db.feedbackNote.findMany({
        where: { feedbackId: id },
        take: limit + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: note,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      limit,
    );
  }
  addNote(actor: Viewer, id: string, text: string) {
    admin(actor);
    return this.db.$transaction(async (tx) => {
      if (
        !(await tx.feedback.findUnique({ where: { id }, select: { id: true } }))
      )
        missing();
      const result = await tx.feedbackNote.create({
        data: { feedbackId: id, authorId: actor.id, text },
        select: note,
      });
      await tx.auditLog.create({
        data: { actorId: actor.id, action: 'FEEDBACK_NOTE:' + id },
      });
      return result;
    });
  }
  rate(actor: Viewer, id: string, input: FeedbackRatingDto) {
    student(actor);
    return this.db.$transaction(async (tx) => {
      const where = { id, ownerId: actor.id };
      const result = await tx.feedback.updateMany({
        where: { ...where, status: 'RESOLVED', rating: null },
        data: {
          rating: input.rating,
          ratingComment: input.comment ?? null,
          ratedAt: new Date(),
        },
      });
      if (!result.count) {
        if (!(await tx.feedback.findFirst({ where, select: { id: true } })))
          missing();
        throw new ConflictException(
          'Yalnızca sonuçlanan kayıtlar bir kez puanlanabilir.',
        );
      }
      return tx.feedback.findFirstOrThrow({ where, select: detail });
    });
  }
}
