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
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AllowRoles } from '../auth/auth.decorators';
import { AuthRateLimitService } from '../auth/auth.rate-limit.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { SupportService } from '../support/support.service';
import { SupportLive } from '../support/support.live';
import {
  AdminPage,
  AssignAgent,
  ChangeUser,
  ConfirmAdmin,
  UserSearch,
} from './admin.dto';
import { AdminGuard, BeforeConfirmation } from './admin.guard';
import { AdminService } from './admin.service';
import { ReportQueue } from './export.queue';
import { courses, overview } from './reports';

@Controller('admin/panel')
@AllowRoles(UserRole.ADMIN)
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private db: PrismaService,
    private admin: AdminService,
    private support: SupportService,
    private live: SupportLive,
    private limits: AuthRateLimitService,
    private reports: ReportQueue,
  ) {}
  private async limit(req: AuthenticatedRequest, key: string, count: number) {
    await this.limits.consume(
      'admin-' + key,
      'account',
      req.authUser!.id,
      count,
      60,
    );
    await this.limits.consume(
      'admin-ip',
      req.ip ?? 'unknown',
      undefined,
      200,
      60,
    );
  }
  @Get('access')
  @BeforeConfirmation()
  @Header('Cache-Control', 'private, no-store')
  access() {
    return { allowed: true };
  }
  @Post('lock')
  @BeforeConfirmation()
  async lock(@Req() req: AuthenticatedRequest) {
    await this.db.$transaction([
      this.db.authSession.updateMany({
        where: { id: req.authSession!.id, userId: req.authUser!.id },
        data: { adminVerifiedAt: null },
      }),
      this.db.auditLog.create({
        data: { actorId: req.authUser!.id, action: 'ADMIN_LOCK' },
      }),
    ]);
    return { locked: true };
  }
  @Post('confirm')
  @BeforeConfirmation()
  @Header('Cache-Control', 'private, no-store')
  async confirm(@Req() req: AuthenticatedRequest, @Body() body: ConfirmAdmin) {
    await this.limit(req, 'verify', 5);
    return this.admin.verify(
      req.authUser!.id,
      req.authSession!.id,
      body.password,
    );
  }
  @Post('users/search')
  @Header('Cache-Control', 'private, no-store')
  async search(@Req() req: AuthenticatedRequest, @Body() body: UserSearch) {
    await this.limit(req, 'search', 20);
    return this.admin.search(req.authUser!.id, body);
  }
  @Patch('users/:id')
  @Header('Cache-Control', 'private, no-store')
  async change(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeUser,
  ) {
    await this.limit(req, 'change', 10);
    try {
      return await this.admin.change(req.authUser!.id, id, body);
    } catch (error) {
      await this.db.auditLog.create({
        data: {
          actorId: req.authUser!.id,
          action: 'ADMIN_CHANGE_DENIED:' + id,
        },
      });
      throw error;
    }
  }
  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  async overview(@Req() req: AuthenticatedRequest) {
    await this.limit(req, 'overview', 15);
    return overview(this.db);
  }
  @Get('courses')
  @Header('Cache-Control', 'private, no-store')
  async courses(@Req() req: AuthenticatedRequest, @Query() page: AdminPage) {
    await this.limit(req, 'courses', 30);
    return courses(this.db, page.limit, page.cursor);
  }
  @Get('waiting')
  @Header('Cache-Control', 'private, no-store')
  waiting(@Query() page: AdminPage) {
    return this.admin.waiting(page);
  }
  @Get('agents')
  @Header('Cache-Control', 'private, no-store')
  agents(@Query() page: AdminPage) {
    return this.support.agents(page);
  }
  @Patch('waiting/:id')
  @Header('Cache-Control', 'private, no-store')
  async assign(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignAgent,
  ) {
    await this.limit(req, 'assign', 40);
    const result = await this.admin.assign(req.authUser!.id, id, body.agentId);
    this.live.changed(id);
    return result;
  }
  @Post('exports')
  @Header('Cache-Control', 'private, no-store')
  async request(@Req() req: AuthenticatedRequest) {
    await this.limit(req, 'export', 2);
    return this.reports.request(req.authUser!.id, req.authSession!.id);
  }
  @Get('exports/:id')
  @Header('Cache-Control', 'private, no-store')
  async status(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.limit(req, 'status', 40);
    return this.reports.read(req.authUser!.id, req.authSession!.id, id, false);
  }
  @Post('exports/:id/download')
  @Header('Cache-Control', 'private, no-store')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.limit(req, 'download', 3);
    return this.reports.read(req.authUser!.id, req.authSession!.id, id, true);
  }
}
