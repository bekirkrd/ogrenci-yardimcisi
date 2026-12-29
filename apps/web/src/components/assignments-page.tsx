'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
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
import { LearningPageShell } from '@/components/learning-page-shell';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import type {
  AssignmentSubmissionVersion,
  Course,
  CoursePage,
  StudentAssignment,
  StudentAssignmentPage,
  StudentAssignmentStatus,
  SubmissionReceipt,
  SubmissionUploadIntent,
  SubmissionVersionPage,
} from '@/lib/academics';
import { formatAcademicDate } from '@/lib/academics';
import { cn } from '@/lib/utils';

type AssignmentFilters = {
  search: string;
  courseId: string;
  studentStatus: string;
};

const EMPTY_FILTERS: AssignmentFilters = {
  search: '',
  courseId: '',
  studentStatus: '',
};

export function StudentAssignmentsPage() {
  const router = useRouter();
  const [assignments, setAssignments] = useState<StudentAssignment[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseCursor, setCourseCursor] = useState<string | null>(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void apiRequest<CoursePage>('/courses?limit=100&sort=title&direction=asc')
      .then((page) => {
        if (active) {
          setCourses(page.items);
          setCourseCursor(page.nextCursor);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          if (
            requestError instanceof AuthApiError &&
            requestError.status === 401
          ) {
            router.replace('/login');
          } else {
            setError(messageFor(requestError));
          }
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function loadMoreCourses() {
    if (!courseCursor) {
      return;
    }
    try {
      const page = await apiRequest<CoursePage>(
        `/courses?limit=100&sort=title&direction=asc&cursor=${encodeURIComponent(courseCursor)}`,
      );
      setCourses((current) => [...current, ...page.items]);
      setCourseCursor(page.nextCursor);
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    }
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      const params = new URLSearchParams({
        limit: '20',
        sort: 'dueAt',
        direction: 'asc',
      });
      if (filters.search) {
        params.set('search', filters.search);
      }
      if (filters.courseId) {
        params.set('courseId', filters.courseId);
      }
      if (filters.studentStatus) {
        params.set('studentStatus', filters.studentStatus);
      }
      try {
        const page = await apiRequest<StudentAssignmentPage>(
          `/student/assignments?${params}`,
        );
        if (active) {
          setAssignments(page.items);
          setCursor(page.nextCursor);
        }
      } catch (requestError: unknown) {
        if (active) {
          if (
            requestError instanceof AuthApiError &&
            requestError.status === 401
          ) {
            router.replace('/login');
          } else {
            setError(messageFor(requestError));
          }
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
  }, [filters, router]);

  async function loadMore() {
    if (!cursor || loadingMore) {
      return;
    }
    setLoadingMore(true);
    setError('');
    const params = new URLSearchParams({
      limit: '20',
      sort: 'dueAt',
      direction: 'asc',
      cursor,
    });
    if (filters.search) {
      params.set('search', filters.search);
    }
    if (filters.courseId) {
      params.set('courseId', filters.courseId);
    }
    if (filters.studentStatus) {
      params.set('studentStatus', filters.studentStatus);
    }
    try {
      const page = await apiRequest<StudentAssignmentPage>(
        `/student/assignments?${params}`,
      );
      setAssignments((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    } finally {
      setLoadingMore(false);
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setFilters({
      search: search.trim(),
      courseId: filters.courseId,
      studentStatus: filters.studentStatus,
    });
  }

  return (
    <LearningPageShell
      description="Kayıtlı olduğun derslerde yayınlanmış ödevleri ara, durumlarına göre filtrele ve teslimlerini yönet."
      title="Ödevler"
    >
      <form
        className="grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_minmax(12rem,0.8fr)_minmax(12rem,0.8fr)_auto]"
        onSubmit={applyFilters}
      >
        <Field htmlFor="assignment-search" label="Ara">
          <Input
            id="assignment-search"
            maxLength={100}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Ödev adı veya açıklama"
            value={search}
          />
        </Field>
        <Field htmlFor="assignment-course-filter" label="Ders">
          <select
            className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            id="assignment-course-filter"
            onChange={(event) => {
              setLoading(true);
              setError('');
              setFilters((current) => ({
                ...current,
                courseId: event.target.value,
              }));
            }}
            value={filters.courseId}
          >
            <option value="">Tüm derslerim</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.code} · {course.title}
              </option>
            ))}
          </select>
          {courseCursor ? (
            <Button
              className="mt-2"
              onClick={() => void loadMoreCourses()}
              type="button"
              variant="outline"
            >
              Daha fazla ders seçeneği yükle
            </Button>
          ) : null}
        </Field>
        <Field htmlFor="assignment-status-filter" label="Durum">
          <select
            className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            id="assignment-status-filter"
            onChange={(event) => {
              setLoading(true);
              setError('');
              setFilters((current) => ({
                ...current,
                studentStatus: event.target.value,
              }));
            }}
            value={filters.studentStatus}
          >
            <option value="">Tüm durumlar</option>
            <option value="UPCOMING">Yaklaşan</option>
            <option value="SUBMITTED">Teslim edildi</option>
            <option value="OVERDUE">Gecikti</option>
            <option value="GRADED">Değerlendirildi</option>
          </select>
        </Field>
        <Button className="self-end" type="submit">
          Filtrele
        </Button>
      </form>

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Ödev listesi</CardTitle>
          <CardDescription>
            {loading
              ? 'Ödevler yükleniyor…'
              : `${assignments.length} ödev gösteriliyor.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {assignments.length ? (
            <ul className="divide-y divide-border">
              {assignments.map((assignment) => (
                <li className="py-4" key={assignment.id}>
                  <Link
                    className="flex flex-col gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-focus sm:flex-row sm:items-center sm:justify-between"
                    href={`/assignments/${assignment.id}`}
                  >
                    <span className="min-w-0">
                      <span className="block break-words font-semibold text-foreground">
                        {assignment.title}
                      </span>
                      <span className="mt-1 block text-sm text-muted">
                        {assignment.course.code} · {assignment.course.title}
                        {' · Son tarih: '}
                        {assignment.dueAt
                          ? formatAcademicDate(assignment.dueAt)
                          : 'Belirlenmedi'}
                      </span>
                    </span>
                    <Badge variant={statusVariant(assignment.studentStatus)}>
                      {statusLabel(assignment.studentStatus)}
                    </Badge>
                  </Link>
                  {assignment.submission?.grade !== null &&
                  assignment.submission?.grade !== undefined ? (
                    <p className="mt-2 text-sm text-muted">
                      Not: {assignment.submission.grade}/100
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : loading ? (
            <p aria-live="polite" className="text-sm text-muted" role="status">
              Ödevler yükleniyor…
            </p>
          ) : (
            <p className="text-sm text-muted" role="status">
              Filtrelerine uygun yayınlanmış ödev bulunamadı.
            </p>
          )}
          {cursor ? (
            <Button
              className="mt-4"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              variant="outline"
            >
              {loadingMore ? 'Yükleniyor…' : 'Daha fazla ödev yükle'}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </LearningPageShell>
  );
}

export function StudentAssignmentDetailPage() {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const router = useRouter();
  const [assignment, setAssignment] = useState<StudentAssignment | null>(null);
  const [content, setContent] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [versions, setVersions] = useState<AssignmentSubmissionVersion[]>([]);
  const [versionCursor, setVersionCursor] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [filePending, setFilePending] = useState(false);
  const submitting = useRef(false);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAssignment = useCallback(async () => {
    try {
      const result = await apiRequest<StudentAssignment>(
        `/student/assignments/${encodeURIComponent(assignmentId)}`,
      );
      setAssignment(result);
      setContent(result.submission?.content ?? '');
      if (result.submission) {
        const history = await apiRequest<SubmissionVersionPage>(
          `/student/assignments/${encodeURIComponent(assignmentId)}/submission-versions?limit=20`,
        );
        setVersions(history.items);
        setVersionCursor(history.nextCursor);
      } else {
        setVersions([]);
        setVersionCursor(null);
      }
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    } finally {
      setLoading(false);
    }
  }, [assignmentId, router]);

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const result = await apiRequest<StudentAssignment>(
          `/student/assignments/${encodeURIComponent(assignmentId)}`,
        );
        if (!active) {
          return;
        }
        setAssignment(result);
        setContent(result.submission?.content ?? '');
        if (result.submission) {
          const history = await apiRequest<SubmissionVersionPage>(
            `/student/assignments/${encodeURIComponent(assignmentId)}/submission-versions?limit=20`,
          );
          if (active) {
            setVersions(history.items);
            setVersionCursor(history.nextCursor);
          }
        } else {
          setVersions([]);
          setVersionCursor(null);
        }
      } catch (requestError: unknown) {
        if (active) {
          if (
            requestError instanceof AuthApiError &&
            requestError.status === 401
          ) {
            router.replace('/login');
          } else {
            setError(messageFor(requestError));
          }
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
  }, [assignmentId, router]);

  useEffect(() => {
    let active = true;
    const updateTime = () => {
      if (active) {
        setCurrentTime(Date.now());
      }
    };
    const initialTimer = window.setTimeout(updateTime, 0);
    const timer = window.setInterval(updateTime, 30_000);
    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignment) {
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError('');
    setMessage('');
    try {
      const receipt = await apiRequest<SubmissionReceipt>(
        `/student/assignments/${encodeURIComponent(assignment.id)}/submission`,
        { method: 'PUT', body: { content } },
      );
      setMessage(
        `Metin teslimi kaydedildi. Makbuz: ${receipt.receiptId} (sürüm ${receipt.version}).`,
      );
      await loadAssignment();
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  async function submitFiles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignment) {
      return;
    }

    const policy = assignment.fileUploadPolicy;
    const maxFiles = policy?.maxFiles ?? 5;
    const maxFileSizeBytes = policy?.maxFileSizeBytes ?? 20 * 1024 * 1024;
    if (selectedFiles.length === 0 || selectedFiles.length > maxFiles) {
      setError(`Bir ile ${maxFiles} arasında dosya seçmelisin.`);
      return;
    }
    if (selectedFiles.some((file) => file.size > maxFileSizeBytes)) {
      setError(
        `Dosya başına sınır ${Math.ceil(maxFileSizeBytes / 1024 / 1024)} MiB.`,
      );
      return;
    }
    const allowedTypes = policy?.allowedTypes ?? [
      { extension: '.pdf', contentType: 'application/pdf' },
      { extension: '.png', contentType: 'image/png' },
      { extension: '.jpg', contentType: 'image/jpeg' },
      { extension: '.jpeg', contentType: 'image/jpeg' },
      { extension: '.txt', contentType: 'text/plain' },
    ];
    if (
      selectedFiles.some((file) => {
        const extension = `.${file.name.split('.').at(-1)?.toLowerCase() ?? ''}`;
        return !allowedTypes.some(
          (type) =>
            type.extension === extension &&
            type.contentType === mimeTypeForFile(file),
        );
      })
    ) {
      setError('Yalnızca PDF, PNG, JPEG ve TXT dosyaları kabul edilir.');
      return;
    }

    if (submitting.current) return;
    submitting.current = true;
    setFilePending(true);
    setError('');
    setMessage('');
    try {
      const intent = await apiRequest<SubmissionUploadIntent>(
        `/student/assignments/${encodeURIComponent(assignment.id)}/submissions/files`,
        {
          method: 'POST',
          body: {
            description: content.trim() || undefined,
            files: selectedFiles.map((file) => ({
              originalName: file.name,
              contentType: mimeTypeForFile(file),
              sizeBytes: file.size,
            })),
          },
        },
      );

      for (const [index, upload] of intent.files.entries()) {
        const file = selectedFiles[index];
        if (!file) {
          throw new Error('Dosya listesi eşleşmedi; yeniden deneyin.');
        }
        const formData = new FormData();
        for (const [key, value] of Object.entries(upload.upload.fields)) {
          formData.append(key, value);
        }
        formData.append('file', file);
        const response = await fetch(upload.upload.url, {
          method: 'POST',
          body: formData,
          credentials: 'omit',
        });
        if (!response.ok) {
          throw new Error('Dosya güvenli depolamaya yüklenemedi.');
        }
      }

      const receipt = await apiRequest<SubmissionReceipt>(
        `/student/assignments/${encodeURIComponent(assignment.id)}/submissions/versions/${intent.version}/complete`,
        { method: 'POST' },
      );
      setMessage(
        `Dosyalar tarandı ve teslim edildi. Makbuz: ${receipt.receiptId} (sürüm ${receipt.version}).`,
      );
      setSelectedFiles([]);
      setFileInputKey((current) => current + 1);
      await loadAssignment();
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    } finally {
      submitting.current = false;
      setFilePending(false);
    }
  }

  async function loadMoreVersions() {
    if (!assignment || !versionCursor) {
      return;
    }
    try {
      const page = await apiRequest<SubmissionVersionPage>(
        `/student/assignments/${encodeURIComponent(assignment.id)}/submission-versions?limit=20&cursor=${encodeURIComponent(versionCursor)}`,
      );
      setVersions((current) => [...current, ...page.items]);
      setVersionCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function downloadFile(
    version: AssignmentSubmissionVersion,
    fileId: string,
  ) {
    if (!assignment) {
      return;
    }
    try {
      const result = await apiRequest<{ url: string }>(
        `/student/assignments/${encodeURIComponent(assignment.id)}/submissions/versions/${version.version}/files/${encodeURIComponent(fileId)}/download`,
      );
      window.location.assign(result.url);
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace('/login');
      } else {
        setError(messageFor(requestError));
      }
    }
  }

  if (loading) {
    return (
      <main
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-background"
        role="status"
      >
        Ödev yükleniyor…
      </main>
    );
  }

  if (!assignment) {
    return (
      <LearningPageShell
        description="Ödev ayrıntıları yalnızca etkin kaydı bulunan öğrencilere açıktır."
        title="Ödev bulunamadı"
      >
        <Card>
          <CardContent className="space-y-4 p-5 pt-5">
            <p className="text-sm text-danger" role="alert">
              {error || 'Bu ödeve erişim yetkiniz bulunmuyor.'}
            </p>
            <Link
              className={cn(buttonVariants({ variant: 'outline' }))}
              href="/assignments"
            >
              Ödev listesine dön
            </Link>
          </CardContent>
        </Card>
      </LearningPageShell>
    );
  }

  const deadlinePassed =
    assignment.dueAt !== null &&
    currentTime > new Date(assignment.dueAt).getTime();

  return (
    <LearningPageShell
      description={`${assignment.course.code} · ${assignment.course.title}`}
      title={assignment.title}
    >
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
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Açıklama ve son tarih</CardTitle>
            <Badge variant={statusVariant(assignment.studentStatus)}>
              {statusLabel(assignment.studentStatus)}
            </Badge>
          </div>
          <CardDescription>
            Son teslim:{' '}
            {assignment.dueAt
              ? formatAcademicDate(assignment.dueAt)
              : 'Zaman sınırı yok'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
            {assignment.description || 'Bu ödev için ek açıklama bulunmuyor.'}
          </p>
          {assignment.submission?.grade !== null &&
          assignment.submission?.grade !== undefined ? (
            <div className="rounded-xl border border-border bg-surface-muted p-4">
              <p className="font-semibold text-foreground">
                Not: {assignment.submission.grade}/100
              </p>
              {assignment.submission.feedback ? (
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted">
                  {assignment.submission.feedback}
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {assignment.submission ? 'Teslimini güncelle' : 'Ödevini teslim et'}
          </CardTitle>
          <CardDescription>
            Metin veya dosya teslimini son tarihe kadar güncelleyebilirsin; son
            tarihten sonra değişiklik alınmaz. Her güncelleme yeni bir sürüm ve
            makbuz oluşturur.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {assignment.submission ? (
            <p className="mb-3 text-sm text-muted">
              Son teslim zamanı:{' '}
              {formatAcademicDate(assignment.submission.submittedAt)}
            </p>
          ) : null}
          {deadlinePassed ? (
            <p className="mb-3 text-sm text-danger" role="status">
              Son teslim tarihi geçtiği için teslim veya güncelleme yapılamaz.
            </p>
          ) : null}
          <form className="space-y-4" onSubmit={(event) => void submit(event)}>
            <label
              className="block space-y-1.5 text-sm font-medium text-foreground"
              htmlFor="assignment-submission"
            >
              Teslim metni
              <textarea
                className="min-h-48 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                id="assignment-submission"
                maxLength={10000}
                onChange={(event) => setContent(event.target.value)}
                required
                value={content}
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <Button
                disabled={pending || filePending || deadlinePassed || !content.trim()}
                type="submit"
              >
                {pending
                  ? 'Gönderiliyor…'
                  : assignment.submission
                    ? 'Teslimi güncelle'
                    : 'Ödevi teslim et'}
              </Button>
              <Link
                className={cn(buttonVariants({ variant: 'outline' }))}
                href="/assignments"
              >
                Ödev listesine dön
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dosya ile teslim et</CardTitle>
          <CardDescription>
            Dosyalar doğrudan özel depolamaya gönderilir. İndirmeye açılmadan
            önce dosya imzası ve zararlı yazılım taraması yapılır.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted">
            En fazla {assignment.fileUploadPolicy?.maxFiles ?? 5} dosya; her
            dosya en fazla{' '}
            {Math.ceil(
              (assignment.fileUploadPolicy?.maxFileSizeBytes ??
                20 * 1024 * 1024) /
                1024 /
                1024,
            )}{' '}
            MiB. PDF, PNG, JPEG ve TXT kabul edilir.
          </p>
          {deadlinePassed ? (
            <p className="text-sm text-danger" role="status">
              Son teslim tarihi geçtiği için dosya teslimi yapılamaz.
            </p>
          ) : null}
          <form
            className="space-y-4"
            onSubmit={(event) => void submitFiles(event)}
          >
            <label
              className="block space-y-1.5 text-sm font-medium text-foreground"
              htmlFor="assignment-files"
            >
              Dosyaları seç
              <input
                accept={
                  assignment.fileUploadPolicy?.allowedTypes
                    .map((type) => type.extension)
                    .join(',') ?? '.pdf,.png,.jpg,.jpeg,.txt'
                }
                className="block min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-surface-muted file:px-3 file:py-1.5 file:text-sm file:font-semibold"
                id="assignment-files"
                key={fileInputKey}
                multiple
                onChange={(event) => {
                  setSelectedFiles(Array.from(event.currentTarget.files ?? []));
                  setError('');
                }}
                type="file"
              />
            </label>
            {selectedFiles.length ? (
              <ul aria-label="Seçilen dosyalar" className="space-y-1 text-sm">
                {selectedFiles.map((file) => (
                  <li
                    className="break-words text-muted"
                    key={`${file.name}-${file.size}`}
                  >
                    {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MiB
                  </li>
                ))}
              </ul>
            ) : null}
            <Button
              disabled={
                pending || filePending || deadlinePassed || selectedFiles.length === 0
              }
              type="submit"
            >
              {filePending
                ? 'Yükleniyor ve taranıyor…'
                : 'Dosyaları güvenli şekilde teslim et'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {assignment.submission ? (
        <Card>
          <CardHeader>
            <CardTitle>Sürüm geçmişi</CardTitle>
            <CardDescription>
              Her teslim güncellemesi ayrı makbuzla saklanır.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {versions.length ? (
              <ol className="space-y-4">
                {versions.map((version) => (
                  <li
                    className="rounded-xl border border-border p-4"
                    key={version.id}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-foreground">
                        Sürüm {version.version}
                      </p>
                      <Badge
                        variant={
                          version.status === 'READY' ? 'success' : 'outline'
                        }
                      >
                        {submissionVersionStatusLabel(version.status)}
                      </Badge>
                    </div>
                    {version.status === 'UPLOADING' && (
                      <p className="mt-2 text-sm text-muted">
                        Teslim henüz tamamlanmadı. Yükleme kesildiyse başlangıçtan
                        10 dakika sonra dosyayı yeniden seçip gönderebilirsin.
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted">
                      Makbuz: {version.id} ·{' '}
                      {formatAcademicDate(version.submittedAt)}
                    </p>
                    {version.description ? (
                      <p className="mt-3 whitespace-pre-wrap break-words text-sm text-foreground">
                        {version.description}
                      </p>
                    ) : null}
                    {version.files.length ? (
                      <ul className="mt-3 space-y-2">
                        {version.files.map((file) => (
                          <li
                            className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                            key={file.id}
                          >
                            <span className="break-words text-muted">
                              {file.originalName} ·{' '}
                              {(file.sizeBytes / 1024 / 1024).toFixed(2)} MiB
                              {' · '}
                              {submissionFileStatusLabel(file.status)}
                            </span>
                            {version.status === 'READY' &&
                            file.status === 'AVAILABLE' ? (
                              <Button
                                onClick={() =>
                                  void downloadFile(version, file.id)
                                }
                                type="button"
                                variant="outline"
                              >
                                Dosyayı indir
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted">
                Henüz teslim sürümü bulunmuyor.
              </p>
            )}
            {versionCursor ? (
              <Button
                className="mt-4"
                onClick={() => void loadMoreVersions()}
                type="button"
                variant="outline"
              >
                Daha fazla sürüm yükle
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </LearningPageShell>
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

function statusLabel(status: StudentAssignmentStatus): string {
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

function statusVariant(
  status: StudentAssignmentStatus,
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

function mimeTypeForFile(file: File): string {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  const supported: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    txt: 'text/plain',
  };
  return supported[extension ?? ''] ?? file.type;
}

function submissionVersionStatusLabel(
  status: AssignmentSubmissionVersion['status'],
): string {
  switch (status) {
    case 'UPLOADING':
      return 'Yükleniyor';
    case 'SCANNING':
      return 'Taranıyor';
    case 'REJECTED':
      return 'Reddedildi';
    default:
      return 'Hazır';
  }
}

function submissionFileStatusLabel(
  status: AssignmentSubmissionVersion['files'][number]['status'],
): string {
  switch (status) {
    case 'PENDING_UPLOAD':
      return 'Yükleme bekleniyor';
    case 'REJECTED':
      return 'Reddedildi';
    default:
      return 'Taramadan geçti';
  }
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Ödev işlemi tamamlanamadı.';
}
