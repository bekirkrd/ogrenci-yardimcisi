"use client";

import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

export function ConnectionStatus() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <div role="status" className="bg-warning-soft text-center text-sm text-warning-foreground">
      {!online && <p className="p-3">Çevrimdışısınız. Bağlantı geri geldiğinde işleminizi tekrar deneyin.</p>}
    </div>
  );
}
