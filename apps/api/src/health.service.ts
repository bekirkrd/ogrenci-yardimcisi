import { Injectable } from '@nestjs/common';
import type { HealthCheckResponse } from '@ogrenci-yardimcisi/shared';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  live(): HealthCheckResponse {
    return { status: 'ok' };
  }

  async ready(): Promise<HealthCheckResponse> {
    const [databaseReady, redisReady] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
      this.redis.isReady(),
    ]);

    return {
      status: databaseReady && redisReady ? 'ok' : 'error',
      checks: {
        database: databaseReady ? 'ok' : 'error',
        redis: redisReady ? 'ok' : 'error',
      },
    };
  }
}
