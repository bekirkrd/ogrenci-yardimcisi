# Web uygulaması

Next.js App Router, React, TypeScript ve Tailwind CSS v4 kullanır.

## Komutlar

Komutları depo kökünde çalıştırın:

```powershell
pnpm --filter web dev
pnpm --filter web lint
pnpm --filter web typecheck
pnpm --filter web build
```

Geliştirme ve production build, Tailwind'in PostCSS adaptörüyle webpack kullanır. Böylece Windows'ta native Turbopack binding gerektirmez.

## Öğrenci paneli ve tasarım sistemi

Ana sayfa oturum açmış öğrencinin `/student/dashboard`, cursor sayfalı
`/student/todos`, aktif ders kayıtları ve hedeflenmiş son duyurularını kullanır.
`/courses` kayıtlı dersleri ve arama/sıralama destekli kataloğu; `/courses/[id]`
yalnızca kayıtlı öğrencinin ders ayrıntısını gösterir. `/announcements`
hedef kitleye göre filtrelenmiş yayınları, okunma durumunu ve kişisel arşivi
sunar. `/admin/academic` yalnızca MFA doğrulaması yapılmış yöneticiler için
ders ve duyuru yönetim arayüzüdür. Henüz veri modeli olmayan ödev ve destek
bölümleri sahte kayıt göstermez. Profil `/profile`, bildirim tercihleri
`/settings/notifications` adresindedir.

Duyuru içeriği düz metin olarak render edilir; istemci HTML çalıştırmaz veya
`dangerouslySetInnerHTML` kullanmaz.

FAZ 03 örnek kataloğu `/design-system` adresinde korunur; gerçek öğrenci
verisi kullanmaz. Tasarım tokenları `src/app/globals.css` dosyasında;
shadcn uyumlu kurulum `components.json` içinde tanımlıdır. Temel UI
bileşenleri `src/components/ui` altında, navigasyon/tema etkileşimleri
`src/components` altındadır. Dialog ve select Radix UI primitive'lerini
kullanır; tema tercihi yalnızca görünüm ayarını tarayıcıda saklar.

## Kimlik ekranları

Giriş, kayıt, e-posta doğrulama, parola sıfırlama ve hesap/oturum yönetimi
sayfaları App Router içinde `(auth)` ve `account` rotalarındadır. Tarayıcı
oturum sırrını JavaScript'e açmaz; API çağrıları cookie credentials ve CSRF
başlığı kullanır. `NEXT_PUBLIC_API_URL` API adresini belirler; production
build'inde bu adres HTTPS olmalıdır. Next.js güvenlik başlıkları CSP,
`Permissions-Policy`, `Referrer-Policy`, `X-Content-Type-Options`,
`X-Frame-Options` ve production HSTS başlıklarını içerir. Webpack geliştirme
çalıştırıcısı için `unsafe-eval` yalnızca development CSP'sinde açılır; production
CSP'si bu izni içermez.
