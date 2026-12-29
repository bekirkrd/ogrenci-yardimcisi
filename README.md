# Öğrenci Yardımcısı

Ders, duyuru, ödev, güvenli dosya teslimi, bildirim, destek ve geri bildirim işlemlerini birleştiren öğrenci uygulaması. Yönetici paneli akademik kayıtları, kullanıcıları ve raporları yönetir. Temsilci destek talepleriyle çalışır.

**[Türkçe kullanım kılavuzu](KULLANIM-KILAVUZU.md)** · [Öğrenci paneli](http://localhost:3000/) · [Yönetim](http://localhost:3000/admin) · [Giriş](http://localhost:3000/login)

Bağlantılar yerel servisler başlatıldıktan sonra çalışır. Depo, hesap parolası, MFA anahtarı, canlı veri veya yedek içermez. Kurulum kendi hesaplarınızı oluşturmanızı gerektirir.

## Mimari ve gereksinimler

| Bileşen | Görev |
|---|---|
| apps/web | Next.js, öğrenci ve yönetim ekranları |
| apps/api | NestJS, Prisma, oturumlar, MFA ve işçiler |
| packages | Ortak bileşenler ve tipler |
| PostgreSQL, Redis ve BullMQ | Kalıcı kayıtlar, hız sınırları ve iş kuyruğu |
| SeaweedFS, ClamAV, Mailpit | Özel dosya deposu, tarama ve yerel posta kutusu |

Windows PowerShell, Git, Node.js 22 veya üzeri, pnpm 10.34.10 ve Linux konteynerleriyle Docker Desktop / Compose v2 veya üzeri gerekir. ClamAV için yeterli bellek ve imza güncellemesine erişim sağlayın. İlk derlemede paket ve imaj indirmeleri için internet gerekir. Yerel hizmetleri dış ağa açmayın.

## Yeni ve boş bilgisayarda ilk kurulum

Aşağıdaki komutları klonlanan klasörün kökünde çalıştırın. Mevcut kurulumda bu bölümü atlayın. Port çakışması, mevcut veri birimi veya daha önce oluşturulmuş bir ayar dosyası görürseniz durun. Dosyaların üzerine yazmayın.

### 1. Ayarlar ve bağımlılıklar

```powershell
corepack enable
corepack prepare pnpm@10.34.10 --activate
if ((Test-Path .env) -or (Test-Path apps/api/.env)) { throw 'Mevcut yapılandırmayı koruyun' }
Copy-Item .env.example .env
Copy-Item .env.example apps/api/.env
```

- Kök `.env` içinde Compose için benzersiz bir `POSTGRES_PASSWORD` belirleyin. API dosyasında `DATABASE_URL` değerini aynı parola, `student` kullanıcısı, `127.0.0.1:5432` ve `student_helper` veritabanı ile eşleştirin. URL özel karakterlerini kodlayın.
- `apps/api/.env` içinde `AUTH_ENCRYPTION_KEY` için güvenli rastgele üretilmiş 32 baytın 64 haneli onaltılık gösterimini kullanın. Örneğin yalnızca yeni dosyada, bu alan henüz yokken aşağıdaki komut anahtarı ekrana basmadan ekler. Anahtarı güvenli bir parola kasasında saklayın. Mevcut anahtarı değiştirmek şifreli kayıtların okunmasını engelleyebilir.
- Redis için `redis://127.0.0.1:6379`, SMTP için `127.0.0.1` ve port `1025`, web origin için `http://localhost:3000` kullanın. S3 ve tarama ayarları yerel betikten gelir. Örnek değerleri gerçek ortama taşımayın.

```powershell
node -e "const fs=require('node:fs'),p='apps/api/.env';if(/^AUTH_ENCRYPTION_KEY=/m.test(fs.readFileSync(p,'utf8')))throw Error('Anahtar mevcut');fs.appendFileSync(p,'\nAUTH_ENCRYPTION_KEY='+require('node:crypto').randomBytes(32).toString('hex')+'\n')"
pnpm install --frozen-lockfile
pnpm --filter @ogrenci-yardimcisi/shared build
pnpm --filter api exec prisma generate
```

### 2. Servisler ve yeni veritabanı

Compose dosyalarında Redis ve SeaweedFS birimleri harici olarak tanımlıdır. **Yalnızca sıfırdan kurulumda** aşağıdaki iki adı oluşturun. Yedekten kurtarma sırasında boş birim oluşturmayın. Dosya betiğini kendi Windows hesabınızla ve yalnızca API için ayrılan terminalde çalıştırın.

```powershell
docker volume ls
docker volume create oy-redis-7412-148d07ca
docker volume create student-helper-files_objects459_e153f2dc
. ./infra/files-local.ps1
docker compose build
docker compose -f docker-compose.files.yml build
docker compose up -d --wait
docker compose -f docker-compose.files.yml up -d --wait
node infra/init-files.cjs
pnpm --filter api exec prisma migrate deploy
pnpm --filter api build
```

Her komutun başarıyla bitmesini bekleyin. Hata durumunda sonraki adıma geçmeyin. Migration öncesinde hedefin yeni ve boş olduğunu doğrulayın. Tarayıcı imzaları güncel değilse dosya güvenlik kontrollerini kapatmayın.

### 3. İlk yönetici

Yalnızca boş kurulumda yetkili sistem sorumlusu `AUTH_PROVISION_ROLE` değerini `ADMIN` olarak belirler. `AUTH_PROVISION_EMAIL` ve `AUTH_PROVISION_PASSWORD` değerlerini güvenli bir gizli bilgi yöneticisinden yalnızca ilgili işlem ortamına aktarır. API veritabanı bağlantısının bu işlemde de yüklü olması gerekir. Komut satırına parola yazmayın.

```powershell
pnpm --filter api exec node -r dotenv/config -r ts-node/register scripts/provision-user.ts
Remove-Item Env:AUTH_PROVISION_EMAIL,Env:AUTH_PROVISION_PASSWORD,Env:AUTH_PROVISION_ROLE -ErrorAction SilentlyContinue
```

Betik ikinci bir ilk yönetici oluşturmaz. İlk yöneticiden sonra yetkili temsilci için rol `REPRESENTATIVE` olabilir. Öğrenci web üzerinden kayıt olur. MFA kurulumunu kılavuzdaki adımlarla tamamlayın.

## Mevcut kurulumda çalıştırma

Önce `docker compose ps` ve API terminalinde dosya betiğini yükledikten sonra `docker compose -f docker-compose.files.yml ps` çalıştırın. Servisler sağlıklıysa yeniden oluşturmayın. Yalnızca daha önce kurulmuş, durmuş konteynerler için `docker compose start` ve `docker compose -f docker-compose.files.yml start` kullanın. Eksik konteyner veya birim varsa önce yapılandırmayı inceleyin.

Her komut grubunu proje kökünden ayrı bir terminalde çalıştırın.

**API** — http://localhost:3001

```powershell
. ./infra/files-local.ps1
pnpm --filter api start:dev
```

**Web** — http://localhost:3000/login

```powershell
$env:NEXT_PUBLIC_API_URL='http://localhost:3001'
$env:SUBMISSION_UPLOAD_ORIGIN='http://127.0.0.1:9000'
pnpm --filter web dev -H 127.0.0.1
```

**Bildirim ve rapor işçileri** için önce güncel API derlemesini hazırlayın. Her komutu farklı bir terminalde tek örnek olarak çalıştırın.

```powershell
pnpm --filter api notifications:worker
```

```powershell
pnpm --filter api reports:worker
```

Posta kutusu [Mailpit](http://localhost:8025) üzerindedir. Web sürecine API anahtarlarını aktarmayın. İşiniz bitince uygulama ve işçi terminallerinde Ctrl+C kullanın. Veritabanını sıfırlamayın ve birimleri silmeyin.

<a id="yonetici-mfa"></a>
## Paylaşılmış yönetici MFA anahtarını yenileme

1. Anahtarı ifşa olmuş kabul edin. Hesabın kullanımını sınırlayın, açık oturumları iptal edin ve denetim kayıtlarını inceleyin. Yetkili kurtarma erişimini önceden doğrulayın.
2. Etkin MFA için mevcut kurulum ekranı yeniden kayıt başlatmaz. Yetkili sistem sorumlusu kimliği bağımsız doğrulamalı ve denetlenebilir bir kurtarma prosedürü hazırlamalıdır. Mevcut kurulum betiği bunun için kullanılamaz.
3. Önce izole ortamda prova yapın. Hesap erişimi engelliyken eski ve bekleyen TOTP sırlarını, tekrar kullanım durumunu ve oturumları güvenle geçersiz kılın. Yeni kişisel doğrulayıcıyı doğrulamadan yönetici erişimini açmayın. MFA'yı atlayan geçici giriş sağlamayın.
4. Eski anahtar ve oturumların reddedildiğini, yeni kodun tek sefer çalıştığını ve yönetim erişimini doğrulayın. Paylaşılan parola varsa onu da yenileyin. Olayı sırları kaydetmeden belgeleyin.

Bu bir işlem planıdır. Teslim hazırlığı sırasında hesap veya anahtar değiştirilmedi. Yeni TOTP sırrı oluşturmak için uygulamanın genel şifreleme anahtarını değiştirmeyin.

## Testler ve teslim durumu

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node --test infra/ops/ops.test.cjs
```

Entegrasyon ve yük testlerini yalnızca ayrılmış sentetik servislerde çalıştırın. Bu komut listesi güncel bir başarı raporu değildir.

- Öğretmen uygulamayı kabul etti. Yerel geliştirmede önceki 160 API testi geçmişti. Son SeaweedFS değişikliğinde 23 ilgili test geçti. Bunlar ayrı koşulardır.
- Kalıcı SeaweedFS 4.59 ve Redis 7.4.12 adayları yerelde devreye alındı. BullMQ 6.9.1 kullanılıyor. Kalıcı PostgreSQL, Mailpit ve ClamAV imaj geçişleri açık.
- Son üç HTTP koşusunda giriş p95 değerleri 334,64 / 229,63 / 245,62 ms oldu. 1.320 istekte HTTP hatası yoktu. Üç koşunun tamamında 300 ms altı hedefi karşılanmadı.
- PostgreSQL Unicode uyumu, kalan imaj bulguları, yönetici MFA yenilemesi, fiziksel cihaz, ekran okuyucu, görsel regresyon, uzak CI ve üretim kurtarma doğrulamaları açıktır. Temiz bilgisayarda bu kurulumun tamamı yeniden denenmedi.
- Öğretmen rolü yoktur. Geç teslim kapalıdır. Destek açık/kapalı durumlarını ve temsilci atamasını kullanır. KVKK, kapasite ve resmî kapsam kararları kurumsal onay bekler.

Bu teslim kaynak kod ve yerel kullanım içindir. İnternet yayını yapılmamıştır.