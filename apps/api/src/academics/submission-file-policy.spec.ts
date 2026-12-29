import { BadRequestException } from '@nestjs/common';
import {
  getSubmissionFileLimits,
  normalizeSubmissionFilename,
  validateSubmissionFileMetadata,
  validateSubmissionFileSignature,
} from './submission-file-policy';

describe('submission file policy', () => {
  const originalSizeLimit = process.env.ASSIGNMENT_MAX_FILE_SIZE_BYTES;
  const originalFileLimit = process.env.ASSIGNMENT_MAX_FILES;

  afterEach(() => {
    if (originalSizeLimit === undefined) {
      delete process.env.ASSIGNMENT_MAX_FILE_SIZE_BYTES;
    } else {
      process.env.ASSIGNMENT_MAX_FILE_SIZE_BYTES = originalSizeLimit;
    }
    if (originalFileLimit === undefined) {
      delete process.env.ASSIGNMENT_MAX_FILES;
    } else {
      process.env.ASSIGNMENT_MAX_FILES = originalFileLimit;
    }
  });

  it('normalizes safe filenames and rejects traversal and dangerous double extensions', () => {
    expect(normalizeSubmissionFilename('  final.pdf  ')).toBe('final.pdf');
    expect(() => normalizeSubmissionFilename('..\\outside.pdf')).toThrow(
      BadRequestException,
    );
    expect(() => normalizeSubmissionFilename('report.exe.pdf')).toThrow(
      BadRequestException,
    );
    expect(() => normalizeSubmissionFilename('report..pdf')).toThrow(
      BadRequestException,
    );
  });

  it('requires an allowlisted extension, matching MIME type, and configured size', () => {
    expect(
      validateSubmissionFileMetadata('report.pdf', 'application/pdf', 100, {
        maxFileSizeBytes: 100,
        maxFiles: 5,
      }),
    ).toBe('report.pdf');
    expect(() =>
      validateSubmissionFileMetadata('report.pdf', 'image/png', 100, {
        maxFileSizeBytes: 100,
        maxFiles: 5,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateSubmissionFileMetadata('report.pdf', 'application/pdf', 101, {
        maxFileSizeBytes: 100,
        maxFiles: 5,
      }),
    ).toThrow(BadRequestException);
  });

  it('checks binary magic bytes instead of trusting the declared MIME type', () => {
    expect(
      validateSubmissionFileSignature(
        Buffer.from('%PDF-1.7\n'),
        'application/pdf',
        true,
      ),
    ).toBe(true);
    expect(
      validateSubmissionFileSignature(
        Buffer.from('<script>alert(1)</script>'),
        'application/pdf',
        true,
      ),
    ).toBe(false);
    expect(
      validateSubmissionFileSignature(
        Buffer.from('safe text'),
        'text/plain',
        true,
      ),
    ).toBe(true);
    expect(
      validateSubmissionFileSignature(
        Buffer.from('binary'),
        'text/plain',
        false,
      ),
    ).toBe(false);
  });

  it('uses configurable limits but rejects values above the hard safety caps', () => {
    process.env.ASSIGNMENT_MAX_FILE_SIZE_BYTES = '1024';
    process.env.ASSIGNMENT_MAX_FILES = '2';
    expect(getSubmissionFileLimits()).toEqual({
      maxFileSizeBytes: 1024,
      maxFiles: 2,
    });

    process.env.ASSIGNMENT_MAX_FILES = '6';
    expect(() => getSubmissionFileLimits()).toThrow();
  });
});
