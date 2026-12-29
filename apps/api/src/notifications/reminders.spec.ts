import 'reflect-metadata';
import { validate } from 'class-validator';
import { UpdateNotificationPreferencesDto } from '../student/student.dto';
import { offsets, reminderTime } from './reminders';

describe('notification timing', () => {
  it.each(offsets)('uses elapsed UTC minutes for offset %i', (minutes) => {
    const due = new Date('2026-03-29T04:30:00+02:00');
    expect(due.getTime() - reminderTime(due, minutes).getTime()).toBe(
      minutes * 60000,
    );
  });
  it.each([
    ['2026-03-29T03:30:00+02:00', '01:30'],
    ['2026-10-25T02:30:00+01:00', '02:30'],
  ])('handles Europe/Berlin DST at %s', (due, local) => {
    const format = new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(format.format(reminderTime(new Date(due), 60))).toBe(local);
  });
  it.each([[[60, 60]], [[2]], ['60'], [null], [[60, '60']]])(
    'rejects invalid preference %j',
    async (reminderMinutes) => {
      const dto = Object.assign(new UpdateNotificationPreferencesDto(), {
        reminderMinutes,
      });
      expect((await validate(dto)).length).toBeGreaterThan(0);
    },
  );
});
