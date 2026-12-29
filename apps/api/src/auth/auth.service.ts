import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthTokenPurpose, Prisma, UserRole } from '@prisma/client';
import argon2 from 'argon2';
import { verifyPassword } from './password-verify';
import { normalizeEmail } from '../text-compat';
import { PrismaService } from '../prisma.service';
import {
  createOpaqueToken,
  decryptSensitiveValue,
  encryptSensitiveValue,
  generateTotpSecret,
  hashSecret,
  verifyTotp,
} from './auth.crypto';
import { primaryWebOrigin } from './auth.cookies';
import type {
  EmailChangeDto,
  EmailDto,
  EmailPasswordDto,
  LoginDto,
  MfaCodeDto,
  ResetPasswordDto,
  TokenDto,
} from './auth.dto';
import type { OutgoingEmail } from './auth.mailer.service';
import { encryptOutboxMessage } from './auth.outbox.worker';
import type { AuthenticatedSession, AuthenticatedUser } from './auth.types';

const ARGON2ID = 2 as const;
export const PASSWORD_HASH_OPTIONS = {
  type: ARGON2ID,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
  raw: false,
} as const;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_ABSOLUTE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  mfaEnabled: true,
} satisfies Prisma.UserSelect;

interface SessionCredentials {
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

interface LoginResult {
  user: AuthenticatedUser;
  mfaSetupRequired: boolean;
  credentials: SessionCredentials;
}

export interface SessionPage {
  items: Array<{
    id: string;
    createdAt: Date;
    lastUsedAt: Date;
    expiresAt: Date;
    current: boolean;
  }>;
  nextCursor: string | null;
}

export interface AuditPage {
  items: Array<{
    id: string;
    actorId: string | null;
    action: string;
    createdAt: Date;
  }>;
  nextCursor: string | null;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private dummyHash?: string;

  async onModuleInit() {
    const probe = createOpaqueToken();
    const hash = await argon2.hash(probe, PASSWORD_HASH_OPTIONS);
    // Exercise the native verifier before the first login, without user data.
    if (!(await verifyPassword(hash, probe))) {
      throw new Error('Password verifier self-test failed');
    }
    this.dummyHash = hash;
  }

  async register(input: EmailPasswordDto): Promise<void> {
    const email = normalizeEmail(input.email);
    const passwordHash = await argon2.hash(
      input.password,
      PASSWORD_HASH_OPTIONS,
    );

    try {
      await this.prisma.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            email,
            passwordHash,
            role: UserRole.STUDENT,
            status: 'PENDING_EMAIL',
          },
          select: { id: true, email: true },
        });

