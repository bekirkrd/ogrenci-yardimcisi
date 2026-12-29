import type { AuthSession, UserRole, UserStatus } from '@prisma/client';
import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  mfaEnabled: boolean;
}

export type AuthenticatedSession = Pick<
  AuthSession,
  | 'id'
  | 'tokenHash'
  | 'csrfTokenHash'
  | 'expiresAt'
  | 'absoluteExpiresAt'
  | 'mfaVerifiedAt'
>;

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
  authSession?: AuthenticatedSession;
}
