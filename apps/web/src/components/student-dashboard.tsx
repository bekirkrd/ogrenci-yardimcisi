'use client';

import {
  Bell,
  BookOpen,
  CalendarDays,
  CircleAlert,
  ClipboardCheck,
  ListChecks,
  LoaderCircle,
  MessageCircle,
  Plus,
  RotateCw,
  Settings2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AppNavigation } from '@/components/app-navigation';
import { ThemeToggle } from '@/components/theme-toggle';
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
import type {
  Announcement,
  Course,
  StudentAssignmentStatus,
} from '@/lib/academics';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';

type StudentTodo = {
  id: string;
  title: string;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type TodoPage = {
  items: StudentTodo[];
  nextCursor: string | null;
};

type DashboardCourse = Pick<Course, 'id' | 'code' | 'title'>;

type DashboardAssignment = {
  id: string;
  title: string;
  dueAt: string | null;
  course: DashboardCourse;
  studentStatus: StudentAssignmentStatus;
};

type DashboardCalendarItem =
  | (StudentTodo & { id: string; kind: 'TODO'; todoId: string })
  | {
      id: string;
      title: string;
      dueAt: string;
      kind: 'ASSIGNMENT';
      assignmentId: string;
      course: DashboardCourse;
    };

type DashboardData = {
  profile: { displayName: string | null };
  assignments: {
    available: boolean;
    upcoming: DashboardAssignment[];
    upcomingCount: number;
    overdue: DashboardAssignment[];
    overdueCount: number;
  };
  announcements: { available: boolean; recent: Announcement[] };
  courses: { available: boolean; items: DashboardCourse[]; count: number };
  support: { available: boolean; openCount: number | null; recent: unknown[] };
  calendar: { available: boolean; items: DashboardCalendarItem[] };
  todos: {
    available: boolean;
    items: StudentTodo[];
    openCount: number;
    overdueCount: number;
  };
};

export function StudentDashboard() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [todos, setTodos] = useState<StudentTodo[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [summary, page] = await Promise.all([
        apiRequest<DashboardData>('/student/dashboard'),
        apiRequest<TodoPage>('/student/todos?limit=20'),
      ]);
      setDashboard(summary);
      setTodos(page.items);
      setNextCursor(page.nextCursor);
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
        const [summary, page] = await Promise.all([
          apiRequest<DashboardData>('/student/dashboard'),
          apiRequest<TodoPage>('/student/todos?limit=20'),
        ]);
        if (active) {
          setDashboard(summary);
          setTodos(page.items);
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

  async function addTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    try {
      const todo = await apiRequest<StudentTodo>('/student/todos', {
        method: 'POST',
        body: {
          title: title.trim(),
          ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
        },
      });
      setTodos((current) => [todo, ...current]);
      setTitle('');
      setDueAt('');
      setMessage('Görev listenize eklendi.');
      await refreshSummary();
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function toggleTodo(todo: StudentTodo) {
    setPending(true);
    setError('');
    setMessage('');
    try {
      const updated = await apiRequest<StudentTodo>(
        `/student/todos/${todo.id}`,
        {
          method: 'PATCH',
          body: { completed: !todo.completedAt },
        },
      );
      setTodos((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      await refreshSummary();
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function loadMoreTodos() {
    if (!nextCursor) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const page = await apiRequest<TodoPage>(
        `/student/todos?limit=20&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setTodos((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function refreshSummary() {
    const summary = await apiRequest<DashboardData>('/student/dashboard');
    setDashboard(summary);
  }

  if (loading) {
    return (
      <main
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-background"
        role="status"
      >
        <span className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
          Öğrenci paneli yükleniyor…
        </span>
      </main>
    );
  }

  if (!dashboard) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-5 pt-5">
            <p className="text-sm text-danger" role="alert">
              {error || 'Öğrenci paneli yüklenemedi.'}
            </p>
            <Button
              className="w-full"
              onClick={() => void loadDashboard()}
              variant="outline"
            >
              <RotateCw aria-hidden="true" className="size-4" />
              Yeniden dene
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const firstName = dashboard.profile.displayName?.trim() || 'öğrenci';

  return (
    <div className="min-h-screen bg-background">
      <a
        className="sr-only z-[100] rounded-lg bg-surface p-3 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        href="#main-content"
      >
        Ana içeriğe geç
      </a>
      <AppNavigation role="STUDENT" />
      <div className="min-h-screen md:pl-64">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
            <div className="min-w-0 pl-12 md:pl-0">
              <p className="truncate text-sm font-semibold text-foreground">
                Öğrenci Yardımcısı
              </p>
              <p className="hidden text-xs text-muted sm:block">
                Kişisel öğrenme alanın
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                className={cn(
                  buttonVariants({ variant: 'outline' }),
                  'hidden sm:inline-flex',
                )}
                href="/account"
              >
                Hesap güvenliği
              </Link>
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main
          className="mx-auto flex w-full max-w-[1440px] flex-col gap-8 px-4 py-7 sm:px-6 sm:py-9 lg:gap-10 lg:px-10"
          id="main-content"
        >
          <section
            aria-labelledby="overview-title"
            className="scroll-mt-24"
            id="overview"
          >
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <Badge>
                <ListChecks aria-hidden="true" className="size-3.5" />
                Kişisel panel
              </Badge>
              <span className="text-xs text-muted">
                Derslerin ve hedeflendiğin duyurular burada görüntülenir.
              </span>
            </div>
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1
                  className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                  id="overview-title"
                >
                  Merhaba, {firstName}
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">
                  Kişisel görevlerini ve önümüzdeki haftanın takvimini buradan
                  takip et.
                </p>
              </div>
              <Link
                className={cn(
                  buttonVariants({ variant: 'secondary' }),
                  'shrink-0',
                )}
                href="/settings/notifications"
              >
                <Settings2 aria-hidden="true" className="size-4" />
                Bildirim tercihleri
              </Link>
            </div>

            <Feedback error={error} message={message} />

            <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
              <MetricCard
                icon={BookOpen}
                label="Kayıtlı ders"
                value={dashboard.courses.count}
              />
              <MetricCard
                icon={ListChecks}
                label="Açık görev"
                value={dashboard.todos.openCount}
              />
              <MetricCard
                icon={CircleAlert}
                label="Geciken kişisel görev"
                value={dashboard.todos.overdueCount}
              />
              <MetricCard
                icon={ClipboardCheck}
                label="Bekleyen ödev"
                value={dashboard.assignments.upcomingCount + dashboard.assignments.overdueCount}
              />
              <div className="col-span-2 sm:col-span-1">
                <MetricCard
                  icon={MessageCircle}
                  label="Destek"
                  value={dashboard.support.openCount ?? 0}
                />
              </div>
            </div>
          </section>

          <section aria-labelledby="courses-title" className="scroll-mt-24">
            <SectionHeading
              description="Yalnızca etkin kaydın bulunan dersler gösterilir."
              id="courses-title"
              title="Derslerim"
            />
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle>Kayıtlı dersler</CardTitle>
                  <CardDescription className="mt-1">
                    Ders ayrıntılarını açmak için bir ders seç.
                  </CardDescription>
                </div>
                <Link
                  className={cn(buttonVariants({ variant: 'outline' }))}
                  href="/courses"
                >
                  Tüm dersler
                </Link>
              </CardHeader>
              <CardContent>
                {dashboard.courses.items.length ? (
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {dashboard.courses.items.map((course) => (
                      <li key={course.id}>
                        <Link
                          className="block rounded-xl border border-border p-4 outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus"
                          href={`/courses/${encodeURIComponent(course.id)}`}
                        >
                          <span className="text-xs font-semibold text-muted">
                            {course.code}
                          </span>
                          <span className="mt-1 block font-semibold text-foreground">
                            {course.title}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="space-y-3">
                    <EmptyState
                      description="Ders kataloğuna giderek etkin bir derse kayıt olabilirsin."
                      icon={BookOpen}
                      title="Henüz kayıtlı ders yok"
                    />
                    <Link
                      className={cn(buttonVariants({ variant: 'secondary' }))}
                      href="/courses"
                    >
                      Ders kataloğunu aç
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="assignments-title"
            className="scroll-mt-24"
            id="assignments"
          >
            <SectionHeading
              description="Yayınlanmış ödevler ve ders duyuruları hesabına göre gösterilir."
              id="assignments-title"
              title="Ödevler ve duyurular"
            />
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-4">
                  <div>
                    <CardTitle>Ödevlerin</CardTitle>
                    <CardDescription className="mt-1">
                      {dashboard.assignments.upcomingCount} yaklaşan ·{' '}
                      {dashboard.assignments.overdueCount} geciken
                    </CardDescription>
                  </div>
                  <Link
                    className={cn(buttonVariants({ variant: 'outline' }))}
                    href="/assignments"
                  >
                    Tüm ödevler
                  </Link>
                </CardHeader>
                <CardContent className="space-y-5">
                  {dashboard.assignments.overdue.length ? (
                    <div>
                      <h3 className="mb-2 text-sm font-semibold text-danger">
                        Geciken ödevler
                      </h3>
                      <ul className="space-y-2">
                        {dashboard.assignments.overdue.map((assignment) => (
                          <li key={assignment.id}>
                            <Link
                              className="block rounded-xl border border-border p-3 outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus"
                              href={`/assignments/${assignment.id}`}
                            >
                              <span className="block break-words text-sm font-semibold text-foreground">
                                {assignment.title}
                              </span>
                              <span className="mt-1 block text-xs text-muted">
                                {assignment.course.code}
                                {' · Son tarih: '}
                                {assignment.dueAt
                                  ? formatDate(assignment.dueAt)
                                  : 'Belirtilmedi'}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {dashboard.assignments.upcoming.length ? (
                    <div>
                      <h3 className="mb-2 text-sm font-semibold text-foreground">
                        Yaklaşan ödevler
                      </h3>
                      <ul className="space-y-2">
                        {dashboard.assignments.upcoming.map((assignment) => (
                          <li key={assignment.id}>
                            <Link
                              className="block rounded-xl border border-border p-3 outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus"
                              href={`/assignments/${assignment.id}`}
                            >
                              <span className="block break-words text-sm font-semibold text-foreground">
                                {assignment.title}
                              </span>
                              <span className="mt-1 block text-xs text-muted">
                                {assignment.course.code}
                                {' · Son tarih: '}
                                {assignment.dueAt
                                  ? formatDate(assignment.dueAt)
                                  : 'Belirtilmedi'}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {!dashboard.assignments.upcoming.length &&
                  !dashboard.assignments.overdue.length ? (
                    <EmptyState
                      description="Şu anda teslim bekleyen yayınlanmış bir ödev bulunmuyor."
                      icon={ClipboardCheck}
                      title="Ödev bulunmuyor"
                    />
                  ) : null}
                </CardContent>
              </Card>
              <Card id="announcements">
                <CardHeader className="flex-row items-start justify-between gap-4">
                  <div>
                    <CardTitle>Son duyurular</CardTitle>
                    <CardDescription className="mt-1">
                      Hedef kitlene ve etkin ders kayıtlarına göre filtrelenir.
                    </CardDescription>
                  </div>
                  <Link
                    aria-label="Tüm duyuruları görüntüle"
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'icon' }),
                    )}
                    href="/announcements"
                  >
                    <Bell aria-hidden="true" className="size-4" />
                  </Link>
                </CardHeader>
                <CardContent>
                  {dashboard.announcements.recent.length ? (
                    <ul className="space-y-2">
                      {dashboard.announcements.recent.map((announcement) => (
                        <li key={announcement.id}>
                          <Link
                            className="block rounded-xl border border-border p-3 outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus"
                            href="/announcements"
                          >
                            <span className="block break-words text-sm font-semibold text-foreground">
                              {announcement.title}
                            </span>
                            <time
                              className="mt-1 block text-xs text-muted"
                              dateTime={announcement.publishedAt ?? undefined}
                            >
                              {announcement.publishedAt
                                ? formatDate(announcement.publishedAt)
                                : 'Yayın zamanı belirtilmedi'}
                            </time>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState
                      description="Hedef kitlene uygun yeni bir duyuru yok."
                      icon={Bell}
                      title="Duyuru bulunmuyor"
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </section>

          <section
            aria-labelledby="calendar-title"
            className="scroll-mt-24"
            id="calendar"
          >
            <SectionHeading
              description="Kişisel görevler ve kayıtlı olduğun derslerdeki yaklaşan ödev teslim tarihleri."
              id="calendar-title"
              title="Takvim özeti"
            />
            <Card>
              <CardHeader>
                <CardTitle>Önümüzdeki 7 gün</CardTitle>
                <CardDescription>
                  Görev ve ödevler tarihe göre sıralanır.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {dashboard.calendar.items.length ? (
                  <ul className="space-y-2">
                    {dashboard.calendar.items.map((item) => (
                      <li
                        className="flex flex-col gap-1 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                        key={item.id}
                      >
                        {item.kind === 'ASSIGNMENT' ? (
                          <Link
                            className="font-medium text-foreground underline-offset-4 hover:underline"
                            href={`/assignments/${item.assignmentId}`}
                          >
                            {item.title}
                            <span className="ml-2 text-xs text-muted">
                              {item.course.code} · Ödev
                            </span>
                          </Link>
                        ) : (
                          <span className="font-medium text-foreground">
                            {item.title}
                          </span>
                        )}
                        <time
                          className="text-sm text-muted"
                          dateTime={item.dueAt ?? undefined}
                        >
                          {item.dueAt
                            ? formatDate(item.dueAt)
                            : 'Tarih belirtilmedi'}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    description="Önümüzdeki yedi güne ait kişisel görev bulunmuyor."
                    icon={CalendarDays}
                    title="Takvim sakin"
                  />
                )}
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="todos-title"
            className="scroll-mt-24"
            id="todos"
          >
            <SectionHeading
              description="Görevler yalnızca hesabına kaydedilir. Liste cursor pagination ile yüklenir."
              id="todos-title"
              title="Yapılacaklar listesi"
            />
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-4">
                  <div>
                    <CardTitle>Görevlerin</CardTitle>
                    <CardDescription className="mt-1">
                      Tamamlanan görevleri yeniden açabilir, son tarih
                      ekleyebilirsin.
                    </CardDescription>
                  </div>
                  <Badge variant="outline">{todos.length} listeleniyor</Badge>
                </CardHeader>
                <CardContent>
                  {todos.length ? (
                    <ul className="space-y-2">
                      {todos.map((todo) => (
                        <li
                          className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center"
                          key={todo.id}
                        >
                          <label className="flex min-w-0 flex-1 items-start gap-3">
                            <input
                              aria-label={`${todo.title} görevini ${todo.completedAt ? 'yeniden aç' : 'tamamlandı olarak işaretle'}`}
                              checked={Boolean(todo.completedAt)}
                              className="mt-1 size-4 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                              disabled={pending}
                              onChange={() => void toggleTodo(todo)}
                              type="checkbox"
                            />
                            <span
                              className={cn(
                                'min-w-0 text-sm font-medium text-foreground',
                                todo.completedAt && 'text-muted line-through',
                              )}
                            >
                              {todo.title}
                              {todo.dueAt ? (
                                <span className="mt-1 block text-xs font-normal text-muted">
                                  Son tarih: {formatDate(todo.dueAt)}
                                </span>
                              ) : null}
                            </span>
                          </label>
                          {todo.completedAt ? (
                            <Badge variant="success">Tamamlandı</Badge>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState
                      description="İlk görevini ekleyerek kişisel listeni oluşturmaya başlayabilirsin."
                      icon={ListChecks}
                      title="Henüz görev yok"
                    />
                  )}
                  {nextCursor ? (
                    <Button
                      className="mt-4 w-full"
                      disabled={pending}
                      onClick={() => void loadMoreTodos()}
                      variant="outline"
                    >
                      Daha fazla görev yükle
                    </Button>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Görev ekle</CardTitle>
                  <CardDescription>
                    Kısa ve anlaşılır bir başlık yaz.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={addTodo}>
                    <div className="space-y-1.5">
                      <label
                        className="text-sm font-medium text-foreground"
                        htmlFor="todo-title"
                      >
                        Görev
                      </label>
                      <Input
                        autoComplete="off"
                        id="todo-title"
                        maxLength={120}
                        onChange={(event) => setTitle(event.target.value)}
                        required
                        value={title}
                      />
                      <p className="text-xs text-muted">
                        En fazla 120 karakter.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <label
                        className="text-sm font-medium text-foreground"
                        htmlFor="todo-due-at"
                      >
                        Son tarih{' '}
                        <span className="font-normal text-muted">
                          (isteğe bağlı)
                        </span>
                      </label>
                      <Input
                        id="todo-due-at"
                        onChange={(event) => setDueAt(event.target.value)}
                        type="datetime-local"
                        value={dueAt}
                      />
                    </div>
                    <Button className="w-full" disabled={pending} type="submit">
                      <Plus aria-hidden="true" className="size-4" />
                      {pending ? 'Kaydediliyor…' : 'Görevi ekle'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </section>

          <section
            aria-labelledby="support-title"
            className="scroll-mt-24"
            id="support"
          >
            <SectionHeading
              description="Açık taleplerini takip et veya yeni bir soru gönder."
              id="support-title"
              title="Destek özeti"
            />
            <Link
              href="/support"
              className="inline-flex min-h-11 items-center text-primary underline"
            >
              Destek taleplerim ({dashboard.support.openCount ?? 0} açık)
            </Link>
          </section>

          <footer className="flex flex-col gap-3 border-t border-border pt-5 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>
              Öğrenci paneli · Kişisel görevlerin hesabına özel olarak saklanır.
            </span>
            <Link
              className="min-h-11 self-start font-medium text-primary underline-offset-4 hover:underline sm:self-auto"
              href="/design-system"
            >
              Tasarım sistemi
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof ListChecks;
  label: string;
  value: number | string;
}) {
  return (
    <Card className="h-full">
      <CardContent className="flex items-start justify-between gap-2 p-3.5 pt-3.5 sm:gap-4 sm:p-5 sm:pt-5">
        <div className="min-w-0">
          <p className="break-words text-xs font-medium text-muted sm:text-sm">
            {label}
          </p>
          <p className="mt-2 text-xl font-bold text-foreground sm:mt-3 sm:text-2xl">
            {value}
          </p>
        </div>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:size-10">
          <Icon aria-hidden="true" className="size-4 sm:size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

function SectionHeading({
  description,
  id,
  title,
}: {
  description: string;
  id: string;
  title: string;
}) {
  return (
    <div className="mb-5 max-w-2xl">
      <h2
        className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
        id={id}
      >
        {title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
    </div>
  );
}

function EmptyState({
  description,
  icon: Icon,
  title,
}: {
  description: string;
  icon: typeof ListChecks;
  title: string;
}) {
  return (
    <div className="flex min-h-36 flex-col items-center justify-center px-5 py-8 text-center">
      <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-surface-muted text-muted">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-5 text-muted">
        {description}
      </p>
    </div>
  );
}

function Feedback({ error, message }: { error: string; message: string }) {
  return (
    <>
      {error ? (
        <p
          aria-live="assertive"
          className="mt-4 rounded-xl bg-danger/10 p-3 text-sm text-danger"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          aria-live="polite"
          className="mt-4 rounded-xl bg-teal/10 p-3 text-sm text-foreground"
          role="status"
        >
          {message}
        </p>
      ) : null}
    </>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function toMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
