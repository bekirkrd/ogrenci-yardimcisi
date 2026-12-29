import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma.service';
import { RedisService } from './../src/redis.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
    };
    const redis = {
      isReady: jest.fn().mockResolvedValue(true),
    };
    const moduleBuilder = Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue(redis);
    const moduleFixture: TestingModule = await moduleBuilder.compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/health/live (GET)', () => {
    return request(app.getHttpServer())
      .get('/health/live')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('/health/ready (GET)', () => {
    return request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect({
        status: 'ok',
        checks: { database: 'ok', redis: 'ok' },
      });
  });

  it('/auth/csrf (GET) issues a synchronizer token without a session', () => {
    return request(app.getHttpServer())
      .get('/auth/csrf')
      .expect(200)
      .expect((response) => {
        expect(response.text).toMatch(/"csrfToken":"[A-Za-z0-9_-]{43}"/);
        expect(response.headers['set-cookie']).toEqual(
          expect.arrayContaining([expect.stringContaining('oy-csrf=')]),
        );
      });
  });

  it('rejects anonymous access to protected role endpoints', () => {
    return request(app.getHttpServer()).get('/auth/admin/audit').expect(401);
  });

  it('rejects anonymous access to student profile, dashboard, todos, and preferences', async () => {
    await request(app.getHttpServer()).get('/student/profile').expect(401);
    await request(app.getHttpServer())
      .get('/student/notifications')
      .expect(401);
    await request(app.getHttpServer()).get('/student/dashboard').expect(401);
    await request(app.getHttpServer()).get('/student/todos').expect(401);
    await request(app.getHttpServer())
      .get('/student/notification-preferences')
      .expect(401);
  });

  it('rejects anonymous access to courses, announcements, and admin content', async () => {
    await request(app.getHttpServer()).get('/courses').expect(401);
    await request(app.getHttpServer()).get('/courses/catalog').expect(401);
    await request(app.getHttpServer())
      .get('/courses/00000000-0000-4000-8000-000000000001/assignments')
      .expect(401);
    await request(app.getHttpServer()).get('/student/assignments').expect(401);
    await request(app.getHttpServer())
      .get('/student/assignments/00000000-0000-4000-8000-000000000001')
      .expect(401);
    await request(app.getHttpServer())
      .put(
        '/student/assignments/00000000-0000-4000-8000-000000000001/submission',
      )
      .send({ content: 'Teslim' })
      .expect(401);
    await request(app.getHttpServer()).get('/announcements').expect(401);
    await request(app.getHttpServer()).get('/admin/courses').expect(401);
    await request(app.getHttpServer()).get('/admin/assignments').expect(401);
    await request(app.getHttpServer())
      .get(
        '/admin/assignments/00000000-0000-4000-8000-000000000001/submissions',
      )
      .expect(401);
    await request(app.getHttpServer())
      .patch(
        '/admin/assignments/00000000-0000-4000-8000-000000000001/submissions/00000000-0000-4000-8000-000000000002/grade',
      )
      .send({ grade: 90 })
      .expect(401);
    await request(app.getHttpServer())
      .post('/admin/announcements')
      .send({})
      .expect(401);
  });

  it('rejects mutations without an allowed origin and matching CSRF token', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .set('Origin', 'https://attacker.example.test')
      .send({ email: 'student@example.test', password: 'a secure passphrase' })
      .expect(403);
  });

  afterEach(async () => {
    await app.close();
  });
});
