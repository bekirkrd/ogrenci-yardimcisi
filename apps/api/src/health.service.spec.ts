import { HealthService } from './health.service';
import type { PrismaService } from './prisma.service';
import type { RedisService } from './redis.service';

describe('readiness before traffic', () => {
  it.each([
    [true, true, 'ok'],
    [false, true, 'error'],
    [true, false, 'error'],
  ] as const)('database %s and redis %s', async (database, cache, status) => {
    const query = jest.fn(() =>
      database ? Promise.resolve([]) : Promise.reject(Error('internal detail')),
    );
    const ping = jest.fn(() => Promise.resolve(cache));
    const service = new HealthService(
      { $queryRaw: query } as unknown as PrismaService,
      { isReady: ping } as unknown as RedisService,
    );
    expect(await service.ready()).toEqual({
      status,
      checks: {
        database: database ? 'ok' : 'error',
        redis: cache ? 'ok' : 'error',
      },
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(ping).toHaveBeenCalledTimes(1);
    expect(service.live()).toEqual({ status: 'ok' });
  });
});
