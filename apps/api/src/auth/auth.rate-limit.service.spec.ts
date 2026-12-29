import { HttpException } from '@nestjs/common';
import type { RedisService } from '../redis.service';
import { AuthRateLimitService } from './auth.rate-limit.service';

describe('AuthRateLimitService', () => {
  it('fails closed when Redis cannot apply both login limits', async () => {
    const service = new AuthRateLimitService({
      allowLogin: jest.fn().mockRejectedValue(new Error('offline')),
    } as unknown as RedisService);
    const previous = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await expect(
        service.consumeLogin('127.0.0.1', 'test@example.invalid'),
      ).rejects.toMatchObject({ status: 503 });
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  });
  it('applies a local development limit when Redis is unavailable', async () => {
    const redis = {
      incrementFixedWindow: jest
        .fn()
        .mockRejectedValue(new Error('redis unavailable')),
    } as unknown as RedisService;
    const service = new AuthRateLimitService(redis);
    const previousEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';

    try {
      await service.consume('login', '127.0.0.1', 'email-hash', 1, 60);
      await expect(
        service.consume('login', '127.0.0.1', 'email-hash', 1, 60),
      ).rejects.toBeInstanceOf(HttpException);
    } finally {
      if (previousEnvironment === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousEnvironment;
      }
    }
  });

  it('fails closed in production when Redis cannot enforce a limit', async () => {
    const redis = {
      incrementFixedWindow: jest
        .fn()
        .mockRejectedValue(new Error('redis unavailable')),
    } as unknown as RedisService;
    const service = new AuthRateLimitService(redis);
    const previousEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      await expect(
        service.consume('login', '127.0.0.1', undefined, 5, 60),
      ).rejects.toThrow('Kimlik doğrulama hız sınırı kullanılamıyor.');
    } finally {
      if (previousEnvironment === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousEnvironment;
      }
    }
  });
});
