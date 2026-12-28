# GitHub Pages yayın akışı

Bir kez GitHub deposunda **Settings → Pages → Build and deployment → Source →
GitHub Actions** seçin. Ardından bu sürümün tüm site değişikliklerini,
`.github/workflows/pages.yml` ve `tools/` klasörünü commit edip `main` dalına pushlayın.
İlk çalışmayı **Actions → Optimize images and publish Pages** altında izleyebilirsiniz.
Gerekirse **Run workflow** ile tekrar başlatın.

Sonraki kullanım:

1. Orijinal PNG/JPG/TIFF/WebP dosyalarını `assets/` içine ekleyin veya yenileyin.
2. Yeni görsel adı kullanıyorsanız `content.json` içindeki kapak/galeri yolunu yazın.
   Aynı dosya adı farklı uzantıyla yenilendiyse araç eşleştirir. Klasördeki ilgisiz
   veya eski ekran görüntüleri kendiliğinden galeriye eklenmez.
3. Orijinalleri ve içerik değişikliğini pushlayın. Yerel dönüştürücü çalıştırmak veya
   `assets/optimized/` klasörünü commit etmek gerekmez.

Workflow, Python 3.12 ve sabit Pillow sürümüyle testleri çalıştırır, görselleri
hazırlar ve yalnızca başarılı çıktıyı GitHub Pages'e yayınlar. Değişmeyen görseller
önbellekten kullanılır. JPG ve PNG aynı adla bulunuyorsa en son Git commit tarihi
kullanılır; checkout sırasında değişen dosya zamanlarına güvenilmez. Aynı committe
iki format eklendiyse content.json'da yazan uzantı tercih edilir.

WebP sürümleri, responsive boyutlar ve bulanık önizlemeler yalnızca yayın
paketinde oluşur. Kaynak dala otomatik commit atılmaz. Actions özetinde dosya
boyutları ve önbellekten kullanılan görsel sayısı gösterilir. Hatalı görsel veya
eksik politika bağlantısı varsa yayın adımı çalışmaz; mevcut canlı sürüm kalır.

`build_site.py` yalnızca herkese açık HTML ve varlıkları paketler. Yerel admin,
testler, build araçları ve Git dosyaları web sitesine konulmaz. Admin kaynakları
Git dışında kalır. Public depodaki dönüştürücü ve workflow kaynakları görülebilir.
Koşullar/gizlilik metinleri, app-ads.txt ve `.well-known/assetlinks.json` içerikleri
aynen kopyalanır; bu akış hukuki belgeleri yeniden üretmez. Android eşleştirmesi
gizli klasör filtrelerine takılmasın diye resmî `upload-pages-artifact@v5.0.1`
paketleyicisinin `include-hidden-files: true` seçeneği kullanılır. Bu seçenek
yalnızca herkese açık dosyalardan oluşan `_site/` klasörüne uygulanır.
Linux'ta geçici dosyaların kapalı izinleri taşınmasın diye yayın klasörleri
0755, dosyalar 0644 yapılır. Actions artık Python'un isteğe bağlı yerel tar
çıktısını kullanmaz; arşivi doğrudan resmî Pages aracı hazırlar.

Pull requestlerde test ve build çalışır, yayın yapılmaz. Yayın yalnızca `main`
dalından gerçekleşir. Workflow otomatik GITHUB_TOKEN kullanır; ayrı bir PAT veya
şifre eklemeniz gerekmez. Pages ortamınızda onay kuralı varsa GitHub'daki mevcut
kural geçerli kalır.

Yerel build kontrolü (Pillow kurulu Python ile):

```text
python -m pip install -r tools/requirements.txt
python -m unittest discover -s tools/tests -v
python tools/build_site.py
```

Sonuç `_site/` içinde oluşur; kaynak dosyalar değişmez. Yerel editör isteğe bağlı
olarak çalışmaya devam eder ve depodaki aynı dönüştürücüyü kullanır.
