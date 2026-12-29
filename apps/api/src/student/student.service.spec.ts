import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma.service';
import { StudentService } from './student.service';

describe('StudentService', () => {
  it.each([false, true])(
    'preserves card and calendar limits with truncated pages: %s',
    async (large) => {
      const later = new Date(Date.now() + 3600000);
      const earlier = new Date(Date.now() - 3600000);
      const rows = (n: number, dueAt: Date | null) =>
        Array.from({ length: n }, (_, i) => ({ id: String(i), dueAt }));
      const upcoming = large
        ? rows(8, later)
        : [
            ...rows(1, later),
            { id: 'next', dueAt: new Date(Date.now() + 9 * 86400000) },
            { id: 'none', dueAt: null },
          ];
      const todos = large
        ? rows(6, earlier)
        : [
            { id: 'past', dueAt: earlier },
            { id: 'future', dueAt: later },
            { id: 'none', dueAt: null },
          ];
      const db = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ displayName: 'Test' }),
        },
        assignment: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce(upcoming)
            .mockResolvedValueOnce(rows(large ? 6 : 1, earlier)),
          count: jest.fn().mockResolvedValueOnce(18).mockResolvedValueOnce(9),
        },
        studentTodo: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce(todos)
            .mockResolvedValueOnce(rows(7, later)),
          count: jest.fn().mockResolvedValueOnce(6).mockResolvedValueOnce(13),
        },
        courseEnrollment: {
          findMany: jest
            .fn()
            .mockResolvedValue(
              rows(large ? 6 : 1, null).map((course) => ({ course })),
            ),
          count: jest.fn().mockResolvedValue(11),
        },
        supportTicket: { count: jest.fn().mockResolvedValue(0) },
        announcement: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const dashboard = await new StudentService(
        db as unknown as PrismaService,
      ).getDashboard('test');
      expect(dashboard.assignments.upcomingCount).toBe(large ? 18 : 3);
      expect(dashboard.assignments.overdueCount).toBe(large ? 9 : 1);
      expect(dashboard.assignments.upcoming).toHaveLength(large ? 5 : 3);
      expect(dashboard.assignments.overdue).toHaveLength(large ? 5 : 1);
      expect(dashboard.todos.openCount).toBe(large ? 13 : 3);
      expect(dashboard.todos.overdueCount).toBe(large ? 6 : 1);
      expect(dashboard.todos.items).toHaveLength(large ? 5 : 3);
      expect(dashboard.courses.count).toBe(large ? 11 : 1);
      expect(dashboard.courses.items).toHaveLength(large ? 5 : 1);
      expect(dashboard.calendar.items).toHaveLength(large ? 14 : 2);
      expect(db.assignment.findMany).toHaveBeenCalledTimes(2);
      expect(db.assignment.count).toHaveBeenCalledTimes(large ? 2 : 0);
      expect(db.studentTodo.count).toHaveBeenCalledTimes(large ? 2 : 0);
      expect(db.courseEnrollment.count).toHaveBeenCalledTimes(large ? 1 : 0);
      expect(db.announcement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 5 }),
      );
    },
  );
  it('scopes todo lookup to the authenticated user', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      studentTodo: { updateMany },
    } as unknown as PrismaService;
    const service = new StudentService(prisma);

    await expect(
      service.updateTodo('owner-id', 'other-users-todo', { completed: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'other-users-todo', userId: 'owner-id' },
      }),
    );
  });

  it('uses cursor pagination and clamps requested page sizes', async () => {
    const rows = Array.from({ length: 101 }, (_, index) => ({
      id: `todo-${index}`,
    }));
    const findMany = jest.fn().mockResolvedValue(rows);
    const prisma = {
      studentTodo: { findMany },
    } as unknown as PrismaService;
    const service = new StudentService(prisma);

    const page = await service.listTodos('owner-id', 'cursor-id', 500);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'owner-id' },
        cursor: { id: 'cursor-id' },
        skip: 1,
        take: 101,
      }),
    );
    expect(page.items).toHaveLength(100);
    expect(page.nextCursor).toBe('todo-99');
  });

  it('returns opt-in defaults without creating preferences on read', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const prisma = {
      notificationPreference: { findUnique },
    } as unknown as PrismaService;
    const service = new StudentService(prisma);

    const preferences = await service.getNotificationPreferences('owner-id');

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'owner-id' } }),
    );
    expect(preferences).toMatchObject({
      emailAnnouncements: false,
      emailAssignmentReminders: false,
      emailSupportUpdates: false,
    });
  });

  it('includes only visible unsubmitted assignments in dashboard summaries', async () => {
    let assignmentQueryArgs: Prisma.AssignmentFindManyArgs | undefined;
    const assignmentFindMany = jest.fn(
      (args: Prisma.AssignmentFindManyArgs) => {
        assignmentQueryArgs = args;
        return Promise.resolve([]);
      },
    );
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ displayName: 'Öğrenci' }),
      },
      assignment: {
        findMany: assignmentFindMany,
        count: jest.fn().mockResolvedValue(0),
      },
      studentTodo: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      supportTicket: { count: jest.fn().mockResolvedValue(0) },
      courseEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      announcement: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;
    const service = new StudentService(prisma);

    const dashboard = await service.getDashboard('owner-id');

    expect(dashboard.assignments).toEqual({
      available: true,
      upcoming: [],
      upcomingCount: 0,
      overdue: [],
      overdueCount: 0,
    });
    const assignmentQuery = JSON.stringify(assignmentQueryArgs);
    expect(assignmentQuery).toContain('"status":"PUBLISHED"');
    expect(assignmentQuery).toContain('"studentId":"owner-id"');
    expect(assignmentQuery).toContain('"userId":"owner-id"');
    expect(dashboard.announcements).toEqual({
      available: true,
      recent: [],
    });
    expect(dashboard.courses).toEqual({
      available: true,
      items: [],
      count: 0,
    });
    expect(dashboard.support).toEqual({
      available: true,
      openCount: 0,
      recent: [],
    });
    expect(dashboard.calendar.items).toEqual([]);
  });
});
