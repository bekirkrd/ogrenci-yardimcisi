import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { UserRole, UserStatus } from '@prisma/client';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PrismaService } from '../prisma.service';
import { AccessPolicyGuard, AuthSessionGuard, CsrfGuard } from './auth.guards';
import { sessionCookieName } from './auth.cookies';

function createContext(request: object): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('authentication guards', () => {
  it('rejects revoked sessions', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const prisma = {
      authSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'session-id',
          tokenHash: 'token-hash',
          csrfTokenHash: 'csrf-hash',
          expiresAt: new Date(Date.now() + 60_000),
          absoluteExpiresAt: new Date(Date.now() + 120_000),
          mfaVerifiedAt: null,
          revokedAt: new Date(),
          user: {
            id: 'user-id',
            email: 'student@example.test',
            role: UserRole.STUDENT,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            mfaEnabled: false,
          },
        }),
      },
    } as unknown as PrismaService;
    const guard = new AuthSessionGuard(reflector, prisma);
    const request = {
      headers: { cookie: `${sessionCookieName()}=session-token` },
    };

    await expect(guard.canActivate(createContext(request))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects expired sessions before reaching protected handlers', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const prisma = {
      authSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'session-id',
          tokenHash: 'token-hash',
          csrfTokenHash: 'csrf-hash',
          expiresAt: new Date(Date.now() - 1000),
          absoluteExpiresAt: new Date(Date.now() + 60_000),
          mfaVerifiedAt: null,
          revokedAt: null,
          user: {
            id: 'user-id',
            email: 'student@example.test',
            role: UserRole.STUDENT,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            mfaEnabled: false,
          },
        }),
      },
    } as unknown as PrismaService;
    const guard = new AuthSessionGuard(reflector, prisma);
    const request = {
      headers: { cookie: `${sessionCookieName()}=session-token` },
    };

    await expect(guard.canActivate(createContext(request))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('requires an exact origin and matching CSRF cookie/header', () => {
    const previousOrigins = process.env.APP_WEB_ORIGINS;
    process.env.APP_WEB_ORIGINS = 'https://app.example.test';
    const guard = new CsrfGuard();

    try {
      expect(() =>
        guard.canActivate(
          createContext({
            method: 'POST',
            headers: {
              origin: 'https://attacker.example.test',
              cookie: 'oy-csrf=token',
              'x-csrf-token': 'token',
            },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        guard.canActivate(
          createContext({
            method: 'POST',
            headers: {
              origin: 'https://app.example.test',
              cookie: 'oy-csrf=cookie-token',
              'x-csrf-token': 'different-token',
            },
          }),
        ),
      ).toThrow(ForbiddenException);
    } finally {
      if (previousOrigins === undefined) {
        delete process.env.APP_WEB_ORIGINS;
      } else {
        process.env.APP_WEB_ORIGINS = previousOrigins;
      }
    }
  });

  it('denies protected handlers without an explicit policy and blocks role bypass', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(undefined)
        .mockReturnValueOnce(false)
        .mockReturnValueOnce([UserRole.STUDENT]),
    } as unknown as Reflector;
    const guard = new AccessPolicyGuard(reflector);
    const request = {
      authUser: {
        id: 'admin-id',
        email: 'admin@example.test',
        role: UserRole.ADMIN,
      },
    };

    expect(() => guard.canActivate(createContext(request))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(createContext(request))).toThrow(
      ForbiddenException,
    );
  });
});
