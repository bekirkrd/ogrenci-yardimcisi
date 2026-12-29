'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import {
  type Announcement,
  type AnnouncementPage,
  formatAcademicDate,
} from '@/lib/academics';

type AnnouncementSort = 'publishedAt' | 'title' | 'createdAt';

export function AnnouncementsPage() {
  const router = useRouter();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<AnnouncementSort>('publishedAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAnnouncements = useCallback(
    async (cursor?: string, append = false) => {
      const params = new URLSearchParams({
        limit: '20',
        sort,
        direction,
        includeArchived: String(includeArchived),
      });
      if (search) {
        params.set('search', search);
      }
      if (cursor) {
        params.set('cursor', cursor);
      }

      try {
        const page = await apiRequest<AnnouncementPage>(
          `/announcements?${params}`,
        );
        setAnnouncements((current) =>
          append ? [...current, ...page.items] : page.items,
        );
        setNextCursor(page.nextCursor);
      } catch (requestError: unknown) {
        if (
          requestError instanceof AuthApiError &&
          requestError.status === 401
        ) {
          router.replace('/login');
        } else {
          setError(messageFor(requestError));
        }
      } finally {
        setLoading(false);
      }
    },
    [direction, includeArchived, router, search, sort],
  );

  useEffect(() => {
    let active = true;
    async function initialize() {
      const params = new URLSearchParams({
        limit: '20',
        sort,
        direction,
        includeArchived: String(includeArchived),
      });
      if (search) {
        params.set('search', search);
      }

      try {
        const page = await apiRequest<AnnouncementPage>(
          `/announcements?${params}`,
        );
        if (active) {
          setAnnouncements(page.items);
          setNextCursor(page.nextCursor);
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
          setError(messageFor(requestError));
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
  }, [direction, includeArchived, router, search, sort]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    if (search === searchText.trim()) {
      void loadAnnouncements();
      return;
    }
    setSearch(searchText.trim());
  }

  async function updateAnnouncement(
    announcement: Announcement,
    action: 'read' | 'archive' | 'unarchive',
  ) {
    setPendingId(announcement.id);
    setError('');
    setLoading(true);
    setMessage('');
    try {
      await apiRequest(
        `/announcements/${encodeURIComponent(announcement.id)}/${action}`,
        { method: 'POST' },
      );
      setMessage(
        action === 'read'
          ? 'Duyuru okundu olarak işaretlendi.'
          : action === 'archive'
            ? 'Duyuru arşivlendi.'
            : 'Duyuru arşivden çıkarıldı.',
      );
      await loadAnnouncements();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  return (
    <LearningPageShell
      description="Yalnızca hesabınıza veya kayıtlı olduğunuz derslere hedeflenen, yayın zamanı gelmiş duyurular gösterilir."
      title="Duyurular"
    >
      <Card>
        <CardContent className="p-4 pt-4">
          <form
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
            onSubmit={submitSearch}
          >
            <label className="sr-only" htmlFor="announcement-search">
              Duyurularda ara
            </label>
            <Input
              id="announcement-search"
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Başlık veya içerik"
              value={searchText}
            />
            <label className="sr-only" htmlFor="announcement-sort">
              Sıralama alanı
            </label>
            <select
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              id="announcement-sort"
              onChange={(event) => {
                setLoading(true);
                setSort(event.target.value as AnnouncementSort);
              }}
              value={sort}
            >
              <option value="publishedAt">Yayın zamanına göre</option>
              <option value="title">Başlığa göre</option>
              <option value="createdAt">Eklenme tarihine göre</option>
            </select>
            <label className="sr-only" htmlFor="announcement-direction">
              Sıralama yönü
            </label>
            <select
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              id="announcement-direction"
              onChange={(event) => {
                setLoading(true);
                setDirection(event.target.value as 'asc' | 'desc');
              }}
              value={direction}
            >
              <option value="desc">Azalan</option>
              <option value="asc">Artan</option>
            </select>
            <Button type="submit" variant="outline">
              Ara
            </Button>
          </form>
          <label className="mt-4 flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input
              checked={includeArchived}
              className="size-6 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              onChange={(event) => {
                setLoading(true);
                setIncludeArchived(event.target.checked);
              }}
              type="checkbox"
            />
            Arşivlenenleri de göster
          </label>
        </CardContent>
      </Card>

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-success" role="status">
          {message}
        </p>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="text-sm text-muted" role="status">
          Duyurular yükleniyor…
        </div>
      ) : announcements.length ? (
        <>
          <ul className="space-y-4">
            {announcements.map((announcement) => (
              <li key={announcement.id}>
                <Card>
                  <CardHeader>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <CardTitle className="break-words">
                          {announcement.title}
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {announcement.course
                            ? `${announcement.course.code} · ${announcement.course.title}`
                            : announcement.audience === 'REPRESENTATIVES'
                              ? 'Temsilciler'
                              : 'Tüm öğrencilere'}
                          {' · '}
                          {formatAcademicDate(announcement.publishedAt)}
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {announcement.readAt ? (
                          <Badge variant="success">Okundu</Badge>
                        ) : (
                          <Badge variant="outline">Yeni</Badge>
                        )}
                        {announcement.archivedAt ? (
                          <Badge variant="outline">Arşivde</Badge>
                        ) : null}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="break-words whitespace-pre-wrap text-sm leading-6 text-foreground">
                      {announcement.content}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {!announcement.readAt ? (
                        <Button
                          disabled={pendingId === announcement.id}
                          onClick={() =>
                            void updateAnnouncement(announcement, 'read')
                          }
                          variant="outline"
                        >
                          Okundu olarak işaretle
                        </Button>
                      ) : null}
                      {announcement.archivedAt ? (
                        <Button
                          disabled={pendingId === announcement.id}
                          onClick={() =>
                            void updateAnnouncement(announcement, 'unarchive')
                          }
                          variant="outline"
                        >
                          Arşivden çıkar
                        </Button>
                      ) : (
                        <Button
                          disabled={pendingId === announcement.id}
                          onClick={() =>
                            void updateAnnouncement(announcement, 'archive')
                          }
                          variant="ghost"
                        >
                          Arşivle
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
          {nextCursor ? (
            <Button
              disabled={loading}
              onClick={() => {
                setLoading(true);
                void loadAnnouncements(nextCursor, true);
              }}
              variant="outline"
            >
              Daha fazla duyuru yükle
            </Button>
          ) : null}
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Duyuru bulunmuyor</CardTitle>
            <CardDescription>
              Hedef kitlenize uygun yayınlanmış duyuru yok. Arşiv ve arama
              filtrelerini değiştirebilirsiniz.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </LearningPageShell>
  );
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Duyuru işlemi tamamlanamadı.';
}
