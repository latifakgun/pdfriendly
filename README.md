# 📄 PDFriendly — Belge İmzalama ve Düzenleme

PDF ve DOCX belgelerinizi kolayca imzalayın, metin ekleyin ve düzenleyin. Tamamen yerel çalışan masaüstü uygulaması — verileriniz sizde kalır.

![PDFriendly](https://img.shields.io/badge/PDFriendly-Belge%20%C4%B0mzalama-6C63FF?style=for-the-badge)
![Python](https://img.shields.io/badge/Python-3.8+-blue?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

## ✨ Özellikler

- 📤 **Belge Yükleme** — PDF ve DOCX dosyaları desteklenir
- ✍️ **İmza Oluşturma** — Fare veya dokunmatik ekranla dijital imza çizme
- 📏 **Çizim Kalınlığı** — İmza kalınlığını ayarlama
- 💾 **Kalıcı İmzalar** — İmzalarınız yerel olarak saklanır, uygulama kapatılıp açılsa bile korunur
- 📝 **Metin Ekleme** — Belge üzerinde istediğiniz yere metin kutusu çizin
- 🖱️ **Sürükle & Bırak** — İmza ve metinleri konumlandırın, boyutlandırın
- 📥 **PDF İndirme** — Tüm düzenlemeler belgeye gömülü olarak indirilir
- 🔒 **%100 Yerel** — Verileriniz hiçbir sunucuya gönderilmez

## 🚀 Kurulum

### Gereksinimler
- Python 3.8+
- Microsoft Word (DOCX dönüştürme için, isteğe bağlı)

### Adımlar

```bash
# 1. Repoyu klonlayın
git clone https://github.com/YOUR_USERNAME/pdfriendly.git
cd pdfriendly

# 2. Bağımlılıkları yükleyin
pip install -r requirements.txt

# 3. Uygulamayı başlatın
python launcher.py
```

### Windows — Çift Tıkla Çalıştır
`run.bat` dosyasına çift tıklayarak uygulamayı başlatabilirsiniz.

## 🖥️ Kullanım

1. **Belge Yükleyin** — PDF veya DOCX dosyanızı sürükleyip bırakın
2. **İmza Oluşturun** — "İmza Oluştur" butonuna tıklayın, imzanızı çizin ve kaydedin
3. **İmza Yerleştirin** — "İmza At" butonuna tıklayın, belge üzerinde istediğiniz noktaya tıklayın
4. **Metin Ekleyin** — "Metin Ekle" butonuna tıklayın, belge üzerinde bir alan çizin ve yazın
5. **İndirin** — "İndir" butonuyla düzenlenmiş belgeyi indirin

## 🛠️ Teknolojiler

| Katman | Teknoloji |
|--------|-----------|
| Backend | Python, FastAPI, PyMuPDF |
| Frontend | HTML, CSS, JavaScript |
| PDF Görüntüleme | PDF.js |
| Canvas | Fabric.js |
| Masaüstü | PyWebView |
| DOCX Dönüştürme | docx2pdf |

## 📁 Proje Yapısı

```
pdfriendly/
├── app.py              # FastAPI backend
├── launcher.py         # Masaüstü uygulama başlatıcı
├── run.bat             # Windows kısayolu
├── requirements.txt    # Python bağımlılıkları
├── README.md
└── static/
    ├── index.html      # Ana sayfa
    ├── css/
    │   └── style.css   # Stil dosyası
    └── js/
        └── app.js      # Frontend mantığı
```

## 📜 Lisans

MIT License — İstediğiniz gibi kullanabilirsiniz.
