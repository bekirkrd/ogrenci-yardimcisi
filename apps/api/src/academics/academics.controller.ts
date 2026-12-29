import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AllowRoles } from '../auth/auth.decorators';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import {
  AdminAssignmentQueryDto,
  AdminCourseQueryDto,
  AnnouncementQueryDto,
  AssignmentQueryDto,
  CreateAnnouncementDto,
  CreateAssignmentDto,
  CreateCourseDto,
  GradeAssignmentDto,
  PageQueryDto,
  StudentAssignmentQueryDto,
  SubmissionQueryDto,
  SubmitAssignmentDto,
  UpdateAnnouncementDto,
  UpdateAssignmentDto,
  UpdateCourseDto,
} from './academics.dto';
import { AcademicsService } from './academics.service';
import { CreateFileSubmissionDto } from './submission-files.dto';
import { SubmissionFilesService } from './submission-files.service';

@Controller()
export class AcademicsController {
  constructor(
    private readonly academics: AcademicsService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly submissionFiles: SubmissionFilesService,
  ) {}

  @Get('courses')
  @AllowRoles(UserRole.STUDENT)
  courses(@Req() request: AuthenticatedRequest, @Query() query: PageQueryDto) {
    return this.academics.listEnrolledCourses(request.authUser!.id, query);
  }

  @Get('courses/catalog')
  @AllowRoles(UserRole.STUDENT)
  courseCatalog(
    @Req() request: AuthenticatedRequest,
    @Query() query: PageQueryDto,
  ) {
    return this.academics.listCourseCatalog(request.authUser!.id, query);
  }

