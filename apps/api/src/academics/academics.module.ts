import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InfrastructureModule } from '../infrastructure.module';
import { AcademicsController } from './academics.controller';
import { AcademicsService } from './academics.service';
import { ClamAvScannerService } from './clamav-scanner.service';
import { SubmissionFilesService } from './submission-files.service';
import { SubmissionObjectStorageService } from './submission-object-storage.service';

@Module({
  imports: [AuthModule, InfrastructureModule],
  controllers: [AcademicsController],
  providers: [
    AcademicsService,
    ClamAvScannerService,
    SubmissionFilesService,
    SubmissionObjectStorageService,
  ],
})
export class AcademicsModule {}
