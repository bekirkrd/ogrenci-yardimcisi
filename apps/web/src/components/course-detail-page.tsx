'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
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
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import type {
  Course,
  CourseAssignment,
  CourseAssignmentPage,
} from '@/lib/academics';
import { formatAcademicDate } from '@/lib/academics';
import { cn } from '@/lib/utils';

export function CourseDetailPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [assignments, setAssignments] = useState<CourseAssignment[]>([]);
  const [assignmentCursor, setAssignmentCursor] = useState<string | null>(null);
  const [loadingMoreAssignments, setLoadingMoreAssignments] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const [result, assignmentPage] = await Promise.all([
          apiRequest<Course>(`/courses/${encodeURIComponent(courseId)}`),
          apiRequest<CourseAssignmentPage>(
            `/courses/${encodeURIComponent(courseId)}/assignments?limit=20`,
          ),
        ]);
        if (active) {
          setCourse(result);
          setAssignments(assignmentPage.items);
          setAssignmentCursor(assignmentPage.nextCursor);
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
  }, [courseId, retryCount, router]);

  async function leaveCourse() {
    setPending(true);
    setError('');
    try {
      await apiRequest(`/courses/${encodeURIComponent(courseId)}/enrollment`, {
        method: 'DELETE',
      });
      router.push('/courses');
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
      setPending(false);
    }
  }

  async function loadMoreAssignments() {
    if (!assignmentCursor || loadingMoreAssignments) {
      return;
    }

    setLoadingMoreAssignments(true);
    setError('');
    try {
      const params = new URLSearchParams({
        cursor: assignmentCursor,
        limit: '20',
      });
      const page = await apiRequest<CourseAssignmentPage>(
        `/courses/${encodeURIComponent(courseId)}/assignments?${params}`,
      );
      setAssignments((current) => [...current, ...page.items]);
      setAssignmentCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setLoadingMoreAssignments(false);
    }
  }

  if (loading) {
    return (
      <main
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-background"
        role="status"
      >
        Dersi yükleniyor…
      </main>
    );
  }

  if (!course) {
    return (
      <LearningPageShell
        description="Ders ayrıntıları yalnızca etkin kaydı bulunan öğrencilere açıktır."
        title="Ders bulunamadı"
      >
        <Card>
          <CardContent className="space-y-4 p-5 pt-5">
            <p className="text-sm text-danger" role="alert">
              {error || 'Bu derse erişim yetkiniz bulunmuyor.'}
            </p>
            <Button
              onClick={() => {
                setLoading(true);
                setRetryCount((count) => count + 1);
              }}
              variant="outline"
            >
              Yeniden dene
            </Button>
            <Link
              className={cn(buttonVariants({ variant: 'outline' }))}
              href="/courses"
            >
              Derslerime dön
            </Link>
          </CardContent>
        </Card>
      </LearningPageShell>
    );
  }

  return (
    <LearningPageShell
      description={`${course.code} · ${course.title}`}
      title={course.title}
    >
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{course.code}</CardTitle>
            <CardDescription>
              {course.description || 'Bu ders için ek açıklama bulunmuyor.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted">
              Ders kataloğuna eklenme: {formatAcademicDate(course.createdAt)}
            </p>
            <Link
              className={cn(buttonVariants({ variant: 'outline' }))}
              href="/announcements"
            >
              Ders duyurularını görüntüle
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>İlgili ödevler</CardTitle>
            <CardDescription>Bu ders için yayınlanmış ödevler.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {assignments.length ? (
              <ul className="space-y-2">
                {assignments.map((assignment) => (
                  <li
                    className="rounded-lg border border-border p-3"
                    key={assignment.id}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        className="font-medium text-foreground underline-offset-4 hover:underline"
                        href={`/assignments/${assignment.id}`}
                      >
                        {assignment.title}
                      </Link>
                      <Badge
                        variant={courseAssignmentVariant(
                          assignment.studentStatus,
                        )}
                      >
                        {courseAssignmentStatus(assignment.studentStatus)}
                      </Badge>
                    </div>
                    {assignment.description ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-muted">
                        {assignment.description}
                      </p>
                    ) : null}
                    <p className="mt-2 text-sm text-muted">
                      Son tarih:{' '}
                      {assignment.dueAt
                        ? formatAcademicDate(assignment.dueAt)
                        : 'Belirlenmedi'}
                    </p>
                    {assignment.submission?.grade !== null &&
                    assignment.submission?.grade !== undefined ? (
                      <p className="mt-1 text-sm text-muted">
                        Not: {assignment.submission.grade}/100
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted" role="status">
                Bu ders için henüz yayınlanmış ödev bulunmuyor.
              </p>
            )}
            {assignmentCursor ? (
              <Button
                disabled={loadingMoreAssignments}
                onClick={() => void loadMoreAssignments()}
                variant="outline"
              >
                {loadingMoreAssignments
                  ? 'Yükleniyor…'
                  : 'Daha fazla ödev yükle'}
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link
          className={cn(buttonVariants({ variant: 'outline' }))}
          href="/courses"
        >
          Derslerime dön
        </Link>
        <Button
          disabled={pending}
          onClick={() => void leaveCourse()}
          variant="destructive"
        >
          {pending ? 'İşleniyor…' : 'Ders kaydından ayrıl'}
        </Button>
      </div>
    </LearningPageShell>
  );
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Ders işlemi tamamlanamadı.';
}

function courseAssignmentStatus(
  status: CourseAssignment['studentStatus'],
): string {
  switch (status) {
    case 'SUBMITTED':
      return 'Teslim edildi';
    case 'OVERDUE':
      return 'Gecikti';
    case 'GRADED':
      return 'Değerlendirildi';
    default:
      return 'Yaklaşan';
  }
}

function courseAssignmentVariant(
  status: CourseAssignment['studentStatus'],
): 'success' | 'warning' | 'destructive' | 'outline' {
  if (status === 'GRADED') {
    return 'success';
  }
  if (status === 'OVERDUE') {
    return 'destructive';
  }
  if (status === 'SUBMITTED') {
    return 'warning';
  }
  return 'outline';
}
