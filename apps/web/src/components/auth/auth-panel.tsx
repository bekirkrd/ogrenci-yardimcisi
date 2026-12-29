"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authRequest } from "@/lib/auth-api";

export type AuthPanelMode =
  | "login"
  | "register"
  | "forgot"
  | "reset"
  | "verify";

type LoginResponse = {
  mfaSetupRequired: boolean;
};

export function AuthPanel({ mode }: { mode: AuthPanelMode }) {
  const router = useRouter();
  const handledToken = useRef(false);
  const token = useSyncExternalStore(
    subscribeToHash,
    readTokenFromHash,
    () => null,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (mode !== "reset" && mode !== "verify") {
      return;
    }

    if (token && window.location.hash.includes("token=")) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }

    if (mode === "verify" && token && !handledToken.current) {
      handledToken.current = true;
      void authRequest<{ message: string }>("/verify-email", {
        method: "POST",
        body: { token },
      })
        .then((result) => setMessage(result.message))
        .catch((requestError: unknown) => setError(toMessage(requestError)));
    }
  }, [mode, token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    if ((mode === "register" || mode === "reset") && password !== confirmation) {
      setError("Parola alanları eşleşmiyor.");
      document.getElementById("password-confirmation")?.focus();
      return;
    }

    setPending(true);
    try {
      if (mode === "login") {
        const result = await authRequest<LoginResponse>("/login", {
          method: "POST",
          body: { email, password, ...(mfaCode ? { mfaCode } : {}) },
        });
        router.push(result.mfaSetupRequired ? "/account?mfa=setup" : "/account");
        return;
      }

      if (mode === "register") {
        const result = await authRequest<{ message: string }>("/register", {
          method: "POST",
          body: { email, password },
        });
        setMessage(result.message);
        return;
      }

      if (mode === "forgot") {
        const result = await authRequest<{ message: string }>(
          "/forgot-password",
          { method: "POST", body: { email } },
        );
        setMessage(result.message);
        return;
      }

      if (mode === "reset") {
        const result = await authRequest<{ message: string }>(
          "/reset-password",
          { method: "POST", body: { token: token ?? "", password } },
        );
        setMessage(result.message);
      }
    } catch (requestError: unknown) {
      setError(toMessage(requestError));
    } finally {
      setPending(false);
    }
  }

  if (mode === "verify") {
    const verifying = Boolean(token && !error && !message);
    return (
      <div aria-busy={verifying} className="space-y-4">
        {verifying ? <LoadingMessage message="E-posta adresi doğrulanıyor…" /> : null}
        <Feedback
          error={
            error ||
            (token === null
              ? "Bağlantı geçersiz veya süresi dolmuş olabilir."
              : "")
          }
          message={message}
        />
        {!verifying ? <AuthLinks mode={mode} /> : null}
      </div>
    );
  }

  if (mode === "reset" && !token) {
    return (
      <div className="space-y-4">
        <Feedback
          error={
            error ||
            (token === null
              ? "Parola yenileme bağlantısı bulunamadı."
              : "Bağlantı okunuyor…")
          }
          message=""
        />
        <AuthLinks mode={mode} />
      </div>
    );
  }

  return (
    <form aria-busy={pending} className="space-y-4" onSubmit={submit}>
      {mode === "login" || mode === "register" || mode === "forgot" ? (
        <Field
          autoComplete="email"
          id="email"
          label="E-posta"
          onChange={setEmail}
          required
          type="email"
          value={email}
        />
      ) : null}

      {mode === "login" || mode === "register" || mode === "reset" ? (
        <Field
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          id="password"
          label="Parola"
          minLength={mode === "login" ? undefined : 12}
          onChange={setPassword}
          required
          type="password"
          value={password}
        />
      ) : null}

      {mode === "register" || mode === "reset" ? (
        <Field
          autoComplete="new-password"
          id="password-confirmation"
          mismatch={error === "Parola alanları eşleşmiyor." && password !== confirmation}
          label="Parolayı tekrar yazın"
          minLength={12}
          onChange={(value) => { setConfirmation(value); setError(""); }}
          required
          type="password"
          value={confirmation}
        />
      ) : null}

      {mode === "login" ? (
        <Field
          autoComplete="one-time-code"
          id="mfa-code"
          inputMode="numeric"
          label="MFA kodu (temsilci/yönetici)"
          maxLength={6}
          onChange={setMfaCode}
          pattern="[0-9]{6}"
          type="text"
          value={mfaCode}
        />
      ) : null}

      <Feedback error={error} message={message} />

      <Button className="w-full" disabled={pending} type="submit">
        {pending ? (
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        ) : null}
        {pending ? "İşleniyor…" : submitLabel(mode)}
      </Button>

      <AuthLinks mode={mode} />
    </form>
  );
}

