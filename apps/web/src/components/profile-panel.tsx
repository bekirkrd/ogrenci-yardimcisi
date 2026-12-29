'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type ProfileData = {
  id: string;
  email: string;
  pendingEmail: string | null;
  displayName: string | null;
};

export function ProfilePanel() {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadProfile = useCallback(async () => {
    setError('');
    try {
      const value = await apiRequest<ProfileData>('/student/profile');
      setProfile(value);
      setDisplayName(value.displayName ?? '');
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(toMessage(requestError));
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const value = await apiRequest<ProfileData>('/student/profile');
        if (active) {
          setProfile(value);
          setDisplayName(value.displayName ?? '');
        }
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }
        if (
          requestError instanceof AuthApiError &&
          requestError.status === 401
        ) {
          router.replace('/login');
        } else {
          setError(toMessage(requestError));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void initialize();
    return () => {
      active = false;
    };
  }, [router]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      const updated = await apiRequest<ProfileData>('/student/profile', {
        method: 'PATCH',
        body: { displayName: displayName.trim() },
      });
      setProfile(updated);
      setDisplayName(updated.displayName ?? '');
      setMessage('Profil bilgilerin kaydedildi.');
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function requestEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      const result = await apiRequest<{ message: string }>(
        '/student/profile/email-change',
        {
          method: 'POST',
          body: { email: newEmail.trim(), password: currentPassword },
        },
      );
      setMessage(result.message);
      setNewEmail('');
      setCurrentPassword('');
      await loadProfile();
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return (
      <p aria-live="polite" className="text-sm text-muted">
        Profil yükleniyor…
      </p>
    );
  }

  if (!profile) {
    return (
      <div className="space-y-4">
        <Feedback error={error || 'Profil yüklenemedi.'} message="" />
        <Button onClick={() => void loadProfile()} variant="outline">
          Yeniden dene
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Feedback error={error} message={message} />
      <form className="space-y-4" onSubmit={saveProfile}>
        <div className="space-y-1.5">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="display-name"
          >
            Görünen ad{' '}
            <span className="font-normal text-muted">(isteğe bağlı)</span>
          </label>
          <Input
            autoComplete="name"
            id="display-name"
            maxLength={80}
            onChange={(event) => setDisplayName(event.target.value)}
            value={displayName}
          />
          <p className="text-xs text-muted">
            Yalnızca paneldeki hitap için kullanılır; en fazla 80 karakter.
          </p>
        </div>
        <div className="space-y-1.5">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor="current-email"
          >
            Mevcut e-posta
          </label>
          <Input id="current-email" readOnly value={profile.email} />
        </div>
        <Button className="w-full" disabled={pending} type="submit">
          {pending ? 'Kaydediliyor…' : 'Profili kaydet'}
        </Button>
      </form>

      <div className="border-t border-border pt-5">
        <h2 className="font-semibold text-foreground">
          E-posta adresini değiştir
        </h2>
        <p className="mt-1 text-sm leading-5 text-muted">
          Yeni adres ancak e-postadaki tek kullanımlık bağlantı doğrulanınca
          etkinleşir.
        </p>
        {profile.pendingEmail ? (
          <p
            className="mt-3 rounded-xl bg-warning-soft p-3 text-sm text-foreground"
            role="status"
          >
            Doğrulama bekleyen adres:{' '}
            <span className="font-medium">{profile.pendingEmail}</span>
          </p>
        ) : null}
        <form className="mt-4 space-y-4" onSubmit={requestEmailChange}>
          <div className="space-y-1.5">
            <label
              className="text-sm font-medium text-foreground"
              htmlFor="new-email"
            >
              Yeni e-posta adresi
            </label>
            <Input
              autoComplete="email"
              id="new-email"
              maxLength={320}
              onChange={(event) => setNewEmail(event.target.value)}
              required
              type="email"
              value={newEmail}
            />
          </div>
          <div className="space-y-1.5">
            <label
              className="text-sm font-medium text-foreground"
              htmlFor="email-change-password"
            >
              Mevcut parolan
            </label>
            <Input
              autoComplete="current-password"
              id="email-change-password"
              maxLength={128}
              minLength={12}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
              type="password"
              value={currentPassword}
            />
          </div>
          <Button
            className="w-full"
            disabled={pending}
            type="submit"
            variant="outline"
          >
            Doğrulama bağlantısı gönder
          </Button>
        </form>
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row">
        <Link
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
          href="/settings/notifications"
        >
          Bildirim tercihleri
        </Link>
        <Link
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline sm:ml-auto"
          href="/"
        >
          Öğrenci paneline dön
        </Link>
      </div>
    </div>
  );
}

function Feedback({ error, message }: { error: string; message: string }) {
  return (
    <>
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
    </>
  );
}

function toMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
