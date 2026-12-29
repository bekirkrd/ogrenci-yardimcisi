"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthApiError, authRequest } from "@/lib/auth-api";

type UserInfo = {
  id: string;
  email: string;
  role: "STUDENT" | "REPRESENTATIVE" | "ADMIN";
  emailVerifiedAt: string | null;
  mfaEnabled: boolean;
};

type SessionInfo = {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
};

type SessionsResponse = {
  items: SessionInfo[];
  nextCursor: string | null;
};

type MfaSetup = {
  secret: string;
  otpauthUrl: string;
};

export function AccountPanel() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [mfaSetup, setMfaSetup] = useState<MfaSetup | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadAccount = useCallback(async () => {
    try {
      const [profile, sessionList] = await Promise.all([
        authRequest<{ user: UserInfo }>("/me"),
        authRequest<SessionsResponse>("/sessions"),
      ]);
      setUser(profile.user);
      setSessions(sessionList.items);
    } catch (requestError: unknown) {
      if (requestError instanceof AuthApiError && requestError.status === 401) {
        router.replace("/login");
      } else {
        setError(toMessage(requestError));
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  const startMfaSetup = useCallback(async () => {
    try {
      const setup = await authRequest<MfaSetup>("/mfa/setup", {
        method: "POST",
      });
      setMfaSetup(setup);
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function initialize() {
      const setupRequested =
        new URLSearchParams(window.location.search).get("mfa") === "setup";

      try {
        if (setupRequested) {
          const setup = await authRequest<MfaSetup>("/mfa/setup", {
            method: "POST",
          });
          if (active) {
            setMfaSetup(setup);
          }
        } else {
          const [profile, sessionList] = await Promise.all([
            authRequest<{ user: UserInfo }>("/me"),
            authRequest<SessionsResponse>("/sessions"),
          ]);
          if (active) {
            setUser(profile.user);
            setSessions(sessionList.items);
          }
        }
      } catch (requestError: unknown) {
        if (requestError instanceof AuthApiError && requestError.status === 401) {
          router.replace("/login");
        } else if (active) {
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

  async function confirmMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await authRequest<void>("/mfa/confirm", {
        method: "POST",
        body: { code: mfaCode },
      });
      setMfaSetup(null);
      await loadAccount();
      router.replace("/account");
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function endSession(path: "/logout" | "/logout-all") {
    setPending(true);
    setError("");
    try {
      await authRequest<void>(path, { method: "POST" });
      router.replace("/login");
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  async function revokeSession(id: string) {
    setPending(true);
    setError("");
    try {
      await authRequest<void>(`/sessions/${id}`, { method: "DELETE" });
      setSessions((current) => current.filter((session) => session.id !== id));
      setMessage("Oturum iptal edildi.");
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return (
      <p aria-live="polite" className="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        Güvenli hesap bilgileri yükleniyor…
      </p>
    );
  }

  if (mfaSetup) {
    return (
      <section aria-labelledby="mfa-title" className="space-y-5">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="font-semibold text-foreground" id="mfa-title">
              İki aşamalı doğrulama
            </h2>
            <p className="text-sm text-muted">
              Authenticator uygulamasına bu anahtarı ekle.
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-border bg-background p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Kurulum anahtarı
          </p>
          <code className="block break-all font-mono text-sm text-foreground">
            {mfaSetup.secret}
          </code>
          <p className="break-all text-xs text-muted">
            Otomatik ekleme URI: {mfaSetup.otpauthUrl}
          </p>
        </div>

        <form className="space-y-4" onSubmit={confirmMfa}>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="mfa-confirmation-code">
              Uygulamadaki 6 haneli kod
            </label>
            <Input
              autoComplete="one-time-code"
              id="mfa-confirmation-code"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) => setMfaCode(event.target.value)}
              pattern="[0-9]{6}"
              required
              value={mfaCode}
            />
          </div>
          <Feedback error={error} message={message} />
          <Button className="w-full" disabled={pending} type="submit">
            {pending ? "Doğrulanıyor…" : "MFA'yı etkinleştir"}
          </Button>
        </form>

        <Button
          className="w-full"
          disabled={pending}
          onClick={() => void endSession("/logout")}
          variant="outline"
        >
          Çıkış yap
        </Button>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="space-y-4">
        <Feedback error={error || "Hesap bilgileri yüklenemedi."} message="" />
        <Button onClick={() => void loadAccount()} variant="outline">
          Yeniden dene
        </Button>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <Feedback error={error} message={message} />

      <div className="rounded-xl border border-border bg-background p-4">
        <p className="text-sm text-muted">E-posta</p>
        <p className="mt-1 break-all font-medium text-foreground">{user.email}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge>{roleLabel(user.role)}</Badge>
          {user.role === "ADMIN" && user.mfaEnabled && (
            <Link href="/admin" className="inline-flex min-h-11 items-center text-primary underline">Yönetim paneli</Link>
          )}
          <Badge variant={user.mfaEnabled ? "success" : "outline"}>
            {user.mfaEnabled ? "MFA etkin" : "MFA gerekli değil"}
          </Badge>
        </div>
      </div>

      {(user.role === "ADMIN" || user.role === "REPRESENTATIVE") &&
      !user.mfaEnabled ? (
        <Button
          className="w-full"
          disabled={pending}
          onClick={() => {
            setPending(true);
            void startMfaSetup().finally(() => setPending(false));
          }}
          variant="outline"
        >
          <ShieldCheck aria-hidden="true" className="size-4" />
          MFA kurulumunu başlat
        </Button>
      ) : null}

      <div className="space-y-3">
        <div>
          <h2 className="font-semibold text-foreground">Etkin oturumlar</h2>
          <p className="text-sm text-muted">
            Yalnızca bu hesaba ait oturumlar listelenir.
          </p>
        </div>
        {sessions.length ? (
          <ul className="space-y-2">
            {sessions.map((session) => (
              <li
                className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                key={session.id}
              >
                <div className="text-sm">
                  <p className="font-medium text-foreground">
                    {session.current ? "Bu oturum" : "Diğer oturum"}
                  </p>
                  <p className="text-xs text-muted">
                    Son kullanım: {formatDate(session.lastUsedAt)}
                  </p>
                </div>
                {session.current ? (
                  <Badge variant="outline">Geçerli</Badge>
                ) : (
                  <Button
                    disabled={pending}
                    onClick={() => void revokeSession(session.id)}
                    size="sm"
                    variant="outline"
                  >
                    Oturumu iptal et
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-background p-4 text-sm text-muted">
            Etkin oturum bulunamadı.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row">
        <Button
          className="flex-1"
          disabled={pending}
          onClick={() => void endSession("/logout")}
          variant="outline"
        >
          Bu cihazdan çıkış
        </Button>
        <Button
          className="flex-1"
          disabled={pending}
          onClick={() => void endSession("/logout-all")}
          variant="destructive"
        >
          Tüm cihazlardan çıkış
        </Button>
      </div>

      <Link
        className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        href="/"
      >
        Ana ekrana dön
      </Link>
    </section>
  );
}

function Feedback({ error, message }: { error: string; message: string }) {
  return (
    <>
      {error ? (
        <p aria-live="assertive" className="rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p aria-live="polite" className="rounded-xl bg-teal/10 p-3 text-sm text-foreground" role="status">
          {message}
        </p>
      ) : null}
    </>
  );
}

function roleLabel(role: UserInfo["role"]): string {
  switch (role) {
    case "ADMIN":
      return "Yönetici";
    case "REPRESENTATIVE":
      return "Temsilci";
    case "STUDENT":
      return "Öğrenci";
  }
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function toMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "İşlem tamamlanamadı. Lütfen tekrar deneyin.";
}
