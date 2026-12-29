import { NotFoundException } from '@nestjs/common';
import { AuthTokenPurpose, UserRole, UserStatus } from '@prisma/client';
import argon2 from 'argon2';
import type { PrismaService } from '../prisma.service';
import { decryptSensitiveValue, hashSecret } from './auth.crypto';
import { AuthService } from './auth.service';
import * as verifier from './password-verify';
import type { AuthenticatedSession, AuthenticatedUser } from './auth.types';
import type { EmailPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto';

describe('AuthService', () => {
  it('warms the account lookup without creating a session', async () => {
    const findUnique = jest
      .fn<Promise<null>, [{ where: { email: string } }]>()
      .mockResolvedValue(null);
    const service = new AuthService({
      user: { findUnique },
    } as unknown as PrismaService);
    await service.warmLoginLookup();
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique.mock.calls[0][0].where.email).toMatch(
      /@warmup\.invalid$/,
    );
  });

  it('checks the configured password verifier before accepting logins', async () => {
    const service = new AuthService({} as PrismaService);
    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('fails startup if the password verifier rejects its own probe', async () => {
    const check = jest
      .spyOn(verifier, 'verifyPassword')
      .mockResolvedValue(false);
    try {
      await expect(
        new AuthService({} as PrismaService).onModuleInit(),
      ).rejects.toThrow('Password verifier self-test failed');
    } finally {
      check.mockRestore();
    }
  });

  it('registers a student with an Argon2id hash and encrypted verification mail', async () => {
    const previousKey = process.env.AUTH_ENCRYPTION_KEY;
    process.env.AUTH_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    let createdUserData:
      | {
          email: string;
          role: string;
          status: string;
          passwordHash: string;
        }
      | undefined;
    let encryptedEmailPayload: string | undefined;
    let tokenHash: string | undefined;
    const transaction = {
      user: {
        create: jest.fn(
          (args: {
            data: {
              email: string;
              role: string;
              status: string;
              passwordHash: string;
            };
          }) => {
            createdUserData = args.data;
            return Promise.resolve({
              id: 'student-id',
              email: 'student@example.test',
            });
          },
        ),
      },
      authToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn((args: { data: { tokenHash: string } }) => {
          tokenHash = args.data.tokenHash;
          return Promise.resolve({});
        }),
      },
      emailOutbox: {
        create: jest.fn((args: { data: { payloadEncrypted: string } }) => {
          encryptedEmailPayload = args.data.payloadEncrypted;
          return Promise.resolve({});
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<void>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    try {
      await service.register({
        email: ' Student@Example.test ',
        password: 'a secure passphrase',
      } satisfies EmailPasswordDto);

      expect(createdUserData).toMatchObject({
        email: 'student@example.test',
        role: 'STUDENT',
        status: 'PENDING_EMAIL',
      });
      expect(createdUserData?.passwordHash).toMatch(/^\$argon2id\$/);
      if (!encryptedEmailPayload || !tokenHash) {
        throw new Error(
          'Expected registration to create encrypted mail and a token',
        );
      }
      const decodedEmail = decryptSensitiveValue(encryptedEmailPayload);
      expect(decodedEmail).toContain('student@example.test');
      expect(decodedEmail).toContain('#token=');
      expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      if (previousKey === undefined) {
        delete process.env.AUTH_ENCRYPTION_KEY;
      } else {
        process.env.AUTH_ENCRYPTION_KEY = previousKey;
      }
    }
  });

  it('creates a cookie session for a verified password without returning the password hash', async () => {
    const passwordHash = await argon2.hash('student passphrase', {
      type: 2,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });
    const user = {
      id: 'student-id',
      email: 'student@example.test',
      role: 'STUDENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
      passwordHash,
      mfaSecretEncrypted: null,
      mfaLastCounter: null,
    };
    let createdSessionData:
      { tokenHash: string; csrfTokenHash: string } | undefined;
    const createSession = jest.fn(
      (data: { tokenHash: string; csrfTokenHash: string }) => {
        createdSessionData = data;
        return Promise.resolve(1);
      },
    );
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
      recordLogin: createSession,
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest
        .fn()
        .mockImplementation((operations: Promise<unknown>[]) =>
          Promise.all(operations),
        ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);
    const input: LoginDto = {
      email: user.email,
      password: 'student passphrase',
    };

    const result = await service.login(input, 'new-csrf-token');
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.mfaSetupRequired).toBe(false);
    if (!createdSessionData) {
      throw new Error('Expected login to create a database session');
    }
    expect(createdSessionData.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createdSessionData.tokenHash).not.toBe(
      result.credentials.sessionToken,
    );
    expect(createdSessionData.csrfTokenHash).toBe(hashSecret('new-csrf-token'));
  });

  it('rotates both session and CSRF digests and rejects replayed refreshes', async () => {
    type RotationArgs = {
      where: {
        id: string;
        userId: string;
        tokenHash: string;
        csrfTokenHash: string;
        revokedAt: null;
        expiresAt: { gt: Date };
        absoluteExpiresAt: { gt: Date };
      };
      data: {
        tokenHash: string;
        csrfTokenHash: string;
        expiresAt: Date;
        lastUsedAt: Date;
      };
    };
    const session: AuthenticatedSession = {
      id: 'session-id',
      tokenHash: hashSecret('old-session-token'),
      csrfTokenHash: hashSecret('old-csrf-token'),
      expiresAt: new Date(Date.now() + 60_000),
      absoluteExpiresAt: new Date(Date.now() + 120_000),
      mfaVerifiedAt: null,
    };
    const rotationArgs: RotationArgs[] = [];
    let allowRotation = true;
    const updateMany = jest.fn((args: RotationArgs) => {
      rotationArgs.push(args);
      const count = allowRotation ? 1 : 0;
      allowRotation = false;
      return Promise.resolve({ count });
    });
    const transaction = {
      authSession: { updateMany },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<{ count: number }>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    const credentials = await service.refreshSession(
      'user-id',
      session,
      'next-csrf-token',
    );

    expect(rotationArgs[0]?.where).toMatchObject({
      id: session.id,
      userId: 'user-id',
      tokenHash: session.tokenHash,
      csrfTokenHash: session.csrfTokenHash,
      revokedAt: null,
    });
    expect(rotationArgs[0]?.data.tokenHash).toBe(
      hashSecret(credentials.sessionToken),
    );
    expect(rotationArgs[0]?.data.csrfTokenHash).toBe(
      hashSecret('next-csrf-token'),
    );
    await expect(
      service.refreshSession('user-id', session, 'replayed-csrf-token'),
    ).rejects.toThrow('Oturum yenilenemedi.');
  });

  it('blocks MFA setup for student accounts', async () => {
    const service = new AuthService({} as PrismaService);
    const student: AuthenticatedUser = {
      id: 'student-id',
      email: 'student@example.test',
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
    };

    await expect(service.setupMfa(student)).rejects.toThrow(
      'MFA yalnızca temsilci ve yönetici hesapları içindir.',
    );
  });

  it('scopes session revocation to the authenticated owner', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      authSession: { updateMany },
    } as unknown as PrismaService;
    const service = new AuthService(prisma);

    await expect(
      service.revokeSession('owner-id', 'another-users-session'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'another-users-session',
          userId: 'owner-id',
          revokedAt: null,
        },
      }),
    );
  });

  it('consumes reset tokens once and rejects a replay', async () => {
    let consumed = false;
    const authToken = {
      findUnique: jest.fn().mockImplementation(() => ({
        id: 'token-id',
        userId: 'user-id',
        purpose: AuthTokenPurpose.PASSWORD_RESET,
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        user: { status: UserStatus.PENDING_EMAIL },
      })),
      updateMany: jest.fn().mockImplementation(() => {
        if (consumed) {
          return { count: 0 };
        }
        consumed = true;
        return { count: 1 };
      }),
    };
    const userUpdate = jest.fn().mockResolvedValue({});
    const authSessionUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const auditCreate = jest.fn().mockResolvedValue({});
    const transaction = {
      authToken,
      user: { update: userUpdate },
      authSession: { updateMany: authSessionUpdate },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<boolean>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(prisma);
    const request: ResetPasswordDto = {
      token: 't'.repeat(32),
      password: 'a secure passphrase',
    };

    await service.resetPassword(request);
    await expect(service.resetPassword(request)).rejects.toThrow(
      'Parola yenileme bağlantısı geçersiz veya süresi dolmuş.',
    );

    expect(authToken.updateMany).toHaveBeenCalledTimes(2);
    expect(userUpdate).toHaveBeenCalledTimes(1);
    expect(authSessionUpdate).toHaveBeenCalledTimes(1);
  });
});
