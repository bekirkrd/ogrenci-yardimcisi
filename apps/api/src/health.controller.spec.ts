import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  let controller: HealthController;
  let healthService: jest.Mocked<Pick<HealthService, 'live' | 'ready'>>;

  beforeEach(async () => {
    healthService = {
      live: jest.fn().mockReturnValue({ status: 'ok' }),
      ready: jest.fn().mockResolvedValue({
        status: 'ok',
        checks: { database: 'ok', redis: 'ok' },
      }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: healthService }],
    }).compile();

    controller = module.get(HealthController);
  });

  it('reports liveness without dependency checks', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
  });
});
