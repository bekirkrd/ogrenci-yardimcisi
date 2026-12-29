import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AssignmentStatus,
  CourseEnrollmentStatus,
  Prisma,
  SubmissionFileStatus,
  SubmissionVersionStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import type { SubmissionQueryDto } from './academics.dto';
import type { CreateFileSubmissionDto } from './submission-files.dto';
import { ClamAvScannerService } from './clamav-scanner.service';
import {
  PENDING_UPLOAD_TIMEOUT_MS,
  SUBMISSION_FILE_TYPES,
  type SubmissionFileMimeType,
  getSubmissionFileLimits,
  validateSubmissionFileMetadata,
} from './submission-file-policy';
import { SubmissionObjectStorageService } from './submission-object-storage.service';

@Injectable()
export class SubmissionFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SubmissionObjectStorageService,
    private readonly scanner: ClamAvScannerService,
  ) {}

  getUploadPolicy() {
    return {
      ...getSubmissionFileLimits(),
      allowedTypes: Object.entries(SUBMISSION_FILE_TYPES).map(
        ([extension, contentType]) => ({ extension, contentType }),
      ),
    };
  }

  async createUploadIntents(
    userId: string,
    assignmentId: string,
    input: CreateFileSubmissionDto,
  ) {
    const limits = getSubmissionFileLimits();
    if (input.files.length > limits.maxFiles) {
      throw new BadRequestException(
        `Teslim başına en fazla ${limits.maxFiles} dosya yüklenebilir.`,
      );
    }

    this.storage.assertConfigured();
    const files = input.files.map((file) => {
      const originalName = validateSubmissionFileMetadata(
        file.originalName,
        file.contentType,
        file.sizeBytes,
        limits,
      );
      return {
        id: randomUUID(),
        storageKey: `assignment-submissions/${randomUUID()}/${randomUUID()}`,
        originalName,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
      };
    });
    await this.storage.assertReachable();
    const uploads = await Promise.all(
      files.map((file) =>
        this.storage.createUploadForm(
          file.storageKey,
          file.contentType,
          limits.maxFileSizeBytes,
        ),
      ),
    );

    const description = input.description?.trim() || null;
    let versionRecord: {
      id: string;
      version: number;
      submittedAt: Date;
      submissionId: string;
    };

    try {
      versionRecord = await this.prisma.$transaction(
        async (transaction) => {
          const now = new Date();
          const assignment = await transaction.assignment.findFirst({
            where: {
              id: assignmentId,
              ...studentAssignmentVisibilityWhere(userId, now),
            },
            select: { id: true, dueAt: true },
          });
          if (!assignment) {
            throw new NotFoundException('Ödev bulunamadı.');
          }
          if (assignment.dueAt && now > assignment.dueAt) {
            throw new ConflictException(
              'Ödevin son teslim tarihi geçtiği için dosya teslimi alınamıyor.',
            );
          }

          const existing = await transaction.assignmentSubmission.findUnique({
            where: {
              assignmentId_studentId: { assignmentId, studentId: userId },
            },
            select: {
              id: true,
              version: true,
              versions: {
                orderBy: { version: 'desc' },
                take: 1,
                select: { id: true, status: true, createdAt: true },
              },
            },
          });

          if (
            existing?.versions[0]?.status ===
              SubmissionVersionStatus.UPLOADING ||
            existing?.versions[0]?.status === SubmissionVersionStatus.SCANNING
          ) {
            const pendingVersion = existing.versions[0];
            if (
              now.getTime() - pendingVersion.createdAt.getTime() <
              PENDING_UPLOAD_TIMEOUT_MS
            ) {
              throw new ConflictException(
                'Önceki dosya teslimi hâlâ yükleniyor veya taranıyor.',
              );
            }
            await transaction.assignmentSubmissionVersion.update({
              where: { id: pendingVersion.id },
              data: { status: SubmissionVersionStatus.REJECTED },
            });
            await transaction.assignmentSubmissionFile.updateMany({
              where: { versionId: pendingVersion.id },
              data: { status: SubmissionFileStatus.REJECTED },
            });
          }

          const nextVersion = (existing?.version ?? 0) + 1;
          const submission = existing
            ? await transaction.assignmentSubmission.update({
                where: { id: existing.id },
                data: {
                  content: description ?? '',
                  submittedAt: now,
                  version: nextVersion,
                  grade: null,
                  feedback: null,
                  gradedAt: null,
                },
                select: { id: true },
              })
            : await transaction.assignmentSubmission.create({
                data: {
                  assignmentId,
                  studentId: userId,
                  content: description ?? '',
                  submittedAt: now,
                  version: nextVersion,
                },
                select: { id: true },
              });

          const version = await transaction.assignmentSubmissionVersion.create({
            data: {
              submissionId: submission.id,
              version: nextVersion,
              description,
              status: SubmissionVersionStatus.UPLOADING,
              submittedAt: now,
            },
            select: {
              id: true,
              version: true,
              submittedAt: true,
              submissionId: true,
            },
          });
          await transaction.assignmentSubmissionFile.createMany({
            data: files.map((file) => ({
              id: file.id,
              versionId: version.id,
              storageKey: file.storageKey,
              originalName: file.originalName,
              contentType: file.contentType,
              sizeBytes: file.sizeBytes,
            })),
          });
          await transaction.auditLog.create({
            data: {
              actorId: userId,
              action: `academic.assignment.file_submission.started:${assignmentId}`,
            },
          });
          return version;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error: unknown) {
      if (isSerializationConflict(error)) {
        throw new ConflictException(
          'Teslim bilgisi eş zamanlı değişti. Lütfen yeniden deneyin.',
        );
      }
      throw error;
    }

    return {
      version: versionRecord.version,
      receiptId: versionRecord.id,
      submittedAt: versionRecord.submittedAt,
      status: SubmissionVersionStatus.UPLOADING,
      files: files.map((file, index) => ({
        id: file.id,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
        contentType: file.contentType,
        upload: uploads[index],
      })),
    };
  }

  async completeUpload(
    userId: string,
    assignmentId: string,
    versionNumber: number,
  ) {
    const version = await this.prisma.assignmentSubmissionVersion.findFirst({
      where: {
        version: versionNumber,
        submission: { assignmentId, studentId: userId },
      },
      select: {
        id: true,
        version: true,
        status: true,
        submittedAt: true,
        submission: { select: { id: true } },
        files: {
          select: {
            id: true,
            storageKey: true,
            originalName: true,
            contentType: true,
            sizeBytes: true,
            status: true,
          },
        },
      },
    });
    if (!version) {
      throw new NotFoundException('Dosya teslimi bulunamadı.');
    }
    if (version.status === SubmissionVersionStatus.READY) {
      return this.fileReceipt(version);
    }
    if (
      version.status !== SubmissionVersionStatus.UPLOADING ||
      version.files.length === 0
    ) {
      throw new ConflictException('Dosya teslimi bu aşamada tamamlanamıyor.');
    }

    const limits = getSubmissionFileLimits();
    const metadata = await Promise.all(
      version.files.map((file) =>
        this.storage.getObjectMetadata(file.storageKey),
      ),
    );
    if (metadata.some((item) => item === null)) {
      throw new ConflictException('Dosya yüklemesi henüz tamamlanmadı.');
    }
    const invalidMetadata = version.files.some((file, index) => {
      const stored = metadata[index];
      return (
        !stored ||
        stored.sizeBytes !== file.sizeBytes ||
        stored.sizeBytes > limits.maxFileSizeBytes ||
        stored.contentType !== file.contentType
      );
    });
    if (invalidMetadata) {
      await this.rejectVersion(version.id);
      throw new BadRequestException(
        'Depolanan dosya üstverisi teslim bilgileriyle eşleşmiyor.',
      );
    }

    const scanning = await this.prisma.assignmentSubmissionVersion.updateMany({
      where: {
        id: version.id,
        status: SubmissionVersionStatus.UPLOADING,
      },
      data: { status: SubmissionVersionStatus.SCANNING },
    });
    if (scanning.count !== 1) {
      throw new ConflictException(
        'Dosya teslimi eş zamanlı olarak güncellendi.',
      );
    }

    const hashes: Array<{ id: string; sha256: string }> = [];
    try {
      for (const file of version.files) {
        const stream = await this.storage.getObjectStream(file.storageKey);
        const sha256 = await this.scanner.scan(
          stream,
          file.sizeBytes,
          limits.maxFileSizeBytes,
          file.contentType as SubmissionFileMimeType,
        );
        hashes.push({ id: file.id, sha256 });
      }
    } catch (error: unknown) {
      if (
        error instanceof BadRequestException ||
        error instanceof UnprocessableEntityException
      ) {
        await this.rejectVersion(version.id);
      } else {
        await this.prisma.assignmentSubmissionVersion.updateMany({
          where: {
            id: version.id,
            status: SubmissionVersionStatus.SCANNING,
          },
          data: { status: SubmissionVersionStatus.UPLOADING },
        });
      }
      throw error;
    }

    try {
      await this.prisma.$transaction(async (transaction) => {
        for (const item of hashes) {
          await transaction.assignmentSubmissionFile.update({
            where: { id: item.id },
            data: {
              status: SubmissionFileStatus.AVAILABLE,
              sha256: item.sha256,
              scannedAt: new Date(),
            },
          });
        }
        await transaction.assignmentSubmissionVersion.update({
          where: {
            id: version.id,
            status: SubmissionVersionStatus.SCANNING,
          },
          data: { status: SubmissionVersionStatus.READY },
        });
        await transaction.auditLog.create({
          data: {
            actorId: userId,
            action: `academic.assignment.file_submission.ready:${assignmentId}`,
          },
        });
      });
    } catch (error: unknown) {
      await this.prisma.assignmentSubmissionVersion.updateMany({
        where: {
          id: version.id,
          status: SubmissionVersionStatus.SCANNING,
        },
        data: { status: SubmissionVersionStatus.UPLOADING },
      });
      throw error;
    }

    return this.fileReceipt(version);
  }

  async listStudentVersions(
    userId: string,
    assignmentId: string,
    query: SubmissionQueryDto,
  ) {
    await this.assertStudentAssignmentVisible(userId, assignmentId);
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: {
        assignmentId_studentId: { assignmentId, studentId: userId },
      },
      select: { id: true },
    });
    if (!submission) {
      return { items: [], nextCursor: null };
    }
    return this.listVersions(submission.id, query);
  }

  async listAdminVersions(
    assignmentId: string,
    studentId: string,
    query: SubmissionQueryDto,
  ) {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: {
        assignmentId_studentId: { assignmentId, studentId },
      },
      select: { id: true },
    });
    if (!submission) {
      throw new NotFoundException('Ödev teslimi bulunamadı.');
    }
    return this.listVersions(submission.id, query);
  }

  async createStudentDownloadUrl(
    userId: string,
    assignmentId: string,
    versionNumber: number,
    fileId: string,
  ) {
    await this.assertStudentAssignmentVisible(userId, assignmentId);
    return this.createAuthorizedDownloadUrl(
      userId,
      userId,
      assignmentId,
      versionNumber,
      fileId,
    );
  }

  async createAdminDownloadUrl(
    adminId: string,
    assignmentId: string,
    studentId: string,
    versionNumber: number,
    fileId: string,
  ) {
    return this.createAuthorizedDownloadUrl(
      adminId,
      studentId,
      assignmentId,
      versionNumber,
      fileId,
    );
  }

  private async createAuthorizedDownloadUrl(
    actorId: string,
    studentId: string,
    assignmentId: string,
    versionNumber: number,
    fileId: string,
  ) {
    const file = await this.prisma.assignmentSubmissionFile.findFirst({
      where: {
        id: fileId,
        status: SubmissionFileStatus.AVAILABLE,
        version: {
          version: versionNumber,
          status: SubmissionVersionStatus.READY,
          submission: { assignmentId, studentId },
        },
      },
      select: { storageKey: true, originalName: true },
    });
    if (!file) {
      throw new NotFoundException('Dosya bulunamadı.');
    }

    const download = await this.storage.createDownloadUrl(
      file.storageKey,
      file.originalName,
    );
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: `academic.assignment.file.downloaded:${assignmentId}`,
      },
    });
    return download;
  }

  private async listVersions(submissionId: string, query: SubmissionQueryDto) {
    const limit = pageSize(query.limit);
    const where = { submissionId };
    if (query.cursor) {
      const cursor = await this.prisma.assignmentSubmissionVersion.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      });
      if (!cursor) {
        throw new BadRequestException(
          'Sayfalama imleci bu teslimin sürüm geçmişi için geçersiz.',
        );
      }
    }
    const rows = await this.prisma.assignmentSubmissionVersion.findMany({
      where,
      orderBy: { version: 'desc' },
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: {
        id: true,
        version: true,
        description: true,
        status: true,
        submittedAt: true,
        files: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            originalName: true,
            contentType: true,
            sizeBytes: true,
            status: true,
          },
        },
      },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return {
      items,
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }

  private async assertStudentAssignmentVisible(
    userId: string,
    assignmentId: string,
  ): Promise<void> {
    const assignment = await this.prisma.assignment.findFirst({
      where: {
        id: assignmentId,
        ...studentAssignmentVisibilityWhere(userId, new Date()),
      },
      select: { id: true },
    });
    if (!assignment) {
      throw new NotFoundException('Ödev bulunamadı.');
    }
  }

  private async rejectVersion(versionId: string): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.assignmentSubmissionFile.updateMany({
        where: { versionId },
        data: { status: SubmissionFileStatus.REJECTED },
      });
      await transaction.assignmentSubmissionVersion.updateMany({
        where: {
          id: versionId,
          status: {
            in: [
              SubmissionVersionStatus.UPLOADING,
              SubmissionVersionStatus.SCANNING,
            ],
          },
        },
        data: { status: SubmissionVersionStatus.REJECTED },
      });
    });
  }

  private fileReceipt(version: {
    id: string;
    version: number;
    submittedAt: Date;
  }) {
    return {
      receiptId: version.id,
      version: version.version,
      submittedAt: version.submittedAt,
      status: SubmissionVersionStatus.READY,
    };
  }
}

function studentAssignmentVisibilityWhere(
  userId: string,
  now: Date,
): Prisma.AssignmentWhereInput {
  return {
    status: AssignmentStatus.PUBLISHED,
    publishedAt: { lte: now },
    course: {
      active: true,
      enrollments: {
        some: { userId, status: CourseEnrollmentStatus.ACTIVE },
      },
    },
  };
}

function pageSize(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? 20, 1), 100);
}

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2034'
  );
}
