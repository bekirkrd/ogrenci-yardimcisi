import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MessageDto, RatingDto, TicketDto } from './support.dto';
import { scope } from './support.service';
import { randomUUID } from 'node:crypto';

describe('support policy', () => {
  it('scopes records by role', () => {
    expect(scope({ role: 'STUDENT', id: 's' })).toEqual({ studentId: 's' });
    expect(scope({ role: 'REPRESENTATIVE', id: 'a' })).toEqual({
      agentId: 'a',
    });
    expect(scope({ role: 'ADMIN', id: 'x' })).toEqual({});
  });
  it.each([
    '  ',
    '<script>bad</script>',
    '＜img＞',
    'a\u0000b',
    'x'.repeat(2001),
  ])('rejects unsafe message %#', async (text) => {
    expect(
      (
        await validate(
          plainToInstance(MessageDto, { text, clientId: randomUUID() }),
        )
      ).length,
    ).toBeGreaterThan(0);
  });
  it('accepts plain text and rejects extra authority fields', async () => {
    const input = {
      clientId: randomUUID(),
      category: 'ACCOUNT',
      priority: 'NORMAL',
      subject: 'Soru',
      text: '  İlk satır\nİkinci satır  ',
    };
    const dto = plainToInstance(TicketDto, input);
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.text).toBe(input.text.trim());
    expect(
      (
        await validate(
          plainToInstance(TicketDto, { ...input, studentId: randomUUID() }),
          { whitelist: true, forbidNonWhitelisted: true },
        )
      ).length,
    ).toBeGreaterThan(0);
  });
  it.each([0, 6, 2.5, '5'])('rejects rating %s', async (rating) => {
    expect(
      (await validate(plainToInstance(RatingDto, { rating }))).length,
    ).toBeGreaterThan(0);
  });
});
