import {
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'node:stream';
import type { SubmissionFileMimeType } from './submission-file-policy';

export interface PresignedUpload {
  url: string;
  fields: Record<string, string>;
  expiresAt: Date;
}

@Injectable()
export class SubmissionObjectStorageService {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  assertConfigured(): void {
    this.getClient();
  }

  async assertReachable(): Promise<void> {
    const { client, bucket } = this.getClient();
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }), {
        abortSignal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException('Dosya deposuna erişilemiyor.');
    }
  }

  async createUploadForm(
    key: string,
    contentType: SubmissionFileMimeType,
    maxBytes: number,
  ): Promise<PresignedUpload> {
    const { client, bucket } = this.getClient();
    try {
      const post = await createPresignedPost(client, {
        Bucket: bucket,
        Key: key,
        Fields: { 'Content-Type': contentType },
        Conditions: [
          ['content-length-range', 1, maxBytes],
          ['eq', '$Content-Type', contentType],
        ],
        Expires: 300,
      });
      return {
        url: post.url,
        fields: post.fields,
        expiresAt: new Date(Date.now() + 300_000),
      };
    } catch {
      throw new ServiceUnavailableException(
        'Dosya depolama hizmeti kullanılamıyor.',
      );
    }
  }

  async getObjectMetadata(
    key: string,
  ): Promise<{ sizeBytes: number; contentType: string } | null> {
    const { client, bucket } = this.getClient();
    try {
      const result = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (
        typeof result.ContentLength !== 'number' ||
        typeof result.ContentType !== 'string'
      ) {
        throw new ServiceUnavailableException(
          'Depolanan dosya üstverisi doğrulanamadı.',
        );
      }
      return {
        sizeBytes: result.ContentLength,
        contentType: result.ContentType,
      };
    } catch (error: unknown) {
      if (
        error &&
        typeof error === 'object' &&
        '$metadata' in error &&
        typeof error.$metadata === 'object' &&
        error.$metadata !== null &&
        'httpStatusCode' in error.$metadata &&
        error.$metadata.httpStatusCode === 404
      ) {
        return null;
      }
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException(
        'Depolama üstverisi doğrulanamadı.',
      );
    }
  }

  async getObjectStream(key: string): Promise<Readable> {
    const { client, bucket } = this.getClient();
    try {
      const result = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!(result.Body instanceof Readable)) {
        throw new ServiceUnavailableException(
          'Depolanan dosya akışı kullanılamıyor.',
        );
      }
      return result.Body;
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException('Depolanan dosya okunamadı.');
    }
  }

  async createDownloadUrl(
    key: string,
    filename: string,
  ): Promise<{ url: string; expiresAt: Date }> {
    const { client, bucket } = this.getClient();
    try {
      const encodedFilename = encodeURIComponent(filename).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      const fallbackFilename =
        filename.replace(/[^\x20-\x7e]|["\\;]/g, '_') || 'download';
      const url = await getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentType: 'application/octet-stream',
          ResponseContentDisposition: `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodedFilename}`,
          ResponseCacheControl: 'private, no-store',
        }),
        { expiresIn: 60 },
      );
      return { url, expiresAt: new Date(Date.now() + 60_000) };
    } catch {
      throw new ServiceUnavailableException(
        'İndirme bağlantısı oluşturulamadı.',
      );
    }
  }

  private getClient(): { client: S3Client; bucket: string } {
    const endpoint = process.env.S3_ENDPOINT?.trim();
    const region = process.env.S3_REGION?.trim() || 'us-east-1';
    const bucket = process.env.S3_BUCKET?.trim();
    const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        'Dosya depolama yapılandırması eksik.',
      );
    }

    let endpointUrl: URL | undefined;
    if (endpoint) {
      try {
        endpointUrl = new URL(endpoint);
      } catch {
        throw new InternalServerErrorException(
          'Dosya depolama yapılandırması geçersiz.',
        );
      }
      if (
        endpointUrl.username ||
        endpointUrl.password ||
        !['http:', 'https:'].includes(endpointUrl.protocol) ||
        endpointUrl.search ||
        endpointUrl.hash ||
        endpointUrl.hostname === '169.254.169.254' ||
        endpointUrl.hostname === 'metadata.google.internal' ||
        (process.env.NODE_ENV === 'production' &&
          endpointUrl.protocol !== 'https:')
      ) {
        throw new InternalServerErrorException(
          'Dosya depolama uç noktası güvenli değil.',
        );
      }
    }

    if (!this.client) {
      const client = new S3Client({
        region,
        ...(endpointUrl ? { endpoint: endpointUrl.toString() } : {}),
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        credentials: { accessKeyId, secretAccessKey },
      });
      this.client = client;
      this.bucket = bucket;
      return { client, bucket };
    } else if (this.bucket !== bucket) {
      throw new InternalServerErrorException(
        'Dosya depolama yapılandırması değişti; API yeniden başlatılmalı.',
      );
    }

    return { client: this.client, bucket };
  }
}
