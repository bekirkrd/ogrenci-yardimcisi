import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../redis.service';

interface LocalCounter {
  count: number;
  expiresAt: number;
}

@Injectable()
export class AuthRateLimitService {
  private readonly localCounters = new Map<string, LocalCounter>();

  constructor(private readonly redis: RedisService) {}

  private key(scope: string, ip: string, account?: string) {
    const identity = `${ip}\u0000${account ?? ''}`;
    const digest = createHash('sha256').update(identity).digest('hex');
    return `auth:limit:${scope}:${digest}`;
  }

  async consumeLogin(ip: string, email: string): Promise<void> {
    const ipKey = this.key('login-ip', ip);
    const accountKey = this.key('login-account', 'account', email);
    let allowed: boolean;
    try {
      allowed = await this.redis.allowLogin(ipKey, accountKey);
    } catch {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException(
          'Kimlik doğrulama hız sınırı kullanılamıyor.',
        );
      }
      allowed =
        this.consumeLocal(ipKey, 60) <= 30 &&
        this.consumeLocal(accountKey, 60) <= 8;
    }
    if (!allowed) {
      throw new HttpException(
        'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async consume(
    scope: string,
    ipAddress: string,
    accountIdentifier: string | undefined,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    const key = this.key(scope, ipAddress, accountIdentifier);

    let count: number;
    try {
      count = await this.redis.incrementFixedWindow(key, windowSeconds);
    } catch {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException(
          'Kimlik doğrulama hız sınırı kullanılamıyor.',
        );
      }

      count = this.consumeLocal(key, windowSeconds);
    }

    if (count > limit) {
      throw new HttpException(
        'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private consumeLocal(key: string, windowSeconds: number): number {
    const now = Date.now();

    for (const [counterKey, counter] of this.localCounters) {
      if (counter.expiresAt <= now) {
        this.localCounters.delete(counterKey);
      }
    }

    const existing = this.localCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.localCounters.set(key, {
        count: 1,
        expiresAt: now + windowSeconds * 1000,
      });
      return 1;
    }

    existing.count += 1;
    return existing.count;
  }
}