function Field({
  autoComplete,
  id,
  inputMode,
  mismatch,
  label,
  maxLength,
  minLength,
  onChange,
  pattern,
  required = false,
  type,
  value,
}: {
  autoComplete?: string;
  id: string;
  inputMode?: "numeric" | "text" | "email" | "search" | "tel" | "url" | "none" | "decimal";
  label: string;
  mismatch?: boolean;
  maxLength?: number;
  minLength?: number;
  onChange: (value: string) => void;
  pattern?: string;
  required?: boolean;
  type: string;
  value: string;
}) {
  const [problem, setProblem] = useState("");
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-foreground" htmlFor={id}>
        {label}
      </label>
      <Input
        aria-invalid={Boolean(problem || mismatch)}
        aria-describedby={problem ? id + "-problem" : mismatch ? "auth-error" : undefined}
        onInvalid={(event) => {
          const validity = event.currentTarget.validity;
          setProblem(validity.valueMissing ? "Bu alanı doldurun." :
            validity.typeMismatch ? "Geçerli bir e-posta adresi girin." :
            validity.patternMismatch ? "Altı rakamdan oluşan kodu girin." :
            "En az " + minLength + " karakter girin.");
        }}
        autoComplete={autoComplete}
        id={id}
        inputMode={inputMode}
        maxLength={maxLength}
        minLength={minLength}
        onChange={(event) => { setProblem(""); onChange(event.target.value); }}
        pattern={pattern}
        required={required}
        type={type}
        value={value}
      />
      {problem && <p id={id + "-problem"} className="text-sm text-danger">{problem}</p>}
    </div>
  );
}

function Feedback({ error, message }: { error: string; message: string }) {
  return (
    <>
      {error ? (
        <p id="auth-error" className="rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">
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

function LoadingMessage({ message }: { message: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted">
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
      {message}
    </p>
  );
}

function AuthLinks({ mode }: { mode: AuthPanelMode }) {
  if (mode === "login") {
    return (
      <div className="flex flex-col gap-2 text-sm sm:flex-row sm:justify-between">
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/forgot-password">
          Parolamı unuttum
        </Link>
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/register">
          Hesap oluştur
        </Link>
      </div>
    );
  }

  return (
    <p className="text-center text-sm text-muted">
      {mode === "register" ? "Zaten hesabın var mı?" : "Giriş sayfasına dön"}{" "}
      <Link className="font-semibold text-primary underline-offset-4 hover:underline" href="/login">
        Giriş yap
      </Link>
    </p>
  );
}

function submitLabel(mode: AuthPanelMode): string {
  switch (mode) {
    case "login":
      return "Giriş yap";
    case "register":
      return "Hesap oluştur";
    case "forgot":
      return "Sıfırlama bağlantısı gönder";
    case "reset":
      return "Parolayı yenile";
    case "verify":
      return "E-postayı doğrula";
  }
}

function toMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "İşlem tamamlanamadı. Lütfen tekrar deneyin.";
}

function subscribeToHash(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function readTokenFromHash(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}
