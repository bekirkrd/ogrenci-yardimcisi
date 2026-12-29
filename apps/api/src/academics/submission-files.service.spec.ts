import { ConflictException, NotFoundException } from '@nestjs/common';
import { SubmissionFileStatus, SubmissionVersionStatus } from '@prisma/client';
import { Readable } from 'node:stream';
import type { PrismaService } from '../prisma.service';
import { ClamAvScannerService } from './clamav-scanner.service';
import { SubmissionFilesService } from './submission-files.service';
import { SubmissionObjectStorageService } from './submission-object-storage.service';

describe('SubmissionFilesService', () => {
  it('creates no pending version when storage is offline', async () => {
    const transaction = jest.fn();
    const service = new SubmissionFilesService(
      { $transaction: transaction } as unknown as PrismaService,
      {
        assertConfigured: jest.fn(),
        assertReachable: jest.fn().mockRejectedValue(new Error('offline')),
      } as unknown as SubmissionObjectStorageService,
      {} as ClamAvScannerService,
    );
    await expect(
      service.createUploadIntents('u', 'a', {
        files: [
          {
            originalName: 'test.png',
            contentType: 'image/png',
            sizeBytes: 187687,
          },
        ],
      }),
    ).rejects.toThrow('offline');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('creates a scoped upload version and returns presigned forms, not file data', async () => {
    const assignmentFindFirst = jest.fn().mockResolvedValue({
      id: 'assignment-1',
      dueAt: new Date(Date.now() + 60_000),
    });
    const submissionFindUnique = jest.fn().mockResolvedValue(null);
    const submissionCreate = jest
      .fn()
      .mockResolvedValue({ id: 'submission-1' });
    const versionCreate = jest.fn().mockResolvedValue({
      id: 'version-receipt',
      version: 1,
      submittedAt: new Date(),
      submissionId: 'submission-1',
    });
    const fileCreateMany = jest.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      assignment: { findFirst: assignmentFindFirst },
      assignmentSubmission: {
        findUnique: submissionFindUnique,
        create: submissionCreate,
        update: jest.fn(),
      },
      assignmentSubmissionVersion: { create: versionCreate },
      assignmentSubmissionFile: { createMany: fileCreateMany },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const storage = {
      assertConfigured: jest.fn(),
      assertReachable: jest.fn(),
      createUploadForm: jest.fn().mockResolvedValue({
        url: 'https://storage.example/upload',
        fields: { key: 'random' },
        expiresAt: new Date(Date.now() + 300_000),
      }),
    } as unknown as SubmissionObjectStorageService;
    const scanner = {} as ClamAvScannerService;
    const service = new SubmissionFilesService(prisma, storage, scanner);

    const result = await service.createUploadIntents(
      'student-1',
      'assignment-1',
      {
        description: 'Ödev açıklaması',
        files: [
          {
            originalName: 'odev.pdf',
            contentType: 'application/pdf',
            sizeBytes: 100,
          },
        ],
      },
    );

    const expectedAssignmentWhere: unknown = expect.objectContaining({
      id: 'assignment-1',
      course: {
        active: true,
        enrollments: {
          some: { userId: 'student-1', status: 'ACTIVE' },
        },
      },
    });
    expect(assignmentFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedAssignmentWhere }),
    );
    expect(fileCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          versionId: 'version-receipt',
          originalName: 'odev.pdf',
          contentType: 'application/pdf',
          sizeBytes: 100,
        }),
      ],
    });
    expect(result).toMatchObject({
      receiptId: 'version-receipt',
      version: 1,
      status: SubmissionVersionStatus.UPLOADING,
      files: [
        {
          originalName: 'odev.pdf',
          upload: { url: 'https://storage.example/upload' },
        },
      ],
    });
    expect(result.files[0]).not.toHaveProperty('storageKey');
  });

  it('does not create a submission after the deadline', async () => {
    const assignmentFindFirst = jest.fn().mockResolvedValue({
      id: 'assignment-1',
      dueAt: new Date(Date.now() - 60_000),
    });
    const submissionCreate = jest.fn();
    const transaction = {
      assignment: { findFirst: assignmentFindFirst },
      assignmentSubmission: {
        findUnique: jest.fn(),
        create: submissionCreate,
        update: jest.fn(),
      },
      assignmentSubmissionVersion: { create: jest.fn() },
      assignmentSubmissionFile: { createMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const storage = {
      assertConfigured: jest.fn(),
      assertReachable: jest.fn(),
      createUploadForm: jest.fn().mockResolvedValue({
        url: 'https://storage.example/upload',
        fields: {},
        expiresAt: new Date(),
      }),
    } as unknown as SubmissionObjectStorageService;
    const service = new SubmissionFilesService(
      prisma,
      storage,
      {} as ClamAvScannerService,
    );

    await expect(
      service.createUploadIntents('student-1', 'assignment-1', {
        files: [
          {
            originalName: 'odev.pdf',
            contentType: 'application/pdf',
            sizeBytes: 100,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(submissionCreate).not.toHaveBeenCalled();
  });

  it('does not sign downloads for another student or an unscanned file', async () => {
    const assignmentFindFirst = jest
      .fn()
      .mockResolvedValue({ id: 'assignment-1' });
    const fileFindFirst = jest.fn().mockResolvedValue(null);
    const prisma = {
      assignment: { findFirst: assignmentFindFirst },
      assignmentSubmissionFile: { findFirst: fileFindFirst },
    } as unknown as PrismaService;
    const createDownloadUrl = jest.fn();
    const storage = {
      createDownloadUrl,
    } as unknown as SubmissionObjectStorageService;
    const service = new SubmissionFilesService(
      prisma,
      storage,
      {} as ClamAvScannerService,
    );

    await expect(
      service.createStudentDownloadUrl(
        'student-1',
        'assignment-1',
        1,
        'file-owned-by-someone-else',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(fileFindFirst).toHaveBeenCalledWith({
      select: { originalName: true, storageKey: true },
      where: {
        id: 'file-owned-by-someone-else',
        status: SubmissionFileStatus.AVAILABLE,
        version: {
          status: SubmissionVersionStatus.READY,
          version: 1,
          submission: {
            assignmentId: 'assignment-1',
            studentId: 'student-1',
          },
        },
      },
    });
    expect(createDownloadUrl).not.toHaveBeenCalled();
  });

  it('does not finish an upload while any object is missing from storage', async () => {
    const versionFindFirst = jest.fn().mockResolvedValue({
      id: 'version-1',
      version: 1,
      status: SubmissionVersionStatus.UPLOADING,
      submittedAt: new Date(),
      submission: { id: 'submission-1' },
      files: [
        {
          id: 'file-1',
          storageKey: 'random-key',
          originalName: 'odev.pdf',
          contentType: 'application/pdf',
          sizeBytes: 100,
          status: SubmissionFileStatus.PENDING_UPLOAD,
        },
      ],
    });
    const scannerScan = jest.fn();
    const prisma = {
      assignmentSubmissionVersion: { findFirst: versionFindFirst },
      assignmentSubmissionFile: { update: jest.fn() },
      $transaction: jest.fn(),
    } as unknown as PrismaService;
    const storage = {
      getObjectMetadata: jest.fn().mockResolvedValue(null),
    } as unknown as SubmissionObjectStorageService;
    const scanner = { scan: scannerScan } as unknown as ClamAvScannerService;
    const service = new SubmissionFilesService(prisma, storage, scanner);

    await expect(
      service.completeUpload('student-1', 'assignment-1', 1),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(scannerScan).not.toHaveBeenCalled();
  });

  it('marks a version ready only after the complete file stream passes scanning', async () => {
    const bytes = Buffer.from('%PDF-1.7\nsynthetic test document');
    const file = {
      id: 'file-1',
      storageKey: 'random-key',
      originalName: 'odev.pdf',
      contentType: 'application/pdf',
      sizeBytes: bytes.length,
      status: SubmissionFileStatus.PENDING_UPLOAD,
    };
    const version = {
      id: 'version-1',
      version: 1,
      status: SubmissionVersionStatus.UPLOADING,
      submittedAt: new Date(),
      submission: { id: 'submission-1' },
      files: [file],
    };
    const fileUpdate = jest.fn().mockResolvedValue({});
    const versionUpdate = jest.fn().mockResolvedValue({});
    const transaction = {
      assignmentSubmissionFile: { update: fileUpdate },
      assignmentSubmissionVersion: { update: versionUpdate },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const versionFindFirst = jest.fn().mockResolvedValue(version);
    const versionUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      assignmentSubmissionVersion: {
        findFirst: versionFindFirst,
        updateMany: versionUpdateMany,
      },
      $transaction: jest.fn(
        async (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const storage = {
      getObjectMetadata: jest.fn().mockResolvedValue({
        sizeBytes: bytes.length,
        contentType: 'application/pdf',
      }),
      getObjectStream: jest.fn().mockResolvedValue(Readable.from([bytes])),
    } as unknown as SubmissionObjectStorageService;
    const scannerScan = jest.fn().mockResolvedValue('a'.repeat(64));
    const scanner = { scan: scannerScan } as unknown as ClamAvScannerService;
    const service = new SubmissionFilesService(prisma, storage, scanner);

    const receipt = await service.completeUpload(
      'student-1',
      'assignment-1',
      1,
    );

    expect(scannerScan).toHaveBeenCalledWith(
      expect.any(Readable),
      bytes.length,
      expect.any(Number),
      'application/pdf',
    );
    const expectedFileData: unknown = expect.objectContaining({
      status: SubmissionFileStatus.AVAILABLE,
      sha256: 'a'.repeat(64),
    });
    expect(fileUpdate).toHaveBeenCalledWith({
      where: { id: 'file-1' },
      data: expectedFileData,
    });
    expect(versionUpdate).toHaveBeenCalledWith({
      where: {
        id: 'version-1',
        status: SubmissionVersionStatus.SCANNING,
      },
      data: { status: SubmissionVersionStatus.READY },
    });
    expect(receipt).toEqual({
      receiptId: 'version-1',
      version: 1,
      submittedAt: version.submittedAt,
      status: SubmissionVersionStatus.READY,
    });
  });
});
