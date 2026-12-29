'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Button } from '@/components/ui/button';
import { AuthApiError, apiRequest } from '@/lib/auth-api';

type User = {
  id: string;
  displayName: string | null;
  email: string;
  status: keyof typeof states;
  role: keyof typeof roles;
  mfaEnabled: boolean;
};
type Course = {
  code: string;
  assignments: number;
  expected: number | null;
  submitted: number | null;
  late: number | null;
  overdue: number | null;
  rate: number | null;
  hidden: boolean;
};
type Ticket = {
  id: string;
  category: keyof typeof categories;
  priority: keyof typeof priorities;
  createdAt: string;
};
type Page<T> = { items: T[]; nextCursor: string | null };
type Totals = {
  students: number;
  courses: number;
  open: number;
  waiting: number;
  closed: number;
  satisfaction: number | null;
  firstReplyMinutes: number | null;
  pending: number;
  reviewing: number;
  resolved: number;
  rejected: number;
};
const roles = {
  STUDENT: 'Öğrenci',
  REPRESENTATIVE: 'Temsilci',
  ADMIN: 'Yönetici',
};
const states = {
  PENDING_EMAIL: 'E-posta bekliyor',
  ACTIVE: 'Etkin',
  SUSPENDED: 'Askıda',
};
const categories = {
  OTHER: 'Diğer',
  TECHNICAL: 'Teknik',
  ACADEMIC: 'Akademik',
  ACCOUNT: 'Hesap',
};
const priorities = { LOW: 'Düşük', NORMAL: 'Normal', HIGH: 'Yüksek' };
const root = '/admin/panel/';
const box =
  'min-w-0 space-y-4 rounded-2xl border border-border bg-surface p-4 sm:p-6';
const field =
  'block w-full min-h-11 mt-1 rounded-xl border border-border bg-background px-3 py-2';
