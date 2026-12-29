import { searchKey, useSearchView } from '../text-compat';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AnnouncementAudience,
  AnnouncementStatus,
  AssignmentStatus,
  CourseEnrollmentStatus,
  Prisma,
  SubmissionVersionStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { StudentAssignmentState } from './academics.dto';
import { PENDING_UPLOAD_TIMEOUT_MS } from './submission-file-policy';
import type {
  AdminAssignmentQueryDto,
  AdminCourseQueryDto,
  AnnouncementQueryDto,
  AssignmentQueryDto,
  CreateAnnouncementDto,
  CreateAssignmentDto,
  CreateCourseDto,
  GradeAssignmentDto,
  PageQueryDto,
  StudentAssignmentQueryDto,
  SubmissionQueryDto,
  SubmitAssignmentDto,
  UpdateAnnouncementDto,
  UpdateAssignmentDto,
  UpdateCourseDto,
} from './academics.dto';

const COURSE_SELECT = {
  id: true,
  code: true,
  title: true,
  description: true,
  active: true,
  createdAt: true,
} satisfies Prisma.CourseSelect;

const COURSE_ENROLLMENT_SELECT = {
  id: true,
  status: true,
  enrolledAt: true,
  droppedAt: true,
} satisfies Prisma.CourseEnrollmentSelect;

const STUDENT_ASSIGNMENT_BASE_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  publishedAt: true,
  dueAt: true,
  createdAt: true,
  course: { select: { id: true, code: true, title: true } },
} satisfies Prisma.AssignmentSelect;

const ADMIN_ASSIGNMENT_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  publishedAt: true,
  dueAt: true,
  createdAt: true,
  updatedAt: true,
  course: { select: { id: true, code: true, title: true } },
} satisfies Prisma.AssignmentSelect;

