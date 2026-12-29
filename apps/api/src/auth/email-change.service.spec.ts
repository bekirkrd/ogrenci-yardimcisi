import { BadRequestException } from '@nestjs/common';
import { AuthTokenPurpose } from '@prisma/client';
import argon2 from 'argon2';
import type { PrismaService } from '../prisma.service';
import { decryptSensitiveValue, hashSecret } from './auth.crypto';
import { AuthService } from './auth.service';

describe('AuthService email change', () => {
  const encryptionKey =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('stores a hash and queues an encrypted confirmation for the pending address', async () => {
    const previousKey = process.env.AUTH_ENCRYPTION_KEY;
    process.env.AUTH_ENCRYPTION_KEY = encryptionKey;
    const passwordHash = await argon2.hash('student current passphrase', {
      type: 2,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });
    let tokenHash = '';
    let encryptedPayload = '';
    const transaction = {
      user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      authToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn((args: { data: { tokenHash: string } }) => {
          tokenHash = args.data.tokenHash;
          return Promise.resolve({});
        }),
      },
      emailOutbox: {
        create: jest.fn((args: { data: { payloadEncrypted: string } }) => {
          encryptedPayload = args.data.payloadEncrypted;
          return Promise.resolve({});
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const transact = jest.fn(
      (callback: (tx: typeof transaction) => Promise<void>) =>
        callback(transaction),
    );
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'owner-id',
          email: 'old@example.test',
          status: 'ACTIVE',
          passwordHash,
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      $transaction: transact,
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    try {
      await expect(
        service.requestEmailChange('owner-id', {
          email: 'new@example.test',
          password: 'incorrect current password',
        }),
      ).rejects.toThrow('E-posta veya parola hatalı.');
      expect(transact).not.toHaveBeenCalled();

      await service.requestEmailChange('owner-id', {
        email: ' New@Example.test ',
        password: 'student current passphrase',
      });

      expect(transaction.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'owner-id',
            email: 'old@example.test',
            status: 'ACTIVE',
          },
          data: { pendingEmail: 'new@example.test' },
        }),
      );
      expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
      const decoded: unknown = JSON.parse(
        decryptSensitiveValue(encryptedPayload),
      );
      if (
        !decoded ||
        typeof decoded !== 'object' ||
        !('to' in decoded) ||
        typeof decoded.to !== 'string' ||
        !('text' in decoded) ||
        typeof decoded.text !== 'string'
      ) {
        throw new Error('Expected a valid encrypted confirmation message');
      }
      const email = { to: decoded.to, text: decoded.text };
      expect(email.to).toBe('new@example.test');
      expect(email.text).toContain('/confirm-email-change#token=');
      const rawToken = email.text.match(/#token=([A-Za-z0-9_-]+)/)?.[1];
      expect(rawToken).toBeDefined();
      expect(tokenHash).toBe(hashSecret(rawToken!));
    } finally {
      if (previousKey === undefined) {
        delete process.env.AUTH_ENCRYPTION_KEY;
      } else {
        process.env.AUTH_ENCRYPTION_KEY = previousKey;
      }
    }
  });

  it('consumes a valid token once and only updates its matching pending address', async () => {
    const token = 'a'.repeat(43);
    const now = new Date();
    let lookupHash = '';
    let updatedUser:
      | {
          where: { id: string; pendingEmail: string; status: string };
          data: {
            email: string;
            pendingEmail: null;
            emailVerifiedAt: Date;
          };
        }
      | undefined;
    const updateUser = jest.fn((args: NonNullable<typeof updatedUser>) => {
      updatedUser = args;
      return Promise.resolve({ count: 1 });
    });
    const transaction = {
      authToken: {
        findUnique: jest.fn((args: { where: { tokenHash: string } }) => {
          lookupHash = args.where.tokenHash;
          return Promise.resolve({
            id: 'token-id',
            userId: 'owner-id',
            purpose: AuthTokenPurpose.EMAIL_CHANGE,
            expiresAt: new Date(now.getTime() + 60_000),
            consumedAt: null,
            user: { pendingEmail: 'new@example.test', status: 'ACTIVE' },
          });
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      authSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: { updateMany: updateUser },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<boolean>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    await service.confirmEmailChange({ token });

    expect(lookupHash).toBe(hashSecret(token));
    expect(updatedUser?.where).toEqual({
      id: 'owner-id',
      pendingEmail: 'new@example.test',
      status: 'ACTIVE',
    });
    expect(updatedUser?.data.email).toBe('new@example.test');
    expect(updatedUser?.data.pendingEmail).toBeNull();
    expect(transaction.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'owner-id', revokedAt: null },
      }),
    );
  });

  it('rejects a consumed confirmation token', async () => {
    const transaction = {
      authToken: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'token-id',
          userId: 'owner-id',
          purpose: AuthTokenPurpose.EMAIL_CHANGE,
          expiresAt: new Date(Date.now() + 60_000),
          consumedAt: new Date(),
          user: { pendingEmail: 'new@example.test', status: 'ACTIVE' },
        }),
        updateMany: jest.fn(),
      },
      user: { updateMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<boolean>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    await expect(
      service.confirmEmailChange({ token: 'b'.repeat(43) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction.authToken.updateMany).not.toHaveBeenCalled();
    expect(transaction.user.updateMany).not.toHaveBeenCalled();
  });
});
