'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Button } from '@/components/ui/button';
import { AuthApiError, apiRequest } from '@/lib/auth-api';

type Reminder = {
  id: string;
  title: string;
  assignmentId: string;
  dueAt: string;
  readAt: string | null;
  createdAt: string;
  minutes: number;
};
type Page = { items: Reminder[]; nextCursor: string | null };

function localTime(iso: string) {
  return new Date(iso).toLocaleString('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function NotificationsPage() {
  const router = useRouter();
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void apiRequest<Page>('/student/notifications')
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof AuthApiError && e.status === 401)
          router.replace('/login');
        else setError('Bildirimler yüklenemedi.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [retry, router]);

  async function update(id?: string) {
    if (!page || busy) return;
    setBusy(true);
    setError('');
    try {
      if (id) {
        const result = await apiRequest<{ readAt: string }>(
          '/student/notifications/' + encodeURIComponent(id) + '/read',
          { method: 'PATCH' },
        );
        setPage({
          ...page,
          items: page.items.map((item) =>
            item.id === id ? { ...item, readAt: result.readAt } : item,
          ),
        });
      } else if (page.nextCursor) {
        const more = await apiRequest<Page>(
          '/student/notifications?cursor=' +
            encodeURIComponent(page.nextCursor),
        );
        setPage({ ...more, items: [...page.items, ...more.items] });
      }
    } catch (e) {
      if (e instanceof AuthApiError && e.status === 401)
        router.replace('/login');
      else setError('İşlem tamamlanamadı. Tekrar dene.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <LearningPageShell
      title="Bildirim merkezi"
      description="Ödev hatırlatmaların cihazının yerel saatine göre gösterilir."
    >
      <Link
        className="inline-flex min-h-11 items-center font-medium text-primary underline"
        href="/settings/notifications"
      >
        Bildirim tercihleri
      </Link>
      {error && (
        <div role="alert" className="text-danger">
          {error}{' '}
          {!page && (
            <Button
              onClick={() => {
                setBusy(true);
                setError('');
                setRetry(retry + 1);
              }}
            >
              Tekrar dene
            </Button>
          )}
        </div>
      )}
      {busy && <p role="status">Yükleniyor…</p>}
      {page && !page.items.length && <p>Henüz bildirimin yok.</p>}
      <ul className="space-y-3" aria-busy={busy}>
        {page?.items.map((item) => (
          <li key={item.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span
                className={
                  item.readAt ? 'text-muted' : 'font-semibold text-primary'
                }
              >
                {item.readAt ? 'Okundu' : 'Yeni'}
              </span>
              <time dateTime={item.createdAt}>{localTime(item.createdAt)}</time>
            </div>
            <Link
              className="block break-words py-3 font-semibold underline"
              href={'/assignments/' + encodeURIComponent(item.assignmentId)}
            >
              {item.title}
            </Link>
            <p>
              Son teslim{' '}
              <time dateTime={item.dueAt}>{localTime(item.dueAt)}</time>
            </p>
            {!item.readAt && (
              <Button
                type="button"
                className="mt-3 min-h-11"
                variant="outline"
                disabled={busy}
                onClick={() => void update(item.id)}
              >
                Okundu işaretle
              </Button>
            )}
          </li>
        ))}
      </ul>
      {page?.nextCursor && (
        <Button disabled={busy} onClick={() => void update()}>
          Daha fazla göster
        </Button>
      )}
    </LearningPageShell>
  );
}
