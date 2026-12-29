'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import { type Course, type CoursePage, formatAcademicDate } from '@/lib/academics';
import { cn } from '@/lib/utils';

type CourseTab = 'enrolled' | 'catalog';
type CourseSort = 'title' | 'createdAt';

export function CoursesPage() {
  const router = useRouter();
  const [tab, setTab] = useState<CourseTab>('enrolled');
  const [courses, setCourses] = useState<Course[]>([]);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<CourseSort>('title');
  const [direction, setDirection] = useState<'asc' | 'desc'>('asc');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadCourses = useCallback(
    async (cursor?: string, append = false) => {
      const params = new URLSearchParams({
        limit: '20',
        sort,
        direction,
      });
      if (search) {
        params.set('search', search);
      }
      if (cursor) {
        params.set('cursor', cursor);
      }

      try {
        const path = tab === 'enrolled' ? '/courses' : '/courses/catalog';
        const page = await apiRequest<CoursePage>(`${path}?${params}`);
        setCourses((current) =>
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
    [direction, router, search, sort, tab],
  );

  useEffect(() => {
    let active = true;
    async function initialize() {
      const params = new URLSearchParams({
        limit: '20',
        sort,
        direction,
      });
      if (search) {
        params.set('search', search);
      }

      try {
        const path = tab === 'enrolled' ? '/courses' : '/courses/catalog';
        const page = await apiRequest<CoursePage>(`${path}?${params}`);
        if (active) {
          setCourses(page.items);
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
  }, [direction, router, search, sort, tab]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    if (search === searchText.trim()) {
      void loadCourses();
      return;
    }
    setSearch(searchText.trim());
  }

  function changeTab(nextTab: CourseTab) {
    if (nextTab === tab) return;
    setError('');
    setLoading(true);
    setTab(nextTab);
  }

  async function enroll(course: Course) {
    setPendingId(course.id);
    setError('');
    setMessage('');
    try {
      await apiRequest(`/courses/${encodeURIComponent(course.id)}/enrollment`, {
        method: 'POST',
      });
      setMessage(`${course.code} dersine kaydınız eklendi.`);
      await loadCourses();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  return (
    <LearningPageShell
      description="Etkin kayıtlı derslerinizi görüntüleyin veya açık ders kataloğundan yeni bir derse kaydolun."
      title="Dersler"
    >
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Ders görünümü"
      >
        <Button
          aria-pressed={tab === 'enrolled'}
          onClick={() => changeTab('enrolled')}
          variant={tab === 'enrolled' ? 'default' : 'outline'}
        >
          Derslerim
        </Button>
        <Button
          aria-pressed={tab === 'catalog'}
          onClick={() => changeTab('catalog')}
          variant={tab === 'catalog' ? 'default' : 'outline'}
        >
          Ders kataloğu
        </Button>
      </div>

      <Card>
        <CardContent className="p-4 pt-4">
          <form
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
            onSubmit={submitSearch}
          >
            <label className="sr-only" htmlFor="course-search">
              Ders ara
            </label>
            <Input
              id="course-search"
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Ders adı, kodu veya açıklama"
              value={searchText}
            />
            <label className="sr-only" htmlFor="course-sort">
              Sıralama alanı
            </label>
            <select
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              id="course-sort"
              onChange={(event) => {
                setLoading(true);
                setSort(event.target.value as CourseSort);
              }}
              value={sort}
            >
              <option value="title">Ders adına göre</option>
              <option value="createdAt">Eklenme tarihine göre</option>
            </select>
            <label className="sr-only" htmlFor="course-direction">
              Sıralama yönü
            </label>
            <select
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              id="course-direction"
              onChange={(event) => {
                setLoading(true);
                setDirection(event.target.value as 'asc' | 'desc');
              }}
              value={direction}
            >
              <option value="asc">Artan</option>
              <option value="desc">Azalan</option>
            </select>
            <Button type="submit" variant="outline">
              Ara
            </Button>
          </form>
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
          Dersler yükleniyor…
        </div>
      ) : courses.length ? (
        <>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {courses.map((course) => (
              <li key={course.id}>
                <Card className="h-full">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="break-words">
                          {course.title}
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {course.code}
                        </CardDescription>
                      </div>
                      <Badge
                        variant={tab === 'enrolled' ? 'success' : 'outline'}
                      >
                        {tab === 'enrolled' ? 'Kayıtlı' : 'Açık'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex h-full flex-col gap-4">
                    <p className="line-clamp-3 text-sm leading-6 text-muted">
                      {course.description || 'Ders açıklaması eklenmemiş.'}
                    </p>
                    <p className="text-xs text-muted">
                      {formatAcademicDate(course.createdAt)}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2">
                      {tab === 'enrolled' ? (
                        <Link
                          className={cn(buttonVariants(), 'flex-1')}
                          href={`/courses/${encodeURIComponent(course.id)}`}
                        >
                          Dersi aç
                        </Link>
                      ) : (
                        <Button
                          className="flex-1"
                          disabled={pendingId === course.id}
                          onClick={() => void enroll(course)}
                        >
                          {pendingId === course.id
                            ? 'Kaydediliyor…'
                            : 'Derse kaydol'}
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
              className="w-full sm:w-auto"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                void loadCourses(nextCursor, true);
              }}
              variant="outline"
            >
              Daha fazla ders yükle
            </Button>
          ) : null}
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              {tab === 'enrolled'
                ? 'Henüz kayıtlı ders yok'
                : 'Uygun ders bulunamadı'}
            </CardTitle>
            <CardDescription>
              {tab === 'enrolled'
                ? 'Ders kataloğundan bir ders seçerek kayıt oluşturabilirsiniz.'
                : 'Arama ölçütlerinizi değiştirebilir veya daha sonra yeniden deneyebilirsiniz.'}
            </CardDescription>
          </CardHeader>
          {tab === 'enrolled' ? (
            <CardContent>
              <Button onClick={() => changeTab('catalog')}>
                Ders kataloğunu aç
              </Button>
            </CardContent>
          ) : null}
        </Card>
      )}
    </LearningPageShell>
  );
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Ders işlemi tamamlanamadı.';
}
