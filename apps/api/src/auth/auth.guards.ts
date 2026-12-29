import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import {
  ACCESS_POLICY,
  INCOMPLETE_MFA_ACCESS,
  PUBLIC_ROUTE,
} from './auth.decorators';
import { hashSecret, safeStringEqual } from './auth.crypto';
import type { AuthenticatedRequest } from './auth.types';
import {
  allowedWebOrigins,
  csrfCookieName,
  sessionCookieName,
} from './auth.cookies';

export function readCookie(
  request: Pick<AuthenticatedRequest, 'headers'>,
  name: string,
): string | null {
  const cookieHeader = request.headers.cookie;

  if (!cookieHeader) {
    return null;
  }

  for (const cookie of cookieHeader.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) {
      continue;
    }

    return cookie.slice(separator + 1).trim() || null;
  }

  return null;
}

@Injectable()
export class AuthSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const incompleteMfaAccess = this.reflector.getAllAndOverride<boolean>(
      INCOMPLETE_MFA_ACCESS,
      [context.getHandler(), context.getClass()],
    );
    await this.authorize(request, incompleteMfaAccess);
    return true;
  }

  async authorize(
    request: Pick<AuthenticatedRequest, 'headers' | 'authSession' | 'authUser'>,
    incompleteMfaAccess = false,
  ) {
    const rawToken = readCookie(request, sessionCookieName());

    if (!rawToken || rawToken.length > 128) {
      throw new UnauthorizedException('Oturum açmanız gerekiyor.');
    }

    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash: hashSecret(rawToken) },
      select: {
        id: true,
        tokenHash: true,
        csrfTokenHash: true,
        expiresAt: true,
        absoluteExpiresAt: true,
        mfaVerifiedAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
            emailVerifiedAt: true,
            mfaEnabled: true,
          },
        },
      },
    });

    const now = new Date();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.absoluteExpiresAt <= now ||
      session.user.status !== 'ACTIVE' ||
      !session.user.emailVerifiedAt
    ) {
      throw new UnauthorizedException('Oturum açmanız gerekiyor.');
    }

    request.authUser = session.user;
    request.authSession = {
      id: session.id,
      tokenHash: session.tokenHash,
      csrfTokenHash: session.csrfTokenHash,
      expiresAt: session.expiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
      mfaVerifiedAt: session.mfaVerifiedAt,
    };

    const isStaff =
      session.user.role === 'ADMIN' || session.user.role === 'REPRESENTATIVE';
    const mfaIsIncomplete =
      isStaff && (!session.user.mfaEnabled || !session.mfaVerifiedAt);

    if (mfaIsIncomplete && !incompleteMfaAccess) {
      throw new ForbiddenException('MFA kurulumu veya doğrulaması gerekiyor.');
    }

    if (mfaIsIncomplete && session.user.mfaEnabled) {
      throw new ForbiddenException('MFA doğrulaması gerekiyor.');
    }

    return session.user;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const method = request.method.toUpperCase();

    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      return true;
    }

    const origin = request.headers.origin;
    if (typeof origin !== 'string' || !allowedWebOrigins().includes(origin)) {
      throw new ForbiddenException('İstek kaynağı doğrulanamadı.');
    }

    const csrfCookie = readCookie(request, csrfCookieName());
    const csrfHeader = request.headers['x-csrf-token'];

    if (
      !csrfCookie ||
      typeof csrfHeader !== 'string' ||
      !safeStringEqual(csrfCookie, csrfHeader)
    ) {
      throw new ForbiddenException('CSRF doğrulaması başarısız oldu.');
    }

    if (
      request.authSession &&
      !safeStringEqual(
        hashSecret(csrfHeader),
        request.authSession.csrfTokenHash,
      )
    ) {
      throw new ForbiddenException('CSRF doğrulaması başarısız oldu.');
    }

    return true;
  }
}

@Injectable()
export class AccessPolicyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.authUser) {
      throw new UnauthorizedException('Oturum açmanız gerekiyor.');
    }

    const policy = this.reflector.getAllAndOverride<
      'authenticated' | UserRole[]
    >(ACCESS_POLICY, [context.getHandler(), context.getClass()]);

    if (!policy) {
      throw new ForbiddenException(
        'Bu uç için erişim politikası tanımlanmamış.',
      );
    }

    if (policy === 'authenticated') {
      return true;
    }

    if (!policy.includes(request.authUser.role)) {
      throw new ForbiddenException('Bu işlem için yetkiniz yok.');
    }

    return true;
  }
}
