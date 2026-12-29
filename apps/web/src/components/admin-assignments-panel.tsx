'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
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
import { apiRequest } from '@/lib/auth-api';
import {
  type AdminAssignmentSubmission,
  type Assignment,
  type AssignmentPage,
  type AssignmentStatus,
  type AssignmentSubmissionPage,
  type AssignmentSubmissionVersion,
  type Course,
  type SubmissionVersionPage,
  formatAcademicDate,
} from '@/lib/academics';

type AssignmentForm = {
  courseId: string;
  title: string;
  description: string;
  dueAt: string;
  publishedAt: string;
  status: AssignmentStatus;
};

const EMPTY_FORM: AssignmentForm = {
  courseId: '',
  title: '',
  description: '',
  dueAt: '',
  publishedAt: '',
  status: 'DRAFT',
};

export function AdminAssignmentsPanel({
  courses,
  canLoadMoreCourses,
  onLoadMoreCourses,
}: {
  courses: Course[];
  canLoadMoreCourses: boolean;
  onLoadMoreCourses: () => Promise<void>;
}) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [form, setForm] = useState<AssignmentForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [submissions, setSubmissions] = useState<AdminAssignmentSubmission[]>(
    [],
  );
  const [versionHistory, setVersionHistory] = useState<
    Record<string, SubmissionVersionPage>
  >({});
  const [submissionCursor, setSubmissionCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [pendingId, setPendingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAssignments = useCallback(async () => {
    try {
      const page = await apiRequest<AssignmentPage>(
        '/admin/assignments?limit=100&sort=dueAt&direction=asc',
      );
      setAssignments(page.items);
      setCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const page = await apiRequest<AssignmentPage>(
          '/admin/assignments?limit=100&sort=dueAt&direction=asc',
        );
        if (active) {
          setAssignments(page.items);
          setCursor(page.nextCursor);
        }
      } catch (requestError: unknown) {
        if (active) {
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
  }, []);

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setMessage('');
    const body = {
      ...(editingId ? {} : { courseId: form.courseId }),
      title: form.title,
      description: form.description,
      dueAt: toUtc(form.dueAt),
      publishedAt: toUtc(form.publishedAt),
      status: form.status,
    };

    try {
      await apiRequest(
        editingId
          ? `/admin/assignments/${encodeURIComponent(editingId)}`
          : '/admin/assignments',
        { method: editingId ? 'PATCH' : 'POST', body },
      );
      setForm(EMPTY_FORM);
      setEditingId('');
      setMessage(editingId ? 'Ödev güncellendi.' : 'Ödev oluşturuldu.');
      await loadAssignments();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPending(false);
    }
  }

  async function changeStatus(assignment: Assignment) {
    const status: AssignmentStatus =
      assignment.status === 'DRAFT'
        ? 'PUBLISHED'
        : assignment.status === 'PUBLISHED'
          ? 'ARCHIVED'
          : 'DRAFT';
    setPendingId(assignment.id);
    setError('');
    try {
      await apiRequest(
        `/admin/assignments/${encodeURIComponent(assignment.id)}`,
        { method: 'PATCH', body: { status } },
      );
      await loadAssignments();
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  async function openSubmissions(assignmentId: string) {
    setSelectedId(assignmentId);
    setVersionHistory({});
    setError('');
    try {
      const page = await apiRequest<AssignmentSubmissionPage>(
        `/admin/assignments/${encodeURIComponent(assignmentId)}/submissions?limit=20`,
      );
      setSubmissions(page.items);
      setSubmissionCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
      setSubmissions([]);
      setSubmissionCursor(null);
    }
  }

  async function loadVersionHistory(submission: AdminAssignmentSubmission) {
    if (versionHistory[submission.id]) {
      setVersionHistory((current) => {
        const next = { ...current };
        delete next[submission.id];
        return next;
      });
      return;
    }
    try {
      const page = await apiRequest<SubmissionVersionPage>(
        `/admin/assignments/${encodeURIComponent(submission.assignmentId)}/submissions/${encodeURIComponent(submission.studentId)}/versions?limit=20`,
      );
      setVersionHistory((current) => ({
        ...current,
        [submission.id]: page,
      }));
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function loadMoreVersions(submission: AdminAssignmentSubmission) {
    const history = versionHistory[submission.id];
    if (!history?.nextCursor) {
      return;
    }
    try {
      const page = await apiRequest<SubmissionVersionPage>(
        `/admin/assignments/${encodeURIComponent(submission.assignmentId)}/submissions/${encodeURIComponent(submission.studentId)}/versions?limit=20&cursor=${encodeURIComponent(history.nextCursor)}`,
      );
      setVersionHistory((current) => ({
        ...current,
        [submission.id]: {
          items: [...(current[submission.id]?.items ?? []), ...page.items],
          nextCursor: page.nextCursor,
        },
      }));
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function downloadSubmissionFile(
    submission: AdminAssignmentSubmission,
    version: AssignmentSubmissionVersion,
    fileId: string,
  ) {
    try {
      const result = await apiRequest<{ url: string }>(
        `/admin/assignments/${encodeURIComponent(submission.assignmentId)}/submissions/${encodeURIComponent(submission.studentId)}/versions/${version.version}/files/${encodeURIComponent(fileId)}/download`,
      );
      window.location.assign(result.url);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function loadMoreAssignments() {
    if (!cursor) {
      return;
    }
    setError('');
    try {
      const page = await apiRequest<AssignmentPage>(
        `/admin/assignments?limit=100&sort=dueAt&direction=asc&cursor=${encodeURIComponent(cursor)}`,
      );
      setAssignments((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function loadMoreSubmissions() {
    if (!selectedId || !submissionCursor) {
      return;
    }
    setError('');
    try {
      const page = await apiRequest<AssignmentSubmissionPage>(
        `/admin/assignments/${encodeURIComponent(selectedId)}/submissions?limit=20&cursor=${encodeURIComponent(submissionCursor)}`,
      );
      setSubmissions((current) => [...current, ...page.items]);
      setSubmissionCursor(page.nextCursor);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    }
  }

  async function saveGrade(
    event: FormEvent<HTMLFormElement>,
    submission: AdminAssignmentSubmission,
  ) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const grade = Number(formData.get('grade'));
    const feedback = String(formData.get('feedback') ?? '');
    setPendingId(submission.id);
    setError('');
    setMessage('');
    try {
      await apiRequest(
        `/admin/assignments/${encodeURIComponent(submission.assignmentId)}/submissions/${encodeURIComponent(submission.studentId)}/grade`,
        { method: 'PATCH', body: { grade, feedback } },
      );
      setMessage('Not ve geri bildirim kaydedildi.');
      await openSubmissions(submission.assignmentId);
    } catch (requestError: unknown) {
      setError(messageFor(requestError));
    } finally {
      setPendingId('');
    }
  }

  function editAssignment(assignment: Assignment) {
    setEditingId(assignment.id);
    setForm({
      courseId: assignment.course.id,
      title: assignment.title,
      description: assignment.description ?? '',
      dueAt: toLocalInput(assignment.dueAt),
      publishedAt: toLocalInput(assignment.publishedAt),
      status: assignment.status,
    });
    setMessage('');
    setError('');
  }

  return (
    <section aria-labelledby="admin-assignments-title" className="space-y-5">
      <div>
        <h2
          className="text-2xl font-bold tracking-tight text-foreground"
          id="admin-assignments-title"
        >
          Ödev yönetimi
        </h2>
        <p className="mt-1 text-sm text-muted">
          Ödevler arşivlenerek saklanır. Son tarih değişiklikleri denetim
          kaydına alınır.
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

      <Card>
        <CardHeader>
          <CardTitle>{editingId ? 'Ödevi düzenle' : 'Ödev oluştur'}</CardTitle>
          <CardDescription>
            Son tarih boş bırakılırsa teslim için zaman sınırı uygulanmaz.
            Yayınlanmış ödevlerde son tarih yayın zamanından sonra olmalıdır.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(event) => void saveAssignment(event)}
          >
            {!editingId ? (
              <Field htmlFor="assignment-course" label="Ders">
                <select
                  className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                  id="assignment-course"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      courseId: event.target.value,
                    }))
                  }
                  required
                  value={form.courseId}
                >
                  <option value="">Ders seçin</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} · {course.title}
                    </option>
                  ))}
                </select>
                {canLoadMoreCourses ? (
                  <Button
                    className="mt-2"
                    onClick={() => void onLoadMoreCourses()}
                    type="button"
                    variant="outline"
                  >
                    Daha fazla ders seçeneği yükle
                  </Button>
                ) : null}
              </Field>
            ) : (
              <Field htmlFor="assignment-course-readonly" label="Ders">
                <Input
                  id="assignment-course-readonly"
                  readOnly
                  value={
                    assignments.find((item) => item.id === editingId)?.course
                      ? `${assignments.find((item) => item.id === editingId)?.course.code} · ${assignments.find((item) => item.id === editingId)?.course.title}`
                      : ''
                  }
                />
              </Field>
            )}
            <Field htmlFor="assignment-title" label="Başlık">
              <Input
                id="assignment-title"
                maxLength={160}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                required
                value={form.title}
              />
            </Field>
            <Field htmlFor="assignment-description" label="Açıklama">
              <textarea
                className="min-h-28 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                id="assignment-description"
                maxLength={10000}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                value={form.description}
              />
            </Field>
            <div className="space-y-4">
              <Field htmlFor="assignment-due-at" label="Son teslim tarihi">
                <Input
                  id="assignment-due-at"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      dueAt: event.target.value,
                    }))
                  }
                  type="datetime-local"
                  value={form.dueAt}
                />
              </Field>
              <Field htmlFor="assignment-published-at" label="Yayın zamanı">
                <Input
                  id="assignment-published-at"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      publishedAt: event.target.value,
                    }))
                  }
                  type="datetime-local"
                  value={form.publishedAt}
                />
              </Field>
              <Field htmlFor="assignment-status" label="Durum">
                <select
                  className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                  id="assignment-status"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      status: event.target.value as AssignmentStatus,
                    }))
                  }
                  value={form.status}
                >
                  <option value="DRAFT">Taslak</option>
                  <option value="PUBLISHED">Yayınla</option>
                  <option value="ARCHIVED">Arşivle</option>
                </select>
              </Field>
            </div>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <Button disabled={pending || (!editingId && !courses.length)}>
                {pending
                  ? 'Kaydediliyor…'
                  : editingId
                    ? 'Değişiklikleri kaydet'
                    : 'Ödevi oluştur'}
              </Button>
              {editingId ? (
                <Button
                  onClick={() => {
                    setEditingId('');
                    setForm(EMPTY_FORM);
                  }}
                  type="button"
                  variant="outline"
                >
                  Düzenlemeyi iptal et
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ödevler</CardTitle>
          <CardDescription>
            {loading
              ? 'Ödevler yükleniyor…'
              : 'Taslak, yayınlanmış ve arşivlenmiş kayıtlar.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {assignments.length ? (
            <ul className="divide-y divide-border">
              {assignments.map((assignment) => (
                <li
                  className="flex flex-col gap-3 py-4 lg:flex-row lg:items-start lg:justify-between"
                  key={assignment.id}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words font-semibold text-foreground">
                        {assignment.title}
                      </p>
                      <Badge
                        variant={
                          assignment.status === 'PUBLISHED'
                            ? 'success'
                            : 'outline'
                        }
                      >
                        {statusLabel(assignment.status)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {assignment.course.code} · {assignment.course.title}
                      {' · Son tarih: '}
                      {assignment.dueAt
                        ? formatAcademicDate(assignment.dueAt)
                        : 'Belirlenmedi'}
                    </p>
                    {assignment.description ? (
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">
                        {assignment.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      onClick={() => editAssignment(assignment)}
                      variant="outline"
                    >
                      Düzenle
                    </Button>
                    <Button
                      disabled={pendingId === assignment.id}
                      onClick={() => void changeStatus(assignment)}
                      variant="outline"
                    >
                      {assignment.status === 'DRAFT'
                        ? 'Yayınla'
                        : assignment.status === 'PUBLISHED'
                          ? 'Arşivle'
                          : 'Taslağa al'}
                    </Button>
                    <Button
                      onClick={() => void openSubmissions(assignment.id)}
                      variant="secondary"
                    >
                      Teslimleri görüntüle
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : loading ? null : (
            <p className="text-sm text-muted">Henüz ödev oluşturulmadı.</p>
          )}
          {cursor ? (
            <Button
              className="mt-4"
              onClick={() => void loadMoreAssignments()}
              variant="outline"
            >
              Daha fazla ödev yükle
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {selectedId ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {assignments.find((assignment) => assignment.id === selectedId)
                ?.title ?? 'Ödev teslimleri'}
            </CardTitle>
            <CardDescription>
              Öğrenci teslimleri ve notlandırma. Not 0–100 aralığındadır.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {submissions.length ? (
              <ul className="divide-y divide-border">
                {submissions.map((submission) => (
                  <li className="space-y-3 py-5" key={submission.id}>
                    <div>
                      <p className="font-semibold text-foreground">
                        {submission.student.displayName ||
                          submission.student.email}
                      </p>
                      <p className="text-xs text-muted">
                        Sürüm {submission.version} · Teslim:{' '}
                        {formatAcademicDate(submission.submittedAt)}
                      </p>
                    </div>
                    {submission.versions[0]?.description ||
                    submission.content ? (
                      <p className="whitespace-pre-wrap break-words rounded-xl border border-border bg-background p-3 text-sm">
                        {submission.versions[0]?.description ??
                          submission.content}
                      </p>
                    ) : null}
                    {submission.versions[0]?.files.length ? (
                      <ul className="space-y-2 rounded-xl border border-border p-3">
                        {submission.versions[0].files.map((file) => (
                          <li
                            className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                            key={file.id}
                          >
                            <span className="break-words text-muted">
                              {file.originalName} ·{' '}
                              {(file.sizeBytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
                              {file.status === 'AVAILABLE'
                                ? 'Taramadan geçti'
                                : file.status === 'REJECTED'
                                  ? 'Reddedildi'
                                  : 'Yükleme bekleniyor'}
                            </span>
                            {submission.versions[0].status === 'READY' &&
                            file.status === 'AVAILABLE' ? (
                              <Button
                                onClick={() =>
                                  void downloadSubmissionFile(
                                    submission,
                                    submission.versions[0],
                                    file.id,
                                  )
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
                    <Button
                      onClick={() => void loadVersionHistory(submission)}
                      type="button"
                      variant="outline"
                    >
                      {versionHistory[submission.id]
                        ? 'Sürüm geçmişini gizle'
                        : 'Sürüm geçmişini görüntüle'}
                    </Button>
                    {versionHistory[submission.id] ? (
                      <ol className="space-y-3 rounded-xl border border-border p-3">
                        {versionHistory[submission.id].items.map((version) => (
                          <li className="space-y-2" key={version.id}>
                            <p className="text-sm font-semibold">
                              Sürüm {version.version} ·{' '}
                              {formatAcademicDate(version.submittedAt)}
                            </p>
                            {version.description ? (
                              <p className="whitespace-pre-wrap break-words text-sm text-muted">
                                {version.description}
                              </p>
                            ) : null}
                            {version.files.map((file) => (
                              <div
                                className="flex flex-wrap items-center justify-between gap-2 text-sm"
                                key={file.id}
                              >
                                <span className="break-words text-muted">
                                  {file.originalName} ·{' '}
                                  {file.status === 'AVAILABLE'
                                    ? 'Taramadan geçti'
                                    : file.status === 'REJECTED'
                                      ? 'Reddedildi'
                                      : 'Yükleme bekleniyor'}
                                </span>
                                {version.status === 'READY' &&
                                file.status === 'AVAILABLE' ? (
                                  <Button
                                    onClick={() =>
                                      void downloadSubmissionFile(
                                        submission,
                                        version,
                                        file.id,
                                      )
                                    }
                                    type="button"
                                    variant="outline"
                                  >
                                    Dosyayı indir
                                  </Button>
                                ) : null}
                              </div>
                            ))}
                          </li>
                        ))}
                        {versionHistory[submission.id].nextCursor ? (
                          <Button
                            onClick={() => void loadMoreVersions(submission)}
                            type="button"
                            variant="outline"
                          >
                            Daha fazla sürüm yükle
                          </Button>
                        ) : null}
                      </ol>
                    ) : null}
                    <form
                      className="grid gap-3 md:grid-cols-[10rem_minmax(0,1fr)_auto]"
                      onSubmit={(event) => void saveGrade(event, submission)}
                    >
                      <Field htmlFor={`grade-${submission.id}`} label="Not">
                        <Input
                          defaultValue={submission.grade ?? ''}
                          id={`grade-${submission.id}`}
                          max={100}
                          min={0}
                          name="grade"
                          required
                          step="0.01"
                          type="number"
                        />
                      </Field>
                      <Field
                        htmlFor={`feedback-${submission.id}`}
                        label="Geri bildirim"
                      >
                        <Input
                          defaultValue={submission.feedback ?? ''}
                          id={`feedback-${submission.id}`}
                          maxLength={5000}
                          name="feedback"
                        />
                      </Field>
                      <Button
                        className="self-end"
                        disabled={pendingId === submission.id}
                      >
                        {pendingId === submission.id
                          ? 'Kaydediliyor…'
                          : 'Notu kaydet'}
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">
                Bu ödev için henüz teslim yapılmadı.
              </p>
            )}
            {submissionCursor ? (
              <Button
                className="mt-4"
                onClick={() => void loadMoreSubmissions()}
                variant="outline"
              >
                Daha fazla teslim yükle
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </section>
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

function toUtc(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

function toLocalInput(value: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function statusLabel(status: AssignmentStatus): string {
  if (status === 'PUBLISHED') {
    return 'Yayında';
  }
  return status === 'ARCHIVED' ? 'Arşivlendi' : 'Taslak';
}

function messageFor(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Ödev yönetimi işlemi tamamlanamadı.';
}
