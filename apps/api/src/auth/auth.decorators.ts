import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '@prisma/client';

export const PUBLIC_ROUTE = 'auth:public';
export const ACCESS_POLICY = 'auth:access-policy';
export const INCOMPLETE_MFA_ACCESS = 'auth:incomplete-mfa-access';

export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
export const Authenticated = () => SetMetadata(ACCESS_POLICY, 'authenticated');
export const AllowRoles = (...roles: UserRole[]) =>
  SetMetadata(ACCESS_POLICY, roles);
export const AllowIncompleteMfa = () =>
  SetMetadata(INCOMPLETE_MFA_ACCESS, true);
