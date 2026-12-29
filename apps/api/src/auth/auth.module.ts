import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { InfrastructureModule } from '../infrastructure.module';
import { AuthController } from './auth.controller';
import { AccessPolicyGuard, AuthSessionGuard, CsrfGuard } from './auth.guards';
import { AuthMailerService } from './auth.mailer.service';
import { AuthOutboxWorker } from './auth.outbox.worker';
import { AuthRateLimitService } from './auth.rate-limit.service';
import { AuthService } from './auth.service';

@Module({
  imports: [InfrastructureModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthRateLimitService,
    AuthMailerService,
    AuthOutboxWorker,
    { provide: APP_GUARD, useClass: AuthSessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AccessPolicyGuard },
  ],
  exports: [AuthService, AuthRateLimitService],
})
export class AuthModule {}
