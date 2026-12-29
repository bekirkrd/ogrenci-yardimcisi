import type { NextConfig } from 'next';

function getApiOrigin(): string {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!apiUrl) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('NEXT_PUBLIC_API_URL must be configured for production');
    }
    return 'http://localhost:3001';
  }

  const apiOrigin = new URL(apiUrl).origin;
  if (
    process.env.NODE_ENV === 'production' &&
    !apiOrigin.startsWith('https://')
  ) {
    throw new Error('NEXT_PUBLIC_API_URL must use HTTPS in production');
  }
  return apiOrigin;
}

const cdn = process.env.STATIC_CDN_ORIGIN?.trim() || '';
if (cdn && (!/^https:\/\/[a-z0-9.-]+$/.test(cdn) || new URL(cdn).origin !== cdn)) {
  throw new Error('Invalid STATIC_CDN_ORIGIN');
}
const assets = cdn ? ' ' + cdn : '';
const nextConfig: NextConfig = {
  assetPrefix: cdn || undefined,
  images: { formats: ['image/avif', 'image/webp'], remotePatterns: [] },
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    const apiOrigin = getApiOrigin();
    const uploadOrigin = process.env.SUBMISSION_UPLOAD_ORIGIN?.trim();
    if (uploadOrigin) {
      const url = new URL(uploadOrigin);
      const localDev =
        process.env.NODE_ENV === 'development' &&
        url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(url.hostname);
      if (
        url.origin !== uploadOrigin ||
        !/^[a-z0-9.-]+$/.test(url.hostname) ||
        (url.protocol !== 'https:' && !localDev)
      ) {
        throw new Error('Invalid SUBMISSION_UPLOAD_ORIGIN');
      }
    }
    const developmentScriptSource =
      process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';
    const contentSecurityPolicy = [
      "default-src 'self'",
      [
        `connect-src 'self' ${apiOrigin}`,
        apiOrigin.replace(/^http/, 'ws'),
        uploadOrigin,
      ]
        .filter(Boolean)
        .join(' '),
      `img-src 'self' data:${assets}`,
      `font-src 'self'${assets}`,
      `style-src 'self' 'unsafe-inline'${assets}`,
      `script-src 'self' 'unsafe-inline'${developmentScriptSource}${assets}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
