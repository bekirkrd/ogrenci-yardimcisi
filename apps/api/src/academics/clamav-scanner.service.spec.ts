import {
  BadRequestException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createServer } from 'node:net';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { ClamAvScannerService } from './clamav-scanner.service';

describe('ClamAvScannerService', () => {
  const originalHost = process.env.CLAMAV_HOST;
  const originalPort = process.env.CLAMAV_PORT;

  afterEach(() => {
    if (originalHost === undefined) {
      delete process.env.CLAMAV_HOST;
    } else {
      process.env.CLAMAV_HOST = originalHost;
    }
    if (originalPort === undefined) {
      delete process.env.CLAMAV_PORT;
    } else {
      process.env.CLAMAV_PORT = originalPort;
    }
  });

  it.each([
    ['stream: OK ERROR', undefined],
    ['stream: OK', 'Thu Jan  1 00:00:00 1970'],
    ['stream: OK', 'unknown'],
  ])(
    'refuses ambiguous replies or stale signatures (%s, %s)',
    async (reply, stamp) => {
      const bytes = Buffer.from('%PDF-1.7\nsynthetic');
      await expect(
        withFakeClamAv(
          reply,
          async (port) => {
            process.env.CLAMAV_HOST = '127.0.0.1';
            process.env.CLAMAV_PORT = String(port);
            return new ClamAvScannerService().scan(
              Readable.from([bytes]),
              bytes.length,
              1024,
              'application/pdf',
            );
          },
          stamp,
        ),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    },
  );

  it('streams the stored object to ClamAV and returns its SHA-256 digest', async () => {
    const bytes = Buffer.from('%PDF-1.7\nsynthetic test document');
    const reply = await withFakeClamAv('stream: OK', async (port) => {
      process.env.CLAMAV_HOST = '127.0.0.1';
      process.env.CLAMAV_PORT = String(port);
      return new ClamAvScannerService().scan(
        Readable.from([bytes]),
        bytes.length,
        1024,
        'application/pdf',
      );
    });

    expect(reply).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('rejects a detected threat and never reports the file as clean', async () => {
    const bytes = Buffer.from('%PDF-1.7\nsynthetic test document');
    await expect(
      withFakeClamAv('stream: Test-Signature FOUND', async (port) => {
        process.env.CLAMAV_HOST = '127.0.0.1';
        process.env.CLAMAV_PORT = String(port);
        return new ClamAvScannerService().scan(
          Readable.from([bytes]),
          bytes.length,
          1024,
          'application/pdf',
        );
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects a file whose bytes do not match its declared MIME type', async () => {
    const bytes = Buffer.from('<script>synthetic test</script>');
    await expect(
      withFakeClamAv('stream: OK', async (port) => {
        process.env.CLAMAV_HOST = '127.0.0.1';
        process.env.CLAMAV_PORT = String(port);
        return new ClamAvScannerService().scan(
          Readable.from([bytes]),
          bytes.length,
          1024,
          'application/pdf',
        );
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('scans valid UTF-8 text and rejects disallowed control characters', async () => {
    const validText = Buffer.from('safe text');
    const digest = await withFakeClamAv('stream: OK', async (port) => {
      process.env.CLAMAV_HOST = '127.0.0.1';
      process.env.CLAMAV_PORT = String(port);
      return new ClamAvScannerService().scan(
        Readable.from([validText]),
        validText.length,
        1024,
        'text/plain',
      );
    });
    expect(digest).toBe(createHash('sha256').update(validText).digest('hex'));

    const invalidText = Buffer.from('unsafe\u0000text');
    await expect(
      withFakeClamAv('stream: OK', async (port) => {
        process.env.CLAMAV_HOST = '127.0.0.1';
        process.env.CLAMAV_PORT = String(port);
        return new ClamAvScannerService().scan(
          Readable.from([invalidText]),
          invalidText.length,
          1024,
          'text/plain',
        );
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

async function withFakeClamAv<T>(
  response: string,
  run: (port: number) => Promise<T>,
  stamp = new Date()
    .toUTCString()
    .replace(/^(\w+), (\d+) (\w+) (\d+) (\S+) GMT$/, '$1 $3 $2 $5 $4'),
): Promise<T> {
  const server = createServer((socket) => {
    let bytes = Buffer.alloc(0);
    let replied = false;
    socket.on('data', (chunk) => {
      bytes = Buffer.concat([bytes, chunk]);
      if (bytes.toString() === 'zVERSION\0') {
        socket.end(`ClamAV 1.4.7/12345/${stamp}\0`);
        return;
      }
      const commandLength = Buffer.byteLength('zINSTREAM\0');
      if (bytes.subarray(0, commandLength).toString() !== 'zINSTREAM\0') {
        return;
      }
      let offset = commandLength;
      while (offset + 4 <= bytes.length) {
        const frameLength = bytes.readUInt32BE(offset);
        offset += 4;
        if (frameLength === 0) {
          if (!replied) {
            replied = true;
            socket.end(`${response}\0`);
          }
          return;
        }
        if (offset + frameLength > bytes.length) {
          return;
        }
        offset += frameLength;
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Fake ClamAV listener did not bind to a TCP port.');
  }

  try {
    return await run(address.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
