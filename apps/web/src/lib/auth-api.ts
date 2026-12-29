type AuthRequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: object;
};

type CsrfResponse = {
  csrfToken: string;
};

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'AuthApiError';
  }
}

const apiBaseUrl = (
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
).replace(/\/$/, '');

let csrfToken: string | null = null;

async function getCsrfToken(): Promise<string> {
  if (csrfToken) {
    return csrfToken;
  }

  const response = await fetch(`${apiBaseUrl}/auth/csrf`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('Güvenli bağlantı başlatılamadı. Lütfen tekrar deneyin.');
  }

  const payload = (await response.json()) as CsrfResponse;
  if (typeof payload.csrfToken !== 'string' || payload.csrfToken.length < 32) {
    throw new Error('Güvenli bağlantı başlatılamadı. Lütfen tekrar deneyin.');
  }

  csrfToken = payload.csrfToken;
  return csrfToken;
}

export async function apiRequest<T>(
  path: string,
  options: AuthRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = await getCsrfToken();
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const responseText = await response.text();
  const payload: unknown = responseText ? JSON.parse(responseText) : undefined;

  if (!response.ok) {
    throw new AuthApiError(getErrorMessage(payload), response.status);
  }

  if (
    payload &&
    typeof payload === 'object' &&
    'csrfToken' in payload &&
    typeof payload.csrfToken === 'string'
  ) {
    csrfToken = payload.csrfToken;
  }

  if (path === '/auth/logout' || path === '/auth/logout-all') {
    csrfToken = null;
  }

  return payload as T;
}

export function authRequest<T>(
  path: string,
  options: AuthRequestOptions = {},
): Promise<T> {
  return apiRequest(`/auth${path}`, options);
}

function getErrorMessage(payload: unknown): string {
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = payload.message;
    if (typeof message === 'string') {
      return message;
    }
    if (
      Array.isArray(message) &&
      message.every((item) => typeof item === 'string')
    ) {
      return message.join(' ');
    }
  }

  return 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
