'use client';

import {
  Bell,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Megaphone,
  Menu,
  MessageSquareText,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/auth-api';
import { cn } from '@/lib/utils';

export type NavigationRole = 'STUDENT' | 'REPRESENTATIVE' | 'ADMIN';

type NavigationItem = {
  href: string;
  icon: LucideIcon;
  id: string;
  label: string;
};

const studentNavigationItems: NavigationItem[] = [
  { href: '/#overview', icon: LayoutDashboard, id: 'overview', label: 'Panel' },
  { href: '/courses', icon: BookOpen, id: 'courses', label: 'Dersler' },
  { href: '/#todos', icon: ListChecks, id: 'todos', label: 'Yapılacaklar' },
  {
    href: '/assignments',
    icon: ClipboardCheck,
    id: 'assignments',
    label: 'Ödevler',
  },
  { href: '/#calendar', icon: CalendarDays, id: 'calendar', label: 'Takvim' },
  {
    href: '/announcements',
    icon: Megaphone,
    id: 'announcements',
    label: 'Duyurular',
  },
  { href: '/support', icon: LifeBuoy, id: 'support', label: 'Destek' },
  {
    href: '/feedback',
    icon: MessageSquareText,
    id: 'feedback',
    label: 'Geri bildirim',
  },
  {
    href: '/notifications',
    icon: Bell,
    id: 'notifications',
    label: 'Bildirimler',
  },
  { href: '/profile', icon: UserRound, id: 'profile', label: 'Profil' },
];

const representativeNavigationItems: NavigationItem[] = [
  { href: '/support', icon: LifeBuoy, id: 'support', label: 'Destek talepleri' },
  {
    href: '/announcements',
    icon: Megaphone,
    id: 'announcements',
    label: 'Duyurular',
  },
  {
    href: '/notifications',
    icon: Bell,
    id: 'notifications',
    label: 'Bildirimler',
  },
  { href: '/profile', icon: UserRound, id: 'profile', label: 'Profil' },
  { href: '/account', icon: KeyRound, id: 'account', label: 'Hesap ve MFA' },
];

const adminNavigationItems: NavigationItem[] = [
  {
    href: '/admin',
    icon: ShieldCheck,
    id: 'admin',
    label: 'Yönetim paneli',
  },
  {
    href: '/admin/academic',
    icon: GraduationCap,
    id: 'admin-academic',
    label: 'Akademik yönetim',
  },
  { href: '/support', icon: LifeBuoy, id: 'support', label: 'Destek' },
  {
    href: '/feedback',
    icon: MessageSquareText,
    id: 'feedback',
    label: 'Geri bildirim',
  },
  { href: '/profile', icon: UserRound, id: 'profile', label: 'Profil' },
  { href: '/account', icon: KeyRound, id: 'account', label: 'Hesap ve MFA' },
];

const previewNavigationItems: NavigationItem[] = [
  { href: '#overview', icon: LayoutDashboard, id: 'overview', label: 'Panel' },
  { href: '#courses', icon: BookOpen, id: 'courses', label: 'Dersler' },
  {
    href: '#assignments',
    icon: ClipboardCheck,
    id: 'assignments',
    label: 'Ödevler',
  },
  { href: '#calendar', icon: CalendarDays, id: 'calendar', label: 'Takvim' },
  { href: '#support', icon: LifeBuoy, id: 'support', label: 'Destek' },
  {
    href: '#feedback',
    icon: MessageSquareText,
    id: 'feedback',
    label: 'Geri Bildirim',
  },
  { href: '#profile', icon: UserRound, id: 'profile', label: 'Profil' },
];

const roleMeta: Record<
  NavigationRole,
  {
    brandHref: string;
    brandSub: string;
    sectionLabel: string;
    footerTitle: string;
    footerText: string;
    footerLinkLabel: string;
    footerHref: string;
    items: NavigationItem[];
  }
> = {
  STUDENT: {
    brandHref: '/#overview',
    brandSub: 'öğrenme alanın',
    sectionLabel: 'Öğrenme alanı',
    footerTitle: 'Öğrenme alanın',
    footerText: 'Derslerini ve sana yönelik duyuruları tek yerde takip et.',
    footerLinkLabel: 'Derslerini görüntüle',
    footerHref: '/courses',
    items: studentNavigationItems,
  },
  REPRESENTATIVE: {
    brandHref: '/support',
    brandSub: 'temsilci alanı',
    sectionLabel: 'Temsilci alanı',
    footerTitle: 'Destek akışı',
    footerText: 'Yalnızca sana atanan talepleri görür ve yanıtlarsın.',
    footerLinkLabel: 'Taleplere git',
    footerHref: '/support',
    items: representativeNavigationItems,
  },
  ADMIN: {
    brandHref: '/admin',
    brandSub: 'yönetim alanı',
    sectionLabel: 'Yönetim alanı',
    footerTitle: 'Yönetim ve denetim',
    footerText: 'Hassas işlemler MFA ve ek parola doğrulamasıyla korunur.',
    footerLinkLabel: 'Yönetim paneli',
    footerHref: '/admin',
    items: adminNavigationItems,
  },
};

function Brand({ href, subtitle }: { href: string; subtitle: string }) {
  return (
    <Link
      className="flex items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-focus"
      href={href}
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-teal/15 text-teal">
        <BookOpenCheck aria-hidden="true" className="size-6" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-bold tracking-tight text-white">
          öğrenci yardımcısı
        </span>
        <span className="text-xs text-white/75">{subtitle}</span>
      </span>
    </Link>
  );
}

function NavigationLinks({
  activeHash,
  currentPath,
  items,
  onNavigate,
  preview,
}: {
  activeHash: string;
  currentPath: string;
  items: NavigationItem[];
  onNavigate?: () => void;
  preview: boolean;
}) {
  return (
    <nav aria-label="Ana navigasyon" className="space-y-1">
      {items.map(({ href, icon: Icon, label }) => {
        const hash = href.startsWith('/#') ? href.slice(1) : href;
        const isHashLink = hash.startsWith('#');
        const active = isHashLink
          ? (preview || currentPath === '/') && activeHash === hash
          : href === '/'
            ? currentPath === '/'
            : href === '/admin'
              ? currentPath === '/admin'
              : currentPath === href || currentPath.startsWith(`${href}/`);

        return (
          <Link
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-white/80 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-teal',
              active && 'bg-white/12 text-white',
            )}
            href={href}
            key={href}
            onClick={onNavigate}
          >
            <Icon
              aria-hidden="true"
              className={cn(
                'size-5 shrink-0 text-white/70 group-hover:text-teal',
                active && 'text-teal',
              )}
            />
            <span>{label}</span>
            {active ? (
              <span
                aria-hidden="true"
                className="ml-auto size-1.5 rounded-full bg-teal"
              />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppNavigation({
  preview = false,
  role,
}: {
  preview?: boolean;
  role?: NavigationRole;
}) {
  const currentPath = usePathname();
  const [detectedRole, setDetectedRole] = useState<NavigationRole>('STUDENT');
  const effectiveRole: NavigationRole = role ?? detectedRole;
  const meta = roleMeta[effectiveRole];
  const items = preview ? previewNavigationItems : meta.items;
  const brandHref = preview ? '/design-system#overview' : meta.brandHref;
  const [activeHash, setActiveHash] = useState('#overview');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (preview || role) return;
    let active = true;
    void apiRequest<{ user?: { role?: NavigationRole } }>('/auth/me')
      .then((res) => {
        const nextRole = res.user?.role;
        if (
          active &&
          (nextRole === 'STUDENT' ||
            nextRole === 'REPRESENTATIVE' ||
            nextRole === 'ADMIN')
        ) {
          setDetectedRole(nextRole);
        }
      })
      .catch(() => {
        // Keep default student menu when unauthenticated; backend enforces all permissions.
      });
    return () => {
      active = false;
    };
  }, [preview, role]);

  useEffect(() => {
    const syncActiveLink = () => {
      setActiveHash(window.location.hash || '#overview');
    };

    syncActiveLink();
    window.addEventListener('hashchange', syncActiveLink);
    return () => window.removeEventListener('hashchange', syncActiveLink);
  }, []);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto border-r border-white/10 bg-navy px-4 py-6 md:flex">
        <div className="px-2">
          <Brand href={brandHref} subtitle={preview ? 'öğrenme alanın' : meta.brandSub} />
        </div>
        <p className="mb-3 mt-10 px-3 text-xs font-semibold uppercase tracking-[0.14em] text-white/80">
          {preview ? 'Öğrenme alanı' : meta.sectionLabel}
        </p>
        <NavigationLinks
          activeHash={activeHash}
          currentPath={currentPath}
          items={items}
          preview={preview}
        />
        <div className="mt-auto rounded-2xl border border-white/10 bg-white/[0.06] p-4">
          <p className="text-sm font-semibold text-white">
            {preview ? 'Öğrenme alanın' : meta.footerTitle}
          </p>
          <p className="mt-1 text-xs leading-5 text-white/75">
            {preview
              ? 'Derslerini ve sana yönelik duyuruları tek yerde takip et.'
              : meta.footerText}
          </p>
          <Link
            className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-teal outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-teal"
            href={preview ? '#support' : meta.footerHref}
          >
            {preview ? 'Derslerini görüntüle' : meta.footerLinkLabel}
          </Link>
        </div>
      </aside>

      <div className="md:hidden">
        <Dialog onOpenChange={setMobileOpen} open={mobileOpen}>
          <DialogTrigger asChild>
            <Button
              aria-label="Ana navigasyonu aç"
              className="fixed left-4 top-4 z-40 bg-surface shadow-card"
              size="icon"
              variant="outline"
            >
              <Menu aria-hidden="true" className="size-5" />
            </Button>
          </DialogTrigger>
          <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-[min(20rem,88vw)] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none border-0 bg-navy p-5 sm:rounded-none">
            <DialogTitle className="sr-only">Ana navigasyon</DialogTitle>
            <div className="mb-8 pr-10">
              <Brand href={brandHref} subtitle={preview ? 'öğrenme alanın' : meta.brandSub} />
            </div>
            <NavigationLinks
              activeHash={activeHash}
              currentPath={currentPath}
              items={items}
              onNavigate={() => setMobileOpen(false)}
              preview={preview}
            />
            <p className="mt-auto border-t border-white/10 pt-5 text-xs leading-5 text-white/75">
              {preview ? 'Öğrenme alanın, sade ve anlaşılır.' : meta.footerText}
            </p>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
}
