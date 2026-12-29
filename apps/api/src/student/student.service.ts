import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AssignmentStatus, CourseEnrollmentStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import type {
  CreateStudentTodoDto,
  UpdateNotificationPreferencesDto,
  UpdateStudentProfileDto,
  UpdateStudentTodoDto,
} from './student.dto';

const PROFILE_SELECT = {
  id: true,
  email: true,
  pendingEmail: true,
  displayName: true,
} satisfies Prisma.UserSelect;

const TODO_SELECT = {
  id: true,
  title: true,
  dueAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StudentTodoSelect;

const DASHBOARD_ASSIGNMENT_SELECT = {
  id: true,
  title: true,
  dueAt: true,
  course: { select: { id: true, code: true, title: true } },
} satisfies Prisma.AssignmentSelect;

const PREFERENCE_SELECT = {
  inAppReminders: true,
  reminderMinutes: true,
  emailAnnouncements: true,
  emailAssignmentReminders: true,
  emailSupportUpdates: true,
  updatedAt: true,
} satisfies Prisma.NotificationPreferenceSelect;

type StudentTodo = Prisma.StudentTodoGetPayload<{
  select: typeof TODO_SELECT;
}>;

export interface StudentTodoPage {
  items: StudentTodo[];
  nextCursor: string | null;
}

const DEFAULT_NOTIFICATION_PREFERENCES = {
  inAppReminders: true,
  reminderMinutes: [10080, 4320, 1440, 60],
  emailAnnouncements: false,
  emailAssignmentReminders: false,
  emailSupportUpdates: false,
  updatedAt: null,
};

@Injectable()
export class StudentService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const profile = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });
    if (!profile) {
      throw new NotFoundException('Profil bulunamadı.');
    }

    return profile;
  }

  async updateProfile(userId: string, input: UpdateStudentProfileDto) {
    if (input.displayName === undefined) {
      throw new BadRequestException('Güncellenecek profil alanı bulunamadı.');
    }

    const displayName = input.displayName?.trim() || null;
    const updated = await this.prisma.user.updateMany({
      where: { id: userId },
      data: { displayName },
    });
    if (updated.count !== 1) {
      throw new NotFoundException('Profil bulunamadı.');
    }

    return this.getProfile(userId);
  }

  async getDashboard(userId: string) {
    const now = new Date();
    const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const [
      profile,
      todoItems,
      upcomingAssignments,
      overdueAssignments,
      openSupportCount,
      enrolledCourses,
      recentAnnouncements,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { displayName: true },
      }),
      this.prisma.studentTodo.findMany({
        where: { userId, completedAt: null },
        orderBy: [
          { dueAt: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        take: 6,
        select: TODO_SELECT,
      }),
      this.prisma.assignment.findMany({
        where: {
          ...visibleStudentAssignmentsWhere(userId, now),
          AND: [
            {
              OR: [{ dueAt: null }, { dueAt: { gte: now } }],
            },
          ],
        },
        orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: 8,
        select: DASHBOARD_ASSIGNMENT_SELECT,
      }),
      this.prisma.assignment.findMany({
        where: {
          ...visibleStudentAssignmentsWhere(userId, now),
          dueAt: { lt: now },
        },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: 6,
        select: DASHBOARD_ASSIGNMENT_SELECT,
      }),
      this.prisma.supportTicket.count({
        where: { studentId: userId, status: 'OPEN' },
      }),
      this.prisma.courseEnrollment.findMany({
        where: {
          userId,
          status: 'ACTIVE',
          course: { is: { active: true } },
        },
        orderBy: [{ enrolledAt: 'desc' }, { id: 'desc' }],
        take: 6,
        select: { course: { select: { id: true, code: true, title: true } } },
      }),
      this.prisma.announcement.findMany({
        where: {
          status: 'PUBLISHED',
          publishedAt: { lte: now },
          OR: [
            { audience: 'ALL_STUDENTS' },
            {
              audience: 'ENROLLED_STUDENTS',
              course: {
                is: {
                  enrollments: {
                    some: { userId, status: 'ACTIVE' },
                  },
                },
              },
            },
          ],
          reads: { none: { userId, archivedAt: { not: null } } },
        },
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take: 5,
        select: {
          id: true,
          title: true,
          content: true,
          publishedAt: true,
          course: { select: { id: true, code: true, title: true } },
          reads: {
            where: { userId },
            select: { readAt: true },
          },
        },
      }),
    ]);

    if (!profile) {
      throw new NotFoundException('Profil bulunamadı.');
    }

    // The extra row marks a truncated list. Count only when the page is incomplete.
    const [
      upcomingAssignmentCount,
      overdueAssignmentCount,
      overdueTodoCount,
      calendarItems,
      openTodoCount,
      enrolledCourseCount,
    ] = await Promise.all([
      upcomingAssignments.length < 8
        ? upcomingAssignments.length
        : this.prisma.assignment.count({
            where: {
              ...visibleStudentAssignmentsWhere(userId, now),
              OR: [{ dueAt: null }, { dueAt: { gte: now } }],
            },
          }),
      overdueAssignments.length < 6
        ? overdueAssignments.length
        : this.prisma.assignment.count({
            where: {
              ...visibleStudentAssignmentsWhere(userId, now),
              dueAt: { lt: now },
            },
          }),
      todoItems.length < 6
        ? todoItems.filter((t) => t.dueAt && t.dueAt < now).length
        : this.prisma.studentTodo.count({
            where: { userId, completedAt: null, dueAt: { lt: now } },
          }),
      todoItems.length < 6
        ? todoItems.filter(
            (t) => t.dueAt && t.dueAt >= now && t.dueAt <= weekEnd,
          )
        : this.prisma.studentTodo.findMany({
            where: {
              userId,
              completedAt: null,
              dueAt: { gte: now, lte: weekEnd },
            },
            orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
            take: 7,
            select: TODO_SELECT,
          }),
      todoItems.length < 6
        ? todoItems.length
        : this.prisma.studentTodo.count({
            where: { userId, completedAt: null },
          }),
      enrolledCourses.length < 6
        ? enrolledCourses.length
        : this.prisma.courseEnrollment.count({
            where: {
              userId,
              status: 'ACTIVE',
              course: { is: { active: true } },
            },
          }),
    ]);
    // Upcoming rows are ordered by due date, nulls last, then ID.
    const calendarAssignments = upcomingAssignments
      .slice(0, 7)
      .filter((a) => a.dueAt && a.dueAt <= weekEnd);
    return {
      profile,
      assignments: {
        available: true as const,
        upcoming: upcomingAssignments.slice(0, 5).map((assignment) => ({
          ...assignment,
          studentStatus: 'UPCOMING' as const,
        })),
        upcomingCount: upcomingAssignmentCount,
        overdue: overdueAssignments.slice(0, 5).map((assignment) => ({
          ...assignment,
          studentStatus: 'OVERDUE' as const,
        })),
        overdueCount: overdueAssignmentCount,
      },
      courses: {
        available: true as const,
        items: enrolledCourses.slice(0, 5).map(({ course }) => course),
        count: enrolledCourseCount,
      },
      announcements: {
        available: true as const,
        recent: recentAnnouncements.map(({ reads, ...announcement }) => ({
          ...announcement,
          readAt: reads[0]?.readAt ?? null,
        })),
      },
      support: {
        available: true as const,
        openCount: openSupportCount,
        recent: [],
      },
      calendar: {
        available: true as const,
        items: [
          ...calendarItems.map((todo) => ({
            ...todo,
            id: `todo:${todo.id}`,
            todoId: todo.id,
            kind: 'TODO' as const,
          })),
          ...calendarAssignments.map((assignment) => ({
            ...assignment,
            id: `assignment:${assignment.id}`,
            assignmentId: assignment.id,
            kind: 'ASSIGNMENT' as const,
          })),
        ].sort((left, right) => {
          const dateOrder =
            (left.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
            (right.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER);
          return dateOrder || left.id.localeCompare(right.id);
        }),
      },
      todos: {
        available: true as const,
        items: todoItems.slice(0, 5),
        openCount: openTodoCount,
        overdueCount: overdueTodoCount,
      },
    };
  }

  async listTodos(
    userId: string,
    cursor: string | undefined,
    requestedLimit: number | undefined,
  ): Promise<StudentTodoPage> {
    const limit = clampPageSize(requestedLimit);
    const rows = await this.prisma.studentTodo.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: TODO_SELECT,
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);

    return {
      items,
      nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
    };
  }

  async createTodo(userId: string, input: CreateStudentTodoDto) {
    return this.prisma.studentTodo.create({
      data: {
        userId,
        title: input.title.trim(),
        ...(input.dueAt ? { dueAt: new Date(input.dueAt) } : {}),
      },
      select: TODO_SELECT,
    });
  }

  async updateTodo(
    userId: string,
    todoId: string,
    input: UpdateStudentTodoDto,
  ) {
    const data: Prisma.StudentTodoUpdateManyMutationInput = {};
    if (input.title !== undefined) {
      data.title = input.title.trim();
    }
    if (input.dueAt !== undefined) {
      data.dueAt = input.dueAt ? new Date(input.dueAt) : null;
    }
    if (input.completed !== undefined) {
      data.completedAt = input.completed ? new Date() : null;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Güncellenecek görev alanı bulunamadı.');
    }

    const updated = await this.prisma.studentTodo.updateMany({
      where: { id: todoId, userId },
      data,
    });
    if (updated.count !== 1) {
      throw new NotFoundException('Görev bulunamadı.');
    }

    const todo = await this.prisma.studentTodo.findFirst({
      where: { id: todoId, userId },
      select: TODO_SELECT,
    });
    if (!todo) {
      throw new NotFoundException('Görev bulunamadı.');
    }

    return todo;
  }

  async getNotificationPreferences(userId: string) {
    const preferences = await this.prisma.notificationPreference.findUnique({
      where: { userId },
      select: PREFERENCE_SELECT,
    });
    return preferences ?? DEFAULT_NOTIFICATION_PREFERENCES;
  }

  async updateNotificationPreferences(
    userId: string,
    input: UpdateNotificationPreferencesDto,
  ) {
    const data: Prisma.NotificationPreferenceUpdateInput = {};
    if (input.inAppReminders !== undefined)
      data.inAppReminders = input.inAppReminders;
    if (input.reminderMinutes !== undefined)
      data.reminderMinutes = input.reminderMinutes;
    if (input.emailAnnouncements !== undefined) {
      data.emailAnnouncements = input.emailAnnouncements;
    }
    if (input.emailAssignmentReminders !== undefined) {
      data.emailAssignmentReminders = input.emailAssignmentReminders;
    }
    if (input.emailSupportUpdates !== undefined) {
      data.emailSupportUpdates = input.emailSupportUpdates;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('En az bir tercih belirtin.');
    }

    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        emailAnnouncements: input.emailAnnouncements ?? false,
        emailAssignmentReminders: input.emailAssignmentReminders ?? false,
        inAppReminders: input.inAppReminders,
        reminderMinutes: input.reminderMinutes,
        emailSupportUpdates: input.emailSupportUpdates ?? false,
      },
      update: data,
      select: PREFERENCE_SELECT,
    });
  }
}

function clampPageSize(value: number | undefined): number {
  if (!Number.isInteger(value) || !value || value < 1) {
    return 20;
  }
  return Math.min(value, 100);
}

function visibleStudentAssignmentsWhere(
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
    submissions: { none: { studentId: userId } },
  };
}
