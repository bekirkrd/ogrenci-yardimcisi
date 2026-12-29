'use client';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { LearningPageShell } from '@/components/learning-page-shell';
import { Button } from '@/components/ui/button';
import { AuthApiError, apiRequest } from '@/lib/auth-api';
import Link from 'next/link';

type Role = 'STUDENT' | 'REPRESENTATIVE' | 'ADMIN';
type Agent = { id: string; displayName: string | null };
type Ticket = {
  id: string;
  subject: string;
  priority: keyof typeof priorities;
  category: keyof typeof categories;
  status: 'OPEN' | 'CLOSED';
  rating: number | null;
  agent: Agent | null;
  updatedAt: string;
};
type Message = {
  id: string;
  text: string;
  createdAt: string;
  readAt: string | null;
  sender: { role: Role };
};
type Page<T> = { items: T[]; nextCursor: string | null };
type Thread = Page<Message> & { ticket: Ticket };
type Inbox = Page<Ticket> & { role: Role };
const categories = {
  ACADEMIC: 'Ders ve ödev',
  TECHNICAL: 'Teknik sorun',
  ACCOUNT: 'Hesap',
  OTHER: 'Diğer',
};
const priorities = { LOW: 'Düşük', NORMAL: 'Normal', HIGH: 'Yüksek' };
const base = '/support/tickets';
const field =
  'block w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 mt-1';
const card = 'space-y-4 rounded-2xl border border-border bg-surface p-4 sm:p-6';
const stamp = (date: string) =>
  new Date(date).toLocaleString('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
function describe(e: unknown) {
  if (e instanceof AuthApiError) {
    if (e.status === 429)
      return 'Çok hızlı işlem yaptın. Biraz bekleyip tekrar dene.';
    if ([401, 403, 404].includes(e.status))
      return 'Bu kayda erişilemiyor. Oturumunu ve yetkini kontrol et.';
    if (e.status === 409)
      return 'Talep durumu değişmiş. Listeye dönüp tekrar dene.';
    if (e.status === 400)
      return 'Alanları kontrol et. HTML ve açı işaretleri kullanma.';
  }
  return 'Bağlantı kurulamadı. Tekrar dene.';
}
function options(values: Record<string, string>) {
  return Object.entries(values).map(([key, label]) => (
    <option value={key} key={key}>
      {label}
    </option>
  ));
}
function Summary({ ticket: t }: { ticket: Ticket }) {
  return (
    <div className="min-w-0 space-y-1 text-left">
      <p className="text-xs font-semibold text-primary">
        {t.status === 'OPEN' ? 'Açık' : 'Kapalı'} · {categories[t.category]} ·{' '}
        {priorities[t.priority]} öncelik
      </p>
      <h2 className="break-words text-lg font-semibold">{t.subject}</h2>
      <p className="text-sm text-muted">
        {t.agent ? t.agent.displayName || 'Temsilci atandı' : 'Atama bekliyor'}{' '}
        · {stamp(t.updatedAt)}
      </p>
    </div>
  );
}
export default function Support() {
  const [ticket, setTicket] = useState<{ id: string; role: Role } | null>(null);
  const [detectedRole, setDetectedRole] = useState<Role | null>(null);
  const activeRole = ticket?.role ?? detectedRole;
  const title =
    activeRole === 'REPRESENTATIVE'
      ? 'Sana atanan destek talepleri'
      : activeRole === 'ADMIN'
        ? 'Destek yönetimi'
        : 'Destek';
  const description =
    activeRole === 'REPRESENTATIVE'
      ? 'Yalnızca sana atanan talepleri görür ve yanıtlarsın. Mesajlarına parola veya doğrulama kodu ekleme.'
      : activeRole === 'ADMIN'
        ? 'Tüm destek taleplerini görüntüle, temsilci ata, kapat veya yeniden aç.'
        : 'Taleplerini ve yanıtlarını buradan takip et. Mesajlarına parola veya doğrulama kodu ekleme.';
  return (
    <LearningPageShell
      role={activeRole ?? undefined}
      subtitle="Destek ve canlı mesajlaşma"
      title={title}
      description={description}
    >
      <div className="max-w-3xl space-y-4">
        {ticket ? (
          <Conversation {...ticket} back={() => setTicket(null)} />
        ) : (
          <Tickets
            onRole={(role) => setDetectedRole(role)}
            open={(id, role) => {
              setDetectedRole(role);
              setTicket({ id, role });
            }}
          />
        )}
      </div>
    </LearningPageShell>
  );
}

function Tickets({
  open,
  onRole,
}: {
  open: (id: string, role: Role) => void;
  onRole: (role: Role) => void;
}) {
  const [list, setList] = useState<Inbox | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const retry = useRef('');
  const onRoleRef = useRef(onRole);
  useEffect(() => {
    onRoleRef.current = onRole;
  }, [onRole]);
  async function load(cursor?: string) {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest<Inbox>(
        base + (cursor ? '?cursor=' + cursor : ''),
      );
      onRoleRef.current(data.role);
      setList((old) =>
        cursor && old
          ? {
              ...data,
              items: [
                ...old.items,
                ...data.items.filter(
                  (row) => !old.items.some((o) => o.id === row.id),
                ),
              ],
            }
          : data,
      );
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, []);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(e.currentTarget));
    retry.current ||= crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<Ticket>(base, {
        method: 'POST',
        body: { ...body, clientId: retry.current },
      });
      open(result.id, 'STUDENT');
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {list?.role === 'STUDENT' && (
          <Button
            disabled={busy}
            onClick={() => {
              setCreating(!creating);
              retry.current = '';
              setError('');
            }}
          >
            {creating ? 'Vazgeç' : 'Yeni talep'}
          </Button>
        )}
        {!creating && (
          <Button disabled={busy} variant="outline" onClick={() => void load()}>
            Listeyi yenile
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}{' '}
          <Link className="underline" href="/login">
            Giriş yap
          </Link>
        </p>
      )}
      {busy && <p role="status">Yükleniyor…</p>}
      {creating ? (
        <form
          className={card}
          onChange={() => {
            retry.current = '';
          }}
          onSubmit={create}
        >
          <label className="block">
            Konu
            <input className={field} name="subject" required maxLength={120} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Kategori
              <select className={field} name="category">
                {options(categories)}
              </select>
            </label>
            <label>
              Öncelik
              <select className={field} name="priority" defaultValue="NORMAL">
                {options(priorities)}
              </select>
            </label>
          </div>
          <label className="block">
            İlk mesaj
            <textarea
              className={field}
              rows={4}
              name="text"
              required
              maxLength={2000}
            />
          </label>
          <Button disabled={busy} type="submit">
            Talep oluştur
          </Button>
        </form>
      ) : (
        <>
          {list && !list.items.length && (
            <p className={card}>Henüz destek talebi yok.</p>
          )}
          {list?.items.map((t) => (
            <button
              className={card + ' block w-full hover:border-primary'}
              onClick={() => open(t.id, list.role)}
              key={t.id}
            >
              <Summary ticket={t} />
            </button>
          ))}
          {list?.nextCursor && (
            <Button disabled={busy} onClick={() => void load(list.nextCursor!)}>
              Daha fazla talep
            </Button>
          )}
        </>
      )}
    </>
  );
}

