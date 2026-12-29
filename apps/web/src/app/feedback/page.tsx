'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Button } from '@/components/ui/button';
import { AuthApiError, apiRequest } from '@/lib/auth-api';

const kinds = { COMPLAINT: 'Şikâyet', WISH: 'Dilek', SUGGESTION: 'Öneri' };
const categories = {
  EDUCATION: 'Eğitim',
  PLATFORM: 'Uygulama',
  SUPPORT: 'Destek',
  OTHER: 'Diğer',
};
const states = {
  NEW: 'Alındı',
  REVIEWING: 'İnceleniyor',
  RESOLVED: 'Sonuçlandı',
  REJECTED: 'Reddedildi',
};
type Status = keyof typeof states;
type Summary = {
  id: string;
  kind: keyof typeof kinds;
  category: keyof typeof categories;
  status: Status;
  rating: number | null;
  createdAt: string;
  updatedAt: string;
};
type Entry = Summary & {
  text: string;
  publicName: string | null;
  ratingComment: string | null;
};
type Note = { id: string; text: string; createdAt: string };
type Page<T> = { items: T[]; nextCursor: string | null };
type List = Page<Summary> & { role: 'ADMIN' | 'STUDENT' };
const panel =
  'min-w-0 space-y-4 rounded-2xl border border-border bg-surface p-4 sm:p-6';
const field =
  'mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2';