        await this.enqueueAuthEmail(
          transaction,
          user.id,
          user.email,
          AuthTokenPurpose.EMAIL_VERIFICATION,
        );
        await transaction.auditLog.create({
          data: { actorId: user.id, action: 'REGISTRATION_REQUESTED' },
        });
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return;
      }

      throw error;
    }
  }

  async warmLoginLookup(): Promise<void> {
    // Prepare the same read path without issuing a session or using account data.
    await this.loginLookup(`${createOpaqueToken()}@warmup.invalid`);
  }

  private loginLookup(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: {
        ...SAFE_USER_SELECT,
        updatedAt: true,
        passwordHash: true,
        mfaSecretEncrypted: true,
        mfaLastCounter: true,
      },
    });
  }

  async login(input: LoginDto, csrfToken: string): Promise<LoginResult> {
    const user = await this.loginLookup(normalizeEmail(input.email));
    const passwordMatches = user?.passwordHash
      ? await verifyPassword(user.passwordHash, input.password)
      : await this.runDummyPasswordCheck(input.password);

    if (
      !user ||
      !passwordMatches ||
      user.status !== 'ACTIVE' ||
      !user.emailVerifiedAt
    ) {
      await this.writeAudit(user?.id ?? null, 'LOGIN_FAILED');
      throw new UnauthorizedException('E-posta veya parola hatalı.');
    }

    const isStaff =
      user.role === UserRole.ADMIN || user.role === UserRole.REPRESENTATIVE;
    let mfaVerifiedAt: Date | null = null;

    if (isStaff && user.mfaEnabled) {
      if (!input.mfaCode || !user.mfaSecretEncrypted) {
        await this.writeAudit(user.id, 'LOGIN_FAILED');
        throw new UnauthorizedException('E-posta veya parola hatalı.');
      }

      const secret = decryptSensitiveValue(user.mfaSecretEncrypted);
      const counter = verifyTotp(secret, input.mfaCode);
      if (
        counter === null ||
        (user.mfaLastCounter !== null && BigInt(counter) <= user.mfaLastCounter)
      ) {
        await this.writeAudit(user.id, 'LOGIN_FAILED');
        throw new UnauthorizedException('E-posta veya parola hatalı.');
      }

      const verifiedAt = new Date();
      const acceptedCode = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          updatedAt: user.updatedAt,
          mfaEnabled: true,
          OR: [
            { mfaLastCounter: null },
            { mfaLastCounter: { lt: BigInt(counter) } },
          ],
        },
        data: { mfaLastCounter: BigInt(counter), updatedAt: verifiedAt },
      });

      if (acceptedCode.count !== 1) {
        await this.writeAudit(user.id, 'LOGIN_FAILED');
        throw new UnauthorizedException('E-posta veya parola hatalı.');
      }

      mfaVerifiedAt = verifiedAt;
    }

    const credentials = this.createSessionCredentials(csrfToken);
    const now = new Date();
    const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS);
    const expiresAt = new Date(
      Math.min(now.getTime() + SESSION_TTL_MS, absoluteExpiresAt.getTime()),
    );

    const written = await this.prisma.recordLogin({
      userId: user.id,
      updatedAt: mfaVerifiedAt ?? user.updatedAt,
      tokenHash: hashSecret(credentials.sessionToken),
      csrfTokenHash: hashSecret(csrfToken),
      expiresAt,
      absoluteExpiresAt,
      mfaVerifiedAt,
    });
    if (written !== 1) {
      await this.writeAudit(user.id, 'LOGIN_FAILED');
      throw new UnauthorizedException('E-posta veya parola hatalı.');
    }

    return {
      user: this.toAuthenticatedUser(user),
      mfaSetupRequired: isStaff && !user.mfaEnabled,
      credentials: { ...credentials, expiresAt },
    };
  }

  async resendVerification(input: EmailDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(input.email) },
      select: { id: true, email: true, status: true, emailVerifiedAt: true },
    });

    if (!user || user.status !== 'PENDING_EMAIL' || user.emailVerifiedAt) {
      return;
    }

    await this.prisma.$transaction(async (transaction) => {
      await this.enqueueAuthEmail(
        transaction,
        user.id,
        user.email,
        AuthTokenPurpose.EMAIL_VERIFICATION,
      );
      await transaction.auditLog.create({
        data: { actorId: user.id, action: 'VERIFICATION_EMAIL_REQUESTED' },
      });
    });
  }

  async verifyEmail(input: TokenDto): Promise<void> {
    const now = new Date();
    const tokenHash = hashSecret(input.token);

    const verified = await this.prisma.$transaction(async (transaction) => {
      const token = await transaction.authToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          purpose: true,
          expiresAt: true,
          consumedAt: true,
          user: { select: { status: true, emailVerifiedAt: true } },
        },
      });

      if (
        !token ||
        token.purpose !== AuthTokenPurpose.EMAIL_VERIFICATION ||
        token.consumedAt ||
        token.expiresAt <= now ||
        token.user.status !== 'PENDING_EMAIL' ||
        token.user.emailVerifiedAt
      ) {
        return false;
      }

      const consumed = await transaction.authToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        return false;
      }

      await transaction.user.update({
        where: { id: token.userId },
        data: { emailVerifiedAt: now, status: 'ACTIVE' },
      });
      await transaction.auditLog.create({
        data: { actorId: token.userId, action: 'EMAIL_VERIFIED' },
      });

      return true;
    });

    if (!verified) {
      throw new BadRequestException(
        'Doğrulama bağlantısı geçersiz veya süresi dolmuş.',
      );
    }
  }

  async requestEmailChange(
    userId: string,
    input: EmailChangeDto,
  ): Promise<void> {
    const email = normalizeEmail(input.email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        passwordHash: true,
      },
    });

    if (!user) {
      throw new NotFoundException('Hesap bulunamadı.');
    }
    const passwordMatches = user.passwordHash
      ? await verifyPassword(user.passwordHash, input.password)
      : await this.runDummyPasswordCheck(input.password);
    if (user.status !== 'ACTIVE' || !passwordMatches) {
      throw new UnauthorizedException('E-posta veya parola hatalı.');
    }
    if (email === user.email) {
      throw new BadRequestException('Bu adres zaten hesabınızda kayıtlı.');
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        id: { not: userId },
        OR: [{ email }, { pendingEmail: email }],
      },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException('Bu e-posta adresi kullanılamıyor.');
    }

    try {
      await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.user.updateMany({
          where: { id: userId, email: user.email, status: 'ACTIVE' },
          data: { pendingEmail: email },
        });
        if (updated.count !== 1) {
          throw new NotFoundException('Hesap bulunamadı.');
        }

        await this.enqueueAuthEmail(
          transaction,
          userId,
          email,
          AuthTokenPurpose.EMAIL_CHANGE,
        );
        await transaction.auditLog.create({
          data: { actorId: userId, action: 'EMAIL_CHANGE_REQUESTED' },
        });
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('Bu e-posta adresi kullanılamıyor.');
      }
      throw error;
    }
  }

  async confirmEmailChange(input: TokenDto): Promise<void> {
    const now = new Date();
    try {
      const changed = await this.prisma.$transaction(async (transaction) => {
        const token = await transaction.authToken.findUnique({
          where: { tokenHash: hashSecret(input.token) },
          select: {
            id: true,
            userId: true,
            purpose: true,
            expiresAt: true,
            consumedAt: true,
            user: {
              select: { pendingEmail: true, status: true },
            },
          },
        });

        if (
          !token ||
          token.purpose !== AuthTokenPurpose.EMAIL_CHANGE ||
          token.consumedAt ||
          token.expiresAt <= now ||
          token.user.status !== 'ACTIVE' ||
          !token.user.pendingEmail
        ) {
          return false;
        }

        const consumed = await transaction.authToken.updateMany({
          where: {
            id: token.id,
            consumedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) {
          return false;
        }

        const updated = await transaction.user.updateMany({
          where: {
            id: token.userId,
            pendingEmail: token.user.pendingEmail,
            status: 'ACTIVE',
          },
          data: {
            email: token.user.pendingEmail,
            pendingEmail: null,
            emailVerifiedAt: now,
          },
        });
        if (updated.count !== 1) {
          return false;
        }

        await transaction.authSession.updateMany({
          where: { userId: token.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await transaction.authToken.updateMany({
          where: {
            userId: token.userId,
            purpose: AuthTokenPurpose.PASSWORD_RESET,
            consumedAt: null,
          },
          data: { consumedAt: now },
        });
        await transaction.auditLog.create({
          data: { actorId: token.userId, action: 'EMAIL_CHANGE_CONFIRMED' },
        });
        return true;
      });

      if (!changed) {
        throw new BadRequestException(
          'E-posta doğrulama bağlantısı geçersiz veya süresi dolmuş.',
        );
      }
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('Bu e-posta adresi kullanılamıyor.');
      }
      throw error;
    }
  }

  async requestPasswordReset(input: EmailDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(input.email) },
      select: { id: true, email: true, status: true },
    });

    if (!user || user.status === 'SUSPENDED') {
      return;
    }

    await this.prisma.$transaction(async (transaction) => {
      await this.enqueueAuthEmail(
        transaction,
        user.id,
        user.email,
        AuthTokenPurpose.PASSWORD_RESET,
      );
      await transaction.auditLog.create({
        data: { actorId: user.id, action: 'PASSWORD_RESET_REQUESTED' },
      });
    });
  }

  async resetPassword(input: ResetPasswordDto): Promise<void> {
    const passwordHash = await argon2.hash(
      input.password,
      PASSWORD_HASH_OPTIONS,
    );
    const now = new Date();

    const reset = await this.prisma.$transaction(async (transaction) => {
      const token = await transaction.authToken.findUnique({
        where: { tokenHash: hashSecret(input.token) },
        select: {
          id: true,
          userId: true,
          purpose: true,
          expiresAt: true,
          consumedAt: true,
          user: { select: { status: true } },
        },
      });

      if (
        !token ||
        token.purpose !== AuthTokenPurpose.PASSWORD_RESET ||
        token.consumedAt ||
        token.expiresAt <= now ||
        token.user.status === 'SUSPENDED'
      ) {
        return false;
      }

      const consumed = await transaction.authToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        return false;
      }

      await transaction.user.update({
        where: { id: token.userId },
        data: {
          passwordHash,
          emailVerifiedAt: now,
          status: 'ACTIVE',
        },
      });
      await transaction.authSession.updateMany({
        where: { userId: token.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.auditLog.create({
        data: { actorId: token.userId, action: 'PASSWORD_RESET_COMPLETED' },
      });

      return true;
    });

    if (!reset) {
      throw new BadRequestException(
        'Parola yenileme bağlantısı geçersiz veya süresi dolmuş.',
      );
    }
  }

  async logout(userId: string, session: AuthenticatedSession): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.authSession.updateMany({
        where: {
          id: session.id,
          userId,
          tokenHash: session.tokenHash,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: { actorId: userId, action: 'LOGOUT' },
      }),
    ]);
  }

  async logoutAll(userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.auditLog.create({
        data: { actorId: userId, action: 'LOGOUT_ALL' },
      }),
    ]);
  }

  async refreshSession(
    userId: string,
    session: AuthenticatedSession,
    csrfToken: string,
  ): Promise<SessionCredentials> {
    const credentials = this.createSessionCredentials(csrfToken);
    const now = new Date();
    const expiresAt = new Date(
      Math.min(
        now.getTime() + SESSION_TTL_MS,
        session.absoluteExpiresAt.getTime(),
      ),
    );

    const rotated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.authSession.updateMany({
        where: {
          id: session.id,
          userId,
          tokenHash: session.tokenHash,
          csrfTokenHash: session.csrfTokenHash,
          revokedAt: null,
          expiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
        },
        data: {
          tokenHash: hashSecret(credentials.sessionToken),
          csrfTokenHash: hashSecret(csrfToken),
          expiresAt,
          lastUsedAt: now,
          adminVerifiedAt: null,
        },
      });

      if (result.count === 1) {
        await transaction.auditLog.create({
          data: { actorId: userId, action: 'SESSION_REFRESHED' },
        });
      }

      return result;
    });

    if (rotated.count !== 1) {
      throw new UnauthorizedException('Oturum yenilenemedi.');
    }

    return { ...credentials, expiresAt };
  }

  async listSessions(
    userId: string,
    currentSessionId: string,
    cursor: string | undefined,
    requestedLimit: number,
  ): Promise<SessionPage> {
    const limit = clampPageSize(requestedLimit);
    const sessions = await this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });

    const hasMore = sessions.length > limit;
    const items = sessions.slice(0, limit).map((session) => ({
      ...session,
      current: session.id === currentSessionId,
    }));

    return {
      items,
      nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
    };
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const revoked = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (revoked.count !== 1) {
      throw new NotFoundException('Oturum bulunamadı.');
    }

    await this.writeAudit(userId, 'SESSION_REVOKED');
  }

  async setupMfa(user: AuthenticatedUser): Promise<{
    secret: string;
    otpauthUrl: string;
  }> {
    if (!isStaff(user.role)) {
      throw new ForbiddenException(
        'MFA yalnızca temsilci ve yönetici hesapları içindir.',
      );
    }

    const current = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { mfaEnabled: true },
    });
    if (!current || current.mfaEnabled) {
      throw new BadRequestException('MFA zaten yapılandırılmış.');
    }

    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaPendingSecretEncrypted: encryptSensitiveValue(secret) },
    });
    await this.writeAudit(user.id, 'MFA_SETUP_STARTED');

    const issuer = 'Ogrenci Yardimcisi';
    const label = encodeURIComponent(`${issuer}:${user.email}`);
    const otpauthUrl =
      `otpauth://totp/${label}?secret=${secret}` +
      `&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

    return { secret, otpauthUrl };
  }

  async confirmMfa(
    user: AuthenticatedUser,
    session: AuthenticatedSession,
    input: MfaCodeDto,
  ): Promise<void> {
    if (!isStaff(user.role)) {
      throw new ForbiddenException(
        'MFA yalnızca temsilci ve yönetici hesapları içindir.',
      );
    }

    const current = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: {
        mfaEnabled: true,
        mfaPendingSecretEncrypted: true,
      },
    });
    if (!current || current.mfaEnabled || !current.mfaPendingSecretEncrypted) {
      throw new BadRequestException('MFA kurulumu başlatılmamış.');
    }

    const secret = decryptSensitiveValue(current.mfaPendingSecretEncrypted);
    const counter = verifyTotp(secret, input.code);
    if (counter === null) {
      throw new BadRequestException('MFA kodu geçersiz.');
    }

    const now = new Date();
    const enabled = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        where: {
          id: user.id,
          mfaEnabled: false,
          mfaPendingSecretEncrypted: current.mfaPendingSecretEncrypted,
        },
        data: {
          mfaSecretEncrypted: current.mfaPendingSecretEncrypted,
          mfaPendingSecretEncrypted: null,
          mfaEnabled: true,
          mfaLastCounter: BigInt(counter),
        },
      });
      if (updated.count !== 1) {
        return false;
      }

      const updatedSession = await transaction.authSession.updateMany({
        where: { id: session.id, userId: user.id, revokedAt: null },
        data: { mfaVerifiedAt: now },
      });
      if (updatedSession.count !== 1) {
        throw new BadRequestException('MFA kurulumu tamamlanamadı.');
      }

      await transaction.auditLog.create({
        data: { actorId: user.id, action: 'MFA_ENABLED' },
      });

      return true;
    });

    if (!enabled) {
      throw new BadRequestException('MFA kurulumu tamamlanamadı.');
    }
  }

  async getAuditPage(
    cursor: string | undefined,
    requestedLimit: number,
  ): Promise<AuditPage> {
    const limit = clampPageSize(requestedLimit);
    const entries = await this.prisma.auditLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      select: { id: true, actorId: true, action: true, createdAt: true },
    });
    const hasMore = entries.length > limit;
    const items = entries.slice(0, limit);

    return {
      items,
      nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
    };
  }

  private async enqueueAuthEmail(
    transaction: Prisma.TransactionClient,
    userId: string,
    email: string,
    purpose: AuthTokenPurpose,
  ): Promise<void> {
    const now = new Date();
    const token = createOpaqueToken();
    const expiresAt = new Date(
      now.getTime() +
        (purpose === AuthTokenPurpose.EMAIL_VERIFICATION
          ? VERIFICATION_TTL_MS
          : RESET_TTL_MS),
    );

    await transaction.authToken.updateMany({
      where: { userId, purpose, consumedAt: null },
      data: { consumedAt: now },
    });
    await transaction.authToken.create({
      data: {
        tokenHash: hashSecret(token),
        purpose,
        userId,
        expiresAt,
      },
    });

    const isVerification = purpose === AuthTokenPurpose.EMAIL_VERIFICATION;
    const isEmailChange = purpose === AuthTokenPurpose.EMAIL_CHANGE;
    const path = isVerification
      ? '/verify-email'
      : isEmailChange
        ? '/confirm-email-change'
        : '/reset-password';
    const url = `${primaryWebOrigin()}${path}#token=${token}`;
    const subject = isVerification
      ? 'E-posta adresinizi doğrulayın'
      : isEmailChange
        ? 'Yeni e-posta adresinizi doğrulayın'
        : 'Parolanızı yenileyin';
    const action = isVerification
      ? 'E-posta adresinizi doğrulamak'
      : isEmailChange
        ? 'Yeni e-posta adresinizi doğrulamak'
        : 'Parolanızı yenilemek';
    const message: OutgoingEmail = {
      to: email,
      subject,
      text: `${action} için bu bağlantıyı açın: ${url}`,
      html: `<p>${action} için <a href="${url}">bağlantıyı açın</a>.</p><p>Bu isteği siz başlatmadıysanız e-postayı yok sayın.</p>`,
    };

    await transaction.emailOutbox.create({
      data: {
        userId,
        payloadEncrypted: encryptOutboxMessage(message),
      },
    });
  }

  private createSessionCredentials(
    csrfToken = createOpaqueToken(),
  ): SessionCredentials {
    return {
      sessionToken: createOpaqueToken(),
      csrfToken,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    };
  }

  private async writeAudit(
    actorId: string | null,
    action: string,
  ): Promise<void> {
    await this.prisma.auditLog.create({ data: { actorId, action } });
  }

  private async runDummyPasswordCheck(password: string): Promise<boolean> {
    if (this.dummyHash) await verifyPassword(this.dummyHash, password);
    else await argon2.hash(password, PASSWORD_HASH_OPTIONS);
    return false;
  }

  private toAuthenticatedUser(user: {
    id: string;
    email: string;
    role: UserRole;
    status: 'ACTIVE' | 'PENDING_EMAIL' | 'SUSPENDED';
    emailVerifiedAt: Date | null;
    mfaEnabled: boolean;
  }): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      mfaEnabled: user.mfaEnabled,
    };
  }
}

function isStaff(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.REPRESENTATIVE;
}

function clampPageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    return 20;
  }

  return Math.min(value, 100);
}

export function newAuthCsrfToken(): string {
  return createOpaqueToken();
}

export function getSessionCookieMaxAge(expiresAt: Date): number {
  return Math.max(0, expiresAt.getTime() - Date.now());
}
