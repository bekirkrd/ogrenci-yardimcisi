export function allowedWebOrigins(): string[] {
  const configured = process.env.APP_WEB_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured?.length) {
    for (const origin of configured) {
      const parsed = new URL(origin);
      if (
        parsed.origin !== origin ||
        (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
      ) {
        throw new Error('APP_WEB_ORIGINS must contain only exact origins');
      }
    }

    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('APP_WEB_ORIGINS must be configured in production');
  }

  return ['http://localhost:3000'];
}

export function primaryWebOrigin(): string {
  const allowed = allowedWebOrigins();
  const configured = process.env.APP_WEB_ORIGIN?.trim();

  if (configured && !allowed.includes(configured)) {
    throw new Error('APP_WEB_ORIGIN must be included in APP_WEB_ORIGINS');
  }

  return configured ?? allowed[0] ?? 'http://localhost:3000';
}

export function secureCookies(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function sessionCookieName(): string {
  return secureCookies() ? '__Host-oy-session' : 'oy-session';
}

export function csrfCookieName(): string {
  return secureCookies() ? '__Host-oy-csrf' : 'oy-csrf';
}
