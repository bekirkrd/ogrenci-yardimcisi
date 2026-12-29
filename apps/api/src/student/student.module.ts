import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InfrastructureModule } from '../infrastructure.module';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { NotificationService } from '../notifications/notification.service';

@Module({
  imports: [AuthModule, InfrastructureModule],
  controllers: [StudentController],
  providers: [StudentService, NotificationService],
})
export class StudentModule {}
