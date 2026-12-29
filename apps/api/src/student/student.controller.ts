import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AllowRoles, Authenticated, Public } from '../auth/auth.decorators';
import { EmailChangeDto, TokenDto } from '../auth/auth.dto';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import {
  CreateStudentTodoDto,
  StudentTodoQueryDto,
  UpdateNotificationPreferencesDto,
  UpdateStudentProfileDto,
  UpdateStudentTodoDto,
} from './student.dto';
import { StudentService } from './student.service';
import { NotificationService } from '../notifications/notification.service';

@Controller('student')
export class StudentController {
  constructor(
    private readonly student: StudentService,
    private readonly notifications: NotificationService,
    private readonly auth: AuthService,
    private readonly rateLimit: AuthRateLimitService,
  ) {}

  @Get('profile')
  @Authenticated()
  profile(@Req() request: AuthenticatedRequest) {
    return this.student.getProfile(request.authUser!.id);
  }

  @Patch('profile')
  @Authenticated()
  async updateProfile(
    @Req() request: AuthenticatedRequest,
    @Body() input: UpdateStudentProfileDto,
  ) {
    await this.limitAccountMutation('profile-update', request, 20, 60);
    return this.student.updateProfile(request.authUser!.id, input);
  }

  @Post('profile/email-change')
  @Authenticated()
  @HttpCode(HttpStatus.ACCEPTED)
  async requestEmailChange(
    @Req() request: AuthenticatedRequest,
    @Body() input: EmailChangeDto,
  ) {
    await this.limitAccountMutation('email-change', request, 3, 3600);
    await this.auth.requestEmailChange(request.authUser!.id, input);
    return {
      message:
        'Yeni adres için doğrulama bağlantısı gönderilmek üzere kuyruğa alındı.',
    };
  }

  @Post('profile/email-change/confirm')
  @Public()
  @HttpCode(HttpStatus.OK)
  async confirmEmailChange(
    @Req() request: AuthenticatedRequest,
    @Body() input: TokenDto,
  ) {
    await this.rateLimit.consume(
      'email-change-confirm',
      request.ip ?? 'unknown',
      undefined,
      10,
      3600,
    );
    await this.auth.confirmEmailChange(input);
    return { message: 'E-posta adresi güncellendi.' };
  }

  @Get('dashboard')
  @AllowRoles(UserRole.STUDENT)
  dashboard(@Req() request: AuthenticatedRequest) {
    return this.student.getDashboard(request.authUser!.id);
  }

  @Get('todos')
  @AllowRoles(UserRole.STUDENT)
  todos(
    @Req() request: AuthenticatedRequest,
    @Query() query: StudentTodoQueryDto,
  ) {
    return this.student.listTodos(
      request.authUser!.id,
      query.cursor,
      query.limit,
    );
  }

  @Post('todos')
  @AllowRoles(UserRole.STUDENT)
  async createTodo(
    @Req() request: AuthenticatedRequest,
    @Body() input: CreateStudentTodoDto,
  ) {
    await this.limitAccountMutation('todo-create', request, 30, 60);
    return this.student.createTodo(request.authUser!.id, input);
  }

  @Patch('todos/:id')
  @AllowRoles(UserRole.STUDENT)
  async updateTodo(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) todoId: string,
    @Body() input: UpdateStudentTodoDto,
  ) {
    await this.limitAccountMutation('todo-update', request, 60, 60);
    return this.student.updateTodo(request.authUser!.id, todoId, input);
  }

  @Get('notifications')
  @AllowRoles(UserRole.STUDENT)
  listNotifications(
    @Req() request: AuthenticatedRequest,
    @Query() page: StudentTodoQueryDto,
  ) {
    return this.notifications.list(
      request.authUser!.id,
      page.cursor,
      page.limit,
    );
  }

  @Patch('notifications/:id/read')
  @AllowRoles(UserRole.STUDENT)
  async readNotification(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.limitAccountMutation('notification-read', request, 100, 60);
    return this.notifications.read(request.authUser!.id, id);
  }

  @Get('notification-preferences')
  @Authenticated()
  notificationPreferences(@Req() request: AuthenticatedRequest) {
    return this.student.getNotificationPreferences(request.authUser!.id);
  }

  @Patch('notification-preferences')
  @Authenticated()
  async updateNotificationPreferences(
    @Req() request: AuthenticatedRequest,
    @Body() input: UpdateNotificationPreferencesDto,
  ) {
    await this.limitAccountMutation(
      'notification-preferences',
      request,
      20,
      60,
    );
    return this.student.updateNotificationPreferences(
      request.authUser!.id,
      input,
    );
  }

  private async limitAccountMutation(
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
