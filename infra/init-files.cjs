// Run once after local storage is healthy. Never replace existing buckets.
const { createRequire } = require('node:module');
const { readFileSync } = require('node:fs');
const api = createRequire(require.resolve('../apps/api/package.json'));
const { S3Client, CreateBucketCommand, HeadBucketCommand } = api('@aws-sdk/client-s3');

async function init() {
  const endpoint = 'http://127.0.0.1:9000';
  const response = await fetch(endpoint, { redirect: 'error' });
  if (response.status !== 403) throw Error();
  const { identities } = JSON.parse(readFileSync(process.env.SUBMISSION_S3_CONFIG, 'utf8'));
  const key = identities.find(({ name }) => name === 'bootstrap').credentials[0];
  const client = new S3Client({
    endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: key.accessKey, secretAccessKey: key.secretKey },
  });
  const bucket = { Bucket: 'assignment-submissions' };
  try {
    await client.send(new HeadBucketCommand(bucket));
  } catch (error) {
    if (error.$metadata?.httpStatusCode !== 404) throw error;
    await client.send(new CreateBucketCommand(bucket));
    await client.send(new HeadBucketCommand(bucket));
  }
  console.log('Private storage ready');
}

init().catch((error) => {
  console.error('Storage init failed', error.$metadata?.httpStatusCode ?? '');
  process.exitCode = 1;
});
