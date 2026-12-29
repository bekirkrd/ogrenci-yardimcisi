import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateFeedbackDto,
  FeedbackNoteDto,
  FeedbackRatingDto,
} from './feedback.dto';
import { canTransition } from './feedback.service';
describe('feedback', () => {
  const valid = { kind: 'WISH', category: 'PLATFORM', text: 'Açıklama' };
  it('defaults to hidden identity and normalizes plain text', async () => {
    const dto = plainToInstance(CreateFeedbackDto, {
      ...valid,
      text: '  açıklama  ',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.shareName).toBe(false);
    expect(dto.text).toBe('açıklama');
  });
  it.each([
    '  ',
    '<img>',
    '＜script＞',
    'a\u0000b',
    'a\u202eb',
    'a'.repeat(3001),
  ])('rejects unsafe text %#', async (text) => {
    expect(
      (await validate(plainToInstance(CreateFeedbackDto, { ...valid, text })))
        .length,
    ).toBeGreaterThan(0);
  });
  it.each([0, 6, '3', 1.5])('rejects rating %s', async (rating) => {
    expect(
      (await validate(plainToInstance(FeedbackRatingDto, { rating }))).length,
    ).toBeGreaterThan(0);
  });
  it('bounds comments and private notes', async () => {
    expect(
      await validate(
        plainToInstance(FeedbackRatingDto, {
          rating: 5,
          comment: 'a'.repeat(501),
        }),
      ),
    ).toHaveLength(1);
    expect(
      await validate(
        plainToInstance(FeedbackNoteDto, { text: 'a'.repeat(1501) }),
      ),
    ).toHaveLength(1);
  });
  it('requires review and prevents reversal of final decisions', () => {
    expect(canTransition('NEW', 'REVIEWING')).toBe(true);
    expect(canTransition('NEW', 'RESOLVED')).toBe(false);
    expect(canTransition('REVIEWING', 'RESOLVED')).toBe(true);
    expect(canTransition('REVIEWING', 'REJECTED')).toBe(true);
    expect(canTransition('RESOLVED', 'REVIEWING')).toBe(false);
    expect(canTransition('REJECTED', 'NEW')).toBe(false);
  });
});
