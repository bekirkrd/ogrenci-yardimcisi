import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';

export function poolUrl(raw: string) {
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error('Invalid database protocol');
  for (const [key, fallback, max] of [
    ['connection_limit', 8, 32],
    ['pool_timeout', 5, 30],
    ['connect_timeout', 5, 30],
  ] as const) {
    const value = url.searchParams.get(key) ?? String(fallback);
    if (!/^[1-9]\d*$/.test(value) || Number(value) > max)
      throw new Error('Invalid database pool setting: ' + key);
    url.searchParams.set(key, value);
  }
  return url.href;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  // A single PostgreSQL statement commits both writes or neither. Recheck the
  // authenticated account under a row lock after the expensive password check.
  async recordLogin(data: {
    userId: string;
    updatedAt: Date;
    tokenHash: string;
    csrfTokenHash: string;
    expiresAt: Date;
    absoluteExpiresAt: Date;
    mfaVerifiedAt: Date | null;
  }): Promise<number> {
    return this.$executeRaw`
      WITH eligible AS (
        SELECT id FROM "User"
        WHERE id = ${data.userId} AND status = 'ACTIVE'
          AND "emailVerifiedAt" IS NOT NULL
          AND "updatedAt" = ${data.updatedAt}
        FOR UPDATE
      ), created AS (
        INSERT INTO "AuthSession"
          (id, "userId", "tokenHash", "csrfTokenHash", "expiresAt", "absoluteExpiresAt", "mfaVerifiedAt")
        SELECT ${randomUUID()}, id, ${data.tokenHash}, ${data.csrfTokenHash},
          ${data.expiresAt}, ${data.absoluteExpiresAt}, ${data.mfaVerifiedAt}::timestamp
        FROM eligible RETURNING "userId"
      )
      INSERT INTO "AuditLog" (id, "actorId", action)
      SELECT ${randomUUID()}, "userId", 'LOGIN_SUCCEEDED' FROM created`;
  }

  constructor() {
    const raw = process.env.DATABASE_URL;
    super(raw ? { datasourceUrl: poolUrl(raw) } : {});
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
