import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminPage, ChangeUser, UserSearch } from './admin.dto';
import { masked } from './admin.service';
import { summarize } from './reports';

describe('admin safeguards', () => {
  const row = {
    id: 'course',
    code: 'C',
    students: 10,
    assignments: 1,
    expected: 10,
    submitted: 7,
    late: 1,
    overdue: 2,
  };
  it('does not expose a full account email', () =>
    expect(masked('tester@example.invalid')).toBe('t***@example.invalid'));
  it('hides small groups and internal identifiers', () => {
    const result = summarize({ ...row, students: 4 });
    expect(result).toMatchObject({
      hidden: true,
      rate: null,
      late: null,
      submitted: null,
      expected: null,
      overdue: null,
    });
    expect(result).not.toHaveProperty('id');
  });
  it('handles zero expected and nonzero denominators', () => {
    expect(summarize({ ...row, expected: 0 }).rate).toBeNull();
    expect(summarize(row).rate).toBe(70);
  });
  it.each(['a', '%all', 'a\\b', 'aa\nb'])(
    'rejects broad or malformed searches %#',
    async (term) => {
      expect(
        (await validate(plainToInstance(UserSearch, { term }))).length,
      ).toBeGreaterThan(0);
    },
  );
  it.each([0, 101, 1.5])('rejects unsafe page size %i', async (limit) => {
    expect(
      (await validate(plainToInstance(AdminPage, { limit }))).length,
    ).toBeGreaterThan(0);
  });
  it('disallows verification changes through role DTO', async () => {
    expect(
      (
        await validate(
          plainToInstance(ChangeUser, {
            previousStatus: 'ACTIVE',
            status: 'ACTIVE',
            role: 'ADMIN',
            previousRole: 'STUDENT',
            mfaEnabled: true,
          }),
          { forbidNonWhitelisted: true, whitelist: true },
        )
      ).length,
    ).toBeGreaterThan(0);
  });
});
