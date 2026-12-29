import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { EmailOutboxStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { decryptSensitiveValue, encryptSensitiveValue } from './auth.crypto';
import {
  AuthMailerService,
  EmailDeliveryError,
  type OutgoingEmail,
} from './auth.mailer.service';

const MAX_ATTEMPTS = 5;
const POLL_INTERVAL_MS = 5000;
const STALE_PROCESSING_MS = 60_000;

function isOutgoingEmail(value: unknown): value is OutgoingEmail {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const message = value as Record<string, unknown>;

  return (
    typeof message.to === 'string' &&
    typeof message.subject === 'string' &&
    typeof message.text === 'string' &&
    typeof message.html === 'string'
  );
}

@Injectable()
export class AuthOutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthOutboxWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: AuthMailerService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    this.timer = setInterval(() => {
      void this.processBatch().catch(() => {
        this.logger.error('Email outbox batch failed');
      });
    }, POLL_INTERVAL_MS);
    this.timer.unref();
    void this.processBatch().catch(() => {
      this.logger.error('Email outbox batch failed');
    });
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  async processBatch(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;
    try {
      await this.requeueStaleMessages();
      const messages = await this.prisma.emailOutbox.findMany({
        where: {
          status: EmailOutboxStatus.PENDING,
          availableAt: { lte: new Date() },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 5,
      });

      for (const message of messages) {
        await this.deliverOne(
          message.id,
          message.payloadEncrypted,
          message.attempts,
        );
      }
    } finally {
      this.running = false;
    }
  }

  private async requeueStaleMessages(): Promise<void> {
    const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
    await this.prisma.emailOutbox.updateMany({
      where: {
        status: EmailOutboxStatus.PROCESSING,
        processingStartedAt: { lt: staleBefore },
      },
      data: {
        status: EmailOutboxStatus.PENDING,
        processingStartedAt: null,
        availableAt: new Date(),
        lastErrorCode: 'DELIVERY_RETRY',
      },
    });
  }

  private async deliverOne(
    id: string,
    payloadEncrypted: string,
    previousAttempts: number,
  ): Promise<void> {
    const claimed = await this.prisma.emailOutbox.updateMany({
      where: { id, status: EmailOutboxStatus.PENDING },
      data: {
        status: EmailOutboxStatus.PROCESSING,
        processingStartedAt: new Date(),
      },
    });

    if (claimed.count !== 1) {
      return;
    }

    try {
      const decoded: unknown = JSON.parse(
        decryptSensitiveValue(payloadEncrypted),
      );
      if (!isOutgoingEmail(decoded)) {
        throw new EmailDeliveryError('INVALID_OUTBOX_MESSAGE');
      }

      await this.mailer.send(decoded);
      await this.prisma.emailOutbox.update({
        where: { id },
        data: {
          status: EmailOutboxStatus.DELIVERED,
          payloadEncrypted: '',
          processingStartedAt: null,
          deliveredAt: new Date(),
          lastErrorCode: null,
        },
      });
    } catch (error: unknown) {
      const code =
        error instanceof EmailDeliveryError
          ? error.code
          : 'OUTBOX_PROCESSING_FAILED';
      const attempts = previousAttempts + 1;
      const permanentlyFailed = attempts >= MAX_ATTEMPTS;
      const delaySeconds = Math.min(60 * 2 ** (attempts - 1), 3600);

      await this.prisma.emailOutbox.update({
        where: { id },
        data: {
          status: permanentlyFailed
            ? EmailOutboxStatus.FAILED
            : EmailOutboxStatus.PENDING,
          payloadEncrypted: permanentlyFailed ? '' : payloadEncrypted,
          attempts,
          availableAt: new Date(Date.now() + delaySeconds * 1000),
          processingStartedAt: null,
          lastErrorCode: code,
        },
      });
      this.logger.warn(`Email delivery attempt failed: ${code}`);
    }
  }
}

export function encryptOutboxMessage(message: OutgoingEmail): string {
  return encryptSensitiveValue(JSON.stringify(message));
}
