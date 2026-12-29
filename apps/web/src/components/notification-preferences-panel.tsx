'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import { Button } from '@/components/ui/button';

type Preferences = {
  inAppReminders: boolean;
  reminderMinutes: number[];
  emailAnnouncements: boolean;
  emailAssignmentReminders: boolean;
  emailSupportUpdates: boolean;
  updatedAt: string | null;
};

const preferenceFields: {
  description: string;
  key: keyof Omit<Preferences, 'updatedAt' | 'reminderMinutes'>;
  label: string;
}[] = [
  {
    key: 'inAppReminders',
    label: 'Bildirim merkezinde hatırlat',
    description: 'Yaklaşan ödevleri uygulama içinde göster.',
  },
  {
    key: 'emailAnnouncements',
    label: 'Duyurular',
    description: 'Ders ve kurum duyuruları yayımlandığında e-posta al.',
  },
  {
    key: 'emailAssignmentReminders',
    label: 'Ödev hatırlatmaları',
    description: 'Ödev tarihleri yaklaşırken e-posta hatırlatması al.',
  },
  {
    key: 'emailSupportUpdates',
    label: 'Destek güncellemeleri',
    description:
      'Destek kaydında yanıt veya durum değişikliği olduğunda e-posta al.',
  },
];

export function NotificationPreferencesPanel() {
  const router = useRouter();
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadPreferences = useCallback(async () => {
    setError('');
    try {
      setPreferences(
        await apiRequest<Preferences>('/student/notification-preferences'),
      );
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
        const value = await apiRequest<Preferences>(
          '/student/notification-preferences',
        );
        if (active) {
          setPreferences(value);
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

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preferences) {
      return;
    }
    setPending(true);
    setError('');
    setMessage('');
    try {
      const updated = await apiRequest<Preferences>(
        '/student/notification-preferences',
        {
          method: 'PATCH',
          body: {
            inAppReminders: preferences.inAppReminders,
            reminderMinutes: preferences.reminderMinutes,
            emailAnnouncements: preferences.emailAnnouncements,
            emailAssignmentReminders: preferences.emailAssignmentReminders,
            emailSupportUpdates: preferences.emailSupportUpdates,
          },
        },
      );
      setPreferences(updated);
      setMessage('Bildirim tercihlerin kaydedildi.');
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return (
      <p aria-live="polite" className="text-sm text-muted">
        Tercihler yükleniyor…
      </p>
    );
  }

  if (!preferences) {
    return (
      <div className="space-y-4">
        <Feedback error={error || 'Tercihler yüklenemedi.'} message="" />
        <Button onClick={() => void loadPreferences()} variant="outline">
          Yeniden dene
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Feedback error={error} message={message} />
      <p className="text-sm leading-6 text-muted">
        E-posta bildirimleri başlangıçta kapalıdır. Güvenlik ve hesap doğrulama
        mesajları bu tercihlerden etkilenmez.
      </p>
      <form className="space-y-4" onSubmit={savePreferences}>
        <fieldset disabled={pending}>
          <legend className="font-medium">
            Teslimden ne kadar önce hatırlatalım?
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {[10080, 4320, 1440, 60].map((minutes) => (
              <label key={minutes} className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={preferences.reminderMinutes.includes(minutes)}
                  onChange={(event) =>
                    setPreferences({
                      ...preferences,
                      reminderMinutes: event.target.checked
                        ? [...preferences.reminderMinutes, minutes]
                        : preferences.reminderMinutes.filter(
                            (value) => value !== minutes,
                          ),
                    })
                  }
                />
                {minutes === 60 ? '1 saat' : minutes / 1440 + ' gün'}
              </label>
            ))}
          </div>
          {!preferences.reminderMinutes.length && (
            <p role="status">Zaman seçilmediği için hatırlatma almayacaksın.</p>
          )}
        </fieldset>
        {preferenceFields.map(({ description, key, label }) => (
          <label
            className="flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border border-border bg-background p-4"
            key={key}
          >
            <input
              checked={preferences[key]}
              className="mt-1 size-4 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              disabled={pending}
              onChange={(event) =>
                setPreferences((current) =>
                  current
                    ? { ...current, [key]: event.target.checked }
                    : current,
                )
              }
              type="checkbox"
            />
            <span>
              <span className="block text-sm font-medium text-foreground">
                {label}
              </span>
              <span className="mt-1 block text-sm leading-5 text-muted">
                {description}
              </span>
            </span>
          </label>
        ))}
        <Button className="w-full" disabled={pending} type="submit">
          {pending ? 'Kaydediliyor…' : 'Tercihleri kaydet'}
        </Button>
      </form>
      <Link className="block py-3 text-primary underline" href="/notifications">
        Bildirim merkezi
      </Link>
      <Link
        className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        href="/profile"
      >
        Profile dön
      </Link>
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
