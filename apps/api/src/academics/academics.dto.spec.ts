import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GradeAssignmentDto, SubmitAssignmentDto } from './academics.dto';

describe('assignment DTO validation', () => {
  it('accepts inclusive grade boundaries and up to two decimal places', async () => {
    for (const grade of [0, 100, 79.25]) {
      const input = plainToInstance(GradeAssignmentDto, { grade });
      await expect(validate(input)).resolves.toHaveLength(0);
    }
  });

  it('rejects grades outside 0–100 or with more than two decimal places', async () => {
    for (const grade of [-0.01, 100.01, 79.256]) {
      const input = plainToInstance(GradeAssignmentDto, { grade });
      await expect(validate(input)).resolves.not.toHaveLength(0);
    }
  });

  it('rejects an empty text submission after trimming whitespace', async () => {
    const input = plainToInstance(SubmitAssignmentDto, { content: '   ' });

    await expect(validate(input)).resolves.not.toHaveLength(0);
  });
});
