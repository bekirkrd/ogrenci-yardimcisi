import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';

export const SUBMISSION_FILE_TYPES = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain',
} as const;

export type SubmissionFileMimeType =
  (typeof SUBMISSION_FILE_TYPES)[keyof typeof SUBMISSION_FILE_TYPES];

export interface SubmissionFileLimits {
  maxFileSizeBytes: number;
  maxFiles: number;
}

const HARD_MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;
const HARD_MAX_FILES = 5;
export const PENDING_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const DANGEROUS_INTERMEDIATE_EXTENSIONS = new Set([
  'bat',
  'cmd',
  'com',
  'exe',
  'hta',
  'html',
  'js',
  'jse',
  'msi',
  'ps1',
  'scr',
  'sh',
  'svg',
  'vbs',
]);

export function getSubmissionFileLimits(): SubmissionFileLimits {
  return {
    maxFileSizeBytes: configuredLimit(
      'ASSIGNMENT_MAX_FILE_SIZE_BYTES',
      HARD_MAX_FILE_SIZE_BYTES,
      HARD_MAX_FILE_SIZE_BYTES,
    ),
    maxFiles: configuredLimit(
      'ASSIGNMENT_MAX_FILES',
      HARD_MAX_FILES,
      HARD_MAX_FILES,
    ),
  };
}

export function normalizeSubmissionFilename(value: string): string {
  const filename = value.normalize('NFKC').trim();
  if (
    filename.length === 0 ||
    filename.length > 180 ||
    filename === '.' ||
    filename === '..' ||
    filename.startsWith('.') ||
    [...filename].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        character === '\\' ||
        character === '/' ||
        codePoint <= 0x1f ||
        codePoint === 0x7f ||
        (codePoint >= 0x202a && codePoint <= 0x202e) ||
        (codePoint >= 0x2066 && codePoint <= 0x2069)
      );
    })
  ) {
    throw new BadRequestException('Dosya adı geçersiz.');
  }

  const parts = filename.split('.');
  const extension = `.${parts.at(-1)?.toLowerCase() ?? ''}`;
  const expectedMimeType =
    SUBMISSION_FILE_TYPES[extension as keyof typeof SUBMISSION_FILE_TYPES];
  if (
    !expectedMimeType ||
    parts.slice(1, -1).some((part) => part.length === 0) ||
    parts
      .slice(1, -1)
      .some((part) => DANGEROUS_INTERMEDIATE_EXTENSIONS.has(part.toLowerCase()))
  ) {
    throw new BadRequestException('Bu dosya uzantısına izin verilmiyor.');
  }

  return filename;
}

export function validateSubmissionFileMetadata(
  originalName: string,
  contentType: string,
  sizeBytes: number,
  limits: SubmissionFileLimits,
): string {
  const filename = normalizeSubmissionFilename(originalName);
  const extension = `.${filename.split('.').at(-1)?.toLowerCase() ?? ''}`;
  if (
    SUBMISSION_FILE_TYPES[extension as keyof typeof SUBMISSION_FILE_TYPES] !==
    contentType
  ) {
    throw new BadRequestException(
      'Dosya uzantısı ile bildirilen MIME türü eşleşmiyor.',
    );
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
    throw new BadRequestException('Dosya boyutu geçersiz.');
  }
  if (sizeBytes > limits.maxFileSizeBytes) {
    throw new BadRequestException('Dosya izin verilen boyutu aşıyor.');
  }

  return filename;
}

export function validateSubmissionFileSignature(
  header: Buffer,
  contentType: string,
  textIsValid: boolean,
): boolean {
  if (contentType === 'application/pdf') {
    return header.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (contentType === 'image/png') {
    return header
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (contentType === 'image/jpeg') {
    return (
      header.length >= 3 &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff
    );
  }
  return contentType === 'text/plain' && header.length > 0 && textIsValid;
}

function configuredLimit(
  name: string,
  defaultValue: number,
  hardMaximum: number,
): number {
  const configured = process.env[name];
  if (!configured) {
    return defaultValue;
  }

  if (!/^[1-9]\d*$/.test(configured)) {
    throw new InternalServerErrorException(
      'Dosya teslimi limit yapılandırması geçersiz.',
    );
  }

  const value = Number(configured);
  if (!Number.isSafeInteger(value) || value > hardMaximum) {
    throw new InternalServerErrorException(
      'Dosya teslimi limit yapılandırması geçersiz.',
    );
  }
  return value;
}
