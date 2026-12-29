import {
  AppNavigation,
  type NavigationRole,
} from '@/components/app-navigation';
import { ThemeToggle } from '@/components/theme-toggle';
import type { ReactNode } from 'react';

export function LearningPageShell({
  title,
  description,
  subtitle = 'Dersler ve duyurular',
  role,
  children,
}: {
  title: string;
  description: string;
  subtitle?: string;
  role?: NavigationRole;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-surface focus:p-3"
        href="#learning-main"
      >
        Ana içeriğe geç
      </a>
      <AppNavigation role={role} />
      <div className="min-h-screen md:pl-64">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
            <div className="min-w-0 pl-12 md:pl-0">
              <p className="truncate text-sm font-semibold text-foreground">
                Öğrenci Yardımcısı
              </p>
              <p className="hidden text-xs text-muted sm:block">{subtitle}</p>
            </div>
            <ThemeToggle />
          </div>
        </header>
        <main
          id="learning-main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-7 sm:px-6 sm:py-9 lg:px-10"
        >
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              {title}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted sm:text-base">
              {description}
            </p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