const ADMIN_SUBMISSION_SELECT = {
  id: true,
  assignmentId: true,
  studentId: true,
  content: true,
  submittedAt: true,
  version: true,
  grade: true,
  feedback: true,
  gradedAt: true,
  student: { select: { id: true, displayName: true, email: true } },
  versions: {
    orderBy: { version: 'desc' },
    take: 1,
    select: {
      id: true,
      version: true,
      description: true,
      status: true,
      submittedAt: true,
      files: {
        select: {
          id: true,
          originalName: true,
          contentType: true,
          sizeBytes: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.AssignmentSubmissionSelect;

const ANNOUNCEMENT_SELECT = {
  id: true,
  title: true,
  content: true,
  audience: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  course: { select: { id: true, code: true, title: true } },
  reads: {
    select: { readAt: true, archivedAt: true },
  },
} satisfies Prisma.AnnouncementSelect;

const ADMIN_ANNOUNCEMENT_SELECT = {
  id: true,
  title: true,
  content: true,
  audience: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  course: { select: { id: true, code: true, title: true } },
  author: { select: { id: true, displayName: true, email: true } },
} satisfies Prisma.AnnouncementSelect;

type CourseRow = Prisma.CourseGetPayload<{ select: typeof COURSE_SELECT }>;
type AnnouncementRow = Prisma.AnnouncementGetPayload<{
  select: typeof ANNOUNCEMENT_SELECT;
}>;
type AdminAnnouncementRow = Prisma.AnnouncementGetPayload<{
  select: typeof ADMIN_ANNOUNCEMENT_SELECT;
}>;

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

@Injectable()
export class AcademicsService {
  constructor(private readonly prisma: PrismaService) {}

  async listEnrolledCourses(
    userId: string,
    query: PageQueryDto,
  ): Promise<CursorPage<CourseRow>> {
    const limit = pageSize(query.limit);
    const rows = await this.prisma.course.findMany({
      where: {
        active: true,
        enrollments: {
          some: { userId, status: CourseEnrollmentStatus.ACTIVE },
        },
        ...courseSearch(query.search),
      },
      orderBy: courseOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: COURSE_SELECT,
    });

    return makePage(rows, limit);
  }

  async listCourseCatalog(
    userId: string,
    query: PageQueryDto,
  ): Promise<CursorPage<CourseRow>> {
    const limit = pageSize(query.limit);
    const rows = await this.prisma.course.findMany({
      where: {
        active: true,
        enrollments: {
          none: { userId, status: CourseEnrollmentStatus.ACTIVE },
        },
        ...courseSearch(query.search),
      },
      orderBy: courseOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: COURSE_SELECT,
    });

    return makePage(rows, limit);
  }

  async getCourseDetail(userId: string, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: {
        id: courseId,
        active: true,
        enrollments: {
          some: { userId, status: CourseEnrollmentStatus.ACTIVE },
        },
      },
      select: COURSE_SELECT,
    });
    if (!course) {
      throw new NotFoundException('Ders bulunamadı.');
    }

    return course;
  }

  async listCourseAssignments(
    userId: string,
    courseId: string,
    query: AssignmentQueryDto,
  ) {
    const course = await this.prisma.course.findFirst({
      where: {
        id: courseId,
        active: true,
        enrollments: {
          some: { userId, status: CourseEnrollmentStatus.ACTIVE },
        },
      },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Ders bulunamadı.');
    }

    return this.listStudentAssignments(userId, { ...query, courseId });
  }

  async listStudentAssignments(
    userId: string,
    query: StudentAssignmentQueryDto,
  ) {
    const now = new Date();
    const limit = pageSize(query.limit);
    const where = studentAssignmentWhere(userId, query, now);
    await this.assertAssignmentCursor(query.cursor, where);

    const rows = await this.prisma.assignment.findMany({
      where,
      orderBy: assignmentOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: studentAssignmentListSelect(userId),
    });

    return makePage(
      rows.map((row) => withStudentAssignmentState(row, now)),
      limit,
    );
  }

  async getStudentAssignment(userId: string, assignmentId: string) {
    const now = new Date();
    const assignment = await this.prisma.assignment.findFirst({
      where: {
        id: assignmentId,
        ...studentAssignmentVisibilityWhere(userId, now),
      },
      select: studentAssignmentDetailSelect(userId),
    });
    if (!assignment) {
      throw new NotFoundException('Ödev bulunamadı.');
    }

    return withStudentAssignmentState(assignment, now);
  }

  async submitAssignment(
    userId: string,
    assignmentId: string,
    input: SubmitAssignmentDto,
  ) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const now = new Date();
          const assignment = await transaction.assignment.findFirst({
            where: {
              id: assignmentId,
              ...studentAssignmentVisibilityWhere(userId, now),
            },
            select: { id: true, dueAt: true },
          });
          if (!assignment) {
            throw new NotFoundException('Ödev bulunamadı.');
          }
          const submittedAt = new Date();
          if (assignment.dueAt && submittedAt > assignment.dueAt) {
            throw new ConflictException(
              'Ödevin son teslim tarihi geçtiği için teslim alınamıyor.',
            );
          }

          const existing = await transaction.assignmentSubmission.findUnique({
            where: {
              assignmentId_studentId: { assignmentId, studentId: userId },
            },
            select: {
              id: true,
              version: true,
              versions: {
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  id: true,
                  status: true,
                  createdAt: true,
                  description: true,
                  submittedAt: true,
                  version: true,
                  _count: { select: { files: true } },
                },
              },
            },
          });
          const pendingVersion = existing?.versions[0];
          if (
            existing &&
            pendingVersion?.status === SubmissionVersionStatus.READY &&
            pendingVersion.version === existing.version &&
            pendingVersion._count.files === 0 &&
            pendingVersion.description === input.content.trim()
          ) {
            const current =
              await transaction.assignmentSubmission.findUniqueOrThrow({
                where: { id: existing.id },
                select: {
                  id: true,
                  version: true,
                  submittedAt: true,
                  grade: true,
                  feedback: true,
                  gradedAt: true,
                },
              });
            return {
              ...current,
              grade: current.grade === null ? null : Number(current.grade),
              studentStatus: current.gradedAt
                ? StudentAssignmentState.GRADED
                : StudentAssignmentState.SUBMITTED,
              receiptId: pendingVersion.id,
            };
          }
          if (
            pendingVersion?.status === SubmissionVersionStatus.UPLOADING ||
            pendingVersion?.status === SubmissionVersionStatus.SCANNING
          ) {
            if (
              submittedAt.getTime() - pendingVersion.createdAt.getTime() <
              PENDING_UPLOAD_TIMEOUT_MS
            ) {
              throw new ConflictException(
                'Önceki dosya teslimi hâlâ yükleniyor veya taranıyor.',
              );
            }
            await transaction.assignmentSubmissionVersion.update({
              where: { id: pendingVersion.id },
              data: { status: SubmissionVersionStatus.REJECTED },
            });
            await transaction.assignmentSubmissionFile.updateMany({
              where: { versionId: pendingVersion.id },
              data: { status: 'REJECTED' },
            });
          }

          const nextVersion = (existing?.version ?? 0) + 1;
          const submission = await transaction.assignmentSubmission.upsert({
            where: {
              assignmentId_studentId: { assignmentId, studentId: userId },
            },
            create: {
              assignmentId,
              studentId: userId,
              content: input.content.trim(),
              submittedAt,
              version: nextVersion,
            },
            update: {
              content: input.content.trim(),
              submittedAt,
              version: nextVersion,
              grade: null,
              feedback: null,
              gradedAt: null,
            },
            select: {
              id: true,
              version: true,
              submittedAt: true,
              grade: true,
              feedback: true,
              gradedAt: true,
            },
          });
          const receipt = await transaction.assignmentSubmissionVersion.create({
            data: {
              submissionId: submission.id,
              version: submission.version,
              description: input.content.trim(),
              status: SubmissionVersionStatus.READY,
              submittedAt,
            },
            select: { id: true },
          });
          await transaction.auditLog.create({
            data: {
              actorId: userId,
              action: `academic.assignment.submitted:${assignmentId}`,
            },
          });

          return {
            ...submission,
            grade: submission.grade === null ? null : Number(submission.grade),
            studentStatus: StudentAssignmentState.SUBMITTED,
            receiptId: receipt.id,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error: unknown) {
      if (isSerializationConflict(error)) {
        throw new ConflictException(
          'Ödev veya teslim bilgisi eş zamanlı değişti. Lütfen yeniden deneyin.',
        );
      }
      throw error;
    }
  }

  async listAdminAssignments(query: AdminAssignmentQueryDto) {
    const limit = pageSize(query.limit);
    const where: Prisma.AssignmentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.courseId ? { courseId: query.courseId } : {}),
      ...assignmentSearch(query.search),
    };
    await this.assertAssignmentCursor(query.cursor, where);
    const rows = await this.prisma.assignment.findMany({
      where,
      orderBy: assignmentOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: ADMIN_ASSIGNMENT_SELECT,
    });

    return makePage(rows, limit);
  }

  async createAssignment(actorId: string, input: CreateAssignmentDto) {
    const status = input.status ?? AssignmentStatus.DRAFT;
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    const publishedAt = input.publishedAt
      ? new Date(input.publishedAt)
      : status === AssignmentStatus.PUBLISHED
        ? new Date()
        : null;
    await this.assertCourseExists(input.courseId);
    this.validateAssignmentSchedule(status, dueAt, publishedAt);

    return this.prisma.$transaction(async (transaction) => {
      const assignment = await transaction.assignment.create({
        data: {
          courseId: input.courseId,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          status,
          dueAt,
          publishedAt,
        },
        select: ADMIN_ASSIGNMENT_SELECT,
      });
      await transaction.auditLog.create({
        data: { actorId, action: 'academic.assignment.created' },
      });
      return assignment;
    });
  }

  async updateAssignment(
    actorId: string,
    assignmentId: string,
    input: UpdateAssignmentDto,
  ) {
    if (Object.keys(input).length === 0) {
      throw new BadRequestException('Güncellenecek ödev alanı bulunamadı.');
    }

    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const current = await transaction.assignment.findUnique({
            where: { id: assignmentId },
            select: { dueAt: true, publishedAt: true, status: true },
          });
          if (!current) {
            throw new NotFoundException('Ödev bulunamadı.');
          }

          const status = input.status ?? current.status;
          const dueAt =
            input.dueAt !== undefined
              ? input.dueAt
                ? new Date(input.dueAt)
                : null
              : current.dueAt;
          const publishedAt =
            input.publishedAt !== undefined
              ? input.publishedAt
                ? new Date(input.publishedAt)
                : status === AssignmentStatus.PUBLISHED
                  ? (current.publishedAt ?? new Date())
                  : null
              : input.status === AssignmentStatus.PUBLISHED &&
                  current.publishedAt === null
                ? new Date()
                : current.publishedAt;
          this.validateAssignmentSchedule(status, dueAt, publishedAt);

          const deadlineChanged =
            input.dueAt !== undefined && !sameDate(current.dueAt, dueAt);
          const data: Prisma.AssignmentUpdateInput = {
            ...(input.title !== undefined ? { title: input.title.trim() } : {}),
            ...(input.description !== undefined
              ? { description: input.description?.trim() || null }
              : {}),
            ...(input.status !== undefined ? { status } : {}),
            ...(input.dueAt !== undefined ? { dueAt } : {}),
            ...(input.publishedAt !== undefined ||
            (input.status === AssignmentStatus.PUBLISHED &&
              current.publishedAt === null)
              ? { publishedAt }
              : {}),
          };

          const assignment = await transaction.assignment.update({
            where: { id: assignmentId },
            data,
            select: ADMIN_ASSIGNMENT_SELECT,
          });
          await transaction.auditLog.create({
            data: {
              actorId,
              action: `academic.assignment.updated:${assignmentId}`,
            },
          });
          if (deadlineChanged) {
            await transaction.auditLog.create({
              data: {
                actorId,
                action: `academic.assignment.deadline.changed:${assignmentId}:${dateAuditValue(current.dueAt)}:${dateAuditValue(dueAt)}`,
              },
            });
          }
          return assignment;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error: unknown) {
      if (isSerializationConflict(error)) {
        throw new ConflictException(
          'Ödev veya son teslim tarihi eş zamanlı değişti. Lütfen yeniden deneyin.',
        );
      }
      throw error;
    }
  }

  async listAdminSubmissions(assignmentId: string, query: SubmissionQueryDto) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      select: { id: true },
    });
    if (!assignment) {
      throw new NotFoundException('Ödev bulunamadı.');
    }

    const limit = pageSize(query.limit);
    const where: Prisma.AssignmentSubmissionWhereInput = { assignmentId };
    if (query.cursor) {
      const cursor = await this.prisma.assignmentSubmission.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      });
      if (!cursor) {
        throw new BadRequestException(
          'Sayfalama imleci bu ödevin teslimleri için geçersiz.',
        );
      }
    }

    const rows = await this.prisma.assignmentSubmission.findMany({
      where,
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: ADMIN_SUBMISSION_SELECT,
    });

    return makePage(
      rows.map((row) => ({
        ...row,
        grade: row.grade === null ? null : Number(row.grade),
      })),
      limit,
    );
  }

  async gradeSubmission(
    actorId: string,
    assignmentId: string,
    studentId: string,
    input: GradeAssignmentDto,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.assignmentSubmission.findUnique({
        where: {
          assignmentId_studentId: { assignmentId, studentId },
        },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Ödev teslimi bulunamadı.');
      }

      const submission = await transaction.assignmentSubmission.update({
        where: {
          assignmentId_studentId: { assignmentId, studentId },
        },
        data: {
          grade: new Prisma.Decimal(input.grade),
          feedback: input.feedback?.trim() || null,
          gradedAt: new Date(),
        },
        select: {
          id: true,
          assignmentId: true,
          studentId: true,
          grade: true,
          feedback: true,
          gradedAt: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId,
          action: `academic.assignment.graded:${assignmentId}`,
        },
      });

      return {
        ...submission,
        grade: Number(submission.grade),
      };
    });
  }

  async enroll(userId: string, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, active: true },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Ders kataloğunda bulunamadı.');
    }

    return this.prisma.courseEnrollment.upsert({
      where: { userId_courseId: { userId, courseId } },
      create: { userId, courseId, status: CourseEnrollmentStatus.ACTIVE },
      update: {
        status: CourseEnrollmentStatus.ACTIVE,
        enrolledAt: new Date(),
        droppedAt: null,
      },
      select: COURSE_ENROLLMENT_SELECT,
    });
  }

  async dropCourse(userId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Ders bulunamadı.');
    }

    await this.prisma.courseEnrollment.updateMany({
      where: {
        userId,
        courseId,
        status: CourseEnrollmentStatus.ACTIVE,
      },
      data: {
        status: CourseEnrollmentStatus.DROPPED,
        droppedAt: new Date(),
      },
    });

    return { courseId, active: false };
  }

  async listAnnouncements(
    userId: string,
    role: UserRole,
    query: AnnouncementQueryDto,
  ): Promise<CursorPage<ReturnType<typeof withReadState>>> {
    const limit = pageSize(query.limit);
    const now = new Date();
    const rows = await this.prisma.announcement.findMany({
      where: {
        AND: [
          visibleAnnouncementWhere(userId, role),
          { status: AnnouncementStatus.PUBLISHED, publishedAt: { lte: now } },
          ...(query.courseId ? [{ courseId: query.courseId }] : []),
          ...(query.search ? [announcementSearch(query.search)] : []),
          ...(!query.includeArchived
            ? [{ reads: { none: { userId, archivedAt: { not: null } } } }]
            : []),
        ],
      },
      orderBy: announcementOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: {
        ...ANNOUNCEMENT_SELECT,
        reads: {
          where: { userId },
          select: { readAt: true, archivedAt: true },
        },
      },
    });

    return makePage(rows.map(withReadState), limit);
  }

  async getAnnouncement(
    userId: string,
    role: UserRole,
    announcementId: string,
  ) {
    const announcement = await this.prisma.announcement.findFirst({
      where: {
        id: announcementId,
        status: AnnouncementStatus.PUBLISHED,
        publishedAt: { lte: new Date() },
        ...visibleAnnouncementWhere(userId, role),
      },
      select: {
        ...ANNOUNCEMENT_SELECT,
        reads: {
          where: { userId },
          select: { readAt: true, archivedAt: true },
        },
      },
    });
    if (!announcement) {
      throw new NotFoundException('Duyuru bulunamadı.');
    }

    return withReadState(announcement);
  }

  async markAnnouncementRead(
    userId: string,
    role: UserRole,
    announcementId: string,
  ) {
    await this.assertAnnouncementVisible(userId, role, announcementId);
    const readAt = new Date();
    await this.prisma.announcementRead.upsert({
      where: { userId_announcementId: { userId, announcementId } },
      create: { userId, announcementId, readAt },
      update: { readAt },
    });

    return { announcementId, read: true };
  }

  async archiveAnnouncement(
    userId: string,
    role: UserRole,
    announcementId: string,
  ) {
    await this.assertAnnouncementVisible(userId, role, announcementId);
    const now = new Date();
    await this.prisma.announcementRead.upsert({
      where: { userId_announcementId: { userId, announcementId } },
      create: { userId, announcementId, readAt: now, archivedAt: now },
      update: { readAt: now, archivedAt: now },
    });

    return { announcementId, archived: true };
  }

  async unarchiveAnnouncement(
    userId: string,
    role: UserRole,
    announcementId: string,
  ) {
    await this.assertAnnouncementVisible(userId, role, announcementId);
    await this.prisma.announcementRead.upsert({
      where: { userId_announcementId: { userId, announcementId } },
      create: { userId, announcementId },
      update: { archivedAt: null },
    });

    return { announcementId, archived: false };
  }

  async listAdminCourses(
    query: AdminCourseQueryDto,
  ): Promise<CursorPage<CourseRow>> {
    const limit = pageSize(query.limit);
    const rows = await this.prisma.course.findMany({
      where: {
        ...(query.active === undefined ? {} : { active: query.active }),
        ...courseSearch(query.search),
      },
      orderBy: courseOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: COURSE_SELECT,
    });

    return makePage(rows, limit);
  }

  async createCourse(actorId: string, input: CreateCourseDto) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const course = await transaction.course.create({
          data: {
            code: input.code,
            title: input.title,
            description: input.description || null,
          },
          select: COURSE_SELECT,
        });
        await transaction.auditLog.create({
          data: { actorId, action: 'academic.course.created' },
        });
        return course;
      });
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Bu ders kodu zaten kullanılıyor.');
      }
      throw error;
    }
  }

  async updateCourse(
    actorId: string,
    courseId: string,
    input: UpdateCourseDto,
  ) {
    const data: Prisma.CourseUpdateManyMutationInput = {};
    if (input.code !== undefined) {
      data.code = input.code;
    }
    if (input.title !== undefined) {
      data.title = input.title;
    }
    if (input.description !== undefined) {
      data.description = input.description || null;
    }
    if (input.active !== undefined) {
      data.active = input.active;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Güncellenecek ders alanı bulunamadı.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.course.updateMany({
          where: { id: courseId },
          data,
        });
        if (updated.count !== 1) {
          throw new NotFoundException('Ders bulunamadı.');
        }
        const course = await transaction.course.findUniqueOrThrow({
          where: { id: courseId },
          select: COURSE_SELECT,
        });
        await transaction.auditLog.create({
          data: { actorId, action: 'academic.course.updated' },
        });
        return course;
      });
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Bu ders kodu zaten kullanılıyor.');
      }
      throw error;
    }
  }

  async listAdminAnnouncements(
    query: AnnouncementQueryDto,
  ): Promise<CursorPage<AdminAnnouncementRow>> {
    const limit = pageSize(query.limit);
    const rows = await this.prisma.announcement.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.courseId ? { courseId: query.courseId } : {}),
        ...(query.search ? announcementSearch(query.search) : {}),
      },
      orderBy: announcementOrder(query.sort, query.direction),
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: ADMIN_ANNOUNCEMENT_SELECT,
    });

    return makePage(rows, limit);
  }

  async createAnnouncement(actorId: string, input: CreateAnnouncementDto) {
    const status = input.status ?? AnnouncementStatus.DRAFT;
    const courseId = input.courseId ?? null;
    await this.validateAnnouncementTarget(input.audience, courseId);

    return this.prisma.$transaction(async (transaction) => {
      const announcement = await transaction.announcement.create({
        data: {
          title: input.title,
          content: input.content,
          audience: input.audience,
          courseId,
          status,
          publishedAt: input.publishedAt
            ? new Date(input.publishedAt)
            : status === AnnouncementStatus.PUBLISHED
              ? new Date()
              : null,
          authorId: actorId,
        },
        select: ADMIN_ANNOUNCEMENT_SELECT,
      });
      await transaction.auditLog.create({
        data: { actorId, action: 'academic.announcement.created' },
      });
      return announcement;
    });
  }

  async updateAnnouncement(
    actorId: string,
    announcementId: string,
    input: UpdateAnnouncementDto,
  ) {
    const current = await this.prisma.announcement.findUnique({
      where: { id: announcementId },
      select: {
        audience: true,
        courseId: true,
        status: true,
        publishedAt: true,
      },
    });
    if (!current) {
      throw new NotFoundException('Duyuru bulunamadı.');
    }

    const audience = input.audience ?? current.audience;
    const courseId =
      input.courseId !== undefined
        ? input.courseId
        : input.audience !== undefined && input.audience !== current.audience
          ? null
          : current.courseId;
    await this.validateAnnouncementTarget(audience, courseId);

    const data: Prisma.AnnouncementUpdateInput = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.audience !== undefined ? { audience: input.audience } : {}),
      ...(input.courseId !== undefined ||
      (input.audience !== undefined && input.audience !== current.audience)
        ? {
            course: courseId
              ? { connect: { id: courseId } }
              : { disconnect: true },
          }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    };

    const targetStatus = input.status ?? current.status;
    if (input.publishedAt !== undefined) {
      data.publishedAt = input.publishedAt
        ? new Date(input.publishedAt)
        : targetStatus === AnnouncementStatus.PUBLISHED
          ? (current.publishedAt ?? new Date())
          : null;
    } else if (
      input.status === AnnouncementStatus.PUBLISHED &&
      current.publishedAt === null
    ) {
      data.publishedAt = new Date();
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Güncellenecek duyuru alanı bulunamadı.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const announcement = await transaction.announcement.update({
        where: { id: announcementId },
        data,
        select: ADMIN_ANNOUNCEMENT_SELECT,
      });
      await transaction.auditLog.create({
        data: { actorId, action: 'academic.announcement.updated' },
      });
      return announcement;
    });
  }

  private async assertAssignmentCursor(
    cursor: string | undefined,
    where: Prisma.AssignmentWhereInput,
  ): Promise<void> {
    if (!cursor) {
      return;
    }

    const assignment = await this.prisma.assignment.findFirst({
      where: { ...where, id: cursor },
      select: { id: true },
    });
    if (!assignment) {
      throw new BadRequestException(
        'Sayfalama imleci bu ödev listesi için geçersiz.',
      );
    }
  }

  private async assertCourseExists(courseId: string): Promise<void> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Ders bulunamadı.');
    }
  }

  private validateAssignmentSchedule(
    status: AssignmentStatus,
    dueAt: Date | null,
    publishedAt: Date | null,
  ): void {
    if (
      status === AssignmentStatus.PUBLISHED &&
      dueAt &&
      publishedAt &&
      dueAt <= publishedAt
    ) {
      throw new BadRequestException(
        'Son teslim tarihi yayın zamanından sonra olmalıdır.',
      );
    }
  }

  private async assertAnnouncementVisible(
    userId: string,
    role: UserRole,
    announcementId: string,
  ): Promise<void> {
    const announcement = await this.prisma.announcement.findFirst({
      where: {
        id: announcementId,
        status: AnnouncementStatus.PUBLISHED,
        publishedAt: { lte: new Date() },
        ...visibleAnnouncementWhere(userId, role),
      },
      select: { id: true },
    });
    if (!announcement) {
      throw new NotFoundException('Duyuru bulunamadı.');
    }
  }

  private async validateAnnouncementTarget(
    audience: AnnouncementAudience,
    courseId: string | null,
  ): Promise<void> {
    if (
      (audience === AnnouncementAudience.ENROLLED_STUDENTS) !==
      Boolean(courseId)
    ) {
      throw new BadRequestException(
        'Ders hedefli duyurular için bir ders seçilmeli; diğer hedef kitlelerde ders seçilmemeli.',
      );
    }
    if (courseId) {
      const course = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) {
        throw new NotFoundException('Ders bulunamadı.');
      }
    }
  }
}

