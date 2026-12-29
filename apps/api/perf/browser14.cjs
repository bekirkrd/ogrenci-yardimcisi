const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHmac } = require('node:crypto');
const { chromium } = require('playwright-core');
const axe = require('axe-core');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const origin = 'http://127.0.0.1:43140';
let app,
  browser,
  step = 'fixture',
  failures = 0;
const tag = randomUUID().slice(0, 8);
const password = randomUUID();
const files = process.argv.includes('--files');
const png = process.argv.includes('--png');
const filename = png ? 'deneme.png' : 'deneme.txt';
const bytes = png ? syntheticPng() : Buffer.from('FAZ 14 sentetik teslim ' + tag);
function syntheticPng() {
  const { crc32, deflateSync } = require('node:zlib');
  function number(n) {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(n);
    return buf;
  }
  function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([number(data.length), body, number(crc32(body))]);
  }
  const header = Buffer.concat([number(250), number(250), Buffer.from([8, 2, 0, 0, 0])]);
  const rows = Array.from({ length: 250 }, () => Buffer.concat([Buffer.alloc(1), randomBytes(750)]));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
let stopStorage;
async function download(page) {
  const event = page.waitForEvent('download');
  await page.getByText('Dosyayı indir', { exact: true }).first().click();
  const result = await event;
  assert.equal(result.suggestedFilename(), filename);
  assert(
    require('node:fs')
      .readFileSync(await result.path())
      .equals(bytes),
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
}
const course = 'İletişim ' + tag,
  announcement = 'Duyuru ' + tag,
  task = 'Ödev ' + tag;
async function run() {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.BROWSER_FIXTURE, 'isolated');
  for (const name of ['DATABASE_URL', 'REDIS_URL']) {
    const url = new URL(process.env[name]);
    assert(url.hostname === '127.0.0.1' && Number(url.port) >= 10240);
  }
  Object.assign(process.env, {
    APP_WEB_ORIGINS: origin,
    AUTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    S3_ENDPOINT: 'http://127.0.0.1:1',
    S3_BUCKET: 'synthetic-only',
    S3_ACCESS_KEY_ID: randomUUID(),
    S3_SECRET_ACCESS_KEY: randomUUID(),
    S3_FORCE_PATH_STYLE: 'true',
  });
  if (files) {
    step = 'storage';
    const lab = require('./storage14.cjs');
    stopStorage = lab.stop;
    await lab.start();
  }
  const { AppModule } = require('../dist/src/app.module');
  const { PrismaService } = require('../dist/src/prisma.service');
  const { encryptSensitiveValue } = require('../dist/src/auth/auth.crypto');
  app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  app.enableCors({
    origin,
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.listen(43141, '127.0.0.1');
  const db = app.get(PrismaService);
  const hash = await require('argon2').hash(
    password,
    require('../dist/src/auth/auth.service').PASSWORD_HASH_OPTIONS,
  );
  const accounts = {};
  for (const role of ['STUDENT', 'REPRESENTATIVE', 'ADMIN']) {
    const mfa = role !== 'STUDENT';
    accounts[role] = await db.user.create({
      data: {
        role,
        status: 'ACTIVE',
        displayName: 'Test ' + role,
        email: tag + role.toLowerCase() + '@example.invalid',
        emailVerifiedAt: new Date(),
        passwordHash: hash,
        mfaEnabled: mfa,
        mfaSecretEncrypted: mfa
          ? encryptSensitiveValue('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
          : null,
      },
    });
  }
  const publishedAt = new Date(Date.now() - 60000);
  const c = await db.course.create({
    data: {
      code: tag,
      title: course,
      enrollments: { create: { userId: accounts.STUDENT.id } },
      announcements: {
        create: {
          title: announcement,
          content: 'Örnek içerik',
          audience: 'ENROLLED_STUDENTS',
          status: 'PUBLISHED',
          publishedAt,
        },
      },
      assignments: {
        create: {
          title: task,
          status: 'PUBLISHED',
          publishedAt,
          dueAt: new Date(Date.now() + 86400000),
        },
      },
    },
  });
  const assignment = await db.assignment.findFirstOrThrow({
    where: { courseId: c.id },
  });
  if (!files)
    await db.assignmentSubmission.create({
      data: {
        assignmentId: assignment.id,
        studentId: accounts.STUDENT.id,
        content: 'Örnek teslim',
        versions: {
          create: {
            version: 1,
            status: 'SCANNING',
            files: {
              create: {
                storageKey: randomUUID(),
                originalName: 'kontrol.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
                status: 'PENDING_UPLOAD',
              },
            },
          },
        },
      },
    });
  step = 'chrome';
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  for (const role of Object.keys(accounts)) {
    if (files && role === 'REPRESENTATIVE') continue;
    if (process.argv.includes('--interaction') && role === 'ADMIN') continue;
    const ctx = await browser.newContext({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      reducedMotion: 'reduce',
      locale: 'tr-TR',
    });
    const page = await ctx.newPage();
    if (files)
      page.on('response', (r) => {
        if (
          r.status() >= 400 ||
          r.url().includes('43142') ||
          r.url().includes('/submissions/')
        )
          console.log(
            'file HTTP',
            r.request().method(),
            new URL(r.url()).port,
            r.status(),
          );
      });
    page.setDefaultTimeout(12000);
    page.setDefaultNavigationTimeout(75000);
    const go = async (path) => {
      step = role + path;
      const res = await page.goto(origin + path, {
        waitUntil: 'domcontentloaded',
      });
      assert(res.ok());
    };
    const show = async (text) =>
      page.getByText(text, { exact: true }).first().waitFor();
    async function audit() {
      if (files || process.argv.includes('--interaction')) return;
      const path = new URL(page.url()).pathname;
      for (const width of [360, 768, 1366]) {
        await page.setViewportSize({ width, height: 820 });
        await page.emulateMedia({
          colorScheme: width === 768 ? 'dark' : 'light',
        });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
        });
        await page.waitForTimeout(180);
        const result = await page.evaluate(() => {
          const targets = [
            ...document.querySelectorAll(
              'main button,main input:not([type=hidden]),main select',
            ),
          ].filter((x) => x.getBoundingClientRect().width);
          return [
            document.documentElement.scrollWidth - innerWidth,
            targets.filter(
              (x) =>
                x.getBoundingClientRect().width < 24 ||
                x.getBoundingClientRect().height < 24,
            ).length,
          ];
        });
        if (result.some((n) => n > 0)) {
          console.log(
            'LAYOUT',
            role,
            path,
            width,
            ...result,
            await page.evaluate(() =>
              [...document.querySelectorAll('body *')]
                .filter((el) => el.getBoundingClientRect().right > innerWidth)
                .slice(0, 2)
                .map(
                  (el) => el.tagName + ' ' + String(el.className).slice(0, 40),
                ),
            ),
          );
          failures++;
        }
        if (width === 360 && path === '/login') {
          await page.keyboard.press('Escape');
          await page.locator('h1').click();
          const shot = async (colorScheme) => {
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await page.waitForTimeout(450);
            return page
              .locator('form')
              .screenshot({ animations: 'disabled', caret: 'hide' });
          };
          const initial = await shot('light'),
            dark = await shot('dark'),
            restored = await shot('light');
          console.log(
            'theme changed, restored',
            !initial.equals(dark),
            initial.equals(restored),
          );
          if (initial.equals(dark) || !initial.equals(restored)) failures++;
        }
        await page.evaluate(axe.source);
        const issues = await page.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: {
                type: 'tag',
                values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
              },
            })
          ).violations.map((v) => [
            v.id,
            v.nodes.length,
            v.nodes[0].target.join(' ').slice(0, 95),
          ]),
        );
        if (issues.length) {
          console.log('AXE', path, JSON.stringify(issues));
          failures++;
        }
      }
      console.log('checked', role, path);
    }
    await go('/login');
    await page.locator('#email').waitFor();
    await page.waitForFunction(() =>
      Object.keys(document.querySelector('form')).some((k) =>
        k.startsWith('__reactProps'),
      ),
    );
    if (role === 'STUDENT') {
      await page.locator('form button[type=submit]').click();
      await page.locator('#email-problem').waitFor();
      await ctx.setOffline(true);
      await page.getByText(/Çevrimdışısınız/).waitFor();
      await ctx.setOffline(false);
      await audit();
    }
    step = role + ' login';
    await page.fill('#email', accounts[role].email);
    await page.fill('#password', password);
    if (role !== 'STUDENT') {
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
      const digest = createHmac('sha1', '12345678901234567890')
        .update(counter)
        .digest();
      await page.fill(
        '#mfa-code',
        String(
          (digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000,
        ).padStart(6, '0'),
      );
    }
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/auth/login') && r.request().method() === 'POST',
    );
    await page.locator('form button[type=submit]').click();
    const login = await response;
    console.log('login', role, login.status());
    assert(login.ok());
    await page.waitForURL('**/account', { timeout: 60000 });
    if (files && role === 'STUDENT') {
      await go('/assignments/' + assignment.id);
      await page
        .locator('#assignment-files')
        .setInputFiles({
          name: filename,
          mimeType: png ? 'image/png' : 'text/plain',
          buffer: bytes,
        });
      await page
        .getByText('Dosyaları güvenli şekilde teslim et', { exact: true })
        .click();
      step = 'scan and receipt';
      await page
        .getByText(/Dosyalar tarandı ve teslim edildi/)
        .waitFor({ timeout: 45000 });
      step = 'student download';
      await download(page);
      console.log('upload receipt student download PASS', filename, bytes.length);
      await ctx.close();
      continue;
    }
    if (role === 'STUDENT') {
      for (const [path, text] of [
        ['/courses', course],
        ['/courses/' + c.id, course],
        ['/assignments', task],
        ['/announcements', announcement],
      ]) {
        await go(path);
        await show(text);
        await audit();
        if (path === '/courses' || path === '/announcements') {
          const input = page.locator(
            path === '/courses' ? '#course-search' : '#announcement-search',
          );
          const done = page.waitForResponse(
            (r) =>
              r.url().startsWith('http://127.0.0.1:43141' + path) &&
              r.request().method() === 'GET',
          );
          await input.press('Enter');
          assert((await done).ok());
          await page
            .locator('main [aria-busy=true]')
            .first()
            .waitFor({ state: 'hidden' });
          await show(text);
          if (path === '/announcements') {
            await page
              .getByText('Okundu olarak işaretle', { exact: true })
              .first()
              .click();
            await show('Duyuru okundu olarak işaretlendi.');
          }
        }
        if (path === '/courses') {
          await page.setViewportSize({ width: 360, height: 800 });
          const menu = page.getByRole('button', { name: 'Ana navigasyonu aç' });
          await menu.click();
          await page.getByRole('dialog').waitFor();
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
          assert(await menu.evaluate((el) => document.activeElement === el));
          await page.locator('a[href="#learning-main"]').focus();
          await page.keyboard.press('Enter');
          await page.waitForFunction(
            () => document.activeElement.id === 'learning-main',
          );
        }
      }
    }
    if (role !== 'ADMIN') {
      const subject = 'Destek ' + tag;
      if (role === 'REPRESENTATIVE')
        await db.supportTicket.create({
          data: {
            studentId: accounts.STUDENT.id,
            agentId: accounts.REPRESENTATIVE.id,
            category: 'ACADEMIC',
            subject,
          },
        });
      await go('/support');
      await show(role === 'STUDENT' ? 'Henüz destek talebi yok.' : subject);
      assert.equal(
        await page.getByText('Yeni talep').count(),
        role === 'STUDENT' ? 1 : 0,
      );
      await audit();
      if (role === 'REPRESENTATIVE') {
        await page.getByText(subject, { exact: true }).click();
        await page.locator('main textarea').fill('Test yanıtı ' + tag);
        await page.getByText('Gönder', { exact: true }).click();
        await show('Test yanıtı ' + tag);
      }
      console.log('interaction PASS', role);
      await go('/admin/academic');
      await page
        .getByText(/yalnızca yetkili|gerekli yetki/i)
        .first()
        .waitFor();
    } else {
      await go('/admin');
      await page.fill('input[name=password]', password);
      await page.getByText('Paneli aç', { exact: true }).click();
      await show('Paneli kilitle');
      await audit();
      await go('/admin/academic');
      await show('Ders oluştur');
      await page
        .locator('li')
        .filter({ hasText: task })
        .getByText('Teslimleri görüntüle')
        .click();
      await page.getByText('Sürüm geçmişini görüntüle').click();
      await show('Sürüm geçmişini gizle');
      if (files) {
        step = 'admin download';
        await page
          .getByText(new RegExp(filename.replace('.', '\\.')))
          .first()
          .waitFor();
        await download(page);
        console.log('admin history download PASS');
        await ctx.close();
        continue;
      }
      await page
        .getByText(/kontrol\.pdf/)
        .first()
        .waitFor();
      assert.equal(
        await page.getByText('Dosyayı indir', { exact: true }).count(),
        0,
      );
      await audit();
    }
    await ctx.close();
  }
  assert.equal(failures, 0);
}
run()
  .catch((e) => {
    console.error('FAIL', step, e.name, e.code, failures);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    await app?.close();
    stopStorage?.();
  });
