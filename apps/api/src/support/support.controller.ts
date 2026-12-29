import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AllowRoles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import { SupportService } from './support.service';
import { SupportLive } from './support.live';
import {
  AssignmentDto,
  MessageDto,
  PageDto,
  RatingDto,
  StateDto,
  TicketDto,
} from './support.dto';

@Controller('support')
@AllowRoles(UserRole.STUDENT, UserRole.ADMIN, UserRole.REPRESENTATIVE)
export class SupportController {
  constructor(
    private support: SupportService,
    private live: SupportLive,
    private limits: AuthRateLimitService,
  ) {}
  private async limit(req: AuthenticatedRequest, key: string, count: number) {
    await this.limits.consume(
      'support-' + key,
      'account',
      req.authUser!.id,
      count,
      60,
    );
    await this.limits.consume(
      'support-ip',
      req.ip ?? 'unknown',
      undefined,
      240,
      60,
    );
  }
  @Get('tickets')
  list(@Req() req: AuthenticatedRequest, @Query() page: PageDto) {
    return this.support.list(req.authUser!, page);
  }
  @Get('agents')
  @AllowRoles(UserRole.ADMIN)
  agents(@Query() page: PageDto) {
    return this.support.agents(page);
  }
  @Post('tickets')
  @AllowRoles(UserRole.STUDENT)
  async create(@Req() req: AuthenticatedRequest, @Body() input: TicketDto) {
    await this.limit(req, 'create', 5);
    return this.support.create(req.authUser!, input);
  }
  @Get('tickets/:id/messages')
  history(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() page: PageDto,
  ) {
    return this.support.history(req.authUser!, id, page);
  }
  @Post('tickets/:id/messages')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  async send(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: MessageDto,
  ) {
    await this.limit(req, 'send', 30);
    const result = await this.support.send(req.authUser!, id, input);
    this.live.changed(id);
    return result;
  }
  @Patch('tickets/:id/messages/:messageId/read')
  @AllowRoles(UserRole.STUDENT, UserRole.REPRESENTATIVE)
  async read(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    await this.limit(req, 'read', 100);
    const result = await this.support.read(req.authUser!, id, messageId);
    if (result.count) this.live.changed(id);
    return result;
  }
  @Patch('tickets/:id/agent')
  @AllowRoles(UserRole.ADMIN)
  async assign(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: AssignmentDto,
  ) {
    await this.limit(req, 'assign', 60);
    const result = await this.support.assign(req.authUser!, id, input.agentId);
    this.live.changed(id);
    return result;
  }
  @Patch('tickets/:id/state')
  async state(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: StateDto,
  ) {
    await this.limit(req, 'state', 15);
    const result = await this.support.state(req.authUser!, id, input.status);
    this.live.changed(id);
    return result;
  }
  @Patch('tickets/:id/rating')
  @AllowRoles(UserRole.STUDENT)
  async rate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RatingDto,
  ) {
    await this.limit(req, 'rate', 10);
    const result = await this.support.rate(req.authUser!, id, input.rating);
    this.live.changed(id);
    return result;
  }
}