function studentAssignmentVisibilityWhere(
  userId: string,
  now: Date,
): Prisma.AssignmentWhereInput {
  return {
    status: AssignmentStatus.PUBLISHED,
    publishedAt: { lte: now },
    course: {
      is: {
        active: true,
        enrollments: {
          some: { userId, status: CourseEnrollmentStatus.ACTIVE },
        },
      },
    },
  };
}

function studentAssignmentWhere(
  userId: string,
  query: StudentAssignmentQueryDto,
  now: Date,
): Prisma.AssignmentWhereInput {
  const where: Prisma.AssignmentWhereInput = {
    ...studentAssignmentVisibilityWhere(userId, now),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...assignmentSearch(query.search),
  };
  if (!query.studentStatus) {
    return where;
  }

  const stateFilters: Record<
    StudentAssignmentState,
    Prisma.AssignmentWhereInput
  > = {
    [StudentAssignmentState.UPCOMING]: {
      AND: [
        { submissions: { none: { studentId: userId } } },
        { OR: [{ dueAt: null }, { dueAt: { gte: now } }] },
      ],
    },
    [StudentAssignmentState.SUBMITTED]: {
      submissions: { some: { studentId: userId, gradedAt: null } },
    },
    [StudentAssignmentState.OVERDUE]: {
      dueAt: { lt: now },
      submissions: { none: { studentId: userId } },
    },
    [StudentAssignmentState.GRADED]: {
      submissions: { some: { studentId: userId, gradedAt: { not: null } } },
    },
  };

  return { ...where, AND: [stateFilters[query.studentStatus]] };
}

