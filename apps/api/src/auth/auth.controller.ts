import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { CookieOptions, Response } from 'express';
import {
  AllowIncompleteMfa,
  AllowRoles,
  Authenticated,
  Public,
} from './auth.decorators';
import {
  csrfCookieName,
  secureCookies,
  sessionCookieName,
} from './auth.cookies';
import {
  EmailDto,
  EmailPasswordDto,
  LoginDto,
  MfaCodeDto,
  ResetPasswordDto,
  TokenDto,
} from './auth.dto';
import { AuthRateLimitService } from './auth.rate-limit.service';
import {
  AuthService,
  getSessionCookieMaxAge,
  newAuthCsrfToken,
} from './auth.service';
import type { AuditPage, SessionPage } from './auth.service';
import type { AuthenticatedRequest } from './auth.types';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly rateLimit: AuthRateLimitService,
  ) {}

  @Get('csrf')
  @Public()
  csrf(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token =
      readCookie(request.headers.cookie, csrfCookieName()) ??
      newAuthCsrfToken();
    response.setHeader('Cache-Control', 'no-store');
    if (!readCookie(request.headers.cookie, csrfCookieName())) {
      response.cookie(csrfCookieName(), token, {
        ...this.cookieOptions(false),
        maxAge: 60 * 60 * 1000,
      });
    }

    return { csrfToken: token };
  }

  @Post('register')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  async register(
    @Body() input: EmailPasswordDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    await this.applyRateLimit('register-ip', request, undefined, 5, 3600);
    await this.applyAccountRateLimit('register-account', input.email, 3, 3600);
    await this.auth.register(input);

    return {
      message: 'Adres kaydedilebiliyorsa doğrulama e-postası gönderilecek.',
    };
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() input: LoginDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.rateLimit.consumeLogin(request.ip ?? 'unknown', input.email);
    const csrfToken = newAuthCsrfToken();
    const result = await this.auth.login(input, csrfToken);
    this.setSessionCookies(response, result.credentials);

    return {
      user: result.user,
      mfaSetupRequired: result.mfaSetupRequired,
      csrfToken: result.credentials.csrfToken,
    };
  }

  @Post('logout')
  @Authenticated()
  @AllowIncompleteMfa()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(request.authUser!.id, request.authSession!);
    this.clearSessionCookies(response);
  }

  @Post('logout-all')
  @Authenticated()
  @AllowIncompleteMfa()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(request.authUser!.id);
    this.clearSessionCookies(response);
  }

  @Post('refresh')
  @Authenticated()
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const credentials = await this.auth.refreshSession(
      request.authUser!.id,
      request.authSession!,
      newAuthCsrfToken(),
    );
    this.setSessionCookies(response, credentials);

    return {
      expiresAt: credentials.expiresAt,
      csrfToken: credentials.csrfToken,
    };
  }

  @Get('me')
  @Authenticated()
  me(@Req() request: AuthenticatedRequest) {
    return { user: request.authUser };
  }

  @Get('sessions')
  @Authenticated()
  sessions(
    @Req() request: AuthenticatedRequest,
    @Query() query: { cursor?: string; limit?: string },
  ): Promise<SessionPage> {
    return this.auth.listSessions(
      request.authUser!.id,
      request.authSession!.id,
      query.cursor,
      parseLimit(query.limit),
    );
  }

  @Delete('sessions/:id')
  @Authenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) sessionId: string,
  ): Promise<void> {
    await this.auth.revokeSession(request.authUser!.id, sessionId);
  }

  @Post('verify-email')
  @Public()
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body() input: TokenDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    await this.applyRateLimit('verify-email', request, undefined, 10, 3600);
    await this.auth.verifyEmail(input);
    return { message: 'E-posta adresi doğrulandı. Giriş yapabilirsiniz.' };
  }

  @Post('resend-verification')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  async resendVerification(
    @Body() input: EmailDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    await this.applyRateLimit(
      'resend-verification-ip',
      request,
      undefined,
      10,
      3600,
    );
    await this.applyAccountRateLimit(
      'resend-verification',
      input.email,
      3,
      3600,
    );
    await this.auth.resendVerification(input);
    return {
      message:
        'Doğrulama gerekiyorsa kısa süre içinde yeni bir e-posta gönderilecek.',
    };
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  async forgotPassword(
    @Body() input: EmailDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    await this.applyRateLimit(
      'forgot-password-ip',
      request,
      undefined,
      5,
      3600,
    );
    await this.applyAccountRateLimit(
      'forgot-password-account',
      input.email,
      3,
      3600,
    );
    await this.auth.requestPasswordReset(input);
    return {
      message:
        'Bu adres etkin bir hesaba aitse parola yenileme e-postası gönderilecek.',
    };
  }

  @Post('reset-password')
  @Public()
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() input: ResetPasswordDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    await this.applyRateLimit('reset-password', request, undefined, 5, 3600);
    await this.auth.resetPassword(input);
    return {
      message: 'Parola yenilendi. Güvenliğiniz için yeniden giriş yapın.',
    };
  }

  @Post('mfa/setup')
  @AllowRoles(UserRole.ADMIN, UserRole.REPRESENTATIVE)
  @AllowIncompleteMfa()
  @HttpCode(HttpStatus.OK)
  async setupMfa(@Req() request: AuthenticatedRequest) {
    await this.applyAccountRateLimit(
      'mfa-setup',
      request.authUser!.id,
      5,
      3600,
    );
    return this.auth.setupMfa(request.authUser!);
  }

  @Post('mfa/confirm')
  @AllowRoles(UserRole.ADMIN, UserRole.REPRESENTATIVE)
  @AllowIncompleteMfa()
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirmMfa(
    @Req() request: AuthenticatedRequest,
    @Body() input: MfaCodeDto,
  ): Promise<void> {
    await this.applyAccountRateLimit(
      'mfa-confirm',
      request.authUser!.id,
      5,
      300,
    );
    await this.auth.confirmMfa(request.authUser!, request.authSession!, input);
  }

  @Get('admin/audit')
  @AllowRoles(UserRole.ADMIN)
  audit(
    @Query() query: { cursor?: string; limit?: string },
  ): Promise<AuditPage> {
    return this.auth.getAuditPage(query.cursor, parseLimit(query.limit));
  }

  private async applyRateLimit(
    scope: string,
    request: AuthenticatedRequest,
    accountIdentifier: string | undefined,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    await this.rateLimit.consume(
      scope,
      request.ip ?? 'unknown',
      accountIdentifier,
      limit,
      windowSeconds,
    );
  }

  private async applyAccountRateLimit(
    scope: string,
    accountIdentifier: string,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    await this.rateLimit.consume(
      scope,
      'account',
      accountIdentifier,
      limit,
      windowSeconds,
    );
  }

  private setSessionCookies(
    response: Response,
    credentials: {
      sessionToken: string;
      csrfToken: string;
      expiresAt: Date;
    },
  ): void {
    const maxAge = getSessionCookieMaxAge(credentials.expiresAt);
    response.cookie(sessionCookieName(), credentials.sessionToken, {
      ...this.cookieOptions(true),
      maxAge,
    });
    response.cookie(csrfCookieName(), credentials.csrfToken, {
      ...this.cookieOptions(false),
      maxAge,
    });
  }

  private clearSessionCookies(response: Response): void {
    response.clearCookie(sessionCookieName(), this.cookieOptions(true));
    response.clearCookie(csrfCookieName(), this.cookieOptions(false));
  }

  private cookieOptions(httpOnly: boolean): CookieOptions {
    return {
      httpOnly,
      secure: secureCookies(),
      sameSite: 'strict',
      path: '/',
    };
  }
}

function parseLimit(value: string | undefined): number {
  if (!value) {
    return 20;
  }

  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 100) : 20;
}

function readCookie(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const cookie of cookieHeader.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator >= 0 && cookie.slice(0, separator).trim() === name) {
      return cookie.slice(separator + 1).trim() || null;
    }
  }

  return null;
}
