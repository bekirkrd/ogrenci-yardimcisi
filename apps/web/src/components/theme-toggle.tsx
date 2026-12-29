"use client";

import { SunMoon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

const themeStorageKey = "ogrenci-yardimcisi-theme";

export function ThemeToggle() {
  useEffect(() => {
    const savedTheme = window.localStorage.getItem(themeStorageKey);

    if (savedTheme === "light" || savedTheme === "dark") {
      document.documentElement.dataset.theme = savedTheme;
    }
  }, []);

  function toggleTheme() {
    const currentTheme =
      document.documentElement.dataset.theme ??
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const nextTheme = currentTheme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem(themeStorageKey, nextTheme);
  }

  return (
    <Button
      aria-label="Açık ve koyu tema arasında geçiş yap"
      onClick={toggleTheme}
      size="icon"
      variant="outline"
    >
      <SunMoon aria-hidden="true" className="size-5" />
    </Button>
  );
}
