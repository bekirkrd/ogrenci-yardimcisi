import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { HealthCheckResponse } from '@ogrenci-yardimcisi/shared';
import type { Response } from 'express';
import { HealthService } from './health.service';
import { Public } from './auth/auth.decorators';

@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  live(): HealthCheckResponse {
    return this.healthService.live();
  }

  @Get('ready')
  async ready(@Res() response: Response): Promise<Response> {
    const health = await this.healthService.ready();

    return response
      .status(
        health.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
      )
      .json(health);
  }
}