const date = (s: string) =>
  new Date(s).toLocaleString('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
function options(values: Record<string, string>) {
  return Object.entries(values).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}
function problem(e: unknown) {
  if (e instanceof AuthApiError) {
    if (e.status === 429)
      return 'Çok sık veya aynı içerikle gönderim yaptın. Kayıtlarını kontrol edip biraz bekle.';
    if (e.status === 409)
      return 'Kayıt değişti veya zaten puanlandı. Listeye dönüp yeniden aç.';
    if (e.status === 400)
      return 'Alanları kontrol et. HTML ve açı işaretleri kullanma. Adını paylaşmak için profil adın olmalı.';
    if ([401, 403, 404].includes(e.status))
      return 'Bu kayda erişilemiyor. Oturumunu ve yetkini kontrol et.';
  }
  return 'İşlem doğrulanamadı. Bağlantını kontrol et ve tekrar göndermeden önce listeyi yenile.';
}
function TextField({
  label,
  limit,
  name,
  optional = false,
}: {
  label: string;
  limit: number;
  name: string;
  optional?: boolean;
}) {
  const [value, setValue] = useState('');
  return (
    <label className="block">
      {label}
      <textarea
        name={name}
        rows={4}
        maxLength={limit}
        value={value}
        required={!optional}
        onChange={(e) => setValue(e.target.value)}
        className={field}
      />
      <span className="block text-right text-xs text-muted">
        {value.length} / {limit}
      </span>
    </label>
  );
}
function Heading({ item }: { item: Summary }) {
  return (
    <div className="space-y-1 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {kinds[item.kind]} · {categories[item.category]}
        </h2>
        <span className="rounded-lg bg-primary/10 px-2 py-1 text-sm text-primary">
          {states[item.status]}
        </span>
      </div>
      <p className="text-sm text-muted">
        {date(item.createdAt)} · #{item.id.slice(0, 8)}
      </p>
    </div>
  );
}
export default function FeedbackPage() {
  const [list, setList] = useState<List | null>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [notes, setNotes] = useState<Page<Note> | null>(null);
  const [create, setCreate] = useState(false);
  const [share, setShare] = useState(false);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isAdmin = list?.role === 'ADMIN';
  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      if (e instanceof AuthApiError && [401, 403, 404].includes(e.status)) {
        setEntry(null);
        setNotes(null);
        setList(null);
        setCreate(false);
      }
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }, []);
  const load = useCallback(
    (status = '', cursor?: string) => {
      setFilter(status);
      setCreate(false);
      setEntry(null);
      setNotes(null);
      if (!cursor) setList(null);
      void run(async () => {
        const query = new URLSearchParams();
        if (status) query.set('status', status);
        if (cursor) query.set('cursor', cursor);
        const result = await apiRequest<List>('/feedback?' + query.toString());
        setList((old) =>
          cursor && old
            ? { ...result, items: [...old.items, ...result.items] }
            : result,
        );
      });
    },
    [run],
  );
  useEffect(() => {
    const timer = setTimeout(() => load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  function submit(
    e: FormEvent<HTMLFormElement>,
    action: 'create' | 'rating' | 'review' | 'notes',
  ) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    void run(async () => {
      if (action === 'create') {
        const saved = await apiRequest<Entry>('/feedback', {
          method: 'POST',
          body: { ...data, shareName: share },
        });
        setEntry(saved);
        setCreate(false);
        setNotice('Geri bildirimin alındı.');
        return;
      }
      if (!entry) return;
      const path = '/feedback/' + entry.id + '/' + action;
      if (action === 'notes') {
        const note = await apiRequest<Note>(path, {
          method: 'POST',
          body: data,
        });
        setNotes((old) =>
          old ? { ...old, items: [note, ...old.items] } : null,
        );
        setNotice('İç not kaydedildi.');
        return;
      }
      const body =
        action === 'rating'
          ? {
              rating: Number(data.rating),
              comment: String(data.comment).trim() || undefined,
            }
          : {
              ...data,
              previousStatus: entry.status,
              previousCategory: entry.category,
            };
      setEntry(
        await apiRequest<Entry>(path, {
          method: action === 'rating' ? 'POST' : 'PATCH',
          body,
        }),
      );
      setNotice(
        action === 'rating' ? 'Puanın kaydedildi.' : 'İnceleme kaydedildi.',
      );
    });
  }
  function loadNotes(cursor?: string) {
    if (!entry || !isAdmin) return;
    void run(async () => {
      const result = await apiRequest<Page<Note>>(
        '/feedback/' +
          entry.id +
          '/notes' +
          (cursor ? '?cursor=' + cursor : ''),
      );
      setNotes((old) =>
        cursor && old
          ? { ...result, items: [...old.items, ...result.items] }
          : result,
      );
    });
  }
  return (
    <LearningPageShell
      title="Geri bildirim"
      description="Şikâyet, dilek ve önerileri bu sayfadan takip edebilirsin."
    >
      <div className="max-w-3xl space-y-4">
        {!entry && !create ? (
          <div className="flex flex-wrap items-end gap-3">
            {list?.role === 'STUDENT' && (
              <Button
                disabled={busy}
                onClick={() => {
                  setCreate(true);
                  setShare(false);
                  setError('');
                }}
              >
                Yeni geri bildirim
              </Button>
            )}
            <label>
              Durum
              <select
                aria-label="Durum filtresi"
                disabled={busy}
                value={filter}
                onChange={(e) => load(e.target.value)}
                className={field}
              >
                <option value="">Tümü</option>
                {options(states)}
              </select>
            </label>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => load(filter)}
            >
              Yenile
            </Button>
          </div>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => load()}>
            Listeye dön
          </Button>
        )}
        {busy && <p role="status">İşlem sürüyor…</p>}
        {error && (
          <div role="alert" className="text-danger">
            {error}{' '}
            {!list && (
              <Link className="underline" href="/login">
                Giriş yap
              </Link>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className="font-medium text-primary">
            {notice}
          </p>
        )}
        {list && !entry && !create && (
          <>
            <p className="text-sm text-muted">
              {isAdmin
                ? 'Yalnızca görev kapsamındaki kayıtları incele. Öğrenci kimliğini metinden çıkarmaya çalışma.'
                : 'Sadece kendi kayıtlarını görürsün. Metinler herkese açık değildir.'}
            </p>
            {!list.items.length && (
              <p className={panel}>Bu görünümde kayıt yok.</p>
            )}
            {list.items.map((item) => (
              <button
                className={panel + ' block w-full hover:border-primary'}
                key={item.id}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setEntry(await apiRequest<Entry>('/feedback/' + item.id));
                  })
                }
              >
                <Heading item={item} />
              </button>
            ))}
            {list.nextCursor && (
              <Button
                disabled={busy}
                onClick={() => load(filter, list.nextCursor!)}
              >
                Daha fazla kayıt
              </Button>
            )}
          </>
        )}
        {create && (
          <form className={panel} onSubmit={(e) => submit(e, 'create')}>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
              <legend className="text-lg font-semibold">
                Yeni geri bildirim
              </legend>
              <div className="rounded-xl bg-primary/10 p-4 text-sm leading-6">
                <strong>Kim görebilir?</strong>
                <p>
                  Metnini ve puanını yalnızca sen ve yetkili yöneticiler görür.
                  Temsilciler erişemez. Adın varsayılan olarak gizlidir. Durum
                  takibi ve kötüye kullanımı önlemek için kayıt hesabına bağlı
                  kalır. Bu nedenle tam anonimlik sağlanmaz.
                </p>
                <p>
                  Metne ad, iletişim bilgisi, parola veya başkasına ait özel
                  bilgi yazma.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  Tür
                  <select name="kind" className={field}>
                    {options(kinds)}
                  </select>
                </label>
                <label>
                  Kategori
                  <select name="category" className={field}>
                    {options(categories)}
                  </select>
                </label>
              </div>
              <TextField label="Geri bildirim metni" name="text" limit={3000} />
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={share}
                  onChange={(e) => setShare(e.target.checked)}
                />
                Profil adımı yöneticilerle paylaş
              </label>
              <Button type="submit">
                {share ? 'Adımla gönder' : 'Adımı gizleyerek gönder'}
              </Button>
            </fieldset>
          </form>
        )}
        {entry && (
          <>
            <article className={panel}>
              <Heading item={entry} />
              <p className="text-sm text-muted">
                {entry.publicName
                  ? 'Paylaşılan ad · ' + entry.publicName
                  : 'Ad gizli'}{' '}
                · Son işlem {date(entry.updatedAt)}
              </p>
              <p className="whitespace-pre-wrap break-words">{entry.text}</p>
              {entry.rating && (
                <div className="rounded-lg bg-primary/10 p-3">
                  <strong>Puan {entry.rating}/5</strong>
                  <p className="whitespace-pre-wrap break-words">
                    {entry.ratingComment}
                  </p>
                </div>
              )}
            </article>
            {!isAdmin && entry.status === 'RESOLVED' && !entry.rating && (
              <form className={panel} onSubmit={(e) => submit(e, 'rating')}>
                <fieldset disabled={busy} className="min-w-0 space-y-3">
                  <legend className="font-semibold">Sonucu değerlendir</legend>
                  <p>
                    Yalnızca bir kez puan verebilirsin. Açıklamanı da
                    yöneticiler görebilir. Özel bilgi ekleme.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <label
                        key={n}
                        className="flex min-h-11 items-center gap-1 px-1"
                      >
                        <input type="radio" name="rating" required value={n} />
                        {n}
                      </label>
                    ))}
                  </div>
                  <TextField
                    label="Açıklama (isteğe bağlı)"
                    limit={500}
                    optional
                    name="comment"
                  />
                  <Button>Puanı kaydet</Button>
                </fieldset>
              </form>
            )}
            {isAdmin && (
              <>
                <form
                  key={entry.updatedAt}
                  className={panel}
                  onSubmit={(e) => submit(e, 'review')}
                >
                  <fieldset disabled={busy} className="min-w-0 space-y-3">
                    <legend className="font-semibold">İnceleme</legend>
                    <label className="block">
                      Kategori
                      <select
                        name="category"
                        className={field}
                        defaultValue={entry.category}
                      >
                        {options(categories)}
                      </select>
                    </label>
                    <label className="block">
                      Durum
                      <select
                        name="status"
                        className={field}
                        defaultValue={entry.status}
                      >
                        <option value={entry.status}>
                          {states[entry.status]}
                        </option>
                        {entry.status === 'NEW' && (
                          <option value="REVIEWING">İnceleniyor</option>
                        )}
                        {entry.status === 'REVIEWING' && (
                          <>
                            <option value="RESOLVED">Sonuçlandı</option>
                            <option value="REJECTED">Reddedildi</option>
                          </>
                        )}
                      </select>
                    </label>
                    <Button>Değişiklikleri kaydet</Button>
                  </fieldset>
                </form>
                {!notes ? (
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() => loadNotes()}
                  >
                    İç notları göster
                  </Button>
                ) : (
                  <section className={panel}>
                    <h2 className="font-semibold">
                      Yalnızca yöneticilere açık iç notlar
                    </h2>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setNotes(null)}
                    >
                      Notları gizle
                    </Button>
                    <form
                      key={notes.items[0]?.id ?? 'none'}
                      className="space-y-3"
                      onSubmit={(e) => submit(e, 'notes')}
                    >
                      <TextField name="text" label="İç not" limit={1500} />
                      <Button disabled={busy}>İç not ekle</Button>
                    </form>
                    {!notes.items.length && <p>Henüz iç not yok.</p>}
                    {notes.items.map((n) => (
                      <div key={n.id}>
                        <time className="text-sm text-muted">
                          {date(n.createdAt)}
                        </time>
                        <p className="whitespace-pre-wrap break-words">
                          {n.text}
                        </p>
                      </div>
                    ))}
                    {notes.nextCursor && (
                      <Button
                        disabled={busy}
                        onClick={() => loadNotes(notes.nextCursor!)}
                      >
                        Önceki notlar
                      </Button>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>
    </LearningPageShell>
  );
}