  @Get('courses/:id')
  @AllowRoles(UserRole.STUDENT)
  courseDetail(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) courseId: string,
  ) {
    return this.academics.getCourseDetail(request.authUser!.id, courseId);
  }

  @Get('courses/:id/assignments')
  @AllowRoles(UserRole.STUDENT)
  courseAssignments(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) courseId: string,
    @Query() query: AssignmentQueryDto,
  ) {
    return this.academics.listCourseAssignments(
      request.authUser!.id,
      courseId,
      query,
    );
  }

  @Get('student/assignments')
  @AllowRoles(UserRole.STUDENT)
  studentAssignments(
    @Req() request: AuthenticatedRequest,
    @Query() query: StudentAssignmentQueryDto,
  ) {
    return this.academics.listStudentAssignments(request.authUser!.id, query);
  }

  @Get('student/assignments/:id')
  @AllowRoles(UserRole.STUDENT)
  studentAssignment(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
  ) {
    return this.academics
      .getStudentAssignment(request.authUser!.id, assignmentId)
      .then((assignment) => ({
        ...assignment,
        fileUploadPolicy: this.submissionFiles.getUploadPolicy(),
      }));
  }

  @Post('student/assignments/:id/submissions/files')
  @AllowRoles(UserRole.STUDENT)
  async createFileSubmission(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Body() input: CreateFileSubmissionDto,
  ) {
    await this.limitMutation('student-file-submission-start', request, 10, 60);
    return this.submissionFiles.createUploadIntents(
      request.authUser!.id,
      assignmentId,
      input,
    );
  }

  @Post('student/assignments/:id/submissions/versions/:version/complete')
  @AllowRoles(UserRole.STUDENT)
  async completeFileSubmission(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    await this.limitMutation(
      'student-file-submission-complete',
      request,
      10,
      60,
    );
    return this.submissionFiles.completeUpload(
      request.authUser!.id,
      assignmentId,
      version,
    );
  }

  @Get('student/assignments/:id/submission-versions')
  @AllowRoles(UserRole.STUDENT)
  studentSubmissionVersions(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Query() query: SubmissionQueryDto,
  ) {
    return this.submissionFiles.listStudentVersions(
      request.authUser!.id,
      assignmentId,
      query,
    );
  }

  @Get(
    'student/assignments/:id/submissions/versions/:version/files/:fileId/download',
  )
  @AllowRoles(UserRole.STUDENT)
  async studentSubmissionFileDownload(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Param('version', ParseIntPipe) version: number,
    @Param('fileId', new ParseUUIDPipe()) fileId: string,
  ) {
    await this.limitMutation('student-file-download', request, 30, 60);
    return this.submissionFiles.createStudentDownloadUrl(
      request.authUser!.id,
      assignmentId,
      version,
      fileId,
    );
  }

  @Put('student/assignments/:id/submission')
  @AllowRoles(UserRole.STUDENT)
  async submitAssignment(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Body() input: SubmitAssignmentDto,
  ) {
    await this.limitMutation('student-assignment-submit', request, 20, 60);
    return this.academics.submitAssignment(
      request.authUser!.id,
      assignmentId,
      input,
    );
  }

  @Post('courses/:id/enrollment')
  @AllowRoles(UserRole.STUDENT)
  async enroll(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) courseId: string,
  ) {
    await this.limitMutation('course-enroll', request, 20, 60);
    return this.academics.enroll(request.authUser!.id, courseId);
  }

  @Delete('courses/:id/enrollment')
  @AllowRoles(UserRole.STUDENT)
  @HttpCode(HttpStatus.OK)
  async dropCourse(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) courseId: string,
  ) {
    await this.limitMutation('course-drop', request, 20, 60);
    return this.academics.dropCourse(request.authUser!.id, courseId);
  }

  @Get('announcements')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  announcements(
    @Req() request: AuthenticatedRequest,
    @Query() query: AnnouncementQueryDto,
  ) {
    return this.academics.listAnnouncements(
      request.authUser!.id,
      request.authUser!.role,
      query,
    );
  }

  @Get('announcements/:id')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  announcementDetail(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) announcementId: string,
  ) {
    return this.academics.getAnnouncement(
      request.authUser!.id,
      request.authUser!.role,
      announcementId,
    );
  }

  @Post('announcements/:id/read')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  async markAnnouncementRead(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) announcementId: string,
  ) {
    await this.limitMutation('announcement-read', request, 60, 60);
    return this.academics.markAnnouncementRead(
      request.authUser!.id,
      request.authUser!.role,
      announcementId,
    );
  }

  @Post('announcements/:id/archive')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  async archiveAnnouncement(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) announcementId: string,
  ) {
    await this.limitMutation('announcement-archive', request, 30, 60);
    return this.academics.archiveAnnouncement(
      request.authUser!.id,
      request.authUser!.role,
      announcementId,
    );
  }

  @Post('announcements/:id/unarchive')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  async unarchiveAnnouncement(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) announcementId: string,
  ) {
    await this.limitMutation('announcement-unarchive', request, 30, 60);
    return this.academics.unarchiveAnnouncement(
      request.authUser!.id,
      request.authUser!.role,
      announcementId,
    );
  }

  @Get('admin/courses')
  @AllowRoles(UserRole.ADMIN)
  adminCourses(@Query() query: AdminCourseQueryDto) {
    return this.academics.listAdminCourses(query);
  }

  @Get('admin/assignments')
  @AllowRoles(UserRole.ADMIN)
  adminAssignments(@Query() query: AdminAssignmentQueryDto) {
    return this.academics.listAdminAssignments(query);
  }

  @Post('admin/assignments')
  @AllowRoles(UserRole.ADMIN)
  async createAssignment(
    @Req() request: AuthenticatedRequest,
    @Body() input: CreateAssignmentDto,
  ) {
    await this.limitMutation('admin-assignment-create', request, 30, 60);
    return this.academics.createAssignment(request.authUser!.id, input);
  }

  @Patch('admin/assignments/:id')
  @AllowRoles(UserRole.ADMIN)
  async updateAssignment(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Body() input: UpdateAssignmentDto,
  ) {
    await this.limitMutation('admin-assignment-update', request, 60, 60);
    return this.academics.updateAssignment(
      request.authUser!.id,
      assignmentId,
      input,
    );
  }

  @Get('admin/assignments/:id/submissions')
  @AllowRoles(UserRole.ADMIN)
  adminSubmissions(
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Query() query: SubmissionQueryDto,
  ) {
    return this.academics.listAdminSubmissions(assignmentId, query);
  }

  @Get('admin/assignments/:id/submissions/:studentId/versions')
  @AllowRoles(UserRole.ADMIN)
  adminSubmissionVersions(
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @Query() query: SubmissionQueryDto,
  ) {
    return this.submissionFiles.listAdminVersions(
      assignmentId,
      studentId,
      query,
    );
  }

  @Get(
    'admin/assignments/:id/submissions/:studentId/versions/:version/files/:fileId/download',
  )
  @AllowRoles(UserRole.ADMIN)
  async adminSubmissionFileDownload(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @Param('version', ParseIntPipe) version: number,
    @Param('fileId', new ParseUUIDPipe()) fileId: string,
  ) {
    await this.limitMutation('admin-file-download', request, 60, 60);
    return this.submissionFiles.createAdminDownloadUrl(
      request.authUser!.id,
      assignmentId,
      studentId,
      version,
      fileId,
    );
  }

  @Patch('admin/assignments/:id/submissions/:studentId/grade')
  @AllowRoles(UserRole.ADMIN)
  async gradeSubmission(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) assignmentId: string,
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @Body() input: GradeAssignmentDto,
  ) {
    await this.limitMutation('admin-assignment-grade', request, 60, 60);
    return this.academics.gradeSubmission(
      request.authUser!.id,
      assignmentId,
      studentId,
      input,
    );
  }

  @Post('admin/courses')
  @AllowRoles(UserRole.ADMIN)
  async createCourse(
    @Req() request: AuthenticatedRequest,
    @Body() input: CreateCourseDto,
  ) {
    await this.limitMutation('admin-course-create', request, 30, 60);
    return this.academics.createCourse(request.authUser!.id, input);
  }

  @Patch('admin/courses/:id')
  @AllowRoles(UserRole.ADMIN)
  async updateCourse(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) courseId: string,
    @Body() input: UpdateCourseDto,
  ) {
    await this.limitMutation('admin-course-update', request, 60, 60);
    return this.academics.updateCourse(request.authUser!.id, courseId, input);
  }

  @Get('admin/announcements')
  @AllowRoles(UserRole.ADMIN)
  adminAnnouncements(@Query() query: AnnouncementQueryDto) {
    return this.academics.listAdminAnnouncements(query);
  }

  @Post('admin/announcements')
  @AllowRoles(UserRole.ADMIN)
  async createAnnouncement(
    @Req() request: AuthenticatedRequest,
    @Body() input: CreateAnnouncementDto,
  ) {
    await this.limitMutation('admin-announcement-create', request, 30, 60);
    return this.academics.createAnnouncement(request.authUser!.id, input);
  }

  @Patch('admin/announcements/:id')
  @AllowRoles(UserRole.ADMIN)
  async updateAnnouncement(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) announcementId: string,
    @Body() input: UpdateAnnouncementDto,
  ) {
    await this.limitMutation('admin-announcement-update', request, 60, 60);
    return this.academics.updateAnnouncement(
      request.authUser!.id,
      announcementId,
      input,
    );
  }

  private async limitMutation(
    scope: string,
    request: AuthenticatedRequest,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    await this.rateLimit.consume(
      scope,
      request.ip ?? 'unknown',
      request.authUser!.id,
      limit,
      windowSeconds,
    );
  }
}
