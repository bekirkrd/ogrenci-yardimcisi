import { SubmissionObjectStorageService } from './submission-object-storage.service';

describe('SubmissionObjectStorageService', () => {
  const environment = {
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_REGION: process.env.S3_REGION,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
    NODE_ENV: process.env.NODE_ENV,
  };

  beforeEach(() => {
    process.env.S3_ENDPOINT = 'http://127.0.0.1:9000';
    process.env.S3_REGION = 'us-east-1';
    process.env.S3_BUCKET = 'private-submissions-test';
    process.env.S3_ACCESS_KEY_ID = 'local-test-access-key';
    process.env.S3_SECRET_ACCESS_KEY = 'local-test-secret-key';
    process.env.S3_FORCE_PATH_STYLE = 'true';
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it.each([
    'file:///tmp/config',
    'https://169.254.169.254',
    'https://metadata.google.internal',
    'https://example.invalid/?redirect=1',
  ])('rejects unsafe storage origin %s before I/O', async (endpoint) => {
    process.env.S3_ENDPOINT = endpoint;
    await expect(
      new SubmissionObjectStorageService().createUploadForm(
        'synthetic',
        'application/pdf',
        100,
      ),
    ).rejects.toThrow();
  });

  it('creates a short-lived private upload form with exact MIME and size conditions', async () => {
    const service = new SubmissionObjectStorageService();
    const upload = await service.createUploadForm(
      'assignment-submissions/random/object',
      'application/pdf',
      1024,
    );
    const encodedPolicy = upload.fields.Policy;
    if (!encodedPolicy) {
      throw new Error('Expected the presigned upload policy.');
    }
    const policy = JSON.parse(
      Buffer.from(encodedPolicy, 'base64').toString('utf8'),
    ) as { conditions: unknown[] };

    expect(upload.url).toMatch(/^http:\/\/127\.0\.0\.1:9000\//);
    expect(upload.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(policy.conditions).toContainEqual(['content-length-range', 1, 1024]);
    expect(policy.conditions).toContainEqual([
      'eq',
      '$Content-Type',
      'application/pdf',
    ]);
    expect(upload.fields.acl).toBeUndefined();
  });

  it('creates a short-lived attachment-only download URL', async () => {
    const service = new SubmissionObjectStorageService();
    const download = await service.createDownloadUrl(
      'assignment-submissions/random/object',
      'ödev.pdf',
    );

    expect(download.url).toContain('X-Amz-Signature=');
    expect(download.url).toContain(
      'response-content-type=application%2Foctet-stream',
    );
    expect(download.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});
