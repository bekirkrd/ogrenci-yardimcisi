import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  AnnouncementAudience,
  AssignmentStatus,
  CourseEnrollmentStatus,
  UserRole,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma.service';
import { StudentAssignmentState } from './academics.dto';
import { AcademicsService } from './academics.service';
import { PENDING_UPLOAD_TIMEOUT_MS } from './submission-file-policy';

describe('AcademicsService', () => {
  it('returns the same receipt without resetting the grade on a text retry', async () => {
    const current = { id: 's', version: 2, grade: 85, gradedAt: new Date() };
    const upsert = jest.fn();
    const tx = {
      assignment: { findFirst: jest.fn().mockResolvedValue({ id: 'a' }) },
      assignmentSubmission: {
        findUnique: jest.fn().mockResolvedValue({
          ...current,
          versions: [
            {
              id: 'receipt',
              version: 2,
              status: 'READY',
              description: 'metin',
              _count: { files: 0 },
            },
          ],
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(current),
        upsert,
      },
    };
    const service = new AcademicsService({
      $transaction: (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as PrismaService);
    await expect(
      service.submitAssignment('u', 'a', { content: ' metin ' }),
    ).resolves.toMatchObject({ receiptId: 'receipt', version: 2, grade: 85 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('lists only active courses enrolled by the requesting student', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      course: { findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.listEnrolledCourses('student-1', { limit: 25 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          active: true,
          enrollments: {
            some: {
              userId: 'student-1',
              status: CourseEnrollmentStatus.ACTIVE,
            },
          },
        },
        take: 26,
      }),
    );
  });

  it('hides course details from users without an active enrollment', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = {
      course: { findFirst },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.getCourseDetail('student-1', 'course-2'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'course-2',
          active: true,
          enrollments: {
            some: {
              userId: 'student-1',
              status: CourseEnrollmentStatus.ACTIVE,
            },
          },
        },
      }),
    );
  });

  it('lists only published assignments for an actively enrolled student', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 'course-1' });
    let queryArgs: Prisma.AssignmentFindManyArgs | undefined;
    const findMany = jest.fn((args: Prisma.AssignmentFindManyArgs) => {
      queryArgs = args;
      return Promise.resolve([]);
    });
    const prisma = {
      course: { findFirst },
      assignment: { findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.listCourseAssignments('student-1', 'course-1', {
      limit: 10,
      sort: 'dueAt',
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'course-1',
          active: true,
          enrollments: {
            some: {
              userId: 'student-1',
              status: CourseEnrollmentStatus.ACTIVE,
            },
          },
        },
      }),
    );
    expect(queryArgs?.where).toMatchObject({
      courseId: 'course-1',
      status: AssignmentStatus.PUBLISHED,
    });
    const publishedAt = queryArgs?.where?.publishedAt;
    if (
      !publishedAt ||
      typeof publishedAt !== 'object' ||
      !('lte' in publishedAt) ||
      !(publishedAt.lte instanceof Date)
    ) {
      throw new Error('Published assignments must be limited to now.');
    }
    expect(queryArgs?.take).toBe(11);
  });

  it('does not query assignments when the student is not enrolled in the course', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const findMany = jest.fn();
    const prisma = {
      course: { findFirst },
      assignment: { findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.listCourseAssignments('student-1', 'course-2', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('derives overdue state from the deadline and scopes assignments to enrollment', async () => {
    const dueAt = new Date(Date.now() - 60_000);
    let queryArgs: Prisma.AssignmentFindManyArgs | undefined;
    const findMany = jest.fn((args: Prisma.AssignmentFindManyArgs) => {
      queryArgs = args;
      return Promise.resolve([
        {
          id: 'assignment-1',
          title: 'Ödev',
          description: null,
          status: AssignmentStatus.PUBLISHED,
          publishedAt: new Date(Date.now() - 86_400_000),
          dueAt,
          createdAt: new Date(Date.now() - 86_400_000),
          course: { id: 'course-1', code: 'MAT101', title: 'Matematik' },
          submissions: [],
        },
      ]);
    });
    const prisma = {
      assignment: { findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    const page = await service.listStudentAssignments('student-1', {
      studentStatus: StudentAssignmentState.OVERDUE,
    });

    expect(page.items[0]?.studentStatus).toBe(StudentAssignmentState.OVERDUE);
    const query = JSON.stringify(queryArgs);
    expect(query).toContain('"status":"PUBLISHED"');
    expect(query).toContain('"userId":"student-1"');
    expect(query).toContain('"studentId":"student-1"');
    expect(query).toContain('"lt":');
  });

  it('blocks submission after the deadline without writing a submission', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      id: 'assignment-1',
      dueAt: new Date(Date.now() - 60_000),
    });
    const upsert = jest.fn();
    const transaction = {
      assignment: { findFirst },
      assignmentSubmission: { upsert },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.submitAssignment('student-1', 'assignment-1', {
        content: 'Geç teslim',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('lets a student replace their own submission before the deadline', async () => {
    let assignmentQueryArgs: Prisma.AssignmentFindFirstArgs | undefined;
    const assignmentFindFirst = jest.fn(
      (args: Prisma.AssignmentFindFirstArgs) => {
        assignmentQueryArgs = args;
        return Promise.resolve({
          id: 'assignment-1',
          dueAt: new Date(Date.now() + 60_000),
        });

        it('rejects a stale in-progress file version before accepting text', async () => {
          const pendingVersionUpdate = jest.fn().mockResolvedValue({});
          const pendingFilesUpdate = jest.fn().mockResolvedValue({ count: 2 });
          const submissionUpsert = jest.fn().mockResolvedValue({
            id: 'submission-1',
            version: 2,
            submittedAt: new Date(),
            grade: null,
            feedback: null,
            gradedAt: null,
          });
          const transaction = {
            assignment: {
              findFirst: jest.fn().mockResolvedValue({
                id: 'assignment-1',
                dueAt: new Date(Date.now() + 60_000),
              }),
            },
            assignmentSubmission: {
              findUnique: jest.fn().mockResolvedValue({
                id: 'submission-1',
                version: 1,
                versions: [
                  {
                    id: 'pending-version',
                    status: 'UPLOADING',
                    createdAt: new Date(
                      Date.now() - PENDING_UPLOAD_TIMEOUT_MS - 1,
                    ),
                  },
                ],
              }),
              upsert: submissionUpsert,
            },
            assignmentSubmissionVersion: {
              update: pendingVersionUpdate,
              create: jest.fn().mockResolvedValue({ id: 'receipt-2' }),
            },
            assignmentSubmissionFile: { updateMany: pendingFilesUpdate },
            auditLog: { create: jest.fn().mockResolvedValue({}) },
          };
          const prisma = {
            $transaction: jest.fn(
              async (callback: (tx: typeof transaction) => Promise<unknown>) =>
                callback(transaction),
            ),
          } as unknown as PrismaService;
          const service = new AcademicsService(prisma);

          await service.submitAssignment('student-1', 'assignment-1', {
            content: 'Yeni metin',
          });

          expect(pendingVersionUpdate).toHaveBeenCalledWith({
            where: { id: 'pending-version' },
            data: { status: 'REJECTED' },
          });
          expect(pendingFilesUpdate).toHaveBeenCalledWith({
            where: { versionId: 'pending-version' },
            data: { status: 'REJECTED' },
          });
          expect(submissionUpsert).toHaveBeenCalled();
        });
      },
    );
    let upsertArgs: Prisma.AssignmentSubmissionUpsertArgs | undefined;
    const upsert = jest.fn((args: Prisma.AssignmentSubmissionUpsertArgs) => {
      upsertArgs = args;
      return Promise.resolve({
        id: 'submission-1',
        version: 1,
        submittedAt: new Date(),
        grade: null,
        feedback: null,
        gradedAt: null,
      });
    });
    const transaction = {
      assignment: { findFirst: assignmentFindFirst },
      assignmentSubmission: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert,
      },
      assignmentSubmissionVersion: {
        create: jest.fn().mockResolvedValue({ id: 'receipt-1' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    const result = await service.submitAssignment('student-1', 'assignment-1', {
      content: 'Yeni metin',
    });

    const visibilityQuery = JSON.stringify(assignmentQueryArgs);
    expect(visibilityQuery).toContain('"userId":"student-1"');
    expect(visibilityQuery).toContain('"assignment-1"');
    const writeQuery = JSON.stringify(upsertArgs);
    expect(writeQuery).toContain('"studentId":"student-1"');
    expect(writeQuery).toContain('"content":"Yeni metin"');
    expect(writeQuery).toContain('"gradedAt":null');
    expect(result).toMatchObject({
      studentStatus: StudentAssignmentState.SUBMITTED,
      grade: null,
    });
  });

  it('records an audit event when an assignment deadline changes', async () => {
    const oldDueAt = new Date(Date.now() + 86_400_000);
    const auditCreate = jest.fn().mockResolvedValue({});
    const transaction = {
      assignment: {
        findUnique: jest.fn().mockResolvedValue({
          dueAt: oldDueAt,
          publishedAt: new Date(Date.now() - 86_400_000),
          status: AssignmentStatus.PUBLISHED,
        }),
        update: jest.fn().mockResolvedValue({ id: 'assignment-1' }),
      },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.updateAssignment('admin-1', 'assignment-1', {
      dueAt: new Date(oldDueAt.getTime() + 60_000).toISOString(),
    });

    expect(auditCreate).toHaveBeenCalledWith({
      data: {
        actorId: 'admin-1',
        action: `academic.assignment.deadline.changed:assignment-1:${oldDueAt.toISOString()}:${new Date(oldDueAt.getTime() + 60_000).toISOString()}`,
      },
    });
  });

  it('rejects a pagination cursor outside the published course assignments', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ id: 'course-1' })
      .mockResolvedValueOnce(null);
    const findMany = jest.fn();
    const prisma = {
      course: { findFirst },
      assignment: { findFirst, findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.listCourseAssignments('student-1', 'course-1', {
        cursor: '00000000-0000-4000-8000-000000000001',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('re-activates the authenticated student enrollment without deleting history', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 'course-1' });
    const upsert = jest.fn().mockResolvedValue({
      id: 'enrollment-1',
      status: CourseEnrollmentStatus.ACTIVE,
    });
    const prisma = {
      course: { findFirst },
      courseEnrollment: { upsert },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.enroll('student-1', 'course-1');

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_courseId: { userId: 'student-1', courseId: 'course-1' },
        },
      }),
    );
  });

  it('soft-drops an enrollment instead of deleting the enrollment record', async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: 'course-1' });
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      course: { findUnique },
      courseEnrollment: { updateMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.dropCourse('student-1', 'course-1');

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'student-1',
          courseId: 'course-1',
          status: CourseEnrollmentStatus.ACTIVE,
        },
      }),
    );
  });

  it('scopes student announcement results to global or enrolled-course audiences', async () => {
    let queryArgs: Prisma.AnnouncementFindManyArgs | undefined;
    const findMany = jest.fn((args: Prisma.AnnouncementFindManyArgs) => {
      queryArgs = args;
      return Promise.resolve([]);
    });
    const prisma = {
      announcement: { findMany },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await service.listAnnouncements('student-1', UserRole.STUDENT, {});

    const where = queryArgs?.where;
    if (!where || !('AND' in where) || !Array.isArray(where.AND)) {
      throw new Error(
        'Expected the announcement query to apply audience filters.',
      );
    }

    expect(where.AND[0]).toEqual({
      OR: [
        { audience: AnnouncementAudience.ALL_STUDENTS },
        {
          audience: AnnouncementAudience.ENROLLED_STUDENTS,
          course: {
            is: {
              enrollments: {
                some: {
                  userId: 'student-1',
                  status: CourseEnrollmentStatus.ACTIVE,
                },
              },
            },
          },
        },
      ],
    });
  });

  it('does not allow reading an announcement outside the user audience', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const upsert = jest.fn();
    const prisma = {
      announcement: { findFirst },
      announcementRead: { upsert },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.markAnnouncementRead(
        'student-1',
        UserRole.STUDENT,
        'announcement-2',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('requires a valid course target for enrolled-student announcements', async () => {
    const create = jest.fn();
    const prisma = {
      announcement: { create },
    } as unknown as PrismaService;
    const service = new AcademicsService(prisma);

    await expect(
      service.createAnnouncement('admin-1', {
        title: 'Ders duyurusu',
        content: 'Düz metin içerik.',
        audience: AnnouncementAudience.ENROLLED_STUDENTS,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });
});
