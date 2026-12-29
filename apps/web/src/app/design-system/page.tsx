import type { Metadata } from 'next';
import {
  ArrowDownRight,
  BookOpen,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  Layers3,
  ListChecks,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { AppNavigation } from '@/components/app-navigation';
import { DemoInteractions } from '@/components/demo-interactions';
import { ThemeToggle } from '@/components/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const weekdays = [
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
  'Pazar',
];

function SectionHeading({
  description,
  eyebrow,
  id,
  title,
}: {
  description: string;
  eyebrow: string;
  id: string;
  title: string;
}) {
  return (
    <div className="mb-5 max-w-2xl">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-foreground">
        {eyebrow}
      </p>
      <h2
        className="mt-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl"
        id={id}
      >
        {title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
    </div>
  );
}

function EmptyState({
  description,
  icon: Icon,
  title,
}: {
  description: string;
  icon: typeof BookOpen;
  title: string;
}) {
  return (
    <div className="flex min-h-44 flex-col items-center justify-center px-5 py-8 text-center">
      <span className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-5 text-muted">
        {description}
      </p>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
}: {
  icon: typeof BookOpen;
  label: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-4 p-5 pt-5 sm:p-5 sm:pt-5">
        <div>
          <p className="text-sm font-medium text-muted">{label}</p>
          <p
            aria-label={`${label}: henüz veri yok`}
            className="mt-3 text-3xl font-bold text-foreground"
          >
            —
          </p>
          <p className="mt-1 text-xs text-muted">
            Veriler bağlandığında görünür
          </p>
        </div>
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon aria-hidden="true" className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

function TokenSwatch({
  className,
  label,
  value,
}: {
  className: string;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface p-3">
      <span
        aria-hidden="true"
        className={cn('size-10 shrink-0 rounded-xl', className)}
      />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-foreground">
          {label}
        </span>
        <span className="block text-xs text-muted">{value}</span>
      </span>
    </div>
  );
}

export const metadata: Metadata = {
  title: 'Tasarım Sistemi Önizlemesi | Öğrenci Yardımcısı',
};

export default function DesignSystemPage() {
  return (
    <div className="min-h-screen bg-background">
      <a
        className="sr-only z-[100] rounded-lg bg-surface p-3 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        href="#main-content"
      >
        Ana içeriğe geç
      </a>
      <AppNavigation preview />
      <div className="min-h-screen md:pl-64">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/90 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
            <div className="min-w-0 pl-12 md:pl-0">
              <p className="truncate text-sm font-semibold text-foreground">
                Öğrenci Yardımcısı
              </p>
              <p className="hidden text-xs text-muted sm:block">
                Tasarım sistemi önizlemesi
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge className="hidden sm:inline-flex" variant="outline">
                FAZ 03 · Örnek görünüm
              </Badge>
              <Link
                aria-label="Giriş yap"
                className={cn(buttonVariants({ variant: 'outline' }))}
                href="/login"
              >
                Giriş
              </Link>
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main
          className="mx-auto flex w-full max-w-[1440px] flex-col gap-10 px-4 py-7 sm:px-6 sm:py-9 lg:gap-14 lg:px-10"
          id="main-content"
        >
          <section
            aria-labelledby="overview-title"
            className="scroll-mt-24"
            id="overview"
          >
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <Badge variant="default">
                <Sparkles aria-hidden="true" className="size-3.5" />
                Ortak arayüz dili
              </Badge>
              <span className="text-xs text-muted">
                Gerçek hesap veya ders verisi kullanılmıyor.
              </span>
            </div>
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-3xl">
                <h1
                  className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                  id="overview-title"
                >
                  Öğrenme alanın, sade ve anlaşılır.
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
                  Renk, tipografi ve etkileşimleri tek bir tutarlı sistemde
                  buluşturuyoruz. Bu önizleme yalnızca arayüz bileşenlerini
                  gösterir.
                </p>
              </div>
              <Link
                className={cn(
                  buttonVariants({ size: 'default', variant: 'default' }),
                  'shrink-0',
                )}
                href="#component-catalog"
              >
                Bileşenleri keşfet
                <ArrowDownRight aria-hidden="true" className="size-4" />
              </Link>
            </div>

            <Card className="relative overflow-hidden border-0 bg-navy text-white shadow-dialog">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(73,211,195,0.22),transparent_38%),linear-gradient(115deg,transparent_35%,rgba(81,64,143,0.72))]"
              />
              <CardContent className="relative grid gap-8 p-6 pt-6 sm:p-8 sm:pt-8 lg:grid-cols-[1.4fr_0.6fr] lg:items-end lg:p-10 lg:pt-10">
                <div className="max-w-2xl">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">
                    Daha net bir başlangıç
                  </p>
                  <h2 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">
                    Her adımda neye ihtiyacın olduğunu bil.
                  </h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-white/75">
                    Panel, ders, ödev ve destek alanları aynı görsel dili
                    kullanır. İçerik bağlandığında her durumda anlaşılır geri
                    bildirim sunar.
                  </p>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row lg:flex-col lg:items-start">
                  <Badge
                    className="w-fit border border-white/15 bg-white/10 text-white"
                    variant="secondary"
                  >
                    <Check aria-hidden="true" className="size-3.5" />
                    Erişilebilir temeller
                  </Badge>
                  <Link
                    className={cn(
                      buttonVariants({ variant: 'secondary' }),
                      'w-fit border-white/20 bg-white text-navy hover:bg-white/90',
                    )}
                    href="#feedback"
                  >
                    Durum örneklerine bak
                  </Link>
                </div>
              </CardContent>
            </Card>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard icon={BookOpen} label="Dersler" />
              <MetricCard icon={ListChecks} label="Açık ödevler" />
              <MetricCard icon={CalendarDays} label="Yaklaşan etkinlikler" />
              <MetricCard icon={MessageCircle} label="Destek kayıtları" />
            </div>
          </section>

          <section
            aria-labelledby="tokens-title"
            className="scroll-mt-24"
            id="tokens"
          >
            <SectionHeading
              description="Derin lacivert ve mor ana palet; turkuaz odak/vurgu, mercan ikincil vurgu. Durumlar her zaman metin ve ikonla da belirtilir."
              eyebrow="01 · Görsel dil"
              id="tokens-title"
              title="Renk ve tipografi tokenları"
            />
            <Card>
              <CardContent className="grid gap-8 p-5 pt-5 sm:p-6 sm:pt-6 lg:grid-cols-[1fr_0.8fr]">
                <div>
                  <p className="mb-3 text-sm font-semibold text-foreground">
                    Renk paleti
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TokenSwatch
                      className="bg-navy"
                      label="Derin lacivert"
                      value="navy"
                    />
                    <TokenSwatch
                      className="bg-primary"
                      label="Ana mor"
                      value="primary"
                    />
                    <TokenSwatch
                      className="bg-teal"
                      label="Turkuaz vurgu"
                      value="teal"
                    />
                    <TokenSwatch
                      className="bg-coral"
                      label="Mercan vurgu"
                      value="coral"
                    />
                    <TokenSwatch
                      className="border border-border bg-surface"
                      label="Yüzey"
                      value="surface"
                    />
                    <TokenSwatch
                      className="bg-surface-muted"
                      label="Yumuşak yüzey"
                      value="surface-muted"
                    />
                  </div>
                </div>
                <div className="space-y-5">
                  <div>
                    <p className="mb-3 text-sm font-semibold text-foreground">
                      Tipografi
                    </p>
                    <p className="text-3xl font-bold tracking-tight text-foreground">
                      Net ve sakin
                    </p>
                    <p className="mt-2 text-base leading-7 text-muted">
                      Başlıklar kısa; gövde metni rahat okunur satır uzunluğunda
                      tutulur.
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      Geist Sans · 14–36 px · 1.5 satır aralığı
                    </p>
                  </div>
                  <div>
                    <p className="mb-3 text-sm font-semibold text-foreground">
                      Boşluk ölçeği
                    </p>
                    <div className="flex flex-wrap items-end gap-3">
                      {[4, 8, 12, 16, 24, 32].map((size) => (
                        <div
                          className="flex flex-col items-center gap-2"
                          key={size}
                        >
                          <span
                            aria-hidden="true"
                            className="block rounded bg-primary/70"
                            style={{ height: `${size}px`, width: `${size}px` }}
                          />
                          <span className="text-[11px] text-muted">
                            {size}px
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="courses-title"
            className="scroll-mt-24"
            id="courses"
          >
            <SectionHeading
              description="Kart yapısı başlık, açıklama, rozet ve eylemler için tekrar kullanılabilir. Aşağıdaki içerik gerçek ders bilgisi değil, bileşen örneğidir."
              eyebrow="02 · Dersler"
              id="courses-title"
              title="Kart bileşeni"
            />
            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <BookOpen aria-hidden="true" className="size-5" />
                    </span>
                    <Badge variant="outline">Örnek</Badge>
                  </div>
                  <CardTitle className="pt-3">Ders kartı</CardTitle>
                  <CardDescription>
                    Ders özeti ve sonraki adım için dengeli içerik hiyerarşisi.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                    <div className="h-full w-2/3 rounded-full bg-teal" />
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    İlerleme verisi henüz bağlı değil
                  </p>
                </CardContent>
              </Card>
              <Card className="border-primary/25">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-teal/15 text-teal-foreground">
                      <Layers3 aria-hidden="true" className="size-5" />
                    </span>
                    <Badge variant="success">Hazır durum</Badge>
                  </div>
                  <CardTitle className="pt-3">Vurgulu kart</CardTitle>
                  <CardDescription>
                    Önemli içerik kenarlık ve ikonla desteklenir; yalnızca renge
                    dayanmaz.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Badge variant="outline">Kart örneği</Badge>
                </CardContent>
              </Card>
              <Card className="border-dashed bg-surface-muted/50 shadow-none">
                <CardContent className="flex h-full min-h-48 flex-col items-center justify-center p-5 pt-5 text-center">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-surface text-muted">
                    <BookOpen aria-hidden="true" className="size-5" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    Ders kartı boş durumu
                  </p>
                  <p className="mt-1 max-w-xs text-sm leading-5 text-muted">
                    Henüz ders bilgisi yok. Veri geldiğinde bu alan açıklayıcı
                    bir boş durum gösterir.
                  </p>
                </CardContent>
              </Card>
            </div>
          </section>

          <section
            aria-labelledby="assignments-title"
            className="scroll-mt-24"
            id="assignments"
          >
            <SectionHeading
              description="Tablo başlıkları semantik kalır, dar ekranlarda yatay kaydırma yalnızca tablo alanıyla sınırlıdır."
              eyebrow="03 · Ödevler"
              id="assignments-title"
              title="Tablo ve boş durum"
            />
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Ödev listesi</CardTitle>
                  <CardDescription className="mt-1">
                    Gerçek kayıt içermeyen tablo örneği
                  </CardDescription>
                </div>
                <Badge variant="outline">0 kayıt</Badge>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableCaption>
                    Örnek: ödev tablosu ve kayıt yok durumu.
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ödev</TableHead>
                      <TableHead>Ders</TableHead>
                      <TableHead>Son tarih</TableHead>
                      <TableHead>Durum</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="py-8 text-center" colSpan={4}>
                        <EmptyState
                          description="Ödevler eklendiğinde teslim bilgileri burada listelenir."
                          icon={ListChecks}
                          title="Henüz ödev yok"
                        />
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="calendar-title"
            className="scroll-mt-24"
            id="calendar"
          >
            <SectionHeading
              description="Responsive grid küçük ekranlarda iki, geniş ekranlarda yedi sütuna dönüşür; takvim verisi bu önizlemede yoktur."
              eyebrow="04 · Takvim"
              id="calendar-title"
              title="Haftalık görünüm"
            />
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Haftalık plan</CardTitle>
                  <CardDescription className="mt-1">
                    Örnek görünüm · tarih veya etkinlik yüklenmedi
                  </CardDescription>
                </div>
                <Badge variant="secondary">Etkinlik yok</Badge>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {weekdays.map((day) => (
                    <div
                      aria-label={`${day}: planlanmış etkinlik yok`}
                      className="flex min-h-24 flex-col rounded-xl border border-border bg-background p-3"
                      key={day}
                    >
                      <span className="text-xs font-semibold text-muted">
                        {day}
                      </span>
                      <span
                        aria-hidden="true"
                        className="mt-auto text-sm text-muted/70"
                      >
                        —
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center gap-2 rounded-xl bg-surface-muted p-3 text-sm text-muted">
                  <Clock3 aria-hidden="true" className="size-4 shrink-0" />
                  <span>
                    Takvim bağlantısı hazır olduğunda etkinlikler burada
                    görünür.
                  </span>
                </div>
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="support-title"
            className="scroll-mt-24"
            id="support"
          >
            <SectionHeading
              description="Etiketler, açıklama ve hata metinleri alanlarla ilişkilendirilir. Form denemesi tarayıcıdan veri göndermez."
              eyebrow="05 · Destek"
              id="support-title"
              title="Form alanları ve etkileşimler"
            />
            <Card>
              <CardHeader>
                <CardTitle>Input, select, dialog ve toast</CardTitle>
                <CardDescription>
                  Boş alanla göndererek doğrulama durumunu; doldurarak yerel
                  başarı bildirimini deneyebilirsin.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <DemoInteractions />
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="feedback-title"
            className="scroll-mt-24"
            id="feedback"
          >
            <SectionHeading
              description="Yükleniyor, boş, hata ve başarı örneklerinde metin ve simge kullanılır; durum yalnızca renkle aktarılmaz."
              eyebrow="06 · Geri bildirim"
              id="feedback-title"
              title="Loading, empty, error ve success"
            />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card>
                <CardContent
                  aria-busy="true"
                  aria-label="Örnek içerik yükleniyor"
                  className="space-y-3 p-5 pt-5"
                  role="status"
                >
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-primary" />
                    <p className="text-sm font-semibold text-foreground">
                      Yükleniyor
                    </p>
                  </div>
                  <div className="h-3 w-4/5 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" />
                  <div className="h-3 w-3/5 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" />
                  <div className="h-8 w-full animate-pulse rounded-lg bg-surface-muted motion-reduce:animate-none" />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5 pt-5">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-muted" />
                    <p className="text-sm font-semibold text-foreground">
                      Boş durum
                    </p>
                  </div>
                  <p className="mt-3 text-sm leading-5 text-muted">
                    Henüz kayıt yok. Bir sonraki adımı anlaşılır biçimde anlat.
                  </p>
                </CardContent>
              </Card>
              <Card className="border-danger/30">
                <CardContent className="p-5 pt-5">
                  <div className="flex items-center gap-2">
                    <CircleAlert
                      aria-hidden="true"
                      className="size-4 text-danger"
                    />
                    <p className="text-sm font-semibold text-foreground">
                      Hata durumu
                    </p>
                  </div>
                  <p className="mt-3 text-sm leading-5 text-muted">
                    İşlem tamamlanamadı. Açıklama ve tekrar deneme yolu sun.
                  </p>
                </CardContent>
              </Card>
              <Card className="border-success-foreground/30">
                <CardContent className="p-5 pt-5">
                  <div className="flex items-center gap-2">
                    <Check
                      aria-hidden="true"
                      className="size-4 text-success-foreground"
                    />
                    <p className="text-sm font-semibold text-foreground">
                      Başarı durumu
                    </p>
                  </div>
                  <p className="mt-3 text-sm leading-5 text-muted">
                    İşlem tamamlandı. Sonuç kısa ve açık bir metinle doğrulanır.
                  </p>
                </CardContent>
              </Card>
            </div>
          </section>

          <section
            aria-labelledby="components-title"
            className="scroll-mt-24"
            id="component-catalog"
          >
            <SectionHeading
              description="Ortak buton boyutları ve etiket varyantları, tüm uygulamada aynı etkileşim ve odak davranışını kullanır."
              eyebrow="07 · Bileşen kataloğu"
              id="components-title"
              title="Button ve badge"
            />
            <Card>
              <CardContent className="space-y-7 p-5 pt-5 sm:p-6 sm:pt-6">
                <div>
                  <p className="mb-3 text-sm font-semibold text-foreground">
                    Buton varyantları
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button type="button">Ana eylem</Button>
                    <Button type="button" variant="secondary">
                      İkincil
                    </Button>
                    <Button type="button" variant="outline">
                      Çerçeveli
                    </Button>
                    <Button type="button" variant="ghost">
                      Sessiz
                    </Button>
                    <Button type="button" variant="destructive">
                      Dikkat
                    </Button>
                    <Button disabled type="button">
                      Devre dışı
                    </Button>
                  </div>
                </div>
                <div>
                  <p className="mb-3 text-sm font-semibold text-foreground">
                    Durum etiketleri
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="default">Bilgi</Badge>
                    <Badge variant="success">
                      <Check aria-hidden="true" className="size-3.5" />
                      Tamamlandı
                    </Badge>
                    <Badge variant="warning">Bekliyor</Badge>
                    <Badge variant="destructive">İşlem gerekli</Badge>
                    <Badge variant="outline">Taslak</Badge>
                  </div>
                </div>
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="profile-title"
            className="scroll-mt-24"
            id="profile"
          >
            <SectionHeading
              description="Başlangıçta işletim sisteminin açık/koyu tercihi izlenir; kullanıcı değiştirdiği görünümü bu tarayıcıda saklayabilir."
              eyebrow="08 · Profil ve görünüm"
              id="profile-title"
              title="Tema tercihi"
            />
            <Card>
              <CardContent className="flex flex-col gap-4 p-5 pt-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pt-6">
                <div>
                  <CardTitle>Görünümü kişiselleştir</CardTitle>
                  <CardDescription className="mt-1">
                    Tercih bu tarayıcıda saklanır; hesap veya kimlik bilgisi
                    içermez.
                  </CardDescription>
                </div>
                <ThemeToggle />
              </CardContent>
            </Card>
          </section>

          <footer className="border-t border-border pt-5 text-xs leading-5 text-muted">
            Tasarım sistemi önizlemesi · Gerçek öğrenci verisi kullanılmaz ·
            Klavye odağı ve azaltılmış hareket tercihleri desteklenir.
          </footer>
        </main>
      </div>
    </div>
  );
}