function Conversation({
  id,
  role,
  back,
}: {
  id: string;
  role: Role;
  back: () => void;
}) {
  const path = base + '/' + id;
  const [data, setData] = useState<Thread | null>(null);
  const [live, setLive] = useState(false);
  const [agents, setAgents] = useState<Page<Agent> | null>(null);
  const [error, setError] = useState('');
  const [network, setNetwork] = useState('');
  const [pending, setPending] = useState(false);
  const [text, setText] = useState('');
  const retry = useRef('');
  const refresh = useRef(() => {});
  const generation = useRef(0);
  useEffect(() => {
    let active = true;
    const socket = io(
      new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001')
        .origin,
      {
        path: '/support-live',
        transports: ['websocket'],
        withCredentials: true,
        auth: { ticket: id },
      },
    );
    async function sync() {
      if (!navigator.onLine) return;
      const sequence = ++generation.current;
      try {
        const page = await apiRequest<Thread>(path + '/messages');
        if (!active || sequence !== generation.current) return;
        setData((old) => {
          if (!old || !page.nextCursor) return page;
          const end = old.items.findIndex((m) => m.id === page.nextCursor);
          return end < 0
            ? page
            : {
                ...page,
                items: [...page.items, ...old.items.slice(end + 1)],
                nextCursor: old.nextCursor,
              };
        });
        setNetwork('');
        const unread = page.items.find(
          (m) => !m.readAt && m.sender.role !== role,
        );
        if (unread && role !== 'ADMIN' && !document.hidden) {
          await apiRequest(path + '/messages/' + unread.id + '/read', {
            method: 'PATCH',
          });
        }
      } catch (e) {
        if (!active || sequence !== generation.current) return;
        if (e instanceof AuthApiError && [401, 403, 404].includes(e.status)) {
          setData(null);
          socket.disconnect();
        }
        setNetwork(describe(e));
      }
    }
    const reload = () => {
      void sync();
    };
    refresh.current = reload;
    socket.on('connect', () => {
      setLive(true);
      reload();
    });
    socket.on('changed', reload);
    socket.on('disconnect', () => {
      if (active) {
        setLive(false);
        reload();
      }
    });
    socket.on('connect_error', () => setLive(false));
    const offline = () => {
      generation.current++;
      socket.disconnect();
      setLive(false);
      setNetwork(
        'Çevrimdışısın. Bağlantı geri geldiğinde konuşma yenilenecek.',
      );
    };
    const online = () => {
      socket.connect();
      reload();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    const poll = setInterval(() => {
      if (!document.hidden) reload();
    }, 10000);
    document.addEventListener('visibilitychange', reload);
    reload();
    return () => {
      active = false;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      socket.disconnect();
      clearInterval(poll);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [id, path, role]);
  async function more() {
    if (!data?.nextCursor) return;
    const cursor = data.nextCursor;
    setPending(true);
    try {
      const page = await apiRequest<Thread>(
        path + '/messages?cursor=' + cursor,
      );
      setData((old) =>
        old?.nextCursor === cursor
          ? { ...page, items: [...old.items, ...page.items] }
          : old,
      );
    } catch (e) {
      setError(describe(e));
    } finally {
      setPending(false);
    }
  }
  async function loadAgents() {
    setPending(true);
    setError('');
    try {
      const page = await apiRequest<Page<Agent>>(
        '/support/agents' +
          (agents?.nextCursor ? '?cursor=' + agents.nextCursor : ''),
      );
      setAgents({ ...page, items: [...(agents?.items ?? []), ...page.items] });
    } catch (e) {
      setError(describe(e));
    } finally {
      setPending(false);
    }
  }
  async function change(action: string, body: object) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await apiRequest(path + '/' + action, {
        method: action === 'messages' ? 'POST' : 'PATCH',
        body,
      });
      if (action === 'messages') {
        retry.current = '';
        setText('');
      }
      refresh.current();
    } catch (e) {
      setError(describe(e));
      refresh.current();
    } finally {
      setPending(false);
    }
  }
  const t = data?.ticket;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={back}>
          Taleplere dön
        </Button>
        <Button variant="ghost" onClick={() => refresh.current()}>
          Yenile
        </Button>
        <span role="status" className="text-sm text-muted">
          {live ? 'Canlı bağlantı' : 'Aralıklı yenileme'}
        </span>
      </div>
      {(error || network) && (
        <p className="text-danger" role="alert">
          {error || network}
        </p>
      )}
      {!data && !network && <p role="status">Mesajlar yükleniyor…</p>}
      {t && data && (
        <>
          <section className={card}>
            <Summary ticket={t} />
            {role === 'ADMIN' && t.status === 'OPEN' && (
              <>
                {(!agents || agents.nextCursor) && (
                  <Button
                    variant="outline"
                    disabled={pending}
                    onClick={() => void loadAgents()}
                  >
                    {agents ? 'Daha fazla temsilci' : 'Temsilcileri listele'}
                  </Button>
                )}
                {agents && !agents.items.length && (
                  <p>Uygun temsilci bulunamadı.</p>
                )}
                {agents?.items.length ? (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void change('agent', {
                        agentId: new FormData(e.currentTarget).get('agentId'),
                      });
                    }}
                  >
                    <label>
                      Temsilci
                      <select
                        className={field}
                        required
                        name="agentId"
                        defaultValue=""
                      >
                        <option disabled value="">
                          Seç
                        </option>
                        {agents.items.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.displayName || 'Temsilci'} · {a.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button disabled={pending}>Temsilci ata</Button>
                  </form>
                ) : null}
              </>
            )}
            <Button
              disabled={pending}
              variant="outline"
              onClick={() =>
                void change('state', {
                  status: t.status === 'OPEN' ? 'CLOSED' : 'OPEN',
                })
              }
            >
              {t.status === 'OPEN' ? 'Talebi kapat' : 'Yeniden aç'}
            </Button>
            {t.status === 'CLOSED' && role === 'STUDENT' && (
              <fieldset>
                <legend>Destekten ne kadar memnun kaldın?</legend>
                <div className="mt-2 flex flex-wrap gap-1">
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <Button
                      key={rating}
                      disabled={pending}
                      aria-pressed={rating === t.rating}
                      variant={rating === t.rating ? 'default' : 'outline'}
                      onClick={() => void change('rating', { rating })}
                    >
                      {rating}
                    </Button>
                  ))}
                </div>
              </fieldset>
            )}
            {t.rating && <p role="status">Memnuniyet puanı {t.rating}/5</p>}
          </section>
          {data.nextCursor && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => void more()}
            >
              Önceki mesajlar
            </Button>
          )}
          <ol aria-label="Mesajlar" aria-live="polite" className="space-y-3">
            {data.items
              .slice()
              .reverse()
              .map((m) => (
                <li
                  key={m.id}
                  className={
                    'max-w-[94%] rounded-2xl border border-border p-4 ' +
                    (m.sender.role === role
                      ? 'ml-auto bg-primary/10'
                      : 'bg-surface')
                  }
                >
                  <p className="text-xs text-muted">
                    {m.sender.role === 'STUDENT' ? 'Öğrenci' : 'Temsilci'} ·{' '}
                    {stamp(m.createdAt)} {m.readAt ? ' · Okundu' : ''}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words">
                    {m.text}
                  </p>
                </li>
              ))}
          </ol>
          {role !== 'ADMIN' && t.status === 'OPEN' && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                retry.current ||= crypto.randomUUID();
                void change('messages', { text, clientId: retry.current });
              }}
            >
              <label>
                Yanıtın
                <textarea
                  rows={3}
                  className={field}
                  required
                  disabled={pending}
                  value={text}
                  maxLength={2000}
                  onChange={(e) => {
                    retry.current = '';
                    setText(e.target.value);
                  }}
                />
              </label>
              <div className="flex items-center justify-between">
                <span>{text.length}/2000</span>
                <Button disabled={pending || !text.trim()}>Gönder</Button>
              </div>
            </form>
          )}
        </>
      )}
    </>
  );
}