function assignmentSearch(
  search: string | undefined,
): Prisma.AssignmentWhereInput {
  if (!search) {
    return {};
  }

  if (useSearchView()) {
    const contains = searchKey(search);
    return {
      compatSearch: {
        is: { OR: [{ title: { contains } }, { description: { contains } }] },
      },
    };
  }
  return {
    OR: [
      { title: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
    ],
  };
}

function studentAssignmentListSelect(userId: string) {
  return {
    ...STUDENT_ASSIGNMENT_BASE_SELECT,
    submissions: {
      where: { studentId: userId },
      select: {
        id: true,
        submittedAt: true,
        grade: true,
        feedback: true,
        gradedAt: true,
      },
    },
  } satisfies Prisma.AssignmentSelect;
}

function studentAssignmentDetailSelect(userId: string) {
  return {
    ...STUDENT_ASSIGNMENT_BASE_SELECT,
    submissions: {
      where: { studentId: userId },
      select: {
        id: true,
        content: true,
        submittedAt: true,
        grade: true,
        feedback: true,
        gradedAt: true,
        version: true,
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: {
            id: true,
            version: true,
            description: true,
            status: true,
            submittedAt: true,
            files: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                originalName: true,
                contentType: true,
                sizeBytes: true,
                status: true,
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.AssignmentSelect;
}

function withStudentAssignmentState<
  T extends {
    dueAt: Date | null;
    submissions: Array<{
      grade: Prisma.Decimal | null;
      gradedAt: Date | null;
    }>;
  },
>(assignment: T, now: Date) {
  const { submissions, ...visibleAssignment } = assignment;
  const submission = submissions[0] ?? null;

  return {
    ...visibleAssignment,
    studentStatus: studentAssignmentState(assignment.dueAt, submission, now),
    submission: submission
      ? {
          ...submission,
          grade: submission.grade === null ? null : Number(submission.grade),
        }
      : null,
  };
}

function studentAssignmentState(
  dueAt: Date | null,
  submission: { gradedAt: Date | null } | null,
  now: Date,
): StudentAssignmentState {
  if (submission?.gradedAt) {
    return StudentAssignmentState.GRADED;
  }
  if (submission) {
    return StudentAssignmentState.SUBMITTED;
  }
  if (dueAt && dueAt < now) {
    return StudentAssignmentState.OVERDUE;
  }
  return StudentAssignmentState.UPCOMING;
}

function sameDate(left: Date | null, right: Date | null): boolean {
  return left?.getTime() === right?.getTime();
}

function dateAuditValue(value: Date | null): string {
  return value?.toISOString() ?? 'none';
}

function isSerializationConflict(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2034'
  );
}

function visibleAnnouncementWhere(
  userId: string,
  role: UserRole,
): Prisma.AnnouncementWhereInput {
  if (role === UserRole.STUDENT) {
    return {
      OR: [
        { audience: AnnouncementAudience.ALL_STUDENTS },
        {
          audience: AnnouncementAudience.ENROLLED_STUDENTS,
          course: {
            is: {
              enrollments: {
                some: {
                  userId,
                  status: CourseEnrollmentStatus.ACTIVE,
                },
              },
            },
          },
        },
      ],
    };
  }

  if (role === UserRole.REPRESENTATIVE) {
    return { audience: AnnouncementAudience.REPRESENTATIVES };
  }

  return { id: 'no-announcement-for-this-role' };
}

function withReadState<T extends AnnouncementRow>(announcement: T) {
  const { reads, ...content } = announcement;
  return {
    ...content,
    readAt: reads[0]?.readAt ?? null,
    archivedAt: reads[0]?.archivedAt ?? null,
  };
}

function courseSearch(search: string | undefined): Prisma.CourseWhereInput {
  if (!search) {
    return {};
  }

  if (useSearchView()) {
    const contains = searchKey(search);
    return {
      compatSearch: {
        is: {
          OR: [
            { code: { contains } },
            { title: { contains } },
            { description: { contains } },
          ],
        },
      },
    };
  }
  return {
    OR: [
      { code: { contains: search, mode: 'insensitive' } },
      { title: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
    ],
  };
}

function courseOrder(
  sort: PageQueryDto['sort'],
  direction: PageQueryDto['direction'],
): Prisma.CourseOrderByWithRelationInput[] {
  const order = direction ?? 'asc';
  return sort === 'createdAt'
    ? [{ createdAt: order }, { id: order }]
    : [{ title: order }, { id: order }];
}

function announcementOrder(
  sort: AnnouncementQueryDto['sort'],
  direction: PageQueryDto['direction'],
): Prisma.AnnouncementOrderByWithRelationInput[] {
  const order = direction ?? 'desc';
  if (sort === 'title') {
    return [{ title: order }, { id: order }];
  }
  if (sort === 'createdAt') {
    return [{ createdAt: order }, { id: order }];
  }
  return [{ publishedAt: order }, { id: order }];
}

function assignmentOrder(
  sort: AssignmentQueryDto['sort'],
  direction: PageQueryDto['direction'],
): Prisma.AssignmentOrderByWithRelationInput[] {
  const order = direction ?? 'asc';
  if (sort === 'title') {
    return [{ title: order }, { id: order }];
  }
  if (sort === 'dueAt') {
    return [{ dueAt: { sort: order, nulls: 'last' } }, { id: order }];
  }
  return [{ createdAt: order }, { id: order }];
}

function pageSize(requested: number | undefined): number {
  if (!Number.isInteger(requested) || !requested || requested < 1) {
    return 20;
  }
  return Math.min(requested, 100);
}

function makePage<T extends { id: string }>(
  rows: T[],
  limit: number,
): CursorPage<T> {
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
  };
}

function isUniqueConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function announcementSearch(term: string): Prisma.AnnouncementWhereInput {
  if (useSearchView()) {
    const contains = searchKey(term);
    return {
      compatSearch: {
        is: { OR: [{ title: { contains } }, { content: { contains } }] },
      },
    };
  }
  return {
    OR: [
      { title: { contains: term, mode: 'insensitive' } },
      { content: { contains: term, mode: 'insensitive' } },
    ],
  };
}