const link = 'inline-flex min-h-11 items-center text-primary underline';
function message(e: unknown) {
  if (e instanceof AuthApiError) {
    if (e.status === 429)
      return 'İşlem sınırına ulaştın. Bir dakika sonra tekrar dene.';
    if (e.status === 409) return e.message;
    if (e.status === 404) return 'Kayıt bulunamadı veya raporun süresi doldu.';
    if (e.status === 400) return 'Seçimleri ve arama metnini kontrol et.';
    if (e.status === 401 || e.status === 403)
      return 'Erişim doğrulanamadı. Yönetici hesabını ve MFA oturumunu kontrol et.';
  }
  return 'İşlem tamamlanamadı. Bağlantıyı kontrol edip yeniden dene.';
}
export default function Admin() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [expires, setExpires] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void apiRequest(root + 'access')
      .then(() => {
        if (active) setAllowed(true);
      })
      .catch((e: unknown) => {
        if (active) {
          setAllowed(false);
          setError(message(e));
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!expires) return;
    const lock = () => setExpires(0);
    const timer = setTimeout(lock, Math.max(0, expires - Date.now()));
    const visible = () => {
      if (Date.now() >= expires) lock();
    };
    window.addEventListener('pagehide', lock);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', lock);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [expires]);
  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    form.reset();
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<{ expiresAt: number }>(root + 'confirm', {
        method: 'POST',
        body: { password },
      });
      setExpires(result.expiresAt);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const isUnlocked = Boolean(allowed && expires);
  return (
    <LearningPageShell
      role={allowed ? 'ADMIN' : undefined}
      subtitle="Yönetim ve raporlama"
      title="Yönetim paneli"
      description={
        isUnlocked
          ? 'Panel açık. Yaptığın değişiklikler denetim kaydına yazılır; işin bittiğinde paneli kilitle.'
          : 'Yetkili yönetici oturumu ve ek parola doğrulaması gereklidir.'
      }
    >
      {allowed === null && <p role="status">Erişim kontrol ediliyor…</p>}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {allowed === false && (
        <Link href="/login" className={link}>
          Giriş yap
        </Link>
      )}
      {allowed &&
        (!expires ? (
          <form onSubmit={unlock} className={box + ' max-w-lg'}>
            <h2 className="font-semibold">Yeniden doğrulama</h2>
            <p>Panel beş dakika açık kalır. İşin bittiğinde paneli kilitle.</p>
            <label className="block">
              Yönetici parolası
              <input
                className={field}
                required
                maxLength={128}
                autoComplete="current-password"
                type="password"
                name="password"
              />
            </label>
            <Button disabled={busy}>
              {busy ? 'Doğrulanıyor…' : 'Paneli aç'}
            </Button>
          </form>
        ) : (
          <Panel lock={() => setExpires(0)} />
        ))}
    </LearningPageShell>
  );
}

function Panel({ lock }: { lock: () => void }) {
  const router = useRouter();
  const [stats, setStats] = useState<Totals | null>(null);
  const [users, setUsers] = useState<Page<User> | null>(null);
  const [term, setTerm] = useState('');
  const [tickets, setTickets] = useState<Page<Ticket> | null>(null);
  const [agents, setAgents] = useState<Page<
    Pick<User, 'id' | 'displayName'>
  > | null>(null);
  const [courses, setCourses] = useState<Page<Course> | null>(null);
  const [job, setJob] = useState('');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  function fail(e: unknown) {
    if (e instanceof AuthApiError && (e.status === 401 || e.status === 403))
      lock();
    else setError(message(e));
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    void apiRequest<Totals>(root + 'overview')
      .then((result) => {
        if (active) setStats(result);
      })
      .catch((e: unknown) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, []);
  async function refresh() {
    setStats(await apiRequest<Totals>(root + 'overview'));
  }
  function search(cursor?: string) {
    void run(async () => {
      const data = await apiRequest<Page<User>>(root + 'users/search', {
        method: 'POST',
        body: { term, cursor },
      });
      setUsers(data);
    });
  }
  function update(e: FormEvent<HTMLFormElement>, u: User) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (
      !window.confirm(
        'Bu hesabın yetkileri güncellenecek ve açık oturumları kapatılacak. Devam edilsin mi?',
      )
    )
      return;
    void run(async () => {
      const result = await apiRequest<User>(root + 'users/' + u.id, {
        method: 'PATCH',
        body: { ...data, previousRole: u.role, previousStatus: u.status },
      });
      setUsers((old) =>
        old
          ? {
              ...old,
              items: old.items.map((item) =>
                item.id === u.id ? result : item,
              ),
            }
          : old,
      );
      setNotice('Hesap güncellendi.');
      setAgents(null);
      setTickets(null);
      await refresh();
    });
  }
  async function waiting(cursor?: string) {
    const data = await apiRequest<Page<Ticket>>(
      root + 'waiting' + (cursor ? '?cursor=' + cursor : ''),
    );
    setTickets(data);
    if (!agents) await loadAgents();
  }
  async function loadAgents(cursor?: string) {
    const data = await apiRequest<Page<Pick<User, 'id' | 'displayName'>>>(
      root + 'agents' + (cursor ? '?cursor=' + cursor : ''),
    );
    setAgents((old) =>
      old && cursor ? { ...data, items: [...old.items, ...data.items] } : data,
    );
  }
  function assign(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const agentId = new FormData(e.currentTarget).get('agentId');
    void run(async () => {
      await apiRequest(root + 'waiting/' + id, {
        method: 'PATCH',
        body: { agentId },
      });
      setNotice('Temsilci atandı.');
      await waiting();
      await refresh();
    });
  }
  async function loadCourses(cursor?: string) {
    setCourses(
      await apiRequest<Page<Course>>(
        root + 'courses' + (cursor ? '?cursor=' + cursor : ''),
      ),
    );
  }
  async function requestCsv() {
    const result = await apiRequest<{ id: string }>(root + 'exports', {
      method: 'POST',
    });
    setJob(result.id);
    setState('waiting');
  }
  async function checkCsv() {
    const result = await apiRequest<{ state: string }>(root + 'exports/' + job);
    setState(result.state);
  }
  async function download() {
    const { csv } = await apiRequest<{ csv: string }>(
      root + 'exports/' + job + '/download',
      { method: 'POST' },
    );
    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ders-raporu.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <nav
        aria-label="Yönetim kısayolları"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface p-3"
      >
        <Link
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          href="/admin/academic"
        >
          Akademik yönetim
        </Link>
        <Link
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          href="/support"
        >
          Destek kayıtları
        </Link>
        <Link
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          href="/feedback"
        >
          Geri bildirimleri incele
        </Link>
        <Button
          className="ml-auto"
          variant="outline"
          onClick={() => {
            lock();
            void apiRequest(root + 'lock', { method: 'POST' }).catch(() =>
              router.replace('/account'),
            );
          }}
        >
          Paneli kilitle
        </Button>
      </nav>
      <div aria-live="polite" className="sticky top-16 z-10 bg-background">
        {busy && <p>İşlem sürüyor…</p>}
        {error && (
          <p className="p-2 text-danger" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="p-2 text-primary">
            {notice}
          </p>
        )}
      </div>
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Genel görünüm</h2>
          <Button
            disabled={busy}
            onClick={() => void run(refresh)}
            variant="outline"
          >
            Yenile
          </Button>
        </div>
        {stats ? (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Etkin öğrenci', stats.students],
                ['Etkin ders', stats.courses],
                ['Açık talep', stats.open],
                ['Atama bekleyen', stats.waiting],
                ['Kapalı talep', stats.closed],
                ['Memnuniyet / 5', stats.satisfaction ?? '—'],
                ['İlk yanıt (dk)', stats.firstReplyMinutes ?? '—'],
                [
                  'Kapanma oranı',
                  stats.open + stats.closed
                    ? Math.round(
                        (stats.closed * 100) / (stats.open + stats.closed),
                      ) + '%'
                    : '—',
                ],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-background p-3">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="text-2xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted">
              Ortalamalar en az beş kayıtla gösterilir. İlk yanıt süresi son 30
              günde açılan ve yanıtlanan talepleri kapsar.
            </p>
            <h3 className="font-semibold">Geri bildirim durumu</h3>
            <p>
              Yeni {stats.pending} · İnceleniyor {stats.reviewing} · Sonuçlandı{' '}
              {stats.resolved} · Reddedildi {stats.rejected}
            </p>
          </>
        ) : (
          !error && <p>Özet yükleniyor…</p>
        )}
      </section>
      <section className={box}>
        <h2 className="text-xl font-semibold">Hesap yönetimi</h2>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <label className="min-w-0 flex-1">
            Ad başlangıcı veya tam e-posta
            <input
              autoComplete="off"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setUsers(null);
              }}
              required
              minLength={3}
              maxLength={100}
              className={field}
            />
          </label>
          <Button disabled={busy}>Ara</Button>
        </form>
        {users && !users.items.length && <p>Hesap bulunamadı.</p>}
        {users?.items.map((u) => (
          <form
            key={u.id + u.status + u.role}
            className="space-y-3 rounded-xl border border-border p-3"
            onSubmit={(e) => update(e, u)}
          >
            <p className="break-words">
              {u.displayName || 'Adsız'} · {u.email} · #{u.id.slice(0, 8)} ·{' '}
              {states[u.status]} · {u.mfaEnabled ? 'MFA etkin' : 'MFA kapalı'}
            </p>
            {u.status === 'PENDING_EMAIL' ? (
              <p>E-posta doğrulaması bekleniyor.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-3 md:items-end">
                <label>
                  Rol
                  <select name="role" defaultValue={u.role} className={field}>
                    {Object.entries(roles).map(([key, label]) => (
                      <option
                        key={key}
                        value={key}
                        disabled={key === 'ADMIN' && !u.mfaEnabled}
                      >
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Durum
                  <select
                    name="status"
                    defaultValue={u.status}
                    className={field}
                  >
                    <option value="ACTIVE">Etkin</option>
                    <option value="SUSPENDED">Askıda</option>
                  </select>
                </label>
                <Button disabled={busy}>Hesabı güncelle</Button>
              </div>
            )}
          </form>
        ))}
        {users?.nextCursor && (
          <Button disabled={busy} onClick={() => search(users.nextCursor!)}>
            Sonraki hesaplar
          </Button>
        )}
      </section>
      <section className={box}>
        <h2 className="text-xl font-semibold">Temsilci atama kuyruğu</h2>
        <Button disabled={busy} onClick={() => void run(() => waiting())}>
          Kuyruğu getir
        </Button>
        {tickets && !tickets.items.length && <p>Atama bekleyen talep yok.</p>}
        {agents && !agents.items.length && <p>Uygun temsilci yok.</p>}
        {tickets?.items.map((t) => (
          <form
            key={t.id}
            className="space-y-3 rounded-xl border border-border p-3"
            onSubmit={(e) => assign(e, t.id)}
          >
            <p>
              #{t.id.slice(0, 8)} · {categories[t.category]} ·{' '}
              {priorities[t.priority]} öncelik ·{' '}
              {new Date(t.createdAt).toLocaleString('tr-TR')}
            </p>
            <label>
              Temsilci
              <select required className={field} name="agentId" defaultValue="">
                <option value="" disabled>
                  Seç
                </option>
                {agents?.items.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.displayName || 'Temsilci'} · {a.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <Button disabled={busy}>Ata</Button>
          </form>
        ))}
        {agents?.nextCursor && (
          <Button
            disabled={busy}
            onClick={() => void run(() => loadAgents(agents.nextCursor!))}
          >
            Daha fazla temsilci
          </Button>
        )}
        {tickets?.nextCursor && (
          <Button
            disabled={busy}
            onClick={() => void run(() => waiting(tickets.nextCursor!))}
          >
            Sonraki talepler
          </Button>
        )}
      </section>
      <section className={box}>
        <h2 className="text-xl font-semibold">Ders bazında teslimler</h2>
        <p className="text-sm text-muted">
          Etkin öğrencilerin yayımlanmış ödevlerdeki ilk geçerli teslimi
          sayılır. Beşten az öğrencili gruplarda teslim sonuçları gizlenir.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void run(() => loadCourses())}>
            Raporu getir
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void run(requestCsv)}
          >
            CSV hazırla
          </Button>
        </div>
        {job && (
          <div className="flex flex-wrap items-center gap-2" role="status">
            {state === 'completed' ? (
              <Button disabled={busy} onClick={() => void run(download)}>
                CSV indir
              </Button>
            ) : state === 'failed' ? (
              'Rapor oluşturulamadı.'
            ) : (
              <>
                Kuyrukta veya hazırlanıyor.{' '}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run(checkCsv)}
                >
                  Durumu kontrol et
                </Button>
              </>
            )}
          </div>
        )}
        {courses && !courses.items.length && <p>Etkin ders yok.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {courses?.items.map((c) => (
            <article
              className="space-y-2 rounded-xl border border-border p-3"
              key={c.code}
            >
              <h3 className="break-words font-semibold">
                {c.code} · {c.assignments} ödev
              </h3>
              {c.hidden ? (
                <p>Küçük grup · Sonuçlar gizli</p>
              ) : (
                <>
                  <p>
                    Teslim oranı {c.rate === null ? '—' : c.rate + '%'} ·{' '}
                    {c.submitted}/{c.expected}
                  </p>
                  <progress
                    aria-label={c.code + ' teslim oranı'}
                    className="w-full accent-primary"
                    max={100}
                    value={c.rate ?? 0}
                  />
                  <p>
                    Geç teslim {c.late} · Süresi geçmiş eksik {c.overdue}
                  </p>
                </>
              )}
            </article>
          ))}
        </div>
        {courses?.nextCursor && (
          <Button
            disabled={busy}
            onClick={() => void run(() => loadCourses(courses.nextCursor!))}
          >
            Sonraki dersler
          </Button>
        )}
      </section>
    </>
  );
}
