import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { InfrastructureModule } from './infrastructure.module';
import { AcademicsModule } from './academics/academics.module';
import { StudentModule } from './student/student.module';
import { AuthSessionGuard } from './auth/auth.guards';
import { SupportController } from './support/support.controller';
import { SupportService } from './support/support.service';
import { SupportLive } from './support/support.live';
import { FeedbackController } from './feedback/feedback.controller';
import { FeedbackService } from './feedback/feedback.service';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AdminGuard } from './admin/admin.guard';
import { ReportQueue } from './admin/export.queue';

@Module({
  imports: [InfrastructureModule, AuthModule, StudentModule, AcademicsModule],
  controllers: [
    AppController,
    HealthController,
    SupportController,
    FeedbackController,
    AdminController,
  ],
  providers: [
    AppService,
    HealthService,
    AuthSessionGuard,
    SupportService,
    SupportLive,
    FeedbackService,
    AdminService,
    AdminGuard,
    ReportQueue,
  ],
})
export class AppModule {}
