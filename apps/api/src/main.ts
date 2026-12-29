import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { type NextFunction, type Request, type Response, json } from 'express';
import { AppModule } from './app.module';
import { HealthService } from './health.service';
import { AuthService } from './auth/auth.service';
import { allowedWebOrigins } from './auth/auth.cookies';
import { getSubmissionFileLimits } from './academics/submission-file-policy';

async function bootstrap(): Promise<void> {
  validateProductionConfiguration();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const expressApp = app
    .getHttpAdapter()
    .getInstance() as import('express').Express;
  expressApp.disable('x-powered-by');
  if (process.env.API_LOCAL_PROXY === '1') {
    expressApp.set('trust proxy', 'loopback');
  }
  app.use((_request: Request, response: Response, next: NextFunction): void => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    if (process.env.NODE_ENV === 'production') {
      response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    next();
  });
  app.use(json({ limit: '32kb', inflate: false }));
  app.enableCors({
    origin: allowedWebOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  const server = app.getHttpServer() as import('node:http').Server;
  server.headersTimeout = 10000;
  server.requestTimeout = 30000;
  server.keepAliveTimeout = 5000;
  // Establish both lazy connections before serving the first request. The
  // readiness probe remains authoritative if a dependency is unavailable.
  if (process.env.NODE_ENV === 'production') {
    await app.init();
    const readiness = await app.get(HealthService).ready();
    if (readiness.status === 'ok') await app.get(AuthService).warmLoginLookup();
  }
  if (process.env.API_LOCAL_PROXY === '1') {
    await app.listen(process.env.PORT ?? 3001, '127.0.0.1');
  } else {
    await app.listen(process.env.PORT ?? 3001);
  }
}

function validateProductionConfiguration(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  allowedWebOrigins();

  if (
    !process.env.REDIS_URL ||
    !process.env.AUTH_ENCRYPTION_KEY ||
    !/^[a-fA-F0-9]{64}$/.test(process.env.AUTH_ENCRYPTION_KEY) ||
    !process.env.SMTP_HOST ||
    !process.env.SMTP_FROM
  ) {
    throw new Error(
      'Required production authentication configuration is missing',
    );
  }

  if (
    !process.env.S3_BUCKET ||
    !process.env.S3_ACCESS_KEY_ID ||
    !process.env.S3_SECRET_ACCESS_KEY?.trim() ||
    !process.env.CLAMAV_HOST
  ) {
    throw new Error(
      'Required private file storage and malware scanning configuration is missing',
    );
  }

  if (process.env.S3_ENDPOINT) {
    let endpoint: URL;
    try {
      endpoint = new URL(process.env.S3_ENDPOINT);
    } catch {
      throw new Error('Private file storage endpoint configuration is invalid');
    }
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password
    ) {
      throw new Error('Private file storage endpoint must use HTTPS');
    }
  }

  const scannerPort = Number(process.env.CLAMAV_PORT ?? '3310');
  if (
    !Number.isInteger(scannerPort) ||
    scannerPort < 1 ||
    scannerPort > 65535
  ) {
    throw new Error('Malware scanner port configuration is invalid');
  }
  getSubmissionFileLimits();
}

bootstrap().catch(() => {
  console.error('API startup failed');
  process.exitCode = 1;
});
