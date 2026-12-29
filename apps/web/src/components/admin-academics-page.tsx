'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ReactNode } from 'react';
import { AppNavigation } from '@/components/app-navigation';
import { AdminAssignmentsPanel } from '@/components/admin-assignments-panel';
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
  type AnnouncementAudience,
  type AnnouncementPage,
  type AnnouncementStatus,
  type Course,
  type CoursePage,
  formatAcademicDate,
} from '@/lib/academics';

type AnnouncementForm = {
  title: string;
  content: string;
  audience: AnnouncementAudience;
  courseId: string;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: string;
};

const EMPTY_ANNOUNCEMENT: AnnouncementForm = {
  title: '',
  content: '',
  audience: 'ALL_STUDENTS',
  courseId: '',
  status: 'DRAFT',
  publishedAt: '',
};

export function AdminAcademicsPage() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [courses, setCourses] = useState<Course[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [courseCursor, setCourseCursor] = useState<string | null>(null);
  const [announcementCursor, setAnnouncementCursor] = useState<string | null>(
    null,
  );
  const [courseForm, setCourseForm] = useState({
    code: '',
    title: '',
    description: '',
  });
  const [announcementForm, setAnnouncementForm] =
    useState<AnnouncementForm>(EMPTY_ANNOUNCEMENT);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [pendingId, setPendingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAdminData = useCallback(async () => {
    setError('');
    try {
      const [coursePage, announcementPage] = await Promise.all([
        apiRequest<CoursePage>(
          '/admin/courses?limit=100&sort=title&direction=asc',
        ),
        apiRequest<AnnouncementPage>(
          '/admin/announcements?limit=100&sort=publishedAt&direction=desc',
        ),
      ]);
      setCourses(coursePage.items);
      setAnnouncements(announcementPage.items);
      setCourseCursor(coursePage.nextCursor);
      setAnnouncementCursor(announcementPage.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      try {
        const result = await apiRequest<{ user: { role: string } }>('/auth/me');
        if (!active) {
          return;
        }
        if (result.user.role !== 'ADMIN') {
          setError('Bu sayfa yalnızca yetkili yöneticilere açıktır.');
          setCheckingAccess(false);
          setLoading(false);
          return;
        }
        setAllowed(true);
        setCheckingAccess(false);
        await loadAdminData();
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
          setError(
            requestError instanceof AuthApiError && requestError.status === 403
              ? 'Yönetici işlemleri için gerekli MFA doğrulaması tamamlanmalı.'
              : messageFor(requestError),
          );
        }
        setCheckingAccess(false);
        setLoading(false);
      }
    }

    void checkAccess();
    return () => {
      active = false;
    };
  }, [loadAdminData, router]);

  async function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      await apiRequest('/admin/courses', {
        method: 'POST',
        body: courseForm,
      });
      setCourseForm({ code: '', title: '', description: '' });
      setMessage('Ders kataloğa eklendi.');
      await loadAdminData();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPending(false);
    }
  }

  async function createAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      await apiRequest('/admin/announcements', {
        method: 'POST',
        body: {
          title: announcementForm.title,
          content: announcementForm.content,
          audience: announcementForm.audience,
          courseId:
            announcementForm.audience === 'ENROLLED_STUDENTS'
              ? announcementForm.courseId
              : null,
          status: announcementForm.status,
          ...(announcementForm.publishedAt
            ? {
                publishedAt: new Date(
                  announcementForm.publishedAt,
                ).toISOString(),
              }
            : {}),
        },
      });
      setAnnouncementForm(EMPTY_ANNOUNCEMENT);
      setMessage('Duyuru kaydedildi.');
      await loadAdminData();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPending(false);
    }
  }

  async function toggleCourse(course: Course) {
    setPendingId(course.id);
    setError('');
    try {
      await apiRequest(`/admin/courses/${encodeURIComponent(course.id)}`, {
        method: 'PATCH',
        body: { active: !course.active },
      });
      await loadAdminData();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  async function cycleAnnouncementStatus(announcement: Announcement) {
    const nextStatus: AnnouncementStatus =
      announcement.status === 'DRAFT'
        ? 'PUBLISHED'
        : announcement.status === 'PUBLISHED'
          ? 'ARCHIVED'
          : 'DRAFT';
    setPendingId(announcement.id);
    setError('');
    try {
      await apiRequest(
        `/admin/announcements/${encodeURIComponent(announcement.id)}`,
        { method: 'PATCH', body: { status: nextStatus } },
      );
      await loadAdminData();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  async function loadMoreCourses() {
    if (!courseCursor) {
      return;
    }
    try {
      const page = await apiRequest<CoursePage>(
        `/admin/courses?limit=100&sort=title&direction=asc&cursor=${encodeURIComponent(courseCursor)}`,
      );
      setCourses((current) => [...current, ...page.items]);
      setCourseCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function loadMoreAnnouncements() {
    if (!announcementCursor) {
      return;
    }
    try {
      const page = await apiRequest<AnnouncementPage>(
        `/admin/announcements?limit=100&sort=publishedAt&direction=desc&cursor=${encodeURIComponent(announcementCursor)}`,
      );
      setAnnouncements((current) => [...current, ...page.items]);
      setAnnouncementCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  if (checkingAccess || loading) {
    return (
      <main
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-background"
        role="status"
      >
        Yönetim alanı yükleniyor…
      </main>
    );
  }

  if (!allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle>Yönetim erişimi gerekli</CardTitle>
            <CardDescription role="alert">
              {error || 'Bu içerik için gerekli yetki bulunmuyor.'}
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <AppNavigation role="ADMIN" />
      <div className="min-h-screen md:pl-64">
        <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-8 sm:px-6 lg:px-10">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">
              Akademik içerik yönetimi
            </h1>
            <p className="mt-2 text-sm text-muted">
              Yalnızca MFA doğrulaması tamamlanmış yöneticiler ders ve duyuru
              içeriklerini yönetebilir.
            </p>
          </div>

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

          <AdminAssignmentsPanel
            canLoadMoreCourses={Boolean(courseCursor)}
            courses={courses}
            onLoadMoreCourses={loadMoreCourses}
          />

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Ders oluştur</CardTitle>
                <CardDescription>
                  Ders kataloğuna eklenecek bilgileri girin. Dersi kaldırmak
                  yerine pasife alabilirsiniz.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={createCourse}>
                  <Field label="Ders kodu" htmlFor="course-code">
                    <Input
                      id="course-code"
                      maxLength={20}
                      onChange={(event) =>
                        setCourseForm((current) => ({
                          ...current,
                          code: event.target.value,
                        }))
                      }
                      required
                      value={courseForm.code}
                    />
                  </Field>
                  <Field label="Ders adı" htmlFor="course-title">
                    <Input
                      id="course-title"
                      maxLength={120}
                      onChange={(event) =>
                        setCourseForm((current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                      required
                      value={courseForm.title}
                    />
                  </Field>
                  <Field label="Açıklama" htmlFor="course-description">
                    <textarea
                      className="min-h-24 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                      id="course-description"
                      maxLength={1000}
                      onChange={(event) =>
                        setCourseForm((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      value={courseForm.description}
                    />
                  </Field>
                  <Button disabled={pending} type="submit">
                    Ders ekle
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Duyuru oluştur</CardTitle>
                <CardDescription>
                  İçerik düz metin olarak saklanır ve görüntülenir; HTML
                  çalıştırılmaz.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={createAnnouncement}>
                  <Field label="Başlık" htmlFor="announcement-title">
                    <Input
                      id="announcement-title"
                      maxLength={160}
                      onChange={(event) =>
                        setAnnouncementForm((current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                      required
                      value={announcementForm.title}
                    />
                  </Field>
                  <Field
                    label="İçerik (düz metin)"
                    htmlFor="announcement-content"
                  >
                    <textarea
                      className="min-h-36 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                      id="announcement-content"
                      maxLength={10000}
                      onChange={(event) =>
                        setAnnouncementForm((current) => ({
                          ...current,
                          content: event.target.value,
                        }))
                      }
                      required
                      value={announcementForm.content}
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Hedef kitle" htmlFor="announcement-audience">
                      <select
                        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                        id="announcement-audience"
                        onChange={(event) =>
                          setAnnouncementForm((current) => ({
                            ...current,
                            audience: event.target
                              .value as AnnouncementAudience,
                            courseId: '',
                          }))
                        }
                        value={announcementForm.audience}
                      >
                        <option value="ALL_STUDENTS">Tüm öğrenciler</option>
                        <option value="ENROLLED_STUDENTS">
                          Bir derse kayıtlı öğrenciler
                        </option>
                        <option value="REPRESENTATIVES">Temsilciler</option>
                      </select>
                    </Field>
                    <Field label="Durum" htmlFor="announcement-status">
                      <select
                        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                        id="announcement-status"
                        onChange={(event) =>
                          setAnnouncementForm((current) => ({
                            ...current,
                            status: event.target.value as 'DRAFT' | 'PUBLISHED',
                          }))
                        }
                        value={announcementForm.status}
                      >
                        <option value="DRAFT">Taslak</option>
                        <option value="PUBLISHED">Yayınla</option>
                      </select>
                    </Field>
                  </div>
                  {announcementForm.audience === 'ENROLLED_STUDENTS' ? (
                    <Field label="Ders" htmlFor="announcement-course">
                      <select
                        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                        id="announcement-course"
                        onChange={(event) =>
                          setAnnouncementForm((current) => ({
                            ...current,
                            courseId: event.target.value,
                          }))
                        }
                        required
                        value={announcementForm.courseId}
                      >
                        <option value="">Ders seçin</option>
                        {courses.map((course) => (
                          <option key={course.id} value={course.id}>
                            {course.code} · {course.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  <Field
                    label="Yayın zamanı (isteğe bağlı)"
                    htmlFor="published-at"
                  >
                    <Input
                      id="published-at"
                      onChange={(event) =>
                        setAnnouncementForm((current) => ({
                          ...current,
                          publishedAt: event.target.value,
                        }))
                      }
                      type="datetime-local"
                      value={announcementForm.publishedAt}
                    />
                  </Field>
                  <Button disabled={pending} type="submit">
                    Duyuruyu kaydet
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Ders kataloğu</CardTitle>
              <CardDescription>
                Pasife alınan dersler öğrenci kataloğunda görünmez; kayıt
                geçmişi korunur.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {courses.length ? (
                <ul className="divide-y divide-border">
                  {courses.map((course) => (
                    <li
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                      key={course.id}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          {course.code} · {course.title}
                        </p>
                        <p className="mt-1 break-words text-sm text-muted">
                          {course.description || 'Açıklama yok'}
                        </p>
                      </div>
                      <Button
                        disabled={pendingId === course.id}
                        onClick={() => void toggleCourse(course)}
                        variant={course.active ? 'outline' : 'secondary'}
                      >
                        {course.active ? 'Pasife al' : 'Yeniden etkinleştir'}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Henüz ders oluşturulmadı.</p>
              )}
              {courseCursor ? (
                <Button
                  className="mt-4"
                  onClick={() => void loadMoreCourses()}
                  variant="outline"
                >
                  Daha fazla ders yükle
                </Button>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Duyurular</CardTitle>
              <CardDescription>
                Taslak, zamanlanmış ve arşivlenmiş duyurular burada yönetilir.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {announcements.length ? (
                <ul className="divide-y divide-border">
                  {announcements.map((announcement) => (
                    <li
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between"
                      key={announcement.id}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words font-semibold text-foreground">
                            {announcement.title}
                          </p>
                          <Badge
                            variant={
                              announcement.status === 'PUBLISHED'
                                ? 'success'
                                : 'outline'
                            }
                          >
                            {announcement.status}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {targetDescription(announcement)}
                          {' · '}
                          {formatAcademicDate(announcement.publishedAt)}
                        </p>
                      </div>
                      <Button
                        disabled={pendingId === announcement.id}
                        onClick={() =>
                          void cycleAnnouncementStatus(announcement)
                        }
                        variant="outline"
                      >
                        {announcement.status === 'DRAFT'
                          ? 'Yayınla'
                          : announcement.status === 'PUBLISHED'
                            ? 'Arşivle'
                            : 'Taslağa al'}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">
                  Henüz duyuru oluşturulmadı.
                </p>
              )}
              {announcementCursor ? (
                <Button
                  className="mt-4"
                  onClick={() => void loadMoreAnnouncements()}
                  variant="outline"
                >
                  Daha fazla duyuru yükle
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </main>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-foreground" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

function targetDescription(announcement: Announcement): string {
  if (announcement.audience === 'ENROLLED_STUDENTS') {
    return announcement.course
      ? `Derse kayıtlı öğrenciler: ${announcement.course.code}`
      : 'Ders kaydı';
  }
  return announcement.audience === 'REPRESENTATIVES'
    ? 'Temsilciler'
    : 'Tüm öğrenciler';
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Akademik içerik işlemi tamamlanamadı.';
}
