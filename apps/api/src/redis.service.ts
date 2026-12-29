import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis | null;

  constructor() {
    const url =
      process.env.REDIS_URL ??
      (process.env.NODE_ENV === 'production'
        ? undefined
        : 'redis://127.0.0.1:6379');

    this.client = url
      ? new Redis(url, {
          lazyConnect: true,
          connectTimeout: 1000,
          maxRetriesPerRequest: 1,
          retryStrategy: (attempt) => Math.min(attempt * 250, 3000),
        })
      : null;

    this.client?.on('error', () => {
      this.logger.warn('Redis is unavailable');
    });
  }

  async isReady(): Promise<boolean> {
    if (!this.client) {
      return false;
    }

    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async incrementFixedWindow(
    key: string,
    windowSeconds: number,
  ): Promise<number> {
    if (!this.client) {
      throw new Error('Redis is not configured');
    }

    const result = await this.client.eval(
      "local count = redis.call('INCR', KEYS[1]); if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; return count",
      1,
      key,
      String(windowSeconds),
    );

    return Number(result);
  }

  async allowLogin(ipKey: string, accountKey: string): Promise<boolean> {
    if (!this.client) throw new Error('Redis is not configured');
    // An IP already over budget must not consume a targeted account's quota.
    const result = await this.client.eval(
      "local function hit(k) local n=redis.call('INCR',k); if n==1 then redis.call('EXPIRE',k,60) end; return n end; if hit(KEYS[1])>30 then return 0 end; if hit(KEYS[2])>8 then return 0 end; return 1",
      2,
      ipKey,
      accountKey,
    );
    return result === 1;
  }

  onModuleDestroy(): void {
    this.client?.disconnect();
  }
}
