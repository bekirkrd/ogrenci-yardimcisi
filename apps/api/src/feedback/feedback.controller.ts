import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AllowRoles } from '../auth/auth.decorators';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import {
  CreateFeedbackDto,
  FeedbackNoteDto,
  FeedbackPageDto,
  FeedbackQueryDto,
  FeedbackRatingDto,
  FeedbackReviewDto,
} from './feedback.dto';
import { FeedbackService } from './feedback.service';

@Controller('feedback')
@AllowRoles(UserRole.STUDENT, UserRole.ADMIN)
export class FeedbackController {
  constructor(
    private feedback: FeedbackService,
    private limits: AuthRateLimitService,
  ) {}
  private async limit(req: AuthenticatedRequest, scope: string, count: number) {
    await this.limits.consume(
      'feedback-' + scope,
      'account',
      req.authUser!.id,
      count,
      60,
    );
    await this.limits.consume(
      'feedback-ip',
      req.ip ?? 'unknown',
      undefined,
      180,
      60,
    );
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query() query: FeedbackQueryDto) {
    return this.feedback.list(req.authUser!, query);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.limit(req, 'detail', 90);
    return this.feedback.get(req.authUser!, id);
  }
  @Post()
  @AllowRoles(UserRole.STUDENT)
  @Header('Cache-Control', 'private, no-store')
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateFeedbackDto,
  ) {
    await this.limit(req, 'create', 5);
    return this.feedback.create(req.authUser!, body);
  }
  @Patch(':id/review')
  @AllowRoles(UserRole.ADMIN)
  @Header('Cache-Control', 'private, no-store')
  async review(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: FeedbackReviewDto,
  ) {
    await this.limit(req, 'review', 40);
    return this.feedback.review(req.authUser!, id, body);
  }
  @Get(':id/notes')
  @AllowRoles(UserRole.ADMIN)
  @Header('Cache-Control', 'private, no-store')
  notes(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FeedbackPageDto,
  ) {
    return this.feedback.notes(req.authUser!, id, query);
  }
  @Post(':id/notes')
  @AllowRoles(UserRole.ADMIN)
  @Header('Cache-Control', 'private, no-store')
  async addNote(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: FeedbackNoteDto,
  ) {
    await this.limit(req, 'note', 20);
    return this.feedback.addNote(req.authUser!, id, body.text);
  }
  @Post(':id/rating')
  @AllowRoles(UserRole.STUDENT)
  @Header('Cache-Control', 'private, no-store')
  async rate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: FeedbackRatingDto,
  ) {
    await this.limit(req, 'rate', 10);
    return this.feedback.rate(req.authUser!, id, body);
  }
}
