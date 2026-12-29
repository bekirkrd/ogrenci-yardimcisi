import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';

const CHECK = 'admin:check';
export const BeforeConfirmation = () => SetMetadata(CHECK, true);
export const ADMIN_WINDOW = 300000;

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private db: PrismaService,
    private reflector: Reflector,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = req.authUser;
    const session = req.authSession;
    if (
      !user ||
      user.role !== 'ADMIN' ||
      !user.mfaEnabled ||
      !session?.mfaVerifiedAt
    )
      throw new ForbiddenException();
    const current = await this.db.authSession.findFirst({
      where: {
        id: session.id,
        userId: user.id,
        tokenHash: session.tokenHash,
        revokedAt: null,
        user: { role: 'ADMIN', status: 'ACTIVE', mfaEnabled: true },
      },
      select: { adminVerifiedAt: true },
    });
    if (!current) throw new ForbiddenException();
    if (
      !this.reflector.get<boolean>(CHECK, ctx.getHandler()) &&
      (!current.adminVerifiedAt ||
        Date.now() - current.adminVerifiedAt.getTime() >= ADMIN_WINDOW)
    )
      throw new ForbiddenException('Yönetici doğrulaması gerekli.');
    return true;
  }
}
