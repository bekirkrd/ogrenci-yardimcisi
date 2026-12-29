"use client";

import { Check, CircleAlert, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ToastTone = "success" | "error" | "info";

interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastMessage extends ToastInput {
  id: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastItem({
  item,
  onDismiss,
}: {
  item: ToastMessage;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(item.id), 5000);
    return () => window.clearTimeout(timer);
  }, [item.id, onDismiss]);

  const Icon =
    item.tone === "success" ? Check : item.tone === "error" ? CircleAlert : Info;

  return (
    <div
      className="flex w-full items-start gap-3 rounded-xl border border-border bg-surface p-4 text-foreground shadow-dialog"
      role={item.tone === "error" ? "alert" : "status"}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-5 shrink-0",
          item.tone === "success" && "text-success-foreground",
          item.tone === "error" && "text-danger",
          item.tone === "info" && "text-primary",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{item.title}</p>
        {item.description ? (
          <p className="mt-1 text-sm leading-5 text-muted">{item.description}</p>
        ) : null}
      </div>
      <Button
        aria-label="Bildirimi kapat"
        className="-mr-2 -mt-2"
        onClick={() => onDismiss(item.id)}
        size="icon"
        variant="ghost"
      >
        <X aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((input: ToastInput) => {
    const id = ++nextId.current;
    setToasts((current) => [...current.slice(-2), { ...input, id }]);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[90] flex flex-col items-end gap-3 sm:left-auto sm:w-[min(24rem,calc(100vw-2rem))]">
        {toasts.map((item) => (
          <div className="pointer-events-auto w-full" key={item.id}>
            <ToastItem item={item} onDismiss={dismiss} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error("useToast must be used within a ToastProvider.");
  }

  return context;
}
