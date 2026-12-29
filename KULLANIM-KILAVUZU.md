# Öğrenci Yardımcısı kullanım kılavuzu

Bu kılavuz, çalışan bir yerel kurulumda ilk dersten dosya teslimine kadar izlenecek adımları gösterir. Kurulum için [README](README.md) dosyasını açın. Bağlantılar varsayılan web portunu kullanır. Başka bir port tanımlandıysa adresin yalnızca başlangıcını değiştirin.

## Hızlı erişim

| İşlem | Ekran | Kimler kullanabilir? |
|---|---|---|
| Hesap açma ve oturum başlatma | [Kayıt](http://localhost:3000/register) · [Giriş](http://localhost:3000/login) | Öğrenci kaydı, tüm roller için giriş |
| Oturum ve güvenlik | [Hesabım](http://localhost:3000/account) | Oturum açmış kullanıcı |
| Günlük çalışma | [Öğrenci paneli](http://localhost:3000/) · [Profil](http://localhost:3000/profile) | Öğrenci |
| Ders ve teslim | [Dersler](http://localhost:3000/courses) · [Ödevler](http://localhost:3000/assignments) | Öğrenci |
| Bilgi takibi | [Duyurular](http://localhost:3000/announcements) · [Bildirimler](http://localhost:3000/notifications) | Öğrenci |
| Yardım | [Destek](http://localhost:3000/support) · [Geri bildirim](http://localhost:3000/feedback) | Rol ve kayıt yetkisine göre |
| Yönetim | [Yönetim paneli](http://localhost:3000/admin) · [Akademik yönetim](http://localhost:3000/admin/academic) | MFA doğrulamış yönetici |

## 1. Öğrenci hesabı ve giriş

1. **Kayıt** sayfasında erişebildiğiniz e-posta adresini ve 12–128 karakterlik benzersiz bir parola girin. Sınıf gösteriminde yalnızca kurgusal hesaplar kullanın.
2. Gelen doğrulama iletisindeki bağlantıyı açın. Yerel SMTP olarak Mailpit yapılandırılmışsa iletiler [yerel posta kutusuna](http://localhost:8025) gelir. Bu kutu ortak test iletileri içerebilir. Ekran paylaşırken kutuyu kapatın.
3. **Giriş** sayfasına dönün. Öğrenci hesabında temsilci ve yönetici için ayrılmış MFA alanını boş bırakın.
4. Girişten sonra **Hesabım** açılabilir. [Öğrenci paneline](http://localhost:3000/) geçin. Dersler, yaklaşan ve geciken ödevler, duyurular ve takvim özetlerini kontrol edin.
5. **Profil** ekranında bilgilerinizi gözden geçirin. E-posta değişikliğinde güncel parolanızla işlemi başlatın ve yeni adrese gelen onayı tamamlayın.

Parolanızı unuttuysanız [parola yenileme](http://localhost:3000/forgot-password) sayfasını kullanın. Doğrulama ve sıfırlama bağlantılarını başkalarına iletmeyin.

## 2. Yönetici ve temsilci için MFA

Yetkili hesapları sistem sorumlusu oluşturur. Genel kayıt ekranından yönetici olunamaz. Bu sürümde ayrı öğretmen rolü yoktur.

1. İlk girişte e-posta ve parolanızı girin. Kurulum gerekiyorsa **Hesabım** ekranına yönlendirilirsiniz.
2. **MFA kurulumunu başlat** seçeneğini kullanın. Güvendiğiniz doğrulayıcı uygulamasında zamana dayalı yeni bir hesap ekleyin. Ekrandaki kurulum anahtarını yalnızca kendi cihazınıza girin.
3. Oluşturulan altı basamaklı kodu girip **MFA'yı etkinleştir** düğmesine basın. Kurulum anahtarı ve otomatik ekleme URI'si gizlidir. Bunları rapora, ekran görüntüsüne veya sohbete eklemeyin.
4. Sonraki girişlerde parolanızla birlikte **MFA kodu (temsilci/yönetici)** alanına güncel kodu girin. Kullanılmış bir kodu tekrar göndermeyin. Hata alırsanız cihazın otomatik saat ayarını kontrol edip yeni kodu bekleyin.
5. Yönetici [yönetim panelini](http://localhost:3000/admin) açabilir. Temsilci kendi yetkisi kapsamındaki destek kayıtlarıyla çalışır.

**Cihaz kaybolduysa veya anahtar paylaşıldıysa** hesabı gösterimde kullanmayı bırakın ve sistem sorumlusuna bildirin. Yeni bir kod beklemek sızan kurulum anahtarını geçersiz kılmaz. [Güvenli yenileme adımlarını](README.md#yonetici-mfa) izleyin.

## 3. Yönetici olarak ders ve ödev hazırlama

### Ders oluşturma

1. **Akademik yönetim → Ders oluştur** bölümüne girin.
2. Kullanılmamış bir ders kodu ve anlaşılır bir ad girin. Örneğin **BIL101** ve **Bilgisayara Giriş**. Açıklamada dersin kapsamını belirtin.
3. **Ders ekle** düğmesine bir kez basın. Başarı iletisini ve katalogdaki kaydı kontrol edin. Kod zaten kullanılıyorsa mevcut dersi inceleyin.
4. Dersi öğrenciye açmak için etkin durumda tutun. Pasife alınan ders öğrenci kataloğunda görünmez.

### Ödev yayınlama

1. Akademik yönetimde **Ödev oluştur** bölümünü açın. Doğru dersi seçin.
2. Başlık, yönerge ve gerekiyorsa son teslim tarihini girin. Örneğin **Hafta 1 özeti** için tek bir PDF istenebilir. Ekranda gösterilen tarih ve saati kontrol edin.
3. Hazırlık sürüyorsa **Taslak** seçin. Öğrencilere açmak için **Yayınla** durumunu seçip formu kaydedin.
4. Yönetim listesinden ders, durum ve tarihi doğrulayın. Düzenleme gerekiyorsa mevcut ödevi açın. Aynı ödevi ikinci kez oluşturmayın.
5. Öğrenci görünümünü ayrı bir tarayıcı profiliyle kontrol edin. Öğrencinin derse kaydolmuş olması gerekir.

### Duyuru ve yönetim

Akademik yönetimde duyurunun başlığını ve içeriğini girin. **Tüm öğrenciler** veya **Bir derse kayıtlı öğrenciler** hedefini seçin. İkinci durumda doğru dersi belirleyin. Yayın durumunu kontrol edip **Duyuruyu kaydet** seçeneğini kullanın.

Yönetim panelinde kullanıcı durumlarını, istatistikleri ve raporları inceleyin. Rol veya durum değişikliği öncesinde hesabı doğrulayın. Rapor oluşturulduğunda işlenmesini bekleyin. Dışa aktarılan öğrenci bilgilerini ortak cihazda veya Git deposunda bırakmayın.

## 4. Öğrenci olarak derse kayıt ve teslim

1. **Dersler** ekranında katalogdan ders kodunu bulun. **Derse kaydol** düğmesine basın ve dersin kayıtlı derslerinizde göründüğünü kontrol edin.
2. **Ödevler** ekranında ders ve başlıkla arayın. Ödev ayrıntısında yönergeyi, son tarihi ve önceki teslimlerinizi okuyun. Geç teslim kapalıdır.
3. **Metin teslimi** için yanıtınızı yazıp gönderin. Son sürümü kontrol edin. Aynı metnin art arda gönderilmesi yeni bir sürüm oluşturmayabilir.
4. **Dosya ile teslim et** bölümünde dosyaları seçin. Desteklenen uzantılar PDF, PNG, JPG, JPEG ve TXT'dir. Üst sınır 5 dosya ve dosya başına 20 MiB'dir. Kurulum daha düşük sınırlar belirleyebilir.
5. Gönderimi bir kez başlatın. Yükleme ve güvenlik taraması bitene kadar ekranı açık tutun. **Yükleme bekleniyor** tamamlanmış teslim anlamına gelmez.
6. Sürüm geçmişinde yeni sürümü, zamanı ve dosyaları kontrol edin. **Dosyayı indir** ile kendi dosyanızı açıp doğru içeriği gönderdiğinizi doğrulayın.

**Sürüm değişikliği önemlidir.** Dosyalı teslimden sonra yalnızca metin gönderirseniz önceki dosya aktif teslimden çıkar. Eski sürüm geçmişte kalır. Dosya da isteniyorsa son sürümde bulunduğunu kontrol edin.

## 5. Bildirimler, destek ve geri bildirim

- **Bildirimler** ekranında yeni kayıtları açın. [Bildirim ayarlarından](http://localhost:3000/settings/notifications) tercihlerinizi kontrol edin. Hatırlatmalar için bildirim işçisi çalışmalıdır.
- **Destek** ekranında kategori ve konu belirleyip sorunu yazın. Yanıtlar için aynı talebi açın. Temsilci yetkili olduğu talebi üstlenir, yanıtlar ve çözülünce kapatır. Talep durumları açık ve kapalıdır.
- **Geri bildirim** ekranında uygun türü seçin. Şikâyet, öneri veya dileğinizi gerekli ayrıntılarla iletin. Puanlama sunulduğunda değerlendirmenizi kaydedin. Üçüncü kişilerin özel bilgilerini ve hesap bilgilerini paylaşmayın.
- Ortak bilgisayarda işiniz bittiğinde oturumu kapatın. Tarayıcı sekmesini kapatmak tek başına yeterli değildir.

## 6. Sorun giderme

| Belirti | İzlenecek adım |
|---|---|
| Ödev görünmüyor | Doğru hesap, ders kaydı, etkin ders ve yayın durumunu kontrol edin. |
| Yükleme kesildi | Sürüm geçmişini yenileyin. Yarım kalan yüklemenin başlangıcından 10 dakika sonra dosyayı tekrar seçin. Son tarih yaklaşıyorsa desteğe bildirin. |
| Dosya taranamadı veya reddedildi | Dosyayı açmaya zorlamayın. Dosya türü ve boyutunu kontrol edin. Sistem sorumlusundan depolama ve ClamAV sağlığını doğrulamasını isteyin. |
| Yönetim sayfası açılmıyor | Hesap rolünü ve MFA doğrulamasını kontrol edin. Öğrenci veya temsilci hesabına yönetici izni vermeyin. |
| Posta veya rapor gelmiyor | İlgili işçinin, Redis bağlantısının ve posta hizmetinin durumunu sistem sorumlusuna kontrol ettirin. |

## 7. Öğretmen için kısa inceleme akışı

İki ayrı tarayıcı profili açın. Yönetici profilinde örnek dersi ve ödevi yayınlayın. Öğrenci profilinde derse kaydolun, ödevi açın ve kişisel bilgi içermeyen küçük bir PDF gönderin. Dosyayı indirip sürüm geçmişini gösterin. Yönetici profilinde ilgili raporu inceleyin. MFA kurulumu, posta kutusu ve özel kayıtları ekran paylaşımının dışında tutun.
