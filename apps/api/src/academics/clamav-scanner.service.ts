import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { type Socket, createConnection } from 'node:net';
import { TextDecoder } from 'node:util';
import type { Readable } from 'node:stream';
import {
  type SubmissionFileMimeType,
  validateSubmissionFileSignature,
} from './submission-file-policy';

const SCANNER_TIMEOUT_MS = 30_000;
const SCANNER_FRAME_BYTES = 64 * 1024;
const SIGNATURE_HEADER_BYTES = 4100;

function hasTextControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (
      codePoint <= 0x08 ||
      codePoint === 0x0b ||
      codePoint === 0x0c ||
      (codePoint >= 0x0e && codePoint <= 0x1f) ||
      codePoint === 0x7f
    );
  });
}

@Injectable()
export class ClamAvScannerService {
  async scan(
    stream: Readable,
    expectedSize: number,
    maxSize: number,
    contentType: SubmissionFileMimeType,
  ): Promise<string> {
    const host = process.env.CLAMAV_HOST?.trim();
    const portValue = process.env.CLAMAV_PORT?.trim() || '3310';
    const port = Number(portValue);
    if (
      !host ||
      !/^[1-9]\d{0,4}$/.test(portValue) ||
      !Number.isInteger(port) ||
      port > 65535
    ) {
      throw new ServiceUnavailableException(
        'Zararlı yazılım tarama hizmeti yapılandırılmamış.',
      );
    }

    const probe = createConnection({ host, port });
    try {
      await this.connect(probe);
      probe.write('zVERSION\0');
      const version = await this.readReply(probe);
      const match =
        /^ClamAV [^/]+\/\d+\/([A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})$/.exec(
          version,
        );
      // The isolated scanner and deployment images use UTC.
      const age = match ? Date.now() - Date.parse(match[1] + ' UTC') : NaN;
      if (!Number.isFinite(age) || age < -300_000 || age > 48 * 3600_000) {
        throw new Error('Invalid signature timestamp');
      }
    } catch {
      stream.destroy();
      throw new ServiceUnavailableException(
        'Tarama imzalarının güncelliği doğrulanamadı.',
      );
    } finally {
      probe.destroy();
    }
    const socket = createConnection({ host, port });
    try {
      await this.connect(socket);
      await this.write(socket, Buffer.from('zINSTREAM\0'));

      const hash = createHash('sha256');
      let totalBytes = 0;
      let header = Buffer.alloc(0);
      let textIsValid = true;
      const decoder =
        contentType === 'text/plain'
          ? new TextDecoder('utf-8', { fatal: true })
          : null;

      try {
        for await (const rawChunk of stream) {
          const chunk = Buffer.isBuffer(rawChunk)
            ? rawChunk
            : Buffer.from(rawChunk);
          totalBytes += chunk.length;
          if (totalBytes > maxSize || totalBytes > expectedSize) {
            throw new BadRequestException(
              'Dosya boyutu doğrulaması başarısız oldu.',
            );
          }

          if (header.length < SIGNATURE_HEADER_BYTES) {
            const remaining = SIGNATURE_HEADER_BYTES - header.length;
            header = Buffer.concat([header, chunk.subarray(0, remaining)]);
          }
          if (decoder && textIsValid) {
            try {
              const text = decoder.decode(chunk, { stream: true });
              if (hasTextControlCharacters(text)) {
                textIsValid = false;
              }
            } catch {
              textIsValid = false;
            }
          }
          hash.update(chunk);

          for (
            let offset = 0;
            offset < chunk.length;
            offset += SCANNER_FRAME_BYTES
          ) {
            const data = chunk.subarray(
              offset,
              Math.min(offset + SCANNER_FRAME_BYTES, chunk.length),
            );
            const frame = Buffer.allocUnsafe(4 + data.length);
            frame.writeUInt32BE(data.length, 0);
            data.copy(frame, 4);
            await this.write(socket, frame);
          }
        }
        if (decoder && textIsValid) {
          try {
            if (hasTextControlCharacters(decoder.decode())) {
              textIsValid = false;
            }
          } catch {
            textIsValid = false;
          }
        }
      } catch (error: unknown) {
        stream.destroy();
        throw error;
      }

      if (totalBytes !== expectedSize) {
        throw new BadRequestException(
          'Depolanan dosyanın boyutu beyanla eşleşmiyor.',
        );
      }
      if (!validateSubmissionFileSignature(header, contentType, textIsValid)) {
        throw new BadRequestException(
          'Dosya içeriği uzantı ve MIME türüyle eşleşmiyor.',
        );
      }

      await this.write(socket, Buffer.alloc(4));
      const result = (await this.readReply(socket)).toLowerCase();
      if (result.includes('found')) {
        throw new UnprocessableEntityException(
          'Dosya zararlı yazılım taramasını geçemedi.',
        );
      }
      if (result !== 'stream: ok') {
        throw new ServiceUnavailableException(
          'Zararlı yazılım taraması tamamlanamadı.',
        );
      }
      return hash.digest('hex');
    } catch (error: unknown) {
      socket.destroy();
      stream.destroy();
      if (
        error instanceof BadRequestException ||
        error instanceof UnprocessableEntityException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      throw new ServiceUnavailableException(
        'Zararlı yazılım tarama hizmeti kullanılamıyor.',
      );
    } finally {
      socket.end();
    }
  }

  private connect(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (error: Error) => {
        socket.off('connect', onConnect);
        reject(error);
      };
      const onConnect = () => {
        socket.off('error', onError);
        resolve();
      };
      socket.once('error', onError);
      socket.once('connect', onConnect);
      socket.setTimeout(SCANNER_TIMEOUT_MS, () => {
        socket.destroy(new Error('Scanner connection timed out.'));
      });
    });
  }

  private write(socket: Socket, data: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (error: Error) => {
        socket.off('error', onError);
        reject(error);
      };
      socket.once('error', onError);
      socket.write(data, () => {
        socket.off('error', onError);
        resolve();
      });
    });
  }

  private readReply(socket: Socket): Promise<string> {
    return new Promise((resolve, reject) => {
      socket.once('close', () =>
        reject(new Error('Incomplete scanner response')),
      );
      let response = '';
      const onData = (chunk: Buffer) => {
        response += chunk.toString('utf8');
        if (response.length > 1024) {
          socket.off('data', onData);
          socket.off('error', onError);
          reject(new Error('Scanner response is too large.'));
          return;
        }
        if (response.includes('\0') || response.includes('\n')) {
          socket.off('data', onData);
          socket.off('error', onError);
          resolve(response.replace(/(?:\0|\r?\n)$/, ''));
        }
      };
      const onError = (error: Error) => {
        socket.off('data', onData);
        socket.off('error', onError);
        reject(error);
      };
      socket.on('data', onData);
      socket.once('error', onError);
      socket.setTimeout(SCANNER_TIMEOUT_MS, () => {
        socket.destroy(new Error('Scanner response timed out.'));
      });
    });
  }
}
