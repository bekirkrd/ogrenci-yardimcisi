'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AuthApiError, apiRequest } from '@/lib/auth-api';

export function ConfirmEmailChangePanel() {
  const tokenRef = useRef('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const receivedToken = fragment.get('token');
    if (receivedToken) {
      tokenRef.current = receivedToken;
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  async function confirmChange() {
    const token = tokenRef.current;
    if (!token) {
      setError('Doğrulama bağlantısında geçerli bir anahtar bulunamadı.');
      return;
    }
    setPending(true);
    setError('');
    setMessage('');
    try {
      const result = await apiRequest<{ message: string }>(
        '/student/profile/email-change/confirm',
        { method: 'POST', body: { token } },
      );
      setMessage(result.message);
      tokenRef.current = '';
    } catch (requestError: unknown) {
      setError(
        requestError instanceof AuthApiError
          ? requestError.message
          : 'Doğrulama tamamlanamadı. Bağlantı süresi dolmuş olabilir.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <p
          aria-live="assertive"
          className="rounded-xl bg-danger/10 p-3 text-sm text-danger"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          aria-live="polite"
          className="rounded-xl bg-teal/10 p-3 text-sm text-foreground"
          role="status"
        >
          {message}
        </p>
      ) : null}
      {!message ? (
        <Button
          className="w-full"
          disabled={pending}
          onClick={() => void confirmChange()}
        >
          {pending ? 'Doğrulanıyor…' : 'Yeni e-posta adresini doğrula'}
        </Button>
      ) : null}
      <Link
        className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        href="/profile"
      >
        Profile dön
      </Link>
    </div>
  );
}
